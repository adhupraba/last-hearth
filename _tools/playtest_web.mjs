#!/usr/bin/env node
// LAST HEARTH — automated browser playtest (headless Chrome via puppeteer-core + system Chrome).
//
//   node _tools/playtest_web.mjs --smoke
//   node _tools/playtest_web.mjs --flow title|night1|card|save|codex|fail|coop2 [--shots DIR] [--report FILE]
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

const flows = { smoke: flowSmoke, title: flowTitle }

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
  try { await shot('zz-failure') } catch {}
  ok = finish({ failure }) && false
} finally {
  await browser.close()
  server.close()
}
process.exit(ok ? 0 : 1)
