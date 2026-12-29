#!/usr/bin/env node
// LAST HEARTH — automated browser playtest (headless Chrome via puppeteer-core + system Chrome).
//
//   node _tools/playtest_web.mjs --smoke
//   node _tools/playtest_web.mjs --flow title|night1|boss|boss8|rail|quarantine|physics|endless|save|codex|fail [--shots DIR] [--report FILE]
//
// Serves web/ + game/assets on an ephemeral local port, drives the real UI with mouse/keyboard
// events, captures screenshots + console/page errors, and asserts on DOM + test-hook state
// (`window.__lh.gameState()`, which only *queries* client state; it never mutates results).
import assert from 'node:assert/strict'
import http from 'node:http'
import { readFile, writeFile, stat, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const webDir = path.join(root, 'web')
const assetsDir = path.join(root, 'game', 'assets')

const argv = process.argv.slice(2)
function arg(name, dflt = null) {
  const i = argv.indexOf(name)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : dflt
}
const FLOW = argv.includes('--smoke') ? 'smoke' : (arg('--flow') || 'smoke')
const SHOTS = arg('--shots', path.join(root, '05_playtest', 'output', 'screenshots', FLOW))
const REPORT = arg('--report', null)
const HEADFUL = argv.includes('--headed')

const require = createRequire(import.meta.url)
let puppeteer
try {
  puppeteer = require('puppeteer-core')
} catch {
  puppeteer = require('/tmp/opencode/node_modules/puppeteer-core')
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
  '.json': 'application/json', '.wav': 'audio/wav', '.png': 'image/png', '.css': 'text/css; charset=utf-8',
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    let rel = decodeURIComponent(url.pathname)
    if (rel === '/') rel = '/index.html'
    let file = path.normalize(path.join(webDir, rel))
    if (!file.startsWith(webDir)) { res.writeHead(403); res.end(); return }
    if (rel.startsWith('/assets/')) {
      try { await stat(file) } catch { file = path.join(assetsDir, rel.slice('/assets'.length)) }
    }
    const data = await readFile(file)
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
    })
    res.end(data)
  } catch (err) {
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end(`not found: ${req.url}`)
  }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const base = `http://127.0.0.1:${port}`
const url = `${base}/index.html`

await mkdir(SHOTS, { recursive: true })
const consoleErrors = []
const pageErrors = []
const failedRequests = []
const consoleLog = []
const steps = []
const report = { flow: FLOW, started: new Date().toISOString(), url, shots: [], steps, checks: [] }
const check = (ok, msg) => { report.checks.push({ ok: !!ok, msg }); assert.ok(ok, msg) }

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: HEADFUL ? false : true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1280,720', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
})

const sleep = ms => new Promise(r => setTimeout(r, ms))
let page

async function shot(name) {
  const file = path.join(SHOTS, `${name}.png`)
  await page.screenshot({ path: file })
  report.shots.push(file)
  console.log('SHOT', file)
}

async function boot() {
  page = await browser.newPage()
  page.on('console', msg => {
    const entry = { type: msg.type(), text: msg.text() }
    consoleLog.push(entry)
    if (entry.type === 'error') consoleErrors.push(entry.text)
  })
  page.on('pageerror', err => pageErrors.push(String(err?.stack || err)))
  page.on('requestfailed', req => failedRequests.push(`${req.url()} ${req.failure()?.errorText || ''}`))
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__lh && window.__lh.booted === true, { timeout: 20000 })
  // Wait for the first real frame + the boot store replies to be applied.
  await sleep(900)
}

async function controls() {
  return page.evaluate(() => Array.from(document.querySelectorAll('#access button, #access-overlay button'))
    .map(b => ({ label: (b.getAttribute('aria-label') || b.textContent || '').trim(), rect: (() => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })() }))
    .filter(c => c.rect[2] > 0 && c.rect[3] > 0))
}

async function clickMatch(text, opts = {}) {
  const { exact = false, nth = 0, must = true } = opts
  const list = (await controls()).filter(c => exact ? c.label === text : c.label.toLowerCase().includes(text.toLowerCase()))
  if (list.length === 0) {
    if (!must) return false
    const all = (await controls()).map(c => c.label).slice(0, 60)
    throw Error(`control not found: "${text}" (have: ${JSON.stringify(all)})`)
  }
  const c = list[Math.min(nth, list.length - 1)]
  const [x, y, w, h] = c.rect
  await page.mouse.click(x + w / 2, y + h / 2)
  await sleep(opts.wait ?? 180)
  return true
}

async function press(key) {
  await page.keyboard.press(key)
  await sleep(60)
}

async function state() {
  return page.evaluate(() => (window.__lh && window.__lh.gameState) ? window.__lh.gameState() : null)
}

async function waitState(pred, timeoutMs = 8000, label = 'state') {
  const t0 = Date.now()
  let last = null
  while (Date.now() - t0 < timeoutMs) {
    last = await state()
    if (last && pred(last)) return last
    await sleep(100)
  }
  throw Error(`timeout waiting for ${label}; last=${JSON.stringify(last)?.slice(0, 900)}`)
}

async function canvasStats() {
  return page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('#surface canvas'))
    const out = []
    for (const c of canvases.slice(0, 2)) {
      const ctx = c.getContext('2d')
      let nonBg = 0, bright = 0
      if (ctx && c.width > 0 && c.height > 0) {
        const img = ctx.getImageData(0, 0, c.width, c.height).data
        for (let i = 0; i < img.length; i += 4) {
          const r = img[i], g = img[i + 1], b = img[i + 2], a = img[i + 3]
          if (a > 10 && (Math.abs(r - 11) > 8 || Math.abs(g - 14) > 8 || Math.abs(b - 19) > 8)) nonBg++
          if (a > 10 && Math.max(r, g, b) - Math.min(r, g, b) > 60) bright++
        }
      }
      out.push({ w: c.width, h: c.height, nonBg, bright })
    }
    return out
  })
}

async function saveJson() {
  return page.evaluate(() => {
    const raw = localStorage.getItem('last-hearth/save/v1')
    try { return raw ? JSON.parse(raw) : null } catch { return { parse_error: true, raw: raw.slice(0, 200) } }
  })
}

function finish(extra = {}) {
  const rc = { ...report, ...extra, consoleErrors, pageErrors, failedRequests, consoleWarnings: consoleLog.filter(c => c.type === 'warning').map(c => c.text) }
  const ok = consoleErrors.length === 0 && pageErrors.length === 0
  rc.ok = ok
  if (REPORT) require('node:fs').writeFileSync(REPORT, JSON.stringify(rc, null, 2))
  console.log(JSON.stringify({ flow: FLOW, ok, checks: rc.checks.length, shots: rc.shots.length, consoleErrors, pageErrors }, null, 2))
  return ok
}

// ---------------------------------------------------------------- flows

async function flowSmoke() {
  await boot()
  const s = await canvasStats()
  console.log('CANVAS', JSON.stringify(s))
  const nonBg = s.reduce((n, c) => n + c.nonBg, 0)
  check(nonBg > 4000, `title screen painted (nonBg=${nonBg})`)
  await shot('01-title')
  // Opening the settings from the title proves ui buttons are wired.
  await clickMatch('How to Play')
  await sleep(250)
  await shot('02-howto')
  await clickMatch('Back')
  await sleep(200)
  await clickMatch('Settings')
  await sleep(250)
  await shot('03-settings')
  await clickMatch('Back')
  await sleep(200)
  const audioInfo = await page.evaluate(() => ({
    log: (window.__lh.audioLog || []).slice(-10),
    music: (window.__lh.audioLog || []).filter(a => a.cmd === 'music').map(a => a.id),
    errors: (window.__lh.audioLog || []).filter(a => a.error),
  }))
  check(audioInfo.music.includes('mus_title'), `title music requested over the bridge (${JSON.stringify(audioInfo.music)})`)
  check(audioInfo.errors.length === 0, `no audio errors (${JSON.stringify(audioInfo.errors)})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}

async function flowTitle() {
  await boot()
  await shot('01-title')
  await clickMatch('Story')
  await sleep(250)
  await shot('02-create')
  await clickMatch('Warden')
  await sleep(120)
  await clickMatch('Begin the Watch')
  await sleep(350)
  await shot('03-campaign')
  const saved = await saveJson()
  check(saved && saved.campaign_night === 1 && saved.members && saved.members.length === 1, `new save written with Warden (${JSON.stringify(saved && { night: saved.campaign_night, scrap: saved.scrap_bank })})`)
  await clickMatch('Enter Night')
  await sleep(300)
  await shot('04-briefing')
  await clickMatch('Start Night')
  await sleep(1200)
  await shot('05-game-day')
  const st = await state()
  check(st && st.screen === 'game' && st.has_sim === true, `entered the game (${JSON.stringify(st && { screen: st.screen, phase: st.phase })})`)
  check(st && st.phase === 'day' && st.hearth_hp === 1000, 'day phase started with a full Hearth')
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors`)
}


async function walkTo(kind, id, tol, timeoutMs = 12000) {
  const t0 = Date.now()
  let down = false
  try {
    while (Date.now() - t0 < timeoutMs) {
      const st = await state()
      if (!st || st.screen !== 'game') break
      const p = st.player
      const list = kind === 'crate' ? st.crates : st.pads
      const tgt = kind === 'crate' ? list.find(t => t.id === id) : list.find(t => t.i === id)
      if (!tgt) break
      const dist = Math.hypot(tgt.x - p.x, tgt.y - p.y)
      if (dist <= tol) break
      // steer toward the target using the on-screen direction from player to target,
      // keeping the click point inside the world viewport (away from HUD panels)
      let vx = tgt.sx - p.sx, vy = tgt.sy - p.sy
      const len = Math.hypot(vx, vy) || 1
      const stepLen = Math.max(50, Math.min(len, 200))
      let cx = p.sx + vx / len * stepLen
      let cy = p.sy + vy / len * stepLen
      cx = Math.max(45, Math.min(1235, cx))
      cy = Math.max(95, Math.min(520, cy))
      await page.mouse.move(cx, cy)
      if (!down) { await page.mouse.down(); down = true }
      await sleep(85)
    }
  } finally { if (down) await page.mouse.up() }
  await sleep(80)
}

async function fightNight({ timeoutMs = 200000, observe = null } = {}) {
  // fight bot: kite when the dead get close, snipe the nearest when safe, use Deadeye + medkits
  const t0 = Date.now()
  let lastLog = 0
  let lastAbility = 0
  let st = null
  while (Date.now() - t0 < timeoutMs) {
    st = await state()
    if (!st || st.screen !== 'game') break
    if (observe) observe(st)
    const p = st.player
    if (p.downed || !p.alive) { await sleep(150); continue }
    if (p.hp < p.max_hp * 0.5 && p.medkits > 0) {
      await page.mouse.up().catch(() => {})
      await press('h'); await sleep(1700)
      continue
    }
    if (Date.now() - lastAbility > 9000) {
      // fire toward the nearest zombie while the ability is up (Deadeye lasts 3 s)
      lastAbility = Date.now()
      await press('q')
    }
    // nearest zombie to the player
    let near = null, nearD = 1e9
    for (const z of st.zombies) {
      const d = Math.hypot(z.x - p.x, z.y - p.y)
      if (d < nearD) { nearD = d; near = z }
    }
    if (near && nearD < 6.5) {
      // kite: walk on screen away from the nearest zombie
      let ax = p.sx - near.sx, ay = p.sy - near.sy
      const l = Math.hypot(ax, ay) || 1
      let cx = Math.max(50, Math.min(1230, p.sx + ax / l * 230))
      let cy = Math.max(95, Math.min(525, p.sy + ay / l * 190))
      await page.mouse.move(cx, cy)
      await page.mouse.down(); await sleep(320); await page.mouse.up()
    } else if (near) {
      const x = Math.max(30, Math.min(1250, near.sx))
      const y = Math.max(82, Math.min(534, near.sy))
      await page.mouse.move(x, y)
      await page.mouse.down(); await sleep(130); await page.mouse.up()
    } else {
      await sleep(120)
    }
    if (Date.now() - lastLog > 8000) {
      lastLog = Date.now()
      st = await state()
      if (st && st.screen === 'game') {
        console.log('FIGHT', JSON.stringify({ t: Math.round((Date.now() - t0) / 1000), phase: st.phase, wave: st.wave + 1, z: st.zombies.length, hp: st.player.hp, hearth: st.hearth_hp, scrap: st.scrap, structs: st.structures, fps: st.fps }))
      }
    }
  }
}

async function flowNight1() {
  await boot()
  await clickMatch('Story'); await sleep(250)
  await clickMatch('Warden'); await sleep(150)
  await clickMatch('Begin the Watch'); await sleep(350)
  // cycle class Vanguard -> Ranger for the rifle
  await clickMatch('Class: Vanguard'); await sleep(250)
  let st = await state()
  check(st && st.class_id === 1, `class switched to Ranger (class_id=${st && st.class_id})`)
  await clickMatch('Enter Night'); await sleep(300)
  await clickMatch('Start Night'); await sleep(900)
  st = await waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 5000, 'day begin')
  check(st.hearth_hp === 1000 && st.player.hp > 0, 'night 1 day begins with full Hearth and Warden')
  await shot('05-day-start')

  // scavenge up to 3 crates
  for (let n = 0; n < 3; n++) {
    st = await state()
    if (st.day_left < 500) break
    const open = st.crates.filter(c => !c.opened)
    const p = st.player
    open.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))
    const c = open[0]
    if (!c) break
    const d0 = Math.hypot(c.x - p.x, c.y - p.y)
    console.log('CRATE', n, 'id', c.id, 'dist', d0.toFixed(1))
    if (d0 > 30) break
    await walkTo('crate', c.id, 1.5, 9000)
    st = await state()
    const dist = Math.hypot(c.x - st.player.x, c.y - st.player.y)
    console.log('  reached crate dist', dist.toFixed(2))
    if (dist <= 2.4) { await press('e'); await sleep(450) } else { await sleep(100); await press('e'); await sleep(300) }
  }
  st = await state()
  console.log('CRATES', JSON.stringify({ scrap: st.scrap, opened: st.crates.filter(c => c.opened).length }))
  check(st.crates.filter(c => c.opened).length >= 1, `at least one crate opened (${st.crates.filter(c => c.opened).length})`)

  // build: autogun (2) on pad 9, generator (5) on pad 10, autoguns on pads 3 and 4
  for (const [padIx, choice] of [[9, '2'], [10, '5'], [3, '2'], [4, '2']]) {
    st = await state()
    const pad = st.pads.find(q => q.i === padIx)
    if (!pad || pad.occupied) continue
    if (st.scrap < (choice === '5' ? 30 : 40)) continue
    await walkTo('pad', padIx, 1.9, 9000)
    await press('e'); await sleep(260)
    st = await state()
    if (!st.build_open) { console.log('build panel did not open at pad', padIx, 'player', st.player.x, st.player.y); continue }
    if (padIx === 9) await shot('06-build-panel')
    await press(choice)
    await sleep(320)
    st = await state()
    console.log('BUILD pad', padIx, 'choice', choice, 'structure', st.structures, 'scrap', st.scrap, 'power', st.power_used + '/' + st.power_cap)
  }
  await shot('07-day-built')

  // ready up -> night
  await press('r'); await sleep(400)
  st = await waitState(s => s.phase === 'night', 6000, 'night start')
  await shot('08-night-start')

  await fightNight()
  st = await waitState(s => s.screen === 'dawn' || s.screen === 'defeat', 15000, 'dawn or defeat')
  await shot(st.screen === 'dawn' ? '09-dawn' : '09-defeat')
  console.log('END', JSON.stringify({ screen: st.screen, phase: st.phase, kills: st.dawn_kills, hearth_hp: st.hearth_hp, level: st.level, pending: st.pending_picks, offers: st.offers, scrap_bank: st.scrap_bank }))
  check(st.screen === 'dawn', `night 1 reached Dawn (got ${st.screen}, hearth=${st.hearth_hp}, kills=${st.dawn_kills})`)
  const saved = await saveJson()
  check(saved && saved.campaign_night === 2, `campaign advanced to night 2 (${saved && saved.campaign_night})`)

  // pick upgrade cards with keys 1..3 until no picks remain
  let picks = 0
  while (picks < 6) {
    st = await state()
    if (!st || st.screen !== 'dawn') break
    if (!st.has_pending && st.offers.every(o => o === 255)) break
    await press('1'); await sleep(260)
    picks++
  }
  st = await state()
  check(st.screen === 'dawn' && !st.has_pending, `level-up picks resolved (picks=${picks}, pending=${st.pending_picks})`)
  await shot('10-dawn-picked')
  await clickMatch('Next Night'); await sleep(350)
  st = await state()
  check(st.screen === 'briefing' && st.night_pick === 2, `advanced to briefing for night 2 (screen=${st.screen}, night=${st.night_pick})`)
  await shot('11-briefing-night2')
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}


// Seed an advanced save: create a fresh save through the real UI, rewrite it in localStorage
// (next night, Ranger with a maxed card build and a scrap bank), reload, and land on Campaign.
async function seedAdvancedSave(night, scrap = 650, gunBase = -1, endless = false) {
  await clickMatch('Story'); await sleep(250)
  await clickMatch('Warden'); await sleep(120)
  await clickMatch('Begin the Watch'); await sleep(350)
  await page.evaluate(({ night, scrap, gunBase, endless }) => {
    const key = 'last-hearth/save/v1'
    const s = JSON.parse(localStorage.getItem(key))
    s.campaign_night = night
    s.best_night_reached = night
    s.scrap_bank = scrap
    if (endless) {
      s.endless_unlocked = true
      s.campaign_night = 13
      s.best_night_reached = 12
    }
    const m = s.members[0]
    m.name = 'Tess'
    m.class_id = 1
    m.level = 12
    m.xp = 0
    m.pending_picks = 0
    m.equipped_gun = 5      // W_RIFLE in the starter armory
    m.equipped_melee = 3    // W_CROWBAR
    if (gunBase >= 0) {
      s.armory.push({ base: gunBase, tier: 0, affix_a: 255, affix_b: 255 })
      m.equipped_gun = s.armory.length - 1
    }
    m.cards = [
      { card: 0, stacks: 3 }, { card: 1, stacks: 3 }, { card: 4, stacks: 3 }, { card: 5, stacks: 3 },
      { card: 6, stacks: 2 }, { card: 7, stacks: 2 }, { card: 8, stacks: 2 }, { card: 16, stacks: 2 },
      { card: 24, stacks: 2 }, { card: 13, stacks: 2 }, { card: 15, stacks: 2 }, { card: 18, stacks: 2 },
      { card: 19, stacks: 2 }, { card: 22, stacks: 1 }, { card: 21, stacks: 2 }, { card: 20, stacks: 2 },
      { card: 17, stacks: 1 },
    ]
    localStorage.setItem(key, JSON.stringify(s))
  }, { night, scrap, gunBase, endless })
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window.__lh && window.__lh.booted === true, { timeout: 20000 })
  await sleep(850)
  await clickMatch('Story'); await sleep(300)
  const st = await state()
  check(st && st.screen === 'campaign' && st.campaign_night === 13 && endless && st.endless === true || (st && st.screen === 'campaign' && st.campaign_night === night && st.class_id === 1 && st.level === 12),
    `seeded night ${night} save loaded (night=${st && st.campaign_night}, class=${st && st.class_id}, lvl=${st && st.level}, cards=${st && st.cards}, endless=${st && st.endless})`)
}

async function flowBoss() {
  await boot()
  await seedAdvancedSave(4)
  await clickMatch('Enter Night'); await sleep(320)
  let st = await state()
  check(st.screen === 'briefing' && st.night_pick === 4, `briefing set to night 4 boss night (screen=${st.screen}, pick=${st.night_pick})`)
  await shot('01-briefing-boss')
  await clickMatch('Start Night'); await sleep(1000)
  st = await waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 6000, 'boss night day begin')
  check(st.night === 4 && st.hearth_hp === 1000, `night 4 day began (night=${st.night}, hearth=${st.hearth_hp})`)
  await shot('02-day-night4')
  // build the base: 3 autoguns + generator
  for (const [padIx, choice] of [[9, '2'], [10, '5'], [3, '2'], [4, '2']]) {
    st = await state()
    const pad = st.pads.find(q => q.i === padIx)
    if (!pad || pad.occupied) continue
    if (st.scrap < (choice === '5' ? 30 : 40)) continue
    await walkTo('pad', padIx, 1.9, 9000)
    await press('e'); await sleep(260)
    st = await state()
    if (!st.build_open) { console.log('build panel did not open at pad', padIx); continue }
    await press(choice); await sleep(320)
    st = await state()
    console.log('BUILD pad', padIx, 'choice', choice, 'structure', st.structures, 'scrap', st.scrap, 'power', st.power_used + '/' + st.power_cap)
  }
  await shot('03-day-built-night4')
  await press('r'); await sleep(400)
  st = await waitState(s => s.phase === 'night', 7000, 'boss night start')
  await shot('04-night4-start')
  let sawBoss = false, bossKind = -1, maxZ = 0, shots = 0
  await fightNight({
    timeoutMs: 260000,
    observe: (s) => {
      if (s.zombies.length > maxZ) maxZ = s.zombies.length
      if (s.boss) {
        if (!sawBoss) { sawBoss = true; shots++; shot('05-boss-fight').catch(() => {}) }
        const b = s.zombies.find(z => z.boss)
        if (b) bossKind = b.kind
      }
    },
  })
  st = await waitState(s => s.screen === 'dawn' || s.screen === 'defeat', 15000, 'boss night end')
  await shot(st.screen === 'dawn' ? '06-boss-dawn' : '06-boss-defeat')
  console.log('END', JSON.stringify({ screen: st.screen, night: st.night, kills: st.dawn_kills, hearth: st.hearth_hp, boss: sawBoss, bossKind, maxZ, lvl: st.level }))
  check(st.dawn_night === 4, `dawn belongs to night 4 (${st.dawn_night})`)
  check(sawBoss, `night-4 boss spawned during the fight (maxZ=${maxZ}, hearth=${st.hearth_hp})`)
  check(st.screen === 'dawn', `night 4 boss night cleared to Dawn (got ${st.screen}, kills=${st.dawn_kills}, hearth=${st.hearth_hp})`)
  const saved = await saveJson()
  check(saved && saved.campaign_night === 5, `campaign advanced to night 5 / Old Rail (${saved && saved.campaign_night})`)
  // resolve picks
  let picks = 0
  while (picks < 8) {
    st = await state()
    if (!st || st.screen !== 'dawn') break
    if (!st.has_pending && st.offers.every(o => o === 255)) break
    await press('1'); await sleep(260); picks++
  }
  await shot('07-boss-dawn-picked')
  await clickMatch('Next Night'); await sleep(350)
  st = await state()
  check(st.screen === 'briefing' && st.night_pick === 5, `advanced to briefing for night 5 (screen=${st.screen}, pick=${st.night_pick})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}

async function flowRail() {
  await boot()
  await seedAdvancedSave(5, 420)
  await clickMatch('Enter Night'); await sleep(320)
  let st = await state()
  check(st.screen === 'briefing' && st.night_pick === 5, `briefing set to night 5 Old Rail (screen=${st.screen}, pick=${st.night_pick})`)
  await shot('01-briefing-rail')
  await clickMatch('Start Night'); await sleep(1000)
  st = await waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 6000, 'rail day begin')
  check(st.night === 5 && st.map === 1, `night 5 on the Old Rail map (night=${st.night}, map=${st.map})`)
  await shot('02-rail-day')
  await press('r'); await sleep(400)
  st = await waitState(s => s.phase === 'night', 7000, 'rail night start')
  // let the first wave arrive and fight for a short while, capturing the rail yard at night
  let maxZ = 0
  await fightNight({ timeoutMs: 26000, observe: (s) => { if (s.zombies.length > maxZ) maxZ = s.zombies.length } })
  st = await state()
  await shot('03-rail-night')
  check(st && st.screen === 'game' && st.phase === 'night' && maxZ > 0, `rail night wave fought (phase=${st && st.phase}, maxZ=${maxZ}, kills=${st && st.kills})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}

async function flowQuarantine() {
  await boot()
  await seedAdvancedSave(9, 500)
  await clickMatch('Enter Night'); await sleep(320)
  let st = await state()
  check(st.screen === 'briefing' && st.night_pick === 9, `briefing set to night 9 Quarantine Ring (screen=${st.screen}, pick=${st.night_pick})`)
  await shot('01-briefing-quarantine')
  await clickMatch('Start Night'); await sleep(1000)
  st = await waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 6000, 'quarantine day begin')
  check(st.night === 9 && st.map === 2, `night 9 on the Quarantine Ring map (night=${st.night}, map=${st.map})`)
  await shot('02-quarantine-day')
  // throw up the base defence: 3 autoguns + generator
  for (const [padIx, choice] of [[9, '2'], [10, '5'], [3, '2'], [4, '2']]) {
    st = await state()
    const pad = st.pads.find(q => q.i === padIx)
    if (!pad || pad.occupied || st.scrap < (choice === '5' ? 30 : 40)) continue
    await walkTo('pad', padIx, 1.9, 9000)
    await press('e'); await sleep(260)
    st = await state()
    if (!st.build_open) continue
    await press(choice); await sleep(320)
    st = await state()
    console.log('BUILD pad', padIx, 'choice', choice, 'structure', st.structures, 'scrap', st.scrap, 'power', st.power_used + '/' + st.power_cap)
  }
  await press('r'); await sleep(400)
  st = await waitState(s => s.phase === 'night', 7000, 'quarantine night start')
  await shot('03-quarantine-night-start')
  let maxZ = 0
  await fightNight({ timeoutMs: 26000, observe: (s) => { if (s.zombies.length > maxZ) maxZ = s.zombies.length } })
  st = await state()
  await shot('04-quarantine-fight')
  console.log('END', JSON.stringify({ screen: st && st.screen, phase: st && st.phase, kills: st && st.kills, wave: st && st.wave, maxZ, structs: st && st.structures }))
  check(maxZ >= 5, `quarantine night wave spawned and fought (maxZ=${maxZ})`)
  check(st && (st.screen === 'game' || st.screen === 'dawn') && (st.screen !== 'game' || st.phase === 'night'), `quarantine night still running after 26 s or reached Dawn (screen=${st && st.screen}, phase=${st && st.phase}, kills=${st && st.kills})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}

async function flowPhysics() {
  await boot()
  // night 3 with the grenade launcher equipped + 700 scrap for a Shock Coil + Generator + Autogun
  await seedAdvancedSave(3, 700, 5)
  await clickMatch('Enter Night'); await sleep(320)
  let st = await state()
  check(st.screen === 'briefing' && st.night_pick === 3, `briefing set to night 3 (screen=${st.screen}, pick=${st.night_pick})`)
  await clickMatch('Start Night'); await sleep(1000)
  st = await waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 6000, 'physics day begin')
  await shot('01-physics-day')
  // generator first (pad 10), Shock Coil (pad 9), Autogun (pad 3)
  for (const [padIx, choice] of [[10, '5'], [9, '4'], [3, '2']]) {
    st = await state()
    const pad = st.pads.find(q => q.i === padIx)
    if (!pad || pad.occupied) continue
    await walkTo('pad', padIx, 1.9, 9000)
    await press('e'); await sleep(260)
    st = await state()
    if (!st.build_open) { console.log('build panel did not open at pad', padIx); continue }
    await press(choice); await sleep(320)
    st = await state()
    console.log('BUILD pad', padIx, 'choice', choice, 'structure', st.structures, 'scrap', st.scrap, 'power', st.power_used + '/' + st.power_cap)
  }
  check(st.structures >= 2, `built base structures (structures=${st.structures}, power=${st.power_used}/${st.power_cap})`)
  await shot('02-physics-built')
  await press('r'); await sleep(400)
  st = await waitState(s => s.phase === 'night', 7000, 'physics night start')

  // fire the launcher at the horde; watch ragdoll bodies in the painted world ops
  let sawRag = 0, shotRag = 0, shotShock = 0, sawGib = 0, shotGib = 0, maxZ = 0, kills0 = (await state()).kills
  const t0 = Date.now()
  let lastAbility = 0
  while (Date.now() - t0 < 34000) {
    st = await state()
    if (!st || st.screen !== 'game') break
    const p = st.player
    if (p.downed || !p.alive) { await sleep(150); continue }
    if (st.zombies.length > maxZ) maxZ = st.zombies.length
    const tryd = await page.evaluate(() => ({
      rag: (window.__lh.world?.last?.ragdolls || []).length,
      gib: (window.__lh.world?.last?.gibs || []).length,
    }))
    const rag = tryd.rag, gib = tryd.gib
    if (rag > sawRag) sawRag = rag
    if (gib > sawGib) sawGib = gib
    if (gib > 0 && shotGib < 2) { shotGib++; await shot(`04-gore-gib-${shotGib}`) }
    if (rag > 0 && shotRag < 2) { shotRag++; await shot(`03-blast-ragdoll-${shotRag}`) }
    const el = Date.now() - t0
    if (el > 6000 && shotShock === 0 && st.structures >= 3) { shotShock = 1; await shot('05-shockwave-coil') }
    if (p.hp < p.max_hp * 0.5 && p.medkits > 0) { await page.mouse.up().catch(() => {}); await press('h'); await sleep(1500); continue }
    if (Date.now() - lastAbility > 9000) { lastAbility = Date.now(); await press('q') }
    let near = null, nearD = 1e9
    for (const z of st.zombies) { const d = Math.hypot(z.x - p.x, z.y - p.y); if (d < nearD) { nearD = d; near = z } }
    if (near) {
      const x = Math.max(30, Math.min(1250, near.sx))
      const y = Math.max(82, Math.min(534, near.sy))
      await page.mouse.move(x, y); await page.mouse.down(); await sleep(90); await page.mouse.up()
    } else await sleep(110)
  }
  st = await state()
  await shot('06-physics-end')
  console.log('END', JSON.stringify({ screen: st && st.screen, phase: st && st.phase, kills: st && st.kills, kills0, maxZ, sawRag, ragShots: shotRag, sawGib, gibShots: shotGib }))
  check(sawRag > 0, `blast throws produced tumbling ragdoll bodies (max ${sawRag} at once)`)
  check(sawGib > 0, `overkill blasts tore bodies into flying gib chunks (max ${sawGib} at once)`)
  check(st && st.kills > kills0, `launcher + coil killed zombies (${kills0} -> ${st && st.kills})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}


async function flowBoss8() {
  await boot()
  await seedAdvancedSave(8, 750, 5)
  await clickMatch('Enter Night'); await sleep(320)
  let st = await state()
  check(st.screen === 'briefing' && st.night_pick === 8 && st.map === undefined, `night 8 boss briefing shown (screen=${st.screen}, pick=${st.night_pick})`)
  await shot('n8-01-briefing')
  await clickMatch('Start Night'); await sleep(1000)
  st = await waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 6000, 'night 8 day begin')
  check(st.night === 8 && st.map === 1 && st.hearth_hp === 1000, `night 8 begins on Old Rail (night=${st.night}, map=${st.map}, hearth=${st.hearth_hp})`)
  await shot('n8-02-day')
  for (const [padIx, choice] of [[9, '2'], [10, '5'], [3, '2'], [4, '2']]) {
    st = await state()
    const pad = st.pads.find(q => q.i === padIx)
    if (!pad || pad.occupied || st.scrap < (choice === '5' ? 30 : 40)) continue
    await walkTo('pad', padIx, 1.9, 9000)
    await press('e'); await sleep(260)
    st = await state()
    if (!st.build_open) { console.log('build panel did not open at pad', padIx); continue }
    await press(choice); await sleep(320)
    st = await state()
    console.log('BUILD pad', padIx, 'choice', choice, 'structure', st.structures, 'scrap', st.scrap, 'power', st.power_used + '/' + st.power_cap)
  }
  await shot('n8-03-day-built')
  await press('r'); await sleep(400)
  st = await waitState(s => s.phase === 'night', 7000, 'night 8 start')
  await shot('n8-04-night-start')
  let sawBoss = false, maxZ = 0, bossKind = -1, bossShot = false
  await fightNight({
    timeoutMs: 280000,
    observe: (s) => {
      if (s.zombies.length > maxZ) maxZ = s.zombies.length
      if (s.boss) {
        sawBoss = true
        const b = s.zombies.find(z => z.boss)
        if (b) bossKind = b.kind
        if (!bossShot) { bossShot = true; shot('n8-05-boss-fight').catch(() => {}) }
      }
    },
  })
  st = await waitState(s => s.screen === 'dawn' || s.screen === 'defeat', 15000, 'night 8 end')
  await shot(st.screen === 'dawn' ? 'n8-06-dawn' : 'n8-06-defeat')
  console.log('END', JSON.stringify({ screen: st.screen, kills: st.dawn_kills, hearth: st.hearth_hp, sawBoss, bossKind, maxZ, lvl: st.level }))
  check(st.dawn_night === 8, `dawn belongs to night 8 (${st.dawn_night})`)
  check(sawBoss && bossKind >= 0, `night-8 boss spawned on Old Rail (maxZ=${maxZ}, hearth=${st.hearth_hp})`)
  check(st.screen === 'dawn', `night 8 boss night cleared to Dawn (got ${st.screen}, kills=${st.dawn_kills}, hearth=${st.hearth_hp})`)
  const saved = await saveJson()
  check(saved && saved.campaign_night === 9, `campaign advanced to night 9 Quarantine Ring (${saved && saved.campaign_night})`)
  let picks = 0
  while (picks < 10) {
    st = await state()
    if (!st || st.screen !== 'dawn') break
    if (!st.has_pending && st.offers.every(o => o === 255)) break
    await press('1'); await sleep(260); picks++
  }
  await shot('n8-07-dawn-picked')
  await clickMatch('Next Night'); await sleep(350)
  st = await state()
  check(st.screen === 'briefing' && st.night_pick === 9, `advanced to briefing for night 9 (screen=${st.screen}, pick=${st.night_pick})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}

async function flowEndless() {
  await boot()
  await seedAdvancedSave(12, 800, 5, true)
  let st = await state()
  check(st.screen === 'campaign' && st.campaign_night === 13 && st.endless === true, `campaign-cleared save loaded with Long Night unlocked (night=${st.campaign_night}, endless=${st.endless})`)
  await shot('01-campaign-cleared')
  await clickMatch('Long Night'); await sleep(320)
  st = await state()
  check(st.screen === 'briefing' && st.night_pick === 13, `Long Night briefing set to night 13 (screen=${st.screen}, pick=${st.night_pick})`)
  await shot('02-briefing-endless')
  await clickMatch('Start Night'); await sleep(1000)
  st = await waitState(s => s.screen === 'game' && s.has_sim && s.phase === 'day', 6000, 'endless day begin')
  check(st.night === 13 && st.map === 2, `Long Night 13 begins on the Quarantine Ring (night=${st.night}, map=${st.map})`)
  await shot('03-endless-day')
  for (const [padIx, choice] of [[9, '2'], [10, '5'], [3, '2'], [4, '2']]) {
    st = await state()
    const pad = st.pads.find(q => q.i === padIx)
    if (!pad || pad.occupied || st.scrap < (choice === '5' ? 30 : 40)) continue
    await walkTo('pad', padIx, 1.9, 9000)
    await press('e'); await sleep(260)
    st = await state()
    if (!st.build_open) continue
    await press(choice); await sleep(320)
  }
  await press('r'); await sleep(400)
  st = await waitState(s => s.phase === 'night', 7000, 'endless night start')
  let maxZ = 0
  await fightNight({ timeoutMs: 26000, observe: (s) => { if (s.zombies.length > maxZ) maxZ = s.zombies.length } })
  st = await state()
  await shot('04-endless-night')
  console.log('END', JSON.stringify({ screen: st && st.screen, phase: st && st.phase, kills: st && st.kills, maxZ }))
  check(maxZ >= 5, `Long Night wave spawned and fought (maxZ=${maxZ})`)
  check(st && (st.screen === 'game' || st.screen === 'dawn') && (st.screen !== 'game' || st.phase === 'night' || st.phase === 'day'), `Long Night still running after 26 s (screen=${st && st.screen}, phase=${st && st.phase}, kills=${st && st.kills})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}

async function flowSave() {
  await boot()
  await clickMatch('Story'); await sleep(250)
  await clickMatch('Begin the Watch'); await sleep(350)
  let st = await state()
  check(st.screen === 'campaign' && st.has_save, 'new save created and campaign shown')
  // reload the page: the save must come back from localStorage and skip the create screen
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window.__lh && window.__lh.booted === true, { timeout: 20000 })
  await sleep(900)
  st = await state()
  check(st && st.has_save === true && st.campaign_night === 1, `save reloaded from localStorage (has_save=${st && st.has_save})`)
  await clickMatch('Story'); await sleep(300)
  st = await state()
  check(st.screen === 'campaign', `Story on an existing save opens Campaign (screen=${st.screen})`)
  await shot('01-campaign-reloaded')
  // settings persist too: open settings, raise SFX, reload, check value came back
  await clickMatch('Title'); await sleep(200)
  await clickMatch('Settings'); await sleep(250)
  await clickMatch('+', { nth: 0 }); await sleep(200)
  const ls = await page.evaluate(() => localStorage.getItem('last-hearth/settings/v1'))
  check(ls && ls.includes('"sfx":90'), `settings written to localStorage (${ls})`)
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window.__lh && window.__lh.booted === true, { timeout: 20000 })
  await sleep(900)
  await clickMatch('Settings'); await sleep(250)
  await shot('02-settings-reloaded')
  const ls2 = await page.evaluate(() => localStorage.getItem('last-hearth/settings/v1'))
  check(ls2 && ls2.includes('"sfx":90'), `settings persisted across reload (${ls2})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors`)
}


async function flowCodex() {
  await boot()
  await clickMatch('How to Play'); await sleep(250)
  await shot('01-howto-controls')
  await clickMatch('Enemies', { exact: true }); await sleep(250); await shot('02-howto-enemies')
  await clickMatch('Structures', { exact: true }); await sleep(250); await shot('03-howto-structures')
  await clickMatch('Surviving', { exact: true }); await sleep(250); await shot('04-howto-surviving')
  await clickMatch('Controls', { exact: true }); await sleep(200)
  await clickMatch('Back'); await sleep(200)
  await clickMatch('Settings'); await sleep(250)
  await clickMatch('Toggle'); await sleep(120)          // fullscreen is a no-op headless
  await shot('05-settings')
  await clickMatch('Back'); await sleep(200)
  const st = await state()
  check(st && st.screen === 'title', `back on title (screen=${st && st.screen})`)
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}

async function flowFail() {
  await boot()
  await clickMatch('Story'); await sleep(220)
  await clickMatch('Begin the Watch'); await sleep(320)
  await clickMatch('Enter Night'); await sleep(260)
  await clickMatch('Start Night'); await sleep(900)
  let st = await waitState(s => s.screen === 'game' && s.phase === 'day', 5000, 'day begin')
  // skip the day and stand still: the night takes the Hearth / the Warden
  await press('r')
  st = await waitState(s => s.screen === 'defeat', 180000, 'defeat')
  await shot('01-defeat')
  check(st.defeat_reason === 0 || st.defeat_reason === 1, `defeat reported a cause (${st.defeat_reason})`)
  const saved0 = await saveJson()
  check(saved0 && saved0.campaign_night === 1, 'campaign did not advance on defeat')
  await clickMatch('Retry Night'); await sleep(350)
  st = await state()
  check(st.screen === 'briefing' && st.has_save && st.campaign_night === 1 && st.scrap_bank === 80, `retry returns to briefing with the pre-night save (screen=${st.screen}, scrap=${st.scrap_bank})`)
  await shot('02-retry-briefing')
  check(consoleErrors.length === 0 && pageErrors.length === 0, `no console/page errors (${JSON.stringify(consoleErrors.concat(pageErrors)).slice(0, 300)})`)
}
const flows = { smoke: flowSmoke, title: flowTitle, night1: flowNight1, boss: flowBoss, boss8: flowBoss8, rail: flowRail, quarantine: flowQuarantine, physics: flowPhysics, endless: flowEndless, save: flowSave, codex: flowCodex, fail: flowFail }

let ok = false
let failure = null
try {
  const fn = flows[FLOW]
  if (!fn) throw Error(`unknown flow: ${FLOW} (have ${Object.keys(flows).join(', ')})`)
  await fn()
  ok = finish({ failure: null })
} catch (err) {
  failure = String(err?.stack || err)
  console.error('FLOW FAILED:', failure)
  try {
    const dbg = await page.evaluate(() => ({
      outbox: (window.__lh?.outboxLog || []).slice(-8), store: (window.__lh?.storeLog || []).slice(-6),
      errors: window.__lh?.errors, state: window.__lh?.gameState?.(), ls: Object.keys(localStorage),
    }))
    console.error('DEBUG', JSON.stringify(dbg).slice(0, 2500))
  } catch {}
  try { await shot('zz-failure') } catch {}
  ok = finish({ failure }) && false
} finally {
  await browser.close()
  server.close()
}
process.exit(ok ? 0 : 1)
