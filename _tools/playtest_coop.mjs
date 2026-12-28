#!/usr/bin/env node
// LAST HEARTH — two-client co-op playtest (headless Chrome via puppeteer-core).
//
//   node _tools/playtest_coop.mjs [--shots DIR] [--report FILE] [--headed] [--keep-data]
//
// Builds (if missing) and starts the real `lh.server.main` binary with an ephemeral PORT and
// temp DATA_DIR, opens two pages in one browser against the same origin, drives the real UI
// (Create crew → share code → Join → class → Ready → Start Night → build → night → Dawn →
// card picks → Next Night → Leave/Rejoin) and asserts on `window.__lh.gameState()` + the
// persisted crew JSON. Flags keep the background tab unthrottled so both bots fight at 25 Hz;
// real users get 1 Hz background sync until they focus the tab (still connected, < 5 s idle).
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { readFile, writeFile, mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const webDir = path.join(root, 'web')
const assetsDir = path.join(root, 'game', 'assets')
const gameDir = path.join(root, 'game')
const serverBin = path.join(root, 'build', 'last-hearth-server')
const wasmFile = path.join(webDir, 'last-hearth.wasm')

const argv = process.argv.slice(2)
function arg(name, dflt = null) {
  const i = argv.indexOf(name)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : dflt
}
const SHOTS = arg('--shots', path.join(root, '05_playtest', 'output', 'screenshots', 'coop'))
const REPORT = arg('--report', null)
const HEADFUL = argv.includes('--headed')
const KEEP_DATA = argv.includes('--keep-data')

const require = createRequire(import.meta.url)
let puppeteer
try {
  puppeteer = require('puppeteer-core')
} catch {
  puppeteer = require('/tmp/opencode/node_modules/puppeteer-core')
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
const bloodEnv = { ...process.env, PATH: `${process.env.HOME}/.blood/bin:${process.env.PATH}` }

function buildIfNeeded(entry, out, inputs, hint) {
  const missing = [out, ...inputs].some(p => !require('node:fs').existsSync(p))
  if (!missing) return
  console.log(`BUILD ${entry} -> ${out}`)
  const r = spawnSync('blood', ['build', entry, '-o', out], { cwd: gameDir, env: bloodEnv, encoding: 'utf8' })
  if (r.status !== 0) throw Error(`${hint}\n${r.stdout}\n${r.stderr}`)
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.on('error', reject)
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)) })
  })
}

async function waitForServer(base, timeoutMs = 12000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(base + '/')
      if (res.ok) return
    } catch {}
    await sleep(100)
  }
  throw Error(`server did not answer on ${base}`)
}

// ---------------------------------------------------------------- run

await mkdir(SHOTS, { recursive: true })
buildIfNeeded('lh.server.main', serverBin, [], 'Could not build lh.server.main (source ~/.zshrc for blood)')
buildIfNeeded('lh.client.web_entry', wasmFile, [], 'Could not build web/last-hearth.wasm (run bash _tools/build_web.sh)')

const port = await freePort()
const base = `http://127.0.0.1:${port}`
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'lh-coop-data-'))
const serverLog = []
let serverExit = null
function spawnServer() {
  const srv = spawn(serverBin, [], {
    cwd: root,
    env: { ...process.env, PORT: String(port), WEB_DIR: webDir, ASSET_DIR: assetsDir, DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  srv.stdout.on('data', d => serverLog.push(String(d)))
  srv.stderr.on('data', d => serverLog.push(String(d)))
  srv.on('exit', code => { serverExit = code })
  return srv
}
let server = spawnServer()
try {
  await waitForServer(base)
} catch (err) {
  console.error('SERVER LOG:\n' + serverLog.join(''))
  throw err
}
console.log('SERVER', base, 'DATA', dataDir)

const consoleErrors = []
const pageErrors = []
const failedRequests = []
const httpErrors = []
const actionLog = []
const checks = []
const steps = []
const shots = []
const check = (ok, msg) => { checks.push({ ok: !!ok, msg }); assert.ok(ok, msg) }
const step = msg => { steps.push({ t: new Date().toISOString(), msg }); console.log('STEP', msg) }

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: HEADFUL ? false : true,
  args: [
    '--no-sandbox', '--disable-dev-shm-usage', '--window-size=1280,720',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio',
    // keep timers + rAF live in the background tab so both pages sync at full rate
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
  ],
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
})

async function openClient(name) {
  const page = await browser.newPage()
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(`${name}: ${msg.text()}`) })
  page.on('pageerror', err => pageErrors.push(`${name}: ${String(err?.stack || err)}`))
  page.on('requestfailed', req => failedRequests.push(`${name}: ${req.url()} ${req.failure()?.errorText || ''}`))
  page.on('response', async res => {
    if (res.url().endsWith('/api/action')) {
      try {
        const req = JSON.parse(res.request().postData() || '{}')
        const txt = await res.text()
        let info = {}
        try { const j = JSON.parse(txt); info = { rev: j.rev, pend: j.crew && j.crew.members ? j.crew.members.map(m => m.pending_picks) : undefined, err: j.error } } catch {}
        actionLog.push({ t: Date.now(), name, action: req.action, member: req.member, status: res.status(), ...info })
      } catch {}
    }
    if (res.status() >= 400) {
      let body = ''
      try { body = (await res.text()).slice(0, 160) } catch {}
      httpErrors.push({ name, status: res.status(), url: res.url(), req: (res.request().postData() || '').slice(0, 240), body, at: Date.now() })
    }
  })
  await page.goto(base + '/index.html', { waitUntil: 'load' })
  await page.waitForFunction(() => window.__lh && window.__lh.booted === true, { timeout: 20000 })
  await sleep(800)
  const C = {
    name, page, nextHealAt: 0,
    async controls() {
      return page.evaluate(() => Array.from(document.querySelectorAll('#access button, #access-overlay button'))
        .map(b => ({ label: (b.getAttribute('aria-label') || b.textContent || '').trim(), rect: (() => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })() }))
        .filter(c => c.rect[2] > 0 && c.rect[3] > 0))
    },
    async clickMatch(text, opts = {}) {
      const { exact = false, nth = 0, wait = 140, must = true } = opts
      const list = (await C.controls()).filter(c => exact ? c.label === text : c.label.toLowerCase().includes(text.toLowerCase()))
      if (!list.length) {
        if (!must) return false
        throw Error(`${name}: control not found: "${text}" have: ${JSON.stringify((await C.controls()).map(c => c.label).slice(0, 40))}`)
      }
      const c = list[Math.min(nth, list.length - 1)]
      const [x, y, w, h] = c.rect
      await page.mouse.click(x + w / 2, y + h / 2)
      await sleep(wait)
      return true
    },
    async key(k, wait = 70) { await page.keyboard.press(k); await sleep(wait) },
    async state() { return page.evaluate(() => (window.__lh && window.__lh.gameState) ? window.__lh.gameState() : null) },
    async waitState(pred, timeout = 8000, label = '') {
      const t0 = Date.now(); let last = null
      while (Date.now() - t0 < timeout) {
        last = await C.state()
        if (last && pred(last)) return last
        await sleep(70)
      }
      throw Error(`${name}: timeout waiting for ${label}; last=${JSON.stringify(last)?.slice(0, 900)}`)
    },
    async shot(file) {
      const f = path.join(SHOTS, `${file}.png`)
      await page.screenshot({ path: f })
      shots.push(f)
      console.log('SHOT', f)
    },
  }
  return C
}

async function canvasStats(page) {
  return page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('#surface canvas'))
    const out = []
    for (const c of canvases.slice(0, 2)) {
      const ctx = c.getContext('2d')
      let nonBg = 0
      if (ctx && c.width > 0 && c.height > 0) {
        const img = ctx.getImageData(0, 0, c.width, c.height).data
        for (let i = 0; i < img.length; i += 4) {
          const r = img[i], g = img[i + 1], b = img[i + 2], a = img[i + 3]
          if (a > 10 && (Math.abs(r - 11) > 8 || Math.abs(g - 14) > 8 || Math.abs(b - 19) > 8)) nonBg++
        }
      }
      out.push({ w: c.width, h: c.height, nonBg })
    }
    return out
  })
}

// Move A toward a pad by holding LMB on the projected ground point (remote stepping).
async function walkToPad(C, padIx, tol, timeoutMs = 14000) {
  const t0 = Date.now()
  let down = false
  try {
    while (Date.now() - t0 < timeoutMs) {
      const st = await C.state()
      if (!st || st.screen !== 'game' || !st.player) break
      const pad = st.pads.find(q => q.i === padIx)
      if (!pad) break
      const dist = Math.hypot(pad.x - st.player.x, pad.y - st.player.y)
      if (dist <= tol) break
      let vx = pad.sx - st.player.sx, vy = pad.sy - st.player.sy
      const len = Math.hypot(vx, vy) || 1
      const stepLen = Math.max(50, Math.min(len, 200))
      let cx = st.player.sx + vx / len * stepLen
      let cy = st.player.sy + vy / len * stepLen
      cx = Math.max(45, Math.min(1235, cx))
      cy = Math.max(95, Math.min(520, cy))
      await C.page.mouse.move(cx, cy)
      if (!down) { await C.page.mouse.down(); down = true }
      await sleep(80)
    }
  } finally { if (down) await C.page.mouse.up() }
  await sleep(120)
}

let ok = false
let failure = null
let extra = {}
try {
  const A = await openClient('A')
  const B = await openClient('B')

  // ---- title -> co-op (A creates)
  await A.shot('01-title-a')
  await A.clickMatch('Co-op')
  await A.waitState(s => s.screen === 'lobby' && !s.coop_mode, 5000, 'A lobby')
  await A.shot('02-join-form')
  await A.clickMatch('Create Crew')
  const a0 = await A.waitState(s => s.coop_mode && s.coop_members >= 1, 6000, 'A created crew')
  const code = a0.crew_code
  check(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/.test(code), `crew code has 4 valid chars (${code})`)
  check(a0.crew_member === 0 && a0.coop_members === 1, `host is member 0 of a 1-member crew (member=${a0.crew_member}, members=${a0.coop_members})`)
  const crewFile = path.join(dataDir, 'crews', `${code}.json`)
  check(await stat(crewFile).then(() => true, () => false), `crew JSON persisted on create (${crewFile})`)
  await A.shot('03-crew-lobby-host')

  // ---- B joins with the code (pick a different name first so no 409)
  await B.clickMatch('Co-op')
  await B.waitState(s => s.screen === 'lobby' && !s.coop_mode, 5000, 'B lobby')
  await B.clickMatch('Name:')
  for (let i = 0; i < 4; i++) {
    for (let guard = 0; guard < 40; guard++) {
      const st = await B.state()
      if (st.join_code[i] === code[i]) break
      await B.clickMatch(`Code ${i + 1}:`, { wait: 60 })
    }
  }
  const bCode = await B.state()
  check(bCode.join_code === code, `B entered the crew code via slot buttons (${bCode.join_code} == ${code})`)
  await B.shot('04-join-code-entered')
  await B.clickMatch('Join Crew')
  const b0 = await B.waitState(s => s.coop_mode && s.coop_members >= 2, 6000, 'B joined crew')
  check(b0.crew_member === 1 && b0.crew_code === code, `B joined as member 1 of the same crew (member=${b0.crew_member})`)
  await A.waitState(s => s.coop_members >= 2, 6000, 'A sees 2 members')
  await B.shot('05-crew-lobby-guest')
  await A.shot('06-crew-lobby-2')

  // ---- class + loadout over the server
  await A.clickMatch('Class:')
  const a1 = await A.waitState(s => s.class_id === 1 && !s.coop_busy, 5000, 'A class Ranger')
  check(a1.class_id === 1, 'host switched class to Ranger via loadout action')
  await B.clickMatch('Class:')
  await B.waitState(s => s.class_id === 1 && !s.coop_busy, 5000, 'B class Ranger')
  await B.clickMatch('Class:')
  const b1 = await B.waitState(s => s.class_id === 2 && !s.coop_busy, 5000, 'B class Engineer')
  check(b1.class_id === 2, 'guest switched class to Engineer via loadout action')
  await sleep(350)
  await A.shot('07-crew-classes-set')

  // ---- ready + start
  await A.clickMatch('Ready')
  await B.clickMatch('Ready')
  await sleep(900)
  await A.shot('08-crew-ready')
  await A.clickMatch('Start Night')
  const [ga, gb] = await Promise.all([
    A.waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 12000, 'A in game day'),
    B.waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 12000, 'B in game day'),
  ])
  check(ga.coop_mode && gb.coop_mode, 'both clients are in co-op game mode')
  check(ga.crew_member === 0 && gb.crew_member === 1, 'each client renders its own member (0 and 1)')
  check(ga.hearth_hp === 1000 && gb.hearth_hp === 1000, `both snapshots show a full Hearth (${ga.hearth_hp}/${gb.hearth_hp})`)
  check(ga.zombies.length === 3 && gb.zombies.length === 3, `both snapshots have the day stragglers (${ga.zombies.length}/${gb.zombies.length})`)
  check(Math.hypot(ga.player.x - gb.player.x, ga.player.y - gb.player.y) > 0.5, `players spawn in different map slots (A=${ga.player.x},${ga.player.y} B=${gb.player.x},${gb.player.y})`)
  const statsA = await canvasStats(A.page)
  check(statsA.reduce((n, c) => n + c.nonBg, 0) > 4000, 'co-op world renders on A canvas')
  await A.shot('09-day-a')
  await B.shot('10-day-b')
  step(`game day reached; A tick ${ga.tick}, B tick ${gb.tick}`)

  // ---- build via E -> 2 on A (sync uploads build_choice/build_pad)
  let built = false
  for (const padIx of [9, 10, 3, 4, 8]) {
    const st = await A.state()
    const pad = st.pads.find(q => q.i === padIx && !q.occupied)
    if (!pad) continue
    await walkToPad(A, padIx, 1.9, 12000)
    const st2 = await A.state()
    if (Math.hypot(pad.x - st2.player.x, pad.y - st2.player.y) > 2.4) continue
    await A.key('e', 250)
    const st3 = await A.state()
    if (!st3.build_open) continue
    await A.shot('11-build-panel')
    const scrapBefore = st3.scrap
    await A.key('2', 350)
    const st4 = await A.waitState(s => s.structures >= 1, 4000, 'structure built')
    check(st4.structures >= 1 && st4.scrap < scrapBefore, `host built a structure in co-op (structures=${st4.structures}, scrap ${scrapBefore} -> ${st4.scrap})`)
    built = true
    break
  }
  check(built, 'host reached a pad and built an Autogun via E then 2')

  // ---- both ready for dusk
  await A.key('r', 120)
  await B.key('r', 120)
  const [na, nb] = await Promise.all([
    A.waitState(s => s.phase === 'night', 8000, 'A night'),
    B.waitState(s => s.phase === 'night', 8000, 'B night'),
  ])
  check(na.phase === 'night' && nb.phase === 'night', `both clients see night begin (A wave ${na.wave}, B wave ${nb.wave})`)
  await A.shot('12-night-start-a')

  // ---- fight bot: both pages aim/kite/shoot nearest zombie concurrently
  const t0 = Date.now()
  let lastLog = 0
  let lastAbility = 0
  while (Date.now() - t0 < 180000) {
    const [sa, sb] = await Promise.all([A.state(), B.state()])
    if (!sa || !sb) break
    if (sa.screen !== 'game' || sb.screen !== 'game') break
    const plans = []
    for (const [C, st] of [[A, sa], [B, sb]]) {
      const p = st.player
      if (!p || p.downed || !p.alive) { plans.push({ C, kind: 'up' }); continue }
      if (p.hp < p.max_hp * 0.5 && p.medkits > 0 && Date.now() >= C.nextHealAt) {
        C.nextHealAt = Date.now() + 1900
        plans.push({ C, kind: 'heal' }); continue
      }
      let near = null, nearD = 1e9
      for (const z of st.zombies) {
        const d = Math.hypot(z.x - p.x, z.y - p.y)
        if (d < nearD) { nearD = d; near = z }
      }
      if (!near) { plans.push({ C, kind: 'up' }); continue }
      let x, y
      if (nearD < 6.5) {
        const ax = p.sx - near.sx, ay = p.sy - near.sy
        const l = Math.hypot(ax, ay) || 1
        x = Math.max(50, Math.min(1230, p.sx + ax / l * 230))
        y = Math.max(95, Math.min(525, p.sy + ay / l * 190))
      } else {
        x = Math.max(30, Math.min(1250, near.sx))
        y = Math.max(82, Math.min(534, near.sy))
      }
      plans.push({ C, kind: 'act', x, y })
    }
    if (Date.now() - lastAbility > 9000) {
      lastAbility = Date.now()
      for (const [C, st] of [[A, sa], [B, sb]]) {
        if (st.player && st.player.alive && !st.player.downed) C.page.keyboard.press('q').catch(() => {})
      }
    }
    for (const pl of plans) {
      if (pl.kind === 'act') { await pl.C.page.mouse.move(pl.x, pl.y); await pl.C.page.mouse.down().catch(() => {}) }
      else { await pl.C.page.mouse.up().catch(() => {}) }
      if (pl.kind === 'heal') pl.C.page.keyboard.press('h').catch(() => {})
    }
    await sleep(110)
    // release the mouse in a neutral corner: if the night just ended, a pointer-up on the Dawn
    // screen's card buttons would count as a UI click and silently spend a pick
    for (const pl of plans) { if (pl.kind === 'act') { await pl.C.page.mouse.move(6, 712).catch(() => {}); await pl.C.page.mouse.up().catch(() => {}) } }
    await sleep(20)
    if (Date.now() - lastLog > 6000) {
      lastLog = Date.now()
      const st = await A.state()
      if (st && st.screen === 'game') {
        console.log('FIGHT', JSON.stringify({ t: Math.round((Date.now() - t0) / 1000), phase: st.phase, wave: st.wave + 1, z: st.zombies.length, hearth: st.hearth_hp, aHp: sa.player.hp, bHp: sb.player.hp, aDown: sa.player.downed, bDown: sb.player.downed, scrap: st.scrap }))
      }
    }
  }
  const [ea, eb] = await Promise.all([
    A.waitState(s => s.screen === 'dawn' || s.screen === 'defeat', 15000, 'A dawn/defeat'),
    B.waitState(s => s.screen === 'dawn' || s.screen === 'defeat', 15000, 'B dawn/defeat'),
  ])
  await A.shot('13-end-a')
  await B.shot('14-end-b')
  console.log('END', JSON.stringify({ a: { screen: ea.screen, kills: ea.dawn_kills, night: ea.campaign_night, level: ea.level, pending: ea.pending_picks, offers: ea.offers }, b: { screen: eb.screen, kills: eb.dawn_kills, night: eb.campaign_night, level: eb.level, pending: eb.pending_picks, offers: eb.offers } }))

  if (ea.screen === 'dawn' && eb.screen === 'dawn') {
    check(ea.screen === 'dawn' && eb.screen === 'dawn', 'both clients reached the Dawn screen')
    check(ea.campaign_night === 2 && eb.campaign_night === 2, `crew save advanced to night 2 (A=${ea.campaign_night}, B=${eb.campaign_night})`)
    check(ea.dawn_kills > 0 && eb.dawn_kills === ea.dawn_kills, `both clients show the same kills (${ea.dawn_kills})`)
    check(ea.dawn_night === 1 && eb.dawn_night === 1, `Dawn reports night 1 (${ea.dawn_night})`)
    check(ea.pending_picks >= 1 && eb.pending_picks >= 1, `both members earned a card pick (A=${ea.pending_picks}, B=${eb.pending_picks})`)
    check(ea.offers[0] !== 255 && eb.offers[0] !== 255, `both clients got their own 3 offers (A=${JSON.stringify(ea.offers)}, B=${JSON.stringify(eb.offers)})`)
    await A.shot('15-dawn-offers-a')
    await B.shot('16-dawn-offers-b')

    // pick cards until no pending picks remain on either member. Press both keys together,
    // then wait for both action replies to land (coop_busy clears in the reply handler) before
    // re-reading state, so slow frames under load never cause a duplicate press.
    const picked = { A: 0, B: 0 }
    for (let round = 0; round < 16; round++) {
      const [pa, pb] = await Promise.all([A.state(), B.state()])
      if (pa.pending_picks === 0 && pb.pending_picks === 0) break
      const pressA = pa.pending_picks > 0 && pa.offers[0] !== 255 && !pa.coop_busy && (pa.dl || 0) === 0
      const pressB = pb.pending_picks > 0 && pb.offers[0] !== 255 && !pb.coop_busy && (pb.dl || 0) === 0
      if (!pressA && !pressB) { await sleep(200); continue }
      const jobs = []
      if (pressA) { picked.A++; jobs.push(A.key('1', 0)) }
      if (pressB) { picked.B++; jobs.push(B.key('1', 0)) }
      await Promise.all(jobs)
      await sleep(120)
      await Promise.all([
        A.waitState(s => !s.coop_busy, 6000, 'A pick reply'),
        B.waitState(s => !s.coop_busy, 6000, 'B pick reply'),
      ])
      await sleep(60)
    }
    const [da, db] = await Promise.all([
      A.waitState(s => s.pending_picks === 0, 6000, 'A picks resolved'),
      B.waitState(s => s.pending_picks === 0, 6000, 'B picks resolved'),
    ])
    check(da.pending_picks === 0 && db.pending_picks === 0, `card picks resolved on both clients (A picked ${picked.A}, B picked ${picked.B})`)
    check(da.offers.every(o => o === 255) && db.offers.every(o => o === 255), 'offers clear after picks')
    check(da.cards >= 1 && db.cards >= 1, `picked cards recorded on both members (A=${da.cards}, B=${db.cards})`)
    await A.shot('17-dawn-picked-a')

    // persisted crew JSON
    const saved = JSON.parse(await readFile(crewFile, 'utf8'))
    extra.crewFile = crewFile
    check(saved.campaign_night === 2, `crew JSON persisted campaign_night=2 (${saved.campaign_night})`)
    check(saved.scrap_bank === da.scrap_bank && saved.members.length === 2, `crew JSON has bank + 2 members (${saved.scrap_bank}, ${saved.members.length})`)
    check(saved.members[0].name === 'Warden' && saved.members[1].name === 'Tess', `crew members keep distinct names (${saved.members.map(m => m.name).join(', ')})`)
    check(saved.members[0].class_id === 1 && saved.members[1].class_id === 2, `crew JSON persisted classes (${saved.members.map(m => m.class_id).join(', ')})`)
    check(saved.members[0].cards.length >= 1 && saved.members[1].cards.length >= 1, `crew JSON persisted picked cards (${saved.members[0].cards.length}/${saved.members[1].cards.length})`)
    check(Array.isArray(saved.armory) && saved.armory.length >= 6, 'crew JSON carries the shared armory')

    // host advances to lobby for night 2
    await A.clickMatch('Next Night')
    const [la, lb] = await Promise.all([
      A.waitState(s => s.screen === 'lobby' && s.coop_members >= 2 && s.crew_night === 2, 8000, 'A lobby night 2'),
      B.waitState(s => s.screen === 'lobby' && s.coop_members >= 2 && s.crew_night === 2, 8000, 'B lobby night 2'),
    ])
    check(la.crew_phase_name === 'lobby' && lb.crew_phase_name === 'lobby', 'Next Night returned both clients to the lobby')
    check(la.crew_night === 2 && lb.crew_night === 2, 'lobby shows night 2')
    await A.shot('18-lobby-night2')

    // leave / rejoin (drop-in)
    await B.clickMatch('Leave Crew')
    const bl = await B.waitState(s => !s.coop_mode && s.screen === 'lobby', 6000, 'B left crew')
    check(!bl.coop_mode && bl.screen === 'lobby', 'B left the crew and returned to the join form')
    const al = await A.waitState(s => s.crew_connected === 1, 6000, 'A sees B leave')
    check(al.crew_connected === 1 && al.coop_members === 2, 'host lobby shows B offline (roster slot kept, 1 connected)')
    for (let i = 0; i < 4; i++) {
      for (let guard = 0; guard < 40; guard++) {
        const st = await B.state()
        if (st.join_code[i] === code[i]) break
        await B.clickMatch(`Code ${i + 1}:`, { wait: 60 })
      }
    }
    await B.clickMatch('Join Crew')
    const br = await B.waitState(s => s.coop_mode && s.crew_connected === 2, 6000, 'B rejoined')
    check(br.crew_member === 1 && br.crew_code === code && br.class_id === 2, `B reclaimed the same slot with saved class (member=${br.crew_member}, class=${br.class_id})`)
    await A.waitState(s => s.crew_connected === 2, 6000, 'A sees B rejoin')
    await B.shot('19-rejoined')

    // server restart: rooms + tokens are in-memory only; both clients rejoin from the crew file
    serverExit = null
    server.kill('SIGTERM')
    await new Promise(r => { if (serverExit !== null) return r(); server.once('exit', r) })
    server = spawnServer()
    await waitForServer(base, 15000)
    const [rca, rcb] = await Promise.all([
      A.waitState(s => s.coop_mode && s.screen === 'lobby' && s.crew_phase_name === 'lobby' && s.crew_connected === 2 && !s.coop_busy, 25000, 'A auto-reconnected'),
      B.waitState(s => s.coop_mode && s.screen === 'lobby' && s.crew_phase_name === 'lobby' && s.crew_connected === 2 && !s.coop_busy, 25000, 'B auto-reconnected'),
    ])
    check(rca.crew_member === 0 && rcb.crew_member === 1, `auto-reconnect kept the same seats (A=${rca.crew_member}, B=${rcb.crew_member})`)
    check(rca.crew_code === code && rcb.crew_code === code, `auto-reconnect kept the crew code (${rca.crew_code}/${rcb.crew_code})`)
    check(rca.campaign_night === 2 && rcb.campaign_night === 2, `crew state reloaded from disk after restart (night ${rca.campaign_night}/${rcb.campaign_night})`)
    check(rcb.class_id === 2, `member class survived the restart (B class=${rcb.class_id})`)
    await A.shot('20-reconnected')
  } else {
    // Defeat lifecycle: host retries, both return to lobby with the crew rolled back
    check(ea.screen === 'defeat' && eb.screen === 'defeat', `both clients reached the Defeat screen (A=${ea.screen}, B=${eb.screen})`)
    check(ea.campaign_night === 1 && eb.campaign_night === 1, `defeat kept campaign_night at 1 (A=${ea.campaign_night}, B=${eb.campaign_night})`)
    await A.clickMatch('Retry Night')
    const [la, lb] = await Promise.all([
      A.waitState(s => s.screen === 'lobby' && s.crew_phase_name === 'lobby', 8000, 'A lobby after retry'),
      B.waitState(s => s.screen === 'lobby' && s.crew_phase_name === 'lobby', 8000, 'B lobby after retry'),
    ])
    check(la.screen === 'lobby' && lb.screen === 'lobby', 'Retry Night returned both clients to the lobby')
    await A.shot('18-lobby-after-retry')
  }

  check(consoleErrors.length === 0, `no console errors (${JSON.stringify(consoleErrors).slice(0, 300)})`)
  check(pageErrors.length === 0, `no page errors (${JSON.stringify(pageErrors).slice(0, 300)})`)
  extra.consoleErrors = consoleErrors
  extra.pageErrors = pageErrors
  extra.failedRequests = failedRequests
  ok = true
} catch (err) {
  failure = String(err?.stack || err)
  console.error('COOP FAILED:', failure)
  try {
    for (const C of []) {}
  } catch {}
  ok = false
}

const report = {
  flow: 'coop', started: new Date().toISOString(), url: base, port, dataDir,
  shots, steps, checks, consoleErrors, pageErrors, failedRequests, httpErrors, actionLog,
  serverLog: serverLog.join('').slice(-2000), ...extra, ok, failure,
}
if (REPORT) await writeFile(REPORT, JSON.stringify(report, null, 2))
console.log(JSON.stringify({ flow: 'coop', ok, checks: checks.length, shots: shots.length, consoleErrors, pageErrors, failure: failure ? failure.slice(0, 400) : null }, null, 2))

try { await browser.close() } catch {}
server.kill('SIGTERM')
await sleep(200)
if (!KEEP_DATA) await rm(dataDir, { recursive: true, force: true }).catch(() => {})
else console.log('KEEP DATA', dataDir)
process.exit(ok ? 0 : 1)
