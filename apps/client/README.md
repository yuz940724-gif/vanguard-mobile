# @vanguard/client — the playable sandbox

A Vite + Three.js dev client that runs the deterministic `@vanguard/sim` in the
browser and draws it with `@vanguard/render`, fed by the Stage-1 asset middleware
that converts your real Red Alert 2 / Yuri's Revenge install on the fly. This is
the four load-bearing systems — **construction, power, production, economy** — made
visible **in pixels**: deploy an MCV, build and place structures, move units, watch
credits and power move.

> No EA game data is bundled or written into the repo. The `/assets` endpoints read
> `RA2_DIR` **server-side only** and stream converted data to the browser. With
> `RA2_DIR` unset the client runs in **Original (free) mode**: a fully original
> committed asset slice (art, audio, rules, maps — see ../../docs/ASSETS.md), so the
> game is playable with no install at all. The start menu's ASSETS selector switches
> between Classic (retail install) and Original; `?assets=free` forces free mode.

## Run it

```bash
# from the repo root — Original mode, no game files needed:
npm run dev --workspace @vanguard/client

# Classic mode, with your own install:
RA2_DIR=/path/to/your/ra2 npm run dev --workspace @vanguard/client
```

Then open the printed URL (e.g. `http://localhost:5173/`). Pick a map with the
`?map=` query param (default: **Dustbowl**, a small retail 2-player temperate map):

```
http://localhost:5173/?map=Dustbowl
http://localhost:5173/?map=Hills
```

Both players' MCVs spawn at the map's start waypoints (waypoint 0 → you, player 0;
waypoint 1 → the second house). The camera starts centered on your spawn.

## Controls (RA2 "modern" scheme: left-select / right-act)

| Input | Action |
| --- | --- |
| **Left-click** a unit | Select it (own units only) |
| **Left-drag** on the map | Band-box select all your units in the box |
| **Left-click** empty ground | Clear selection |
| **Right-click** ground | Move selected units (spread to staggered adjacent cells) |
| **Right-click** a hostile | Attack it with selected armed units |
| **D** | Deploy the selected MCV into a Construction Yard |
| **A** then **left-click** | Attack-move selected units to the clicked cell |
| **S** | Stop selected units (clear move + combat) |
| **Arrow keys** / **screen-edge** | Pan the camera |
| **Mouse wheel** | Zoom in / out |
| **Sidebar item click** | Start production; a finished building enters **placement mode** |
| In placement mode: **left-click** a green cell | Place the building; **right-click** / **Esc** cancels |

The **BUILD** sidebar lists exactly what your current buildings' prerequisites +
factories allow (`checkPlacement` / `prerequisitesSatisfied` from the sim). Each
item shows its cost and a live build-progress bar; a finished building turns green
and, on click, drops you into placement mode where a ghost footprint follows the
cursor painted **green (legal) / red (illegal)** per cell via `checkPlacement`.

## HUD

- **Top bar**: credits (animated count-up) and power `produced/drained` (turns red
  when drained exceeds produced).
- **Selected panel** (bottom-right): type, HP, veterancy of the primary selection.
- **Event feed** (bottom-left): the last ~6 `world.events` (rejections, construction,
  production…), fading with age — an EVA-less gameplay log.

## What works

- Both asset modes end to end: Classic (retail terrain/SHP/voxel art, buildup
  animations, cameos, full audio from your install) and Original (committed AI art,
  parametric 32-facing unit sprites, original voices/SFX/music, original rules + 3 maps).
- The full Soviet-slice gameplay loop: MCV deploy, construction with placement rules,
  power gating, sidebar production queues, ore economy, combat with veterancy,
  fog of war (retail shroud default, `?fog=full` opt-in), minimap with radar gating,
  a skirmish bot (`?bot=1`, `?difficulty=easy|normal|hard`), win/defeat overlays,
  and a start menu (map picker, difficulty, speed, fog, asset mode, seed).
- Fixed-timestep sim: `advance(world, orders)` runs at the configured tick rate via a
  `performance.now` accumulator (speed presets 15/30/45 tps); rendering is decoupled
  at rAF rate. A dev-mode guardrail hashes the world around each `render()` and throws
  if the render layer ever mutates the sim.

## What is deferred (documented fidelity gaps)

- **Allies faction** — the v1 slice is Soviets-only skirmish; Allies are the next
  content milestone.
- **Multiplayer/netcode** — the sim is deterministic and replay-proven, but there is
  no lobby or network session yet (single player + replays first).
- **Sub-cell infantry formations, wreckage/husks, unit stances** — accepted v1 gaps.
- **Approximate terrain passability** on some retail maps: `toSimMap` marks a game
  cell walkable where a terrain tile is present; the client densifies that grid
  (`densifyPassability` in `src/net.ts`) so footprints fit. True per-tile land-type
  passability is a later pass.

## Self-test (headless determinism check)

Two ways to run the identical scripted 600-tick scenario — deploy an MCV, produce
and place a power plant through the real `readyToPlace` flow (with a `SetCredits`
cheat), and move the other MCV. Both print the terminal world hash; because the sim
is deterministic and the scenario is closed, **both print the same hash**.

**In the browser** — append `?selftest=1` and read the console (and the on-page
banner):

```
http://localhost:5173/?selftest=1&map=Dustbowl
# console: SELFTEST PASS tick=600 hash=0x........ :: ...
```

**In Node** — against a running dev server (needs `RA2_DIR` so the server can serve
`/assets/rules` + `/assets/map`):

```bash
# with the dev server already running (see "Run it"):
node apps/client/dev/selftest.mjs [mapName] [baseUrl]
# e.g.
node apps/client/dev/selftest.mjs Dustbowl http://localhost:5173
# -> SELFTEST PASS tick=600 hash=0x0387b7ae :: players=2 entities=3 deployed=true ...
```

`dev/selftest.mjs` fetches the rules + map JSON from the dev server and runs the
scenario in Node using only `@vanguard/sim` (no DOM/WebGL), mirroring
`src/selftest.ts` + `src/sim.ts` exactly. It exits non-zero on failure, so it doubles
as a smoke test in CI-style scripting.

## Layout

```
apps/client/
  dev/            Stage-1 asset middleware (assetPlugin.ts) + serialize.ts + selftest.mjs
  src/
    main.ts       bootstrap: fetch assets -> build World -> start loop -> wire HUD/controls
    net.ts        fetch/rebuild rules + map JSON; densify passability
    assets.ts     build the render asset bundle (terrain + sprite atlases + house colors)
    sim.ts        World setup (spawn MCVs at waypoints) + read-only WorldView adapter
    loop.ts       fixed-timestep loop + the sim-isolation hash guardrail
    controls.ts   mouse/keyboard -> typed orders; selection; placement mode
    hud.ts        DOM HUD (credits/power/selection/sidebar/event feed)
    ghost.ts      placement-ghost overlay (green/red per checkPlacement cell)
    selftest.ts   the shared 600-tick scripted scenario (browser ?selftest=1)
    style.css     HUD styling
```
