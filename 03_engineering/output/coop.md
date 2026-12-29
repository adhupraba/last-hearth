# Co-op (M4): Implemented Shape

Status: implemented 2026-12-28 on branch `coop` (server `lh.server`, client net layer + screens,
2-client browser playtest). This file records the **final** API, wire format, client flow and how
to run it. Where it differs from `netcode.md §2/§5`, `netcode.md` has a dated note pointing here.

## Run locally

```sh
source ~/.zshrc
cd game
blood build lh.server.main -o ../build/last-hearth-server
bash ../_tools/build_web.sh          # web/last-hearth.wasm
PORT=8080 WEB_DIR=../web ASSET_DIR=./assets DATA_DIR=./data ../build/last-hearth-server
# open http://127.0.0.1:8080 in two tabs, click Co-op
```

Env: `PORT` (default `8080`), `WEB_DIR` (`../web`), `ASSET_DIR` (`./assets`), `DATA_DIR` (`./data`).
Relative paths resolve from the server's working directory (`game/` for the defaults above).
`lh.server.main` binds `0.0.0.0:$PORT` through `http.serve_with` with `http.ServeOptions { addr: http.ANY_ADDR }`.

Two-client headless playtest (builds missing binaries, starts its own server on an ephemeral
port with a temp `DATA_DIR`, drives two pages in one Chrome):

```sh
node _tools/playtest_coop.mjs [--shots DIR] [--report FILE] [--headed] [--keep-data]
# default shots: 05_playtest/output/screenshots/coop/
```

## Static serving

- `GET /` and `GET /<path>`: files under `WEB_DIR`. Content types: html, js/mjs, wasm, wav, png,
  css, json, svg, ico, txt/md, else `application/octet-stream`. `Cache-Control: no-store`.
- `GET /assets/<path>`: tries `WEB_DIR/assets/<path>` then `ASSET_DIR/<path>` (so the committed
  `game/assets` tree works with defaults and a colocated web asset wins). Missing → 404 JSON.
- Paths are validated against `[A-Za-z0-9._/-]` only: no leading/trailing `/`, no `//`, no `..`,
  no `%`, no `\`. Anything else (and router-level malformed paths) → 404/400, never a file read.
- Wrong method on a known path → `405` JSON `{error}`; unknown route → `404` JSON `{error}`.

## Crews and rooms (`game/server/`)

Files: `main.blood` (env + serve), `api.blood` (http.App layer + static), `rooms.blood` (store,
actions, lazy sim, dawn/defeat), `protocol.blood` (sync wire), `crew_store.blood` (JSON files),
`static_files.blood` (path/MIME helpers), `coop_tests.blood`.

- All state lives in one layer-level `std.sync.Shared<std.sync.Mutex<Store>>` inside the
  `Coop(ServerConfig)` `http.App` layer; each request runs a short mutex critical section, so
  concurrent actions/syncs from up to 4 clients are serialized. No mutable globals.
- Crew save = `lh.core.RunSave`, persisted as `DATA_DIR/crews/<CODE>.json` via
  `std.sys.Fs.write_atomic` on create, join (member added/replaced), loadout, dawn, card pick,
  next, retry. Defeat persists nothing (pre-night crew was already on disk).
- Crew code: 4 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, collision-checked against memory
  and disk. Tokens: random non-zero `u64` per member per process (16 lowercase hex chars).
  After a server restart a reloaded crew has tokens cleared; rejoining with the same name
  reclaims the slot and gets a fresh token (old token → `401`).
- Roster slots stay stable: a member = a `RunSave.members[i]` index and a `Sim.players[i]`.
  `leave` frees the slot (`token = 0`, unconnected) but keeps roster data; `join` selects:
  same-name slot (reclaims if disconnected, `409 "name already in use"` if connected), else the
  first freed slot (fresh Vanguard member + default loadout), else appends up to 4, else
  `409 "crew full"`. All JSON actions accept `token` as the 16-char hex string (a number works too).
- Presence: any authenticated action or sync touches `last_seen_ns`; a connected member silent
  for > 5 s drops to `connected=false`, `ready=false`, neutral input. No 3-minute lobby drop
  (slots persist).
- Action body cap 16 KiB; all parse/auth/validation errors answer HTTP 4xx with `{error}` and
  never trap. Sync errors answer HTTP 200 with framed kind 1 JSON `{error}`.

### Actions: `POST /api/action` (JSON in / JSON out)

Common member fields on everything except `create`/`join`: `{code, member, token}`.

| Action | Request | Response |
|---|---|---|
| `create` | `{action:"create", name, difficulty}` | `{ok:true, code, member:0, token, crew}` — `new_save(name, difficulty, seed)` at night 1; persisted |
| `join` | `{action:"join", code, name}` | `{ok:true, code, member, token, crew}` |
| `lobby` | `{action:"lobby", ...auth}` | `{ok:true, code, crew, phase:"lobby"\|"playing"\|"dawn"\|"defeat", night, members:[{name,class_id,level,ready,connected}]}` |
| `loadout` | `{action:"loadout", ...auth, class_id, gun, melee}` | `{ok:true, crew}` — lobby only; `gun` must be a gun index in `crew.armory`, `melee` a melee index |
| `ready` | `{action:"ready", ...auth, on}` | `{ok:true}` — lobby only |
| `start` | `{action:"start", ...auth}` | `{ok:true}` — host (member 0), lobby only; every **connected** member must be ready, unless only one member is connected (solo-test allow). Party = all roster members (`make_setup(crew, i)` for `i < members.len()`), `player_count = members.len()`, `seed = crew.seed ^ (night * 0x9E3779B97F4A7C15)`, map/modifier via `map_for_night`/`modifier_for_night`, `set_available_bases(available_bases(crew))`; `crew_before = save_encode(crew)`; phase → playing |
| `pick_card` | `{action:"pick_card", ...auth, choice:0..2}` | `{ok:true, offers:[a,b,c], crew}` — dawn only; applies `apply_card(crew, member, offers[choice])`, re-draws offers with the solo seed formula if picks remain (else `[255,255,255]`), persists |
| `next` | `{action:"next", ...auth}` | `{ok:true}` — host, dawn only; refused `412 "card picks pending"` while any member has `pending_picks > 0`; clears sim/offers, phase → lobby, ready=false for all |
| `retry` | `{action:"retry", ...auth}` | `{ok:true}` — host, defeat only; restores crew from `crew_before`, phase → lobby, ready=false |
| `leave` | `{action:"leave", ...auth}` | `{ok:true}` — clears token/connection/ready, neutralizes input |

Status codes: `400` bad JSON / bad code / bad fields, `401` bad token, `403` host only,
`404` unknown crew, `409` name in use / crew full, `412` wrong phase / not ready / picks pending,
`413` body too large. Unknown action → `400`.

### Sync: `POST /api/sync`

Request (little-endian, **36 bytes**; the field list in `netcode.md §2` sums to 36, its "32" was
a typo):

```
0  u16 magic = 0x4C48        2  u8 version = 1        3  u8 input_flags
   flags: walk 1, fire 2, ability 4, interact_pressed 8, interact_held 16, dodge 32, medkit 64, swap 128
4  u32 code (4 ASCII bytes in order)   8  u8 member   9  u8 flags2 (bit 0 = ready edge)
10 u8 build_choice (0 or 1..6)         11 u8 build_pad (0..13 or 255)
12 u64 token   20 f32 aim_x   24 f32 aim_z   28 u32 fire_target   32 u32 last_tick
```

`flags2` reuses the `pad` byte for the input edge `ready` (the sim needs `Input.ready` to end
the day early; there was no spare bit in `input_flags`).

Response: 8-byte header `magic u16, version u8, kind u8, tick u32` + payload.

- `kind 2` (snapshot): payload = `lh.core.encode_snapshot(sim)`. `tick` = `sim.tick`.
  `sim.events` carries the events this member has not received yet (see below).
- `kind 1` (JSON): idle/error payload. While the room is lobby/dawn/defeat:
  `{phase, night, crew, offers:[{a,b,c} × 4], dawn:{night,kills,xp,scrap,unlock,cleared,time_s},
  defeat:{reason,kills,wave,night}}`. Errors: `{error}`. `tick` is 0 for kind 1.

**Lazy sim advancement.** No background task: on each sync, `now = std.time.wall_ns()`; while
`now - last_step_ns >= 33_333_333` and `steps < 4`, build `[Input;4]` from stored member inputs
(disconnected / inactive slots get neutral input), call `lh.core.step`, then clear the one-tick
edge bits on stored inputs (`ability, interact_pressed, dodge, medkit, swap, ready,
build_choice, build_pad`) while keeping held state (`walk, fire, interact_held, aim,
fire_target`). If the server fell > 8 ticks behind (e.g. all clients gone) the clock resyncs to
`now - STEP_NS` instead of fast-forwarding.

**Events / XP.** After every step the server scans `sim.events` (then clears it):
`ZombieDied.xp` accumulates `room.night_xp` (all members get the same total at dawn);
`WeaponDropped` appends to `crew.armory` (kept on dawn, rolled back on defeat). Every event is
also appended to a per-room `event_log` with a sequence number; each member has a `sent_seq`
cursor, and `fill_member_events` loads up to 128 undelivered events into `sim.events` just
before `encode_snapshot`. Every member therefore receives every event exactly once (when the
log overflows 4096 the oldest are dropped; a member's cursor skips past them). The client
consumes snapshot events for audio + render FX exactly like solo, then clears them.

**Dawn** (in `finish_dawn`): `xp = night_xp + 15 + 5*night`, applied to every member with
`apply_xp`; `crew.scrap_bank = sim.scrap`; stats `kills/nights_cleared/scrap_earned` added;
if `night == campaign_night`: `unlock_for_clear`, advance `campaign_night`, update
`best_night_reached`, at night 12 set `endless_unlocked` + `cleared`; endless nights (13+)
update `endless_best`/`best_night_reached`; offers drawn per member with picks
(`crew.seed ^ (campaign_night * 0x9E37) ^ (level * 7919)`, same as solo); crew persisted;
phase → dawn. **Defeat**: restore crew from `crew_before`, capture reason/kills/wave/night,
persist nothing, phase → defeat.

## Client (`game/client/net_client.blood` + screens)

- **Transport:** the existing bridge. Outgoing `HttpReq` JSON goes in outbox kind 1:
  `{id, url, method, body_text?|body_b64?, content_type?}` (`url` is same-origin relative
  `/api/action` or `/api/sync`; `App.server_url` optionally prefixes a host, empty = same
  origin). `web/app.js` `handleHttp` accepts `body_text` (UTF-8 JSON) or `body_b64` (binary
  sync), sends `content_type`, and answers inbound kind 1 with
  `{id, status, body_b64, body_text}` (`body_text` only when the body is valid UTF-8, so binary
  snapshots stay base64-only). Blood implements base64 + hex + the 36-byte sync packer; all are
  unit tested (`client/net_client_tests.blood`).
- **Correlation:** request ids `act-<n>`, `lobby-<n>`, `sync-<n>`, `leave-<n>`; `process_inbox`
  now routes kind 1 frames by prefix. One in-flight action (`coop_busy`), one lobby poll
  (`lobby_inflight`), one sync (`sync_inflight`, 2 s timeout guard).
- **State:** `App` carries `coop_mode, crew_code, crew_member, crew_token, crew_phase,
  crew_night, crew_members, join_code, join_try, server_url, net_seq, pending_action_kind,
  pending_body, coop_busy, lobby_inflight, sync_inflight, has_snapshot, last_snapshot_tick,
  coop_error, solo_backup/...`. Entering co-op snapshots the solo save; leaving restores it.
  Co-op never writes the solo `localStorage` save.
- **Lobby (`SCREEN_LOBBY`):** not in a crew → difficulty picker, name picker
  (Warden/Tess/Rook/Mara/Pell/Juno), `Create Crew`, 4 code-slot buttons (click cycles the
  alphabet) + `Join Crew`, inline busy/error. Join auto-advances the name on a `409 name in use`
  (up to 6 names). In a crew → code, 4 roster rows (name/class/level/connected/READY/you),
  `Class: X ⇄` (cycles class + `default_loadout` → `loadout` action), `Ready/Not Ready`,
  host `Start Night`, guest "Waiting for host…", `Leave Crew`. Polls `lobby` every 500 ms while
  in lobby; reply `phase:"playing"` flips both clients into the game.
- **Game (remote mode):** `coop_game_tick` replaces local stepping: no `lh.core.step`; polls
  `/api/sync` every 40 ms (25 Hz) with the local 36-byte input, clears local edge flags after
  sending, keeps held state. Snapshot replies decode with `decode_snapshot`, ignore older ticks,
  replace `s.sim` (existing HUD/world draw code reused; HUD uses `self_ix(s)` = `crew_member`),
  then `coop_consume_events` runs `audio_events` + `fx_apply_events` and clears events. A stale
  snapshot/reply keeps the previous sim. Network errors show `Crew server unreachable —
  retrying…` on the HUD and keep polling.
- **Dawn / Defeat:** idle sync replies switch to `SCREEN_DAWN` / `SCREEN_DEFEAT` with the crew
  as `s.save`, this member's offers in `s.offers`, `s.offer_member = crew_member` (reuses
  `draw_offer_cards`), and `dawn_*`/`defeat_*` fields. While on those screens sync polls every
  400 ms to refresh crew/offers and detect `next`/`retry` → lobby. Card picks (`1..3` or click)
  send `pick_card`; host gets `Next Night` / `Retry Night` (`next`/`retry`), guests see
  "Waiting for host…"; both have `Leave Crew`.
- **Native (v0.1.7):** the native client uses the same `/api/action` + `/api/sync` wire over
  `http.Client.Reactor` (`main.blood`, opened for plain HTTP + private IPs) with synchronous
  replies queued into the same `BridgeQueue` inbox (`push_native_reply`). Default server is
  `http://127.0.0.1:8080`; `LH_SERVER_URL` overrides. Lobby/game/dawn polling and auto-reconnect
  are shared code (`coop_idle_tick`, `coop_game_tick`, `coop_net_tick` are no longer web-gated).
  `_tools/playtest_native_coop.sh` drives native create/start/sync against the real server
  (peer member joins over HTTP). Native join-by-code UI text entry is not covered by the
  automated flow yet.

## Tests

- `game/server/coop_tests.blood` (10): create/join/loadout/ready/start flow + errors, sync
  decode + rejection (bad magic/version/length/token/code), lazy stepping + snapshots (2 sync
  calls progress ticks, 4-step cap, 5 s presence drop), dawn progression (xp, unlock at night
  3, campaign advance, offers, picks, next gating), defeat rollback + retry, leave/free-slot/
  reconnect/crew full/solo-start allow, event delivery once per member, crew reload after
  restart + host reclaim, static path/MIME checks, full `http.App` over loopback (static files,
  assets fallback, traversal, 405 JSON, action create, bad JSON, garbage sync).
- `game/client/net_client_tests.blood` (7): base64 round trip + invalid input, 36-byte sync
  layout, token hex, code-slot cycling/names, error field parsing, action + sync outbox frames,
  inbox routing of snapshot/lobby/idle/action-error replies.
- `_tools/playtest_coop.mjs` (38 checks): two headless Chrome pages against the real server:
  create crew → code → join → class loadout → ready → start → both in day game with their own
  member → host builds an Autogun via E then 2 → both ready → night fought by both bots →
  both Dawn with picks → both pick cards → crew JSON persisted (night 2, classes, cards, bank)
  → host Next Night → lobby night 2 → guest Leave → host sees offline → guest rejoins same
  slot. Screenshots saved; zero console/page errors expected.

## Known limits / TODOs for the director

- **Background tabs:** a hidden browser tab is throttled by the browser (timers/rAF to ~1 Hz)
  unless launched with background-throttling disabled (the playtest does this). A hidden client
  still polls within the 5 s presence window and keeps its slot, but only sends its last held
  input at ~1 Hz; focusing the tab restores 25 Hz. Reconnect/auto-rejoin UI after a server
  restart is manual (the old token gets `bad token`; use Leave Crew then Join with the same
  name to reclaim the slot).
- **Pause:** co-op keeps running while the pause overlay is open (server clock); the overlay
  only offers Resume / Settings / Leave Crew.
- **Replays / endless:** `start` always uses `crew.campaign_night` (no night picker in the
  crew lobby). Nights 13+ work via the normal endless progression; the co-op UI has no
  separate Long Night entry.
- **Events:** delivered from the per-room event log (max 128 per snapshot, 4096 log cap).
  `WeaponDropped` adds to the shared armory immediately and is rolled back on defeat.
- **Crew file corruption** is treated as "no such crew" (netcode.md mentioned quarantine;
  not implemented).
- **Static `/assets/`** checks `WEB_DIR/assets` before `ASSET_DIR` so the dev layout works;
  production can set `WEB_DIR` to an empty shell and put everything in `ASSET_DIR`.
- **Native co-op** runs against the real crew server since v0.1.7 (see `playtest_native_coop.sh`).
- **No TLS/accounts**: use Caddy/nginx in front for anything beyond localhost; crew codes +
  tokens are the only access control.

## Hardening (v0.1.1)

- **Auto-reconnect after a server restart** — rooms and tokens are per-process, so a restarted
  server answers every old token with `401 bad token` (actions) or a kind-1 JSON frame
  `{"error":"bad token"}` (sync). The client (`net_client.blood`) detects this on action, lobby
  and sync replies and sends `ACT_REJOIN`: a normal `join` action using its stored crew code and
  member name. The server reloads the crew from `DATA_DIR/crews/<CODE>.json`, matches the slot by
  name (same rule as drop-in rejoin), issues a fresh token and returns the crew; the client
  stores the token, resets to the lobby phase and resumes lobby polling. `playtest_coop.mjs`
  kills and respawns the server binary mid-session and asserts both tabs reconnect with the same
  seats/code, `campaign_night=2` and the saved class.
- **Corrupt crew quarantine** — `load_crew` moves a file that fails `save_decode` aside to
  `crews/<CODE>.corrupt` so it is not retried on every request and the code becomes available
  again; a fresh crew with that code loads normally.
- **Idle room sweep** — `sweep_idle_rooms` runs at the start of every action/sync and drops
  in-memory rooms with no connected members for more than `ROOM_IDLE_NS` (10 min) since the last
  contact. Crew files stay on disk and are loaded lazily by `ensure_room` on the next request.
- **4-player coverage** — a server test starts a 4-member crew and checks every member receives
  snapshot frames.
- **Compact snapshots (v0.1.5):** zombie/player records use fixed-point fields (cm positions,
  i8 normals/lean/knock, u8 tenths timers, u16 ms flashes, i16 weapon stats/build mods). Snapshot
  base is 1,039 B + ~66 B per zombie: a 75-zombie horde fits in ≤ 6 KB (100 zombies ~7.6 KB, was
  17.6 KB). Locked in by the "compact snapshot stays under 6 KB for a 75-zombie horde" test.
- Still open: TLS (front with a reverse proxy), >48 KB snapshot guard in the web bridge; hidden
  tabs sync at ~1 Hz by browser throttling (in-game notice explains it).

### Card-pick sync bug fixed (v0.1.1)

The co-op flow intermittently logged a browser `412 no pending picks` and failed its
"no console errors" check. Root causes (all fixed):

- **Pick reply never decoded.** `pick_card` responded with `"offers":[a,b,c]` (array) while the
  client `PickReply` expects `offers: {a,b,c}` — the JSON decode failed on every pick reply, so
  clients only caught up when the 400 ms idle sync arrived, and could press again in between.
  The reply now uses the object form, covered by the client test "coop pick reply applies crew
  and offers with a newer revision".
- **Out-of-order replies could roll back crew state.** Every crew-changing reply now carries a
  monotonic `rev` (`crew_rev`); the client applies a crew payload only if `rev` is at least the
  last one seen (`apply_crew_if_newer`). Stale lobby polls and idle syncs are dropped.
- **Input edges lost between step boundaries.** `handle_sync` overwrote the pending input each
  sync; a ready/ability/dodge/build edge that arrived between 30 Hz steps was erased by the next
  sync before the step ran. `merge_pending_input` now accumulates one-shot edges (ready XORs,
  ability/dodge/medkit/swap/interact OR, build choice kept until consumed); tested by "sync edges
  queued between step boundaries are not lost".
- **Combat clicks picked Dawn cards.** With the Dawn screen popping up mid-fight, a held mouse
  click could land on a card button. Co-op Dawn now ignores pick input for 4 Dawn ticks
  (~800 ms, `dawn_lock`), and `playtest_coop.mjs` releases the mouse in a neutral corner and
  waits for `dl === 0` before pressing pick keys. The flow also releases both keys together via
  `Promise.all` and waits for `coop_busy` to clear before re-reading state, and records
  `actionLog` + `httpErrors` in its report for diagnostics.
