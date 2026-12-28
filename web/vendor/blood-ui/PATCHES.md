# Vendored `ui.web` JS host — patches

Base: Blood `v0.0.25` (`pkg/ui/web/js`, tag commit `427981f4d5a53da52eaa1f70b75170bd23c2de46`,
cache blake3 `5184ec5619e1e89c8b5855406c5b4382bf33df164830e555af78efd040d1485f`).

Files copied byte-for-byte from that tag, then patched:

| File | Status |
|---|---|
| `abi.js` | unchanged |
| `editor.js` | unchanged |
| `trap.js` | unchanged |
| `window.js` | 3 small hunks |
| `host.js` | 4 small hunks |
| `render.js` | 1 added triangle pass (2 hunks + helpers) |

All hunks are marked `LAST HEARTH patch` in the source.

## `window.js`

1. **Accept host `imports` + keep the unexpected-imports guard only when none are supplied**
   (lines 40–43):
   ```diff
   -export async function openWindow(bytes, width, height, reduced) {
   -  const { module, instance: { exports: e } } = await WebAssembly.instantiate(bytes, {})
   -  if (WebAssembly.Module.imports(module).length) throw Error('Unexpected imports')
   +export async function openWindow(bytes, width, height, reduced, imports = {}) {
   +  const importObj = imports ?? {}
   +  const { module, instance: { exports: e } } = await WebAssembly.instantiate(bytes, importObj)
   +  if (Object.keys(importObj).length === 0 && WebAssembly.Module.imports(module).length) throw Error('Unexpected imports')
   ```
   Reason: netcode.md §5 bridge/imports support; default `{}` keeps stock behavior.

2. **Expose the wasm exports + surface handle** (lines 198–200):
   ```diff
      get dead() { return dead },
   +  get exports() { return e },
   +  get handle() { return handle },
   ```
   Reason: `app.js` needs `e` for `lh_outbox_take` / `lh_inbox_push` / `blood_alloc` and the
   `handle` for the handle-qualified bridge exports (`open_surface` returns it as a BigInt).

## `host.js`

1. **`wasmUrl` / `bytes` options** (lines 860–868):
   ```diff
   +  const wasmUrl = opts?.wasmUrl ?? 'surface.wasm'
   +  const wasmBytes = typeof opts?.bytes !== 'undefined'
   +    ? Promise.resolve(opts.bytes)
   +    : load(wasmUrl).then(r => r.arrayBuffer())
      const [wasmRes, renRes] = await Promise.allSettled([
   -    load('surface.wasm').then(r => r.arrayBuffer()),
   +    wasmBytes,
   ```
   Reason: the probe builds to `probe.wasm`; the final client builds to `last-hearth.wasm`.

2. **Pass `imports` to `openWindow` and call `opts.onWindow(ui)` after open** (lines 904–912):
   ```diff
   -    ui = await openWindow(bytes, posFinite(surface.clientWidth), height, matchMedia('(prefers-reduced-motion: reduce)').matches)
   +    ui = await openWindow(bytes, posFinite(surface.clientWidth), height, matchMedia('(prefers-reduced-motion: reduce)').matches, opts?.imports ?? {})
   +    if (typeof opts?.onWindow === 'function') opts.onWindow(ui)
      } catch (err) {
        destroyRenderer()
        removeCreatedOverlays()
   +    try { ui?.close() } catch {}
        throw err
      }
   ```
   Reason: netcode.md §5: hand the opened handle to the bridge (`ui.exports`, `ui.handle`), and
   close a half-open surface if `onWindow` throws.

3. **Manual-start escape hatch** (lines 1279–1282):
   ```diff
   -if (typeof document !== 'undefined' && document.getElementById('surface')) {
   +if (typeof document !== 'undefined' && document.getElementById('surface')
   +    && document.getElementById('surface').dataset?.auto !== 'manual') {
      start().catch(fail)
    }
   ```
   Reason: the stock module auto-starts on `surface.wasm`; `web/index.html` sets
   `data-auto="manual"` on `#surface` so `app.js` can call `start({ wasmUrl: 'probe.wasm', … })`.

## `render.js`

4. **Canvas 2D triangle pass** (helpers at lines 863–973; integration at 1169–1256):
   - Why: stock `ui.web` 0.0.25 `render.js` **never reads `frame.tris`** (neither the WebGPU
     path nor the Canvas 2D fallback draws `View.tris`), while the game world is built from
     `View.tris` (`03_engineering/output/rendering.md §6`). The probe proves this and adds the
     missing pass.
   - What: `scanTris` bucketing by layer/band + `drawTri2d` decoding the 64-byte `TriInst`
     (`a/b/c` f32x2 at 0/8/16, premultiplied linear half4 inks at 24/32/40,
     `meta = [clip_ix, flags, 0, 0]` at 48/52), respecting `QUAD_OVERLAY`, band bits 8..15,
     clip slots (`readClipSlot`), and layer (`base`/`overlay`) draw order. Flat triangles use
     the vertex color directly; per-vertex gradients are approximated with a Canvas 2D linear
     gradient (darkest→brightest corner with a mid stop).
   - Integration: counts include triangles (`baseShapeCount`/`ovShapeCount`, band maxima), and
     the band loop draws `quads → tris → strokes → runs` matching the GPU rank order.
   - The WebGPU path is **not** patched (it also requires `ui.wgsl`, which `ui.web` 0.0.25 does
     not ship; browsers with WebGPU log a warning and fall back to Canvas 2D).
