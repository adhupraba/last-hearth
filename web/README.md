# LAST HEARTH — browser host (spike S2)

Proves the browser path for a real-time-ish Blood `ui` game: a wasm entry wrapper over
`ui.web.Surface<Msg>` (`game/webprobe/`), the vendored patched `ui.web` JS host
(`web/vendor/blood-ui/`), and the exports-only JS↔wasm bridge (`web/app.js`).

**The probe is not the game client.** `game/client` replaces `game/webprobe` later by copying
the export wrappers (`webprobe/web_entry.blood`) and framing helpers (`webprobe/bridge.blood`)
into `lh.client.web_export` / `lh.client.host_web`, and pointing `app.js` at `last-hearth.wasm`.

## Build, serve, test

```sh
# from the worktree root (deps: ui.web is pinned in game/package.lock; workspace member webprobe)
cd game && blood pkg lock

# build the probe wasm (838,553 B ≈ 819 KiB; 300,777 B ≈ 294 KiB gzip)
blood build lh.webprobe.web_entry --target wasm32-unknown-unknown --emit cdylib -o ../web/probe.wasm

# static dev server (any static server works; wasm is loaded with fetch+arrayBuffer)
cd ../web && python3 -m http.server 8080     # open http://127.0.0.1:8080/

# headless Chrome playtest (needs puppeteer-core in /tmp/opencode/node_modules and /usr/bin/google-chrome)
cd .. && node _tools/playtest_probe.mjs
#   -> asserts ticks, button counter, bridge kinds 1–4, Canvas 2D triangles; writes web/probe-shot.png

# Blood checks (workspace-wide; includes webprobe/bridge_tests.blood)
cd game && blood check && blood test
```

`probe.wasm` and `probe-shot.png` are build/playtest outputs (`*.wasm` is git-ignored;
`web/probe-shot.png` is committed as evidence). `game/workspace.blood` includes `webprobe`.

### Headless result (recorded)

* `Canvas 2D` fallback used; console warnings only (`Failed to create WebGPU Context Provider`,
  `Using Canvas 2D: No WebGPU adapter`), **zero console errors / page errors**.
* Ticks advance ~60/s (`Ticks: 120` in ~2.2 s), hello frames every 30 ticks.
* Clicks: `Increment counter` ×2 → counter 2; switch `Boost` → localStorage
  `last-hearth/probe/toggle = "true"`; `HTTP ping` → `GET /probe.json` 200 + inbox reply;
  `Store round-trip` → put + get reply (`counter-2`); `Beep` → WebAudio play (probe.wav decoded).
* Screenshot `web/probe-shot.png` (1280×720, 67 KB): 59 k non-background pixels on the shapes
  canvas, 42 k saturated pixels from the four `v.tris` gradient triangles.

## Vendored host (`web/vendor/blood-ui/`)

Files `abi.js, window.js, render.js, host.js, editor.js, trap.js` copied from the fetched
`ui.web` package at `v0.0.25` (commit `427981f4…`, cache `5184ec56…`). Patches (exact diffs and
reasons in `web/vendor/blood-ui/PATCHES.md`):

* `window.js`: `openWindow(..., imports = {})` passes imports to `WebAssembly.instantiate`
  (guard only when imports is empty); returns `get exports()` and `get handle()`.
* `host.js`: `start(opts)` accepts `{ wasmUrl, bytes, imports, onWindow }`; calls
  `opts.onWindow(ui)` after `openWindow`; auto-start is skipped when `#surface` has
  `data-auto="manual"`.
* `render.js`: **added a Canvas 2D triangle pass** because stock `ui.web` 0.0.25 never draws
  `frame.tris` (see Findings). Respects overlay, band order, and clip slots; approximates
  per-vertex Gouraud with a linear gradient.

## `index.html` + `app.js`

Minimum DOM the stock host requires: `#surface` (non-zero sized container) containing
`<canvas id="back">`, `<canvas id="labels">`, `<div id="access">`. The host injects
`#overlay`, `#overlay-labels`, `#access-overlay` and its own CSS. Optional `#status`,
`#counter`, `#stats`, `#renderer`, `#error` are filled if present.

`web/index.html` is a full-window dark page with `#surface data-auto="manual"`. `app.js`:

1. `await start({ wasmUrl: 'probe.wasm' (or ?wasm=…), imports: {}, onWindow(ui) { … } })`
   captures `ui.exports` and `ui.handle`.
2. Allocates two 64 KiB scratch buffers with `exports.blood_alloc(65536, 16)` (reallocated if
   needed; views are rebuilt from `exports.memory.buffer` after every call because
   `memory.grow` detaches old views).
3. Kicks the app once: focuses `#surface` and dispatches a real `keydown` `~` (Char 126),
   which is the probe's `.Boot` binding. **Why:** Blood has no mutable globals and
   `ui.web.Surface` has no boot-dispatch method, so the first `.Boot` message must come from an
   input event; `.Boot` then arms `cmds.after(std.time.millis(16), .Tick)`.
4. Drains the outbox (`lh_outbox_take`) on every `requestAnimationFrame` and a 20 ms interval,
   dispatching by kind; pushes replies with `lh_inbox_push`.
5. Exposes `window.__lh = { exports, handle, booted, ready, drain, pushInbox, outboxLog,
   inboxLog, lastInbox, httpLog, storeLog, audioLog, errors, frames, teardown }`.

## Exported ABI (what JS calls and the exact Blood signatures)

Runtime-provided (not written in Blood, all `wasm32` i32/u64 JS numbers except u64 → BigInt):

| Wasm export | JS / Blood |
|---|---|
| `blood_alloc` | `(bytesLen: u32, align: u32) -> u32` (returns 0 on failure) |
| `blood_free` | `(ptr: u32, len: u32) -> ()` |
| `memory` | exported linear memory |
| `__wasm_call_ctors` | called once by `window.js` if present |
| `__blood_last_trap_ptr` | used by `trap.js` to decode traps |

Window ABI (exactly as `window.js` calls it; 64-bit values as BigInt):

| Wasm export | Blood signature in `game/webprobe/web_entry.blood` | `window.js` JS call |
|---|---|---|
| `open_surface` | `pub fn open_surface(width: f32, height: f32, reduced: bool) -> u64` | `open_surface(w, h, reduced ? 1 : 0)` |
| `close_surface` | `pub fn close_surface(handle: u64) -> bool` | `close_surface(handle)` |
| `step_surface` | `pub fn step_surface(handle: u64, now_ns: u64, kind: u32, mods: u32, a: i32, b: i32, mut header: [u32]) -> u32` | `step_surface(handle, nowNs, kind, mods, a, b, headerPtr, 32)` |
| `edit_surface` | `pub fn edit_surface(handle: u64, id: u64, time_ns: u64, basis: u64, command: u32, anchor: u32, caret: u32, data: [u8]) -> bool` | `edit_surface(handle, id, nowNs, basisRev, command, anchor, caret, dataPtr, dataLen)` |
| `read_surface_quads` | `pub fn read_surface_quads(handle: u64, mut out: [ui.engine.QuadInst]) -> u32` | `(handle, ptr, cap)` |
| `read_surface_tris` | `pub fn read_surface_tris(handle: u64, mut out: [ui.engine.TriInst]) -> u32` | 〃 |
| `read_surface_icons` | `pub fn read_surface_icons(handle: u64, mut out: [ui.engine.IconRun]) -> u32` | 〃 |
| `read_surface_runs` | `pub fn read_surface_runs(handle: u64, mut out: [ui.engine.TextRun]) -> u32` | 〃 |
| `read_surface_glyphs` | `pub fn read_surface_glyphs(handle: u64, mut out: [ui.engine.GlyphInst]) -> u32` | 〃 |
| `read_surface_strokes` | `pub fn read_surface_strokes(handle: u64, mut out: [ui.engine.StrokeInst]) -> u32` | 〃 |
| `read_surface_images` | `pub fn read_surface_images(handle: u64, mut out: [ui.engine.ImageInst]) -> u32` | 〃 |
| `read_surface_clips` | `pub fn read_surface_clips(handle: u64, mut out: [ui.engine.ClipRect]) -> u32` | 〃 |
| `read_surface_text` | `pub fn read_surface_text(handle: u64, mut out: [u8]) -> u32` | 〃 (cap in bytes) |
| `read_surface_controls` | `pub fn read_surface_controls(handle: u64, mut out: [ui.engine.A11yNode]) -> u32` | 〃 |
| `read_surface_names` | `pub fn read_surface_names(handle: u64, mut out: [u8]) -> u32` | 〃 (cap in bytes) |
| `read_surface_surfaces` | `pub fn read_surface_surfaces(handle: u64, mut out: [ui.web.SurfaceWire]) -> u32` | 〃 |

Notes: a Blood `mut out: [T]` param becomes `(ptr, len_in_elements)` in wasm; matching T's
`@repr(C)` layout to `abi.js` `STRIDE` is verified by `ui.web`'s own ABI tests (`TriInst` 64 B,
`QuadInst` 80 B, …). On too-short `out`, `Surface.copy_*` returns the exact required count and
copies nothing; `window.js` doubles/allocates the plane and retries.

Bridge ABI (deviation from netcode.md §5 — **handle added**, see below):

| Wasm export | Blood signature | JS call |
|---|---|---|
| `lh_outbox_take` | `pub fn lh_outbox_take(handle: u64, mut out: [u8]) -> u32` | `lh_outbox_take(handle, ptr, cap)` |
| `lh_inbox_push` | `pub fn lh_inbox_push(handle: u64, kind: u32, data: [u8]) -> u32` | `lh_inbox_push(handle, kind, ptr, len)` |

**Why the handle:** Blood has no mutable globals (top-level values are read-only `const`), so
per-instance state lives in a `std.hot` box behind the opaque `u64` handle returned by
`open_surface`. `lh_outbox_take(ptr, cap)` / `lh_inbox_push(kind, ptr, len)` without a handle
cannot reach that box (the runtime's `std.hot` table internals are not exposed in 0.0.25). JS
gets the handle from the patched window (`ui.handle`). Keep `handle` first for the real client.

### Copy-ready framing helpers (`game/webprobe/bridge.blood`)

`BridgeQueue { bytes: Vec<u8>, pos: u64 }` holds concatenated frames:

* `push_frame(mut q, kind: u8, payload: [u8]) -> bool`
* `next_frame_len(q) -> u64` (0 = empty or incomplete), `peek_kind(q) -> u8`
* `take_frame(mut q, mut dst: [u8]) -> u32` — copies one whole frame (header+payload) into `dst`,
  advances cursor, clears the Vec when drained; returns 0 if empty, incomplete, or `dst` too small.
* `skip_frame(mut q) -> bool`

Unit-tested in `game/webprobe/bridge_tests.blood` (no browser).

## Bridge protocol

Frame on the wire: `[kind: u8][len: u32 little-endian][payload: len bytes UTF-8 JSON]`.
Total = `5 + len`. JS scratch is 64 KiB, so max outbound frame ≈ 65,531 bytes (plenty for
HTTP/store/audio control; not for snapshot payloads, which are binary responses from fetch).

Outbound (wasm `Vec` queue → `app.js`), kind byte:

| Kind | Payload JSON | JS behavior |
|---|---|---|
| `0` | probe hello/log `{hello, seq?, ticks?, count?}` | logged in `outboxLog` only |
| `1` | `{id, url, method, body_b64?, headers?}` | `fetch(url, {method, headers, body})`; response `{id, status, body_b64}` pushed to inbox kind `1`; network failure → status `0`, body = UTF-8 error JSON; logged in `httpLog` |
| `2` | `{key, value}` | `localStorage.setItem(key, value)`; logged in `storeLog` |
| `3` | `{id, key}` | `localStorage.getItem(key) ?? ''` → inbox kind `2` `{id, key, value}`; logged in `storeLog` |
| `4` | `{cmd: "play"\|"stop"\|"gain"\|"music", id, gain, loop}` | WebAudio bus; logged in `audioLog` |

Inbound (JS → wasm): `lh_inbox_push(handle, kind, ptr, len)` appends one framed message
`[kind u8][len u32 LE][payload]` to the inbox queue; the wasm side drains it on each `.Tick`
(`drain_inbox` counts frames in the probe). Kinds sent by JS: `1` HTTP reply, `2` store get reply.

Store keys used by the probe (the real client uses `last-hearth/save/v1`,
`last-hearth/settings/v1` per netcode.md): `last-hearth/probe/value`,
`last-hearth/probe/toggle`.

Audio semantics (`app.js` `AudioBus`):

* `AudioContext` is **not created before the first user gesture**; pointerdown/keydown unlocks it
  (and resumes if suspended). Commands arriving before unlock are queued (last 32) and replayed.
* Assets are fetched lazily from `assets/audio/<id>.wav`, decoded with `decodeAudioData`, cached
  in a `Map<id, Promise<AudioBuffer>>` (failed loads are removed from the cache so a later retry
  works). Probe asset: `web/assets/audio/probe.wav`.
* `play`: one-shot (or loop if `loop: true`), gain ramp 0→`gain` over 20 ms; overlapping plays of
  the same id are allowed. `music`: looping track (default `loop: true`, gain ramp over 150 ms);
  a new `music` of the same id fades out the previous voice. `stop`: fades out voices for `id`
  (all voices/music when `id` is empty) over 50 ms. `gain`: `setTargetAtTime(gain, now, 0.03)`
  on active voices for `id` (all if empty); `gain` defaults to 1.

## Probe app details

* `ProbeApp` (`game/webprobe/app.blood`): title, heading, live `Counter / Ticks / Hello / Inbox`,
  520×190 `v.tris` mesh (4 `ui.engine.tri_inst` triangles with per-vertex `ui.Color.srgb` inks),
  one `ui.kit.button` (`Increment counter`) + `HTTP ping` + `Store round-trip` + `Beep`, one
  `ui.kit.switch` (`Boost`).
* Tick loop: `.Boot` and only `.Tick` call `cmds.after(std.time.millis(16), Msg.Tick)` (one
  timer chain; do **not** reschedule on other messages or click spam multiplies timers).
  The host reads `FrameHeader` wakeup (`.At` deadline) and sleeps with `setTimeout` until then.
* Hello frame every 30 ticks: kind `0`, `{"hello":"last-hearth","seq":N,"ticks":T,"count":C}`.

## Findings / gotchas for the client engineer

1. **Stock `ui.web` 0.0.25 does not render `View.tris` at all.** `window.js` pulls the `tris`
   plane and reports `triCount`, but `render.js` ignores it in both WebGPU and Canvas 2D paths.
   We added the Canvas 2D triangle pass (see `PATCHES.md`). The WebGPU path is unpatched and
   also needs `ui.wgsl` (not shipped in `ui.web` 0.0.25's `js/` directory) — browsers with
   WebGPU log a warning and fall back to Canvas 2D. Budget the ~6,500-triangle worst frame
   against Canvas 2D, or port the tri pass to WebGPU + vendor `ui.wgsl` before release.
2. **Blood has no mutable globals.** All state must live in a `std.hot` box addressed by the
   `open_surface` handle; bridge exports therefore take `handle` first (see ABI). In the wrapper
   use `let .Some(s) = std.hot.try_box_take<State>(handle) else { return 0 }` with
   `defer { std.hot.box_put<State>(handle, move s) }`; for `read_surface_*` reborrow
   `mut out[0..out.len()]` so the borrow ends before `defer`.
3. **`ffi` manifest declaration is required** for `@export` C symbol names:
   `ffi: Ffi { symbols: ["open_surface", "close_surface", "step_surface", "edit_surface",
   "read_surface_*", "lh_outbox_take", "lh_inbox_push"] }` in the package manifest (probe did
   this; without it `blood test`/`check` refuses with `must declare the ffi it writes`).
   `ui` dep needs `allow_ffi: true, allow_callbacks: ["blood_ui_live_relayout_cb"]`; `ui.web`
   must be a dep and locked (`blood pkg lock` added `ui.web` to `game/package.lock`; it was not
   in the extracted `ui` cache, but is in the v0.0.25 tag git cache).
4. **Boot the tick chain with an input event** (probe: `.Boot` bound to `~` Char 126 and a
   synthetic `keydown` after `start()` resolves) unless you add a boot dispatch API. Once one
   message has run `cmds.after`, the host sleeps/wakes on `wakeup.at`.
5. **DOM requirements** for `start()`: `#surface` with non-zero width/height, `#back` canvas,
   `#labels` canvas, `#access` div; set `data-auto="manual"` on `#surface` so stock auto-start
   doesn't fetch `surface.wasm`.
6. **Wasm exports naming:** build with
   `blood build lh.webprobe.web_entry --target wasm32-unknown-unknown --emit cdylib -o ../web/probe.wasm`
   (the `lh.webprobe.web_entry` target and `cdylib` produce the `blood_alloc`/`blood_free`
   runtime exports; `__wasm_call_ctors` is present and called by `window.js`).
7. **Memory growth:** every `blood_alloc` may detach `exports.memory.buffer`. Recreate typed
   array views after any wasm call that can allocate (`app.js` does this in `drainOutbox`,
   `pushInbox`, scratch reallocation). `window.js` already refreshes its plane views.
8. **Canvas text is approximated** (`OutlineText` metrics vs browser system-ui); long labels
   can clip a few pixels (the probe title does). Prefer width-constrained text boxes or accept
   the approximation.
9. **Scratch frames:** 64 KiB scratch means outbound frames must stay under ~65 KiB; HTTP
   responses (inbound) can grow the inbox scratch automatically in `app.js`.
10. **Server MIME:** wasm is fetched via `fetch().arrayBuffer()` in `window.js` (no
    `instantiateStreaming`), but serve `.wasm` as `application/wasm` and `assets/audio/*.wav`
    from `game/assets/` at `/assets/` in the game server.
11. **`game/webprobe` is in `game/workspace.blood`** so workspace `blood check`/`blood test`
    cover the framing tests; remove it from the workspace when the spike is retired.

## Files

* `web/index.html`, `web/app.js` — shell + bridge host.
* `web/vendor/blood-ui/{abi,window,render,host,editor,trap}.js` + `PATCHES.md`.
* `web/probe-shot.png` — committed headless screenshot. `web/probe.wasm` — ignored build output.
* `web/assets/audio/probe.wav` — tiny probe beep for the audio handler.
* `game/webprobe/{package,app,bridge,web_entry,bridge_tests}.blood` — probe package.
* `_tools/playtest_probe.mjs` — headless Chrome playtest.
