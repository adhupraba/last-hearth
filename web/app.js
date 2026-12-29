// LAST HEARTH — browser host boot + exports-only bridge.
// Boots the patched stock ui.web host against last-hearth.wasm, then runs the
// polling bridge described in 03_engineering/output/netcode.md §5.
import { start } from './vendor/blood-ui/host.js'
import { buildWorld } from './world.js'

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8')
const params = new URLSearchParams(location.search)
const WASM_URL = params.get('wasm') || 'last-hearth.wasm'
const SCRATCH_BYTES = 64 * 1024

const state = {
  exports: null,
  handle: 0n,
  outScratchPtr: 0,
  outScratchCap: 0,
  inScratchPtr: 0,
  inScratchCap: 0,
  booted: false,
  draining: false,
  teardown: null,
  timer: 0,
  raf: 0,
  frames: 0,
  errors: [],
  outboxLog: [],
  inboxLog: [],
  httpLog: [],
  storeLog: [],
  audioLog: [],
  lastInbox: null,
  world: null,
  wPtr: 0,
  wCap: 0,
  worldFrames: 0,
  worldErrors: 0,
}

const logCap = (arr, item, cap = 200) => {
  arr.push(item)
  if (arr.length > cap) arr.splice(0, arr.length - cap)
}

// ---------------------------------------------------------------- base64
function b64Encode(bytes) {
  let out = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return btoa(out)
}

function b64Decode(str) {
  const bin = atob(str)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// ---------------------------------------------------------------- audio
class AudioBus {
  constructor(log) {
    this.log = log
    this.ctx = null
    this.master = null
    this.unlocked = false
    this.buffers = new Map()
    this.voices = new Map() // id -> Set<{ src, gain }>
    this.music = new Map() // id -> voice (looping music channels)
    this.pending = []
    this.gesture = this.gesture.bind(this)
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.gesture, { capture: true, passive: true })
      window.addEventListener('keydown', this.gesture, true)
    }
  }

  gesture() {
    if (this.unlocked) return
    this.unlocked = true
    this.ensureCtx()
    window.removeEventListener('pointerdown', this.gesture, { capture: true })
    window.removeEventListener('keydown', this.gesture, true)
    const queued = this.pending.splice(0)
    for (const cmd of queued) this.exec(cmd)
  }

  ensureCtx() {
    if (!this.unlocked) return null
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) return null
      this.ctx = new AC()
      this.master = this.ctx.createGain()
      this.master.gain.value = 1
      this.master.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }

  async load(id) {
    if (this.buffers.has(id)) return this.buffers.get(id)
    const promise = (async () => {
      const res = await fetch(`assets/audio/${encodeURIComponent(id)}.wav`)
      if (!res.ok) throw Error(`audio ${id}: HTTP ${res.status}`)
      const raw = await res.arrayBuffer()
      return await this.ctx.decodeAudioData(raw)
    })()
    this.buffers.set(id, promise)
    try {
      return await promise
    } catch (err) {
      this.buffers.delete(id)
      throw err
    }
  }

  handle(cmd) {
    logCap(this.log, { ...cmd, t: performance.now(), unlocked: this.unlocked })
    if (!this.unlocked) {
      this.pending.push(cmd)
      if (this.pending.length > 32) this.pending.shift()
      return
    }
    this.exec(cmd)
  }

  async exec(cmd) {
    const ctx = this.ensureCtx()
    if (!ctx) return
    const id = cmd.id ?? ''
    const gain = Number.isFinite(cmd.gain) ? Math.max(0, cmd.gain) : 1
    try {
      if (cmd.cmd === 'play' || cmd.cmd === 'music') {
        const loopFlag = cmd.loop !== undefined ? cmd.loop : cmd.looping
        const loop = cmd.cmd === 'music' ? (loopFlag !== false) : !!loopFlag
        const buffer = await this.load(id)
        const src = ctx.createBufferSource()
        src.buffer = buffer
        src.loop = loop
        const g = ctx.createGain()
        const now = ctx.currentTime
        g.gain.setValueAtTime(0.0001, now)
        g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), now + (cmd.cmd === 'music' ? 0.15 : 0.02))
        src.connect(g)
        g.connect(this.master)
        const voice = { id, src, gain: g }
        if (cmd.cmd === 'music') {
          const prev = this.music.get(id)
          if (prev) this.fadeOut(prev, 0.15)
          this.music.set(id, voice)
        } else {
          let set = this.voices.get(id)
          if (!set) this.voices.set(id, set = new Set())
          set.add(voice)
        }
        src.onended = () => {
          if (cmd.cmd === 'music') {
            if (this.music.get(id) === voice) this.music.delete(id)
          } else {
            const set = this.voices.get(id)
            if (set) {
              set.delete(voice)
              if (!set.size) this.voices.delete(id)
            }
          }
          try { g.disconnect() } catch {}
        }
        src.start(now)
      } else if (cmd.cmd === 'stop') {
        for (const v of this.voicesFor(id)) this.fadeOut(v, 0.05)
        if (cmd.cmd === 'stop' && !id) {
          for (const v of this.music.values()) this.fadeOut(v, 0.05)
          this.music.clear()
        }
      } else if (cmd.cmd === 'gain') {
        for (const v of this.voicesFor(id)) {
          v.gain.gain.setTargetAtTime(Math.max(0.0001, gain), ctx.currentTime, 0.03)
        }
      }
    } catch (err) {
      logCap(this.log, { cmd: cmd.cmd, id, error: String(err?.message ?? err) })
    }
  }

  voicesFor(id) {
    const out = []
    if (!id) {
      for (const set of this.voices.values()) for (const v of set) out.push(v)
      for (const v of this.music.values()) out.push(v)
      return out
    }
    const set = this.voices.get(id)
    if (set) for (const v of set) out.push(v)
    const m = this.music.get(id)
    if (m) out.push(m)
    return out
  }

  fadeOut(voice, seconds) {
    const ctx = this.ctx
    if (!ctx) return
    try {
      const now = ctx.currentTime
      voice.gain.gain.cancelScheduledValues(now)
      voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), now)
      voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds)
      voice.src.stop(now + seconds + 0.01)
    } catch {}
  }
}

const audio = new AudioBus(state.audioLog)

// ---------------------------------------------------------------- wasm scratch helpers
function refreshScratch() {
  const e = state.exports
  if (!e) return false
  if (!state.outScratchPtr || state.outScratchCap < SCRATCH_BYTES) {
    state.outScratchPtr = e.blood_alloc(SCRATCH_BYTES, 16) >>> 0
    state.outScratchCap = SCRATCH_BYTES
  }
  if (!state.inScratchPtr || state.inScratchCap < SCRATCH_BYTES) {
    state.inScratchPtr = e.blood_alloc(SCRATCH_BYTES, 16) >>> 0
    state.inScratchCap = SCRATCH_BYTES
  }
  return !!state.outScratchPtr && !!state.inScratchPtr
}

function ensureInScratch(size) {
  const e = state.exports
  if (state.inScratchCap >= size) return true
  let next = state.inScratchCap || SCRATCH_BYTES
  while (next < size) next *= 2
  const oldPtr = state.inScratchPtr
  const oldCap = state.inScratchCap
  const ptr = e.blood_alloc(next, 16) >>> 0
  if (!ptr) return false
  state.inScratchPtr = ptr
  state.inScratchCap = next
  if (oldPtr) { try { e.blood_free(oldPtr, oldCap) } catch {} }
  return true
}

// Push one framed inbound message: lh_inbox_push(handle, kind, ptr, len).
function pushInbox(kind, obj) {
  const e = state.exports
  if (!e || !state.booted) return false
  const bytes = typeof obj === 'string' || obj instanceof Uint8Array ? obj : encoder.encode(JSON.stringify(obj))
  const data = bytes instanceof Uint8Array ? bytes : encoder.encode(String(bytes))
  if (!ensureInScratch(data.length)) return false
  new Uint8Array(e.memory.buffer, state.inScratchPtr, data.length).set(data)
  const n = e.lh_inbox_push(state.handle, kind, state.inScratchPtr, data.length) >>> 0
  const entry = { kind, len: data.length, framed: n, t: performance.now() }
  try { entry.payload = JSON.parse(decoder.decode(data)) } catch { entry.payload = decoder.decode(data) }
  logCap(state.inboxLog, entry)
  state.lastInbox = entry
  return n > 0
}

// ---------------------------------------------------------------- bridge dispatch
async function handleHttp(msg) {
  const id = msg.id ?? ''
  const method = String(msg.method || 'GET').toUpperCase()
  let status = 0
  let bodyBytes = new Uint8Array(0)
  try {
    // Headers: a plain object (fetch HeadersInit) plus optional content_type shorthand.
    const headers = {}
    if (typeof msg.content_type === 'string' && msg.content_type) headers['content-type'] = msg.content_type
    if (msg.headers && typeof msg.headers === 'object') {
      for (const [k, v] of Object.entries(msg.headers)) headers[k] = String(v)
    }
    const init = { method, headers: Object.keys(headers).length ? headers : undefined }
    if (method !== 'GET' && method !== 'HEAD') {
      if (typeof msg.body_b64 === 'string' && msg.body_b64.length) init.body = b64Decode(msg.body_b64)
      else if (typeof msg.body_text === 'string') init.body = encoder.encode(msg.body_text)
    }
    const res = await fetch(msg.url, init)
    status = res.status
    bodyBytes = new Uint8Array(await res.arrayBuffer())
  } catch (err) {
    status = 0
    bodyBytes = encoder.encode(JSON.stringify({ error: String(err?.message ?? err) }))
  }
  logCap(state.httpLog, { id, url: msg.url, method, status, bytes: bodyBytes.length, t: performance.now() })
  // body_text only when the reply is valid UTF-8 (JSON replies); binary snapshots stay b64-only.
  let bodyText = ''
  try {
    const strict = new TextDecoder('utf-8', { fatal: true })
    bodyText = strict.decode(bodyBytes)
  } catch {}
  pushInbox(1, { id, status, body_b64: b64Encode(bodyBytes), body_text: bodyText })
}

function handleStorePut(msg) {
  const key = String(msg.key ?? '')
  const value = String(msg.value ?? '')
  let ok = true
  try { localStorage.setItem(key, value) } catch { ok = false }
  logCap(state.storeLog, { op: 'put', key, value, ok, t: performance.now() })
}

function handleStoreGet(msg) {
  const key = String(msg.key ?? '')
  let value = ''
  try { value = localStorage.getItem(key) ?? '' } catch {}
  logCap(state.storeLog, { op: 'get', key, value, t: performance.now() })
  pushInbox(2, { id: msg.id ?? '', key, value })
}

function dispatchFrame(kind, payloadView) {
  const text = decoder.decode(payloadView)
  let msg
  try {
    msg = JSON.parse(text)
  } catch {
    logCap(state.outboxLog, { kind, malformed: true, text: text.slice(0, 200) })
    return
  }
  logCap(state.outboxLog, { kind, msg, t: performance.now() })
  if (kind === 0) return // probe hello/log
  if (kind === 1) { handleHttp(msg); return }
  if (kind === 2) { handleStorePut(msg); return }
  if (kind === 3) { handleStoreGet(msg); return }
  if (kind === 4) { audio.handle(msg); return }
  logCap(state.errors, `unknown outbox kind ${kind}`)
}

function drainOutbox() {
  const e = state.exports
  if (!e || !state.booted || state.draining) return 0
  state.draining = true
  let taken = 0
  try {
    for (let guard = 0; guard < 128; guard++) {
      const n = e.lh_outbox_take(state.handle, state.outScratchPtr, state.outScratchCap) >>> 0
      if (!n) break
      if (n < 5) { logCap(state.errors, `short outbox frame ${n}`); break }
      const view = new Uint8Array(e.memory.buffer, state.outScratchPtr, n)
      const kind = view[0]
      const len = view[1] | (view[2] << 8) | (view[3] << 16) | (view[4] << 24)
      if (len + 5 > n) { logCap(state.errors, `bad outbox length ${len} > ${n - 5}`); break }
      const payload = view.subarray(5, 5 + len).slice()
      dispatchFrame(kind, payload)
      taken++
    }
  } finally {
    state.draining = false
  }
  return taken
}

// ---------------------------------------------------------------- painted world (world.js)
function worldOpsText() {
  const e = state.exports
  if (!e || !state.handle || typeof e.lh_world_ops !== 'function') return ''
  if (!state.wPtr || state.wCap < 65536) {
    if (state.wPtr) e.blood_free(state.wPtr, state.wCap)
    state.wCap = 131072
    state.wPtr = e.blood_alloc(state.wCap, 16) >>> 0
    if (!state.wPtr) { state.wCap = 0; return '' }
  }
  let n = e.lh_world_ops(state.handle, state.wPtr, state.wCap) >>> 0
  if (n > state.wCap) {
    e.blood_free(state.wPtr, state.wCap)
    state.wCap = Math.max(n + 4096, state.wCap * 2)
    state.wPtr = e.blood_alloc(state.wCap, 16) >>> 0
    if (!state.wPtr) { state.wCap = 0; return '' }
    n = e.lh_world_ops(state.handle, state.wPtr, state.wCap) >>> 0
  }
  if (!n || n > state.wCap) return ''
  return decoder.decode(new Uint8Array(e.memory.buffer, state.wPtr, n).slice())
}

function paintWorld() {
  if (!state.world) return
  try {
    const text = worldOpsText()
    if (text) {
      state.world.draw(JSON.parse(text))
      state.worldFrames++
    }
  } catch (err) {
    state.worldErrors++
    if (state.worldErrors <= 3) logCap(state.errors, `world: ${err}`)
  }
}

// Background-tab notice: browsers throttle hidden tabs to ~1 Hz, so co-op sync slows down.
function updateBgNotice() {
  const el = document.getElementById('bgnotice')
  if (!el) return
  let coop = false
  try {
    const st = window.__lh && window.__lh.gameState ? window.__lh.gameState() : null
    coop = !!(st && st.coop_mode && (st.screen === 'game' || st.screen === 'lobby' || st.screen === 'dawn'))
  } catch { coop = false }
  el.hidden = !(document.hidden && coop)
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', updateBgNotice)
  setInterval(updateBgNotice, 1500)
}

// ---------------------------------------------------------------- boot
async function boot() {
  const surface = document.getElementById('surface')
  if (!surface) throw Error('missing #surface')
  const worldCanvas = document.getElementById('world')
  if (worldCanvas) state.world = buildWorld(worldCanvas)
  state.teardown = await start({
    wasmUrl: WASM_URL,
    imports: {},
    onWindow(ui) {
      state.exports = ui.exports
      state.handle = ui.handle
      window.__lh.exports = ui.exports
      window.__lh.handle = ui.handle
    },
  })
  refreshScratch()
  state.booted = true
  window.__lh.booted = true

  // Drain once so boot-time outbox frames (store_get for save + settings) are answered
  // synchronously into the inbox, then kick the client's `.Boot` binding (`~`) so its
  // first tick processes the replies before the player clicks anything.
  drainOutbox()
  surface.focus?.({ preventScroll: true })
  surface.dispatchEvent(new KeyboardEvent('keydown', { key: '~', bubbles: true, cancelable: true }))

  state.timer = setInterval(() => { drainOutbox() }, 20)
  const raf = () => {
    state.raf = requestAnimationFrame(raf)
    state.frames++
    drainOutbox()
    paintWorld()
  }
  state.raf = requestAnimationFrame(raf)
}

window.__lh = {
  state,
  exports: null,
  handle: 0n,
  booted: false,
  ready: null,
  drain: drainOutbox,
  pushInbox,
  get outboxLog() { return state.outboxLog },
  get inboxLog() { return state.inboxLog },
  get lastInbox() { return state.lastInbox },
  get httpLog() { return state.httpLog },
  get storeLog() { return state.storeLog },
  get audioLog() { return state.audioLog },
  get errors() { return state.errors },
  get frames() { return state.frames },
  get world() { return state.world },
  get worldStats() { return state.world ? { ...state.world.stats, drawn: state.worldFrames, errors: state.worldErrors } : null },
  gameState() {
    const e = state.exports
    if (!e || !state.handle || typeof e.lh_test_state !== 'function') return null
    const cap = 65536
    const ptr = e.blood_alloc(cap, 16) >>> 0
    if (!ptr) return null
    try {
      const n = e.lh_test_state(state.handle, ptr, cap) >>> 0
      if (!n || n > cap) return null
      const bytes = new Uint8Array(e.memory.buffer, ptr, n)
      return JSON.parse(decoder.decode(bytes.slice()))
    } catch (err) {
      logCap(state.errors, `gameState: ${err}`)
      return null
    } finally {
      e.blood_free(ptr, cap)
    }
  },
  teardown() { state.teardown?.() },
}

window.addEventListener('error', e => logCap(state.errors, String(e.message || e.error || 'error')))
window.addEventListener('unhandledrejection', e => logCap(state.errors, String(e.reason?.message ?? e.reason)))

window.__lh.ready = boot().catch(err => {
  state.errors.push(String(err?.stack || err))
  const el = document.getElementById('error')
  if (el) { el.hidden = false; el.textContent = String(err?.message || err) }
  console.error(err)
})
