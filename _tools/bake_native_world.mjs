#!/usr/bin/env node
// Bakes the browser's pre-rendered 3D sprite atlas + ground textures into
// game/assets/native/native_world.bin for the native Linux C world renderer.
//
//   node _tools/bake_native_world.mjs
//
// Runs web/models.js + web/world.js (WorldView) in headless Chrome, extracts every baked
// canvas as PNG (units: frames x dirs; statics: 1; textures: 9 tiles + shadow blob) and
// writes a small binary pack: magic "LHNW", version, image table (name + PNG), sprite table
// (unit/frames/dirs/w/h/ax/ay/base image + baked pads). Silhouette variants (white/red)
// are derived from alpha at runtime, so they are not stored.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
let puppeteer
try { puppeteer = require('puppeteer-core') } catch { puppeteer = require('/tmp/opencode/node_modules/puppeteer-core') }
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.wasm': 'application/wasm', '.json': 'application/json' }
const BAKE_HTML = `<!doctype html><meta charset="utf-8"><canvas id="c" width="1280" height="720"></canvas>
<script type="module">
import { buildAtlas3D, BAKE_PPM } from '/web/models.js'
import { WorldView } from '/web/world.js'
window.__bake = async () => {
  const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720
  const wv = new WorldView(cv)
  const out = []
  const toPng = (c) => c.toDataURL('image/png').slice('data:image/png;base64,'.length)
  const add = (name, c) => out.push({ name, w: c.width, h: c.height, png: toPng(c) })
  for (const [name, c] of Object.entries(wv.tex)) add('tex/' + name, c)
  add('shadow', wv.shadow)
  const sprites = []
  for (const [key, spr] of Object.entries(wv.atlas)) {
    if (spr.unit) {
      const base = out.length
      for (let f = 0; f < spr.frames.length; f++) {
        for (let d = 0; d < spr.dirs; d++) add('spr/' + key + '/' + f + '/' + d, spr.frames[f].imgs[d])
      }
      sprites.push({ name: key, unit: 1, frames: spr.frames.length, dirs: spr.dirs, w: spr.w, h: spr.h, ax: spr.ax, ay: spr.ay, base, pads: [] })
    } else {
      const base = out.length
      add('spr/' + key, spr.img)
      const pads = Object.entries(spr.pads || {}).map(([n, p]) => ({ name: n, x: p[0], y: p[1] }))
      sprites.push({ name: key, unit: 0, frames: 1, dirs: 1, w: spr.w, h: spr.h, ax: spr.ax, ay: spr.ay, base, pads })
    }
  }
  return { images: out, sprites, ppm: BAKE_PPM }
}
</script>`

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/bake.html') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(BAKE_HTML); return }
  const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '')
  const file = path.join(ROOT, rel)
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
page.on('console', m => { if (m.type() === 'error') console.error('[page]', m.text()) })
page.on('pageerror', e => console.error('[pageerror]', e.message))
await page.goto(`http://127.0.0.1:${port}/bake.html`, { waitUntil: 'load' })
const t0 = Date.now()
const data = await page.evaluate(() => window.__bake())
await browser.close()
server.close()

// ---- pack
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b }
const f32 = n => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b }
const str = s => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([u16(b.length), b]) }

const chunks = [Buffer.from('LHNW', 'ascii'), u32(1), u32(data.images.length), u32(data.sprites.length)]
let totalPng = 0
for (const im of data.images) {
  const png = Buffer.from(im.png, 'base64')
  totalPng += png.length
  chunks.push(str(im.name), u32(png.length), png)
}
for (const sp of data.sprites) {
  chunks.push(str(sp.name), Buffer.from([sp.unit ? 1 : 0, sp.frames, sp.dirs, sp.pads.length]), u32(sp.w), u32(sp.h), f32(sp.ax), f32(sp.ay), u32(sp.base))
  for (const pd of sp.pads) chunks.push(str(pd.name), f32(pd.x), f32(pd.y))
}
const pack = Buffer.concat(chunks)
const outDir = path.join(ROOT, 'game/assets/native')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'native_world.bin'), pack)
console.log(`baked ${data.images.length} images (${(totalPng / 1048576).toFixed(2)} MiB png), ${data.sprites.length} sprites in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${path.relative(ROOT, path.join(outDir, 'native_world.bin'))} (${(pack.length / 1048576).toFixed(2)} MiB)`)
