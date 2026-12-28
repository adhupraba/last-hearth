#!/usr/bin/env node
// Headless Chrome playtest for the S2 web-host probe (web/index.html + web/probe.wasm).
// Serves web/ on a local port, drives the page with puppeteer-core + system Chrome,
// checks the bridge handlers (HTTP / store / audio), ticks, triangle rendering and the
// Increment button, then writes web/probe-shot.png.
import assert from 'node:assert/strict'
import http from 'node:http'
import { readFile, writeFile, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const webDir = path.join(root, 'web')
const assetsDir = path.join(root, 'game', 'assets')

const require = createRequire(import.meta.url)
let puppeteer
try {
  puppeteer = require('puppeteer-core')
} catch {
  puppeteer = require('/tmp/opencode/node_modules/puppeteer-core')
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.css': 'text/css; charset=utf-8',
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/probe.json') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true,"probe":"last-hearth"}')
      return
    }
    let rel = decodeURIComponent(url.pathname)
    if (rel === '/') rel = '/index.html'
    let file = path.join(webDir, rel)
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

const consoleLog = []
const consoleErrors = []
const pageErrors = []
const failedRequests = []

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1280,720', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
})

let ok = false
try {
  const page = await browser.newPage()
  page.on('console', msg => {
    const entry = { type: msg.type(), text: msg.text() }
    consoleLog.push(entry)
    if (entry.type === 'error') consoleErrors.push(entry.text)
  })
  page.on('pageerror', err => pageErrors.push(String(err?.stack || err)))
  page.on('requestfailed', req => failedRequests.push(`${req.url()} ${req.failure()?.errorText || ''}`))

  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__lh && window.__lh.booted === true, { timeout: 10000 })

  // Let the 16 ms Tick loop and the 30-tick hello run for a while.
  await new Promise(r => setTimeout(r, 1300))

  const bootInfo = await page.evaluate(() => ({
    status: document.getElementById('status')?.textContent,
    renderer: document.getElementById('renderer')?.textContent,
    counter: document.getElementById('counter')?.textContent,
    stats: document.getElementById('stats')?.textContent,
    errors: window.__lh.errors,
    outbox: window.__lh.outboxLog.map(e => ({ kind: e.kind, msg: e.msg })),
    controls: Array.from(document.querySelectorAll('#access button, #access-overlay button')).map(b => ({
      name: b.getAttribute('aria-label'), rect: (() => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })(),
    })),
    hasAudioCtx: !!window.__lh,
  }))
  console.log('BOOT', JSON.stringify(bootInfo, null, 2))

  const hellos = bootInfo.outbox.filter(e => e.kind === 0 && e.msg && typeof e.msg.seq === 'number')
  assert.ok(hellos.length >= 2, `expected periodic hello frames, got ${hellos.length}`)
  assert.ok(hellos[hellos.length - 1].msg.ticks >= 60, `ticks should advance, got ${JSON.stringify(hellos[hellos.length - 1])}`)
  assert.ok(bootInfo.status.includes('Canvas 2D') || bootInfo.status.includes('WebGPU'), `status: ${bootInfo.status}`)
  const rendererUsed = bootInfo.status.includes('WebGPU') ? 'WebGPU' : 'Canvas 2D'
  assert.equal(rendererUsed, 'Canvas 2D', 'headless Chrome should use the Canvas 2D fallback')

  // Canvas readback: non-blank, with saturated pixels from the triangle mesh.
  const pixels = await page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('#surface canvas'))
    const out = []
    for (const c of canvases.slice(0, 2)) {
      const ctx = c.getContext('2d')
      let nonBg = 0, saturated = 0
      if (ctx && c.width > 0 && c.height > 0) {
        const img = ctx.getImageData(0, 0, c.width, c.height).data
        for (let i = 0; i < img.length; i += 4) {
          const r = img[i], g = img[i + 1], b = img[i + 2], a = img[i + 3]
          if (a > 10 && (Math.abs(r - 17) > 8 || Math.abs(g - 17) > 8 || Math.abs(b - 19) > 8)) nonBg++
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
          if (a > 10 && mx - mn > 70) saturated++
        }
      }
      out.push({ w: c.width, h: c.height, nonBg, saturated })
    }
    return out
  })
  console.log('PIXELS', JSON.stringify(pixels))
  const totalNonBg = pixels.reduce((n, p) => n + p.nonBg, 0)
  const totalSat = pixels.reduce((n, p) => n + p.saturated, 0)
  assert.ok(totalNonBg > 5000, `canvas looks blank (nonBg=${totalNonBg})`)
  assert.ok(totalSat > 3000, `triangles not visible (saturated=${totalSat})`)

  const clickControl = async (name) => {
    const rect = await page.evaluate((label) => {
      const els = Array.from(document.querySelectorAll('#access button, #access-overlay button'))
      const b = els.find(el => (el.getAttribute('aria-label') || el.textContent || '').trim() === label)
      if (!b) return null
      const r = b.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    }, name)
    assert.ok(rect, `control not found: ${name}`)
    await page.mouse.click(rect[0], rect[1])
    await new Promise(r => setTimeout(r, 80))
  }

  // 1. Increment counter button twice.
  await clickControl('Increment counter')
  await clickControl('Increment counter')
  // 2. Toggle the ui.kit switch.
  await clickControl('Boost')
  // 3. HTTP bridge kind 1 (GET /probe.json).
  await clickControl('HTTP ping')
  // 4. Store put (kind 2) + store get (kind 3).
  await clickControl('Store round-trip')
  // 5. Audio play (kind 4) after the mouse gesture unlocked WebAudio.
  await clickControl('Beep')

  // Wait for the tick loop to drain the inbox and emit a hello with count >= 2.
  await page.waitForFunction(() => {
    const log = window.__lh.outboxLog
    return log.some(e => e.kind === 0 && e.msg && typeof e.msg.count === 'number' && e.msg.count >= 2)
  }, { timeout: 5000 })
  await new Promise(r => setTimeout(r, 500))

  const after = await page.evaluate(() => ({
    errors: window.__lh.errors,
    outbox: window.__lh.outboxLog.map(e => ({ kind: e.kind, msg: e.msg })),
    inbox: window.__lh.inboxLog.map(e => ({ kind: e.kind, payload: e.payload, framed: e.framed })),
    http: window.__lh.httpLog,
    store: window.__lh.storeLog,
    audio: window.__lh.audioLog,
    lastInbox: window.__lh.lastInbox,
    lsProbe: localStorage.getItem('last-hearth/probe/value'),
    lsToggle: localStorage.getItem('last-hearth/probe/toggle'),
    text: document.getElementById('stats')?.textContent,
    status: document.getElementById('status')?.textContent,
  }))
  console.log('AFTER', JSON.stringify(after, null, 2))

  // Counter reached 2 (seen in the periodic hello emitted from Blood).
  assert.ok(after.outbox.some(e => e.kind === 0 && e.msg && e.msg.count >= 2), 'counter did not advance after button clicks')
  // Store put + get.
  assert.ok(after.store.some(s => s.op === 'put' && s.key === 'last-hearth/probe/toggle' && s.value === 'true'), 'toggle store put missing')
  assert.ok(after.store.some(s => s.op === 'put' && s.key === 'last-hearth/probe/value' && s.value === 'counter-2'), 'value store put missing')
  assert.ok(after.store.some(s => s.op === 'get' && s.key === 'last-hearth/probe/value'), 'store get missing')
  assert.equal(after.lsProbe, 'counter-2')
  assert.equal(after.lsToggle, 'true')
  // HTTP request + response pushed to inbox.
  const ping = after.http.find(h => h.url === '/probe.json')
  assert.ok(ping && ping.status === 200, `HTTP ping failed: ${JSON.stringify(ping)}`)
  const httpReply = after.inbox.find(e => e.kind === 1 && e.payload && String(e.payload.id).startsWith('ping-'))
  assert.ok(httpReply, 'HTTP response not pushed to inbox')
  assert.equal(Buffer.from(httpReply.payload.body_b64, 'base64').toString('utf8'), '{"ok":true,"probe":"last-hearth"}')
  // Store get reply pushed to inbox.
  const storeReply = after.inbox.find(e => e.kind === 2 && e.payload && e.payload.id === 'probe-store-1')
  assert.ok(storeReply && storeReply.payload.value === 'counter-2', `store get reply: ${JSON.stringify(storeReply)}`)
  // Audio command observed (and played once unlocked).
  assert.ok(after.audio.some(a => a.cmd === 'play' && a.id === 'probe'), 'audio cmd not handled')
  await new Promise(r => setTimeout(r, 250))
  const audio2 = await page.evaluate(() => window.__lh.audioLog)
  const audioEntry = audio2.find(a => a.cmd === 'play' && a.id === 'probe')
  assert.ok(audioEntry && !audioEntry.error, `audio failed: ${JSON.stringify(audioEntry)}`)

  // Confirm the mesh is actually on screen after interactions too.
  const shotPath = path.join(webDir, 'probe-shot.png')
  await page.screenshot({ path: shotPath })
  const shotStat = await stat(shotPath)
  console.log('SCREENSHOT', shotPath, shotStat.size, 'bytes')
  assert.ok(shotStat.size > 20000, 'screenshot suspiciously small')

  assert.deepEqual(pageErrors, [], `page errors: ${JSON.stringify(pageErrors)}`)
  assert.deepEqual(consoleErrors, [], `console errors: ${JSON.stringify(consoleErrors)}`)
  assert.deepEqual(after.errors, [], `bridge errors: ${JSON.stringify(after.errors)}`)

  console.log('CONSOLE', JSON.stringify(consoleLog, null, 2))
  console.log('FAILED_REQUESTS', JSON.stringify(failedRequests))
  console.log(JSON.stringify({
    ok: true,
    renderer: rendererUsed,
    ticks: Math.max(...after.outbox.filter(e => e.kind === 0 && e.msg).map(e => e.msg.ticks || 0)),
    helloCount: after.outbox.filter(e => e.kind === 0 && e.msg && e.msg.seq).length,
    outboxFrames: after.outbox.length,
    inboxFrames: after.inbox.length,
    httpStatus: ping.status,
    audioPlayed: !audioEntry.error,
    screenshot: path.relative(root, shotPath),
    screenshotBytes: shotStat.size,
    canvasPixels: pixels,
    consoleWarnings: consoleLog.filter(c => c.type === 'warning' || c.type === 'warn').length,
  }, null, 2))
  ok = true
} finally {
  await browser.close().catch(() => {})
  server.close()
}
if (!ok) process.exit(1)
