# Netcode, Saves and the Web Bridge

One simulation, three ways to run it: local solo (client steps the sim), co-op (server steps the
sim, clients render snapshots), and everything offline-safe. Co-op is Phase M4; solo ships first.
The transport is HTTP polling via `pkg/http`, not WebSockets, so the browser needs only `fetch`
and the server stays inside the high-level `http` API (WebSocket upgrade is the v2 option).

## 1. Solo

- `lh.client` owns `Sim`, steps it at 30 Hz in the UI tick loop, renders directly.
- Store: save JSON via the host `Store` service (file native, `localStorage` web). Key
  `last-hearth/save/v1`. Save on every Dawn, on Defeat (the rollback snapshot), and on loadout
  changes. `RunSave` schema is in `01_design/output/campaign.md §4`.
- Settings live in a separate JSON (`last-hearth/settings/v1`): `{sfx, music, shake, fps, ...}`.

## 2. Co-op model

> **Implemented 2026-12-28** — final API, wire format and client flow are in [coop.md](coop.md).
> Deviations from this section: the sync request is **36 bytes** (the field list below sums to
> 36, not 32); byte 9 (`pad`) is `flags2` with bit 0 = `ready`; rooms advance lazily inside each
> `/api/sync` request (wall clock, max 4 steps per call, no per-room task); sync replies use only
> kind 1 (JSON idle/error) or kind 2 (snapshot + per-member event log, so every client receives
> every event once); action JSON carries `token` as a 16-char hex string; reconnects are manual
> (Leave + Join same name).

- **Crew**: up to 4 members in one `RunSave`. The crew is the authoritative party save
  (campaign night, bank, unlocks, armory, per-member level/cards/loadouts).
- **Server**: `lh.server` native binary (`lh.server.main`).
  - Serves static files: `web/` at `/`, `game/assets/` at `/assets/`, with correct MIME types.
  - API endpoints (JSON): `POST /api/action` (control) and `POST /api/sync` (game loop).
  - Crews live in memory in a map `code -> Room`, persisted to `data/crews/<CODE>.json` after
    every dawn/defeat/action that changes the save.
  - Room code: 4 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0/O/1/I).
  - Room member auth: on create/join the server returns a random `token` (u64 hex) per member;
    every action/sync must carry `(code, member, token)`.
  - Disconnect: a member with no sync for 5 s is idle; their sim input is neutral. After 3 min
    they are dropped from the lobby; during a night their player stays idle (can be revived,
    still takes hits). Reconnect with the same name + token resumes the slot.
  - Tick loop: a dedicated task per active room; on each 1/30 s tick: assemble `[Input; 4]` from
    each member's latest input, `core.step`, and every 2nd tick serialize `encode_snapshot(sim)`
    plus the accumulated `sim.events` into the room's `last_frame` (binary, ≤ 6 KB target).
  - Phases outside the night (lobby, dawn card picks) have no sim ticking; actions mutate the
    crew save via `lh.core` progress functions.
- **Server caps**: `.Fs`, `.Net`, `.Env`; deps: `lh.core`, `http`. Uses `std.sys.Host`,
  `http.App` layer (`@derive(http.Api)` or manual layer), `http.serve_with(port,
  http.ServeOptions { addr: http.ANY_ADDR }, ...)`.

### Actions (`POST /api/action`, JSON in / JSON out)

| Action | Payload | Result |
|---|---|---|
| `create` | `{name, difficulty}` | `{code, member: 0, token, crew}` — new crew at night 1 |
| `join` | `{code, name}` | `{member, token, crew}` — takes a free slot or reclaims a disconnected same-name slot |
| `lobby` | `{code, member, token}` | `{crew, members: [{name, class, ready, connected, level}], night, phase}` |
| `loadout` | `{..., class, gun, melee}` | updated crew (lobby or briefing only) |
| `ready` | `{..., on}` | updated lobby |
| `start` | `{..., night}` | host only (member 0); starts `new_night` on the room; phase = playing |
| `input` | binary in `/api/sync` (below) | — |
| `pick_card` | `{..., choice: 0..2}` | applies pending pick if Dawn offers exist |
| `next` | `{...}` | from Dawn → lobby/briefing for the next night |
| `retry` | `{...}` | from Defeat → briefing for the same night (restores pre-night save snapshot) |
| `leave` | `{...}` | frees the slot |

### Sync (`POST /api/sync`) — one round trip per poll (15 Hz)

Request body (binary, little-endian), 36 bytes fixed (see the 2026-12-28 note above):

```
magic u16 = 0x4C48 ("LH")   version u8 = 1   input_flags u8
code u32 (4 ASCII bytes)    member u8   pad u8   build_choice u8   build_pad u8
token u64
aim_x f32   aim_z f32   fire_target u32   last_tick u32
```

`input_flags` bitfield: move(1) fire(2) ability(4) interact_pressed(8) interact_held(16) dodge(32)
medkit(64) swap(128). `ready` is an action, not in sync.

Response: 8-byte header + payload:

```
magic u16   version u8   kind u8 (0 = no frame, 1 = lobby, 2 = snap, 3 = dawn, 4 = defeat, 5 = error)
tick u32
payload: kind 0/1: UTF-8 JSON (room summary / lobby state)
         kind 2/3/4: core snapshot bytes + u32 events length + events bytes (appended in one buffer)
         kind 5: UTF-8 error message
```

The client polls at ~15 Hz (self-scheduled Tick, every other UI frame) and applies the newest
frame. If the response is older than the last applied tick it is ignored. Lobby poll frequency
is 2 Hz. All endpoints must be robust to malformed bodies (return HTTP 400, never trap).

### Client co-op UI flow

1. Title → Co-op → **Crew** screen: `Create crew` (name + difficulty if new) or `Join` (code +
   name). On success store `{code, member, token}` in memory (and optionally localStorage for
   auto-rejoin during the session only).
2. Lobby: member slots, class selection via `loadout`, `Ready` toggle, host sees `Start Night`.
   Poll `/api/action lobby` at 2 Hz while in lobby.
3. Start → Briefing/card picks (if pending) → Game (`/api/sync` at 15 Hz).
4. Dawn: card pick actions; `Next Night` returns to lobby/briefing. Defeat: `Retry` / `Leave`.
5. If any request fails: show inline status ("Crew server unreachable — retrying…") with
   `Leave` available; keep solo playable.

## 3. Snapshot and event encoding (`lh.core.protocol`)

- `encode_snapshot(sim) -> Vec<u8>` writes a versioned image of the whole `Sim`: fixed header
  (version, tick, phase, night, map, difficulty, modifier, scrap, hearth hp/max, day_ticks, rng,
  player_count, wave director state) + players + structures + zombies + projectiles + pools +
  crates + waves queue + events since last encode. f32 fields little-endian; ids `u32`; small
  enums/counts `u8`/`u16`. `decode_snapshot(bytes) -> Sim` validates lengths/versions and fails
  `std.Malformed` on any inconsistency.
- The same bytes are the solo "save the in-progress night" / rollback format (pre-night snapshot
  for defeat rollback is the `RunSave`, not the Sim).
- Determinism test: two `Sim`s with identical seed/inputs produce byte-identical snapshots at
  tick 300; encode→decode→encode is byte-identical.

## 4. Server lifecycle and files

```
game/server/
  main.blood      parse env (PORT, DATA_DIR, WEB_DIR, ASSET_DIR); serve
  room.blood      Room { code, crew: RunSave, members, tokens, sim, phase, inputs, last_frame, events, dirty }
  api.blood       http.App layer: static files, /api/action, /api/sync
  crew_store.blood load/save JSON files; atomic write (tmp + rename); corrupt file → quarantine
  protocol.blood  sync request/response helpers (shared with client? duplicating the small
                  struct in client avoids a core dependency on IO; encode helpers live in core)
```

Data dir default `./data`; crews in `./data/crews/<CODE>.json`. Static roots: `../web` and
`../game/assets` resolved from the server's working directory (flags/env override). All file
paths are built only from validated crew codes (no user path input).

## 5. Web host bridge (browser client)

The stock `ui.web` JS host instantiates the wasm with **zero imports** and offers no network or
storage. We vendor its JS files into `web/vendor/blood-ui/` (copied from the package matching
Blood 0.0.25) with two small patches:

1. `window.js`: `openWindow(bytes, w, h, reduced, imports = {})` passes `imports` to
   `WebAssembly.instantiate` and returns the wasm `exports` on the window handle
   (`get exports() { return e }`), keeping the "unexpected imports" guard only when none are
   expected.
2. `host.js`: `start(opts)` accepts `{ wasmUrl, imports, onWindow }` and calls `opts.onWindow(ui)`
   after open, so our `app.js` can register the window handle for the bridge.

Everything else (renderer, input, accessibility, editors, Canvas 2D fallback) is unchanged.

### Bridge protocol (exports-only, polling)

The wasm client keeps two byte queues (`Vec<u8>` outbox, inbox). JS owns the socket/store/audio.

- **Wasm → JS (outbox).** Export `lh_outbox_take(ptr: u32, cap: u32) -> u32`: copies the next
  framed message (prefix `kind:u8`, `len:u32 LE`, bytes) into wasm memory at `ptr`; returns
  total bytes copied, or 0 when empty. `app.js` allocates a 64 KiB scratch buffer once via
  `exports.blood_alloc`, drains with a loop on every animation tick (and 20 ms interval) and
  dispatches by kind:
  - `1` = HTTP request: JSON `{id, url, method, body_b64?, body_text?, content_type?}` → `fetch`
    → inbound kind `1` with `{id, status, body_b64, body_text}` (used for `/api/sync` and
    `/api/action`; `body_text` carries UTF-8 JSON, `body_b64` is binary-safe for sync frames).
    (2026-12-28: added `body_text`/`content_type`; see [coop.md](coop.md).)
  - `2` = store put: `{key, value}` → `localStorage.setItem`.
  - `3` = store get: `{id, key}` → inbound kind `2` with `{id, value}` (empty string if missing).
  - `4` = audio command: `{cmd: "play"|"stop"|"gain"|"music", id, gain, loop}` → WebAudio.
- **JS → wasm (inbox).** Export `lh_inbox_push(kind: u32, ptr: u32, len: u32)` appends the
  framed bytes to the inbox. The client drains the inbox on each `Tick` message.
- **Host store (native) and audio (native)** implement the same three capabilities directly; no
  JSON-over-queue needed except where convenient. The client's `Host` abstraction exposes
  `http_post`, `store_put/get`, `audio_cmd`, `poll_inbox` so screens don't know the platform.

Framing helpers live in `lh.client.host_web` and are unit-tested without a browser.

### Audio in the browser

`app.js` keeps `AudioContext` + `Map<name, AudioBuffer>`; on `play` it decodes/fetches
`assets/audio/<name>.wav` (cached, preloaded after first user gesture) and schedules loops with
`gain` ramps. Loop crossfades are the client's job (`lh.audio` emits target gains 4×/s; bridge
applies `setTargetAtTime`). No audio starts before the first pointer/key event.

### Native audio (desktop)

Native Linux audio is implemented in `game/client/native/lh_audio.c`: a PulseAudio simple sink
(works with pipewire-pulse) plus a small 48 kHz stereo mixer for loops and one-shots over the
same 57 WAV assets. `client/audio_out.blood` declares `NativeAudio { start, cmd }`; native
`audio_send` calls it directly with the same `play`/`music`/`gain`/`stop` commands the browser
bridge emits. Clip paths are discovered relative to cwd / executable (`LH_AUDIO_DIR` override);
if PulseAudio is unreachable the first command logs once and stays silent without blocking.
The mixer resamples 12 kHz music and 14 kHz SFX to 48 kHz. The browser keeps WebAudio; other
native OSes would swap the sink behind the same `NativeAudio` interface.

## 6. Failure modes to handle (tests + playtests)

- Corrupt/oversized sync body, unknown action, bad token, full crew, duplicate name, bad code →
  JSON `{error}` and HTTP 4xx; server keeps running.
- Client loses server mid-night → UI banner, retry polling, can leave to Title.
- Server restarts → crews reload from disk; an in-progress night is forfeited back to the
  briefing for that night (room phases are not persisted mid-night).
- Concurrent actions on one crew are serialized by the room task (single owner of mutations).
