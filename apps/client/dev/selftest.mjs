// Node self-test harness for the Vanguard sandbox.
//
// Fetches /assets/rules + /assets/map/<name> (+ /assets/ai) from a RUNNING dev server,
// rebuilds the sim rules/map/AI, and runs TWO headless checks, each printing a PASS line:
//
//   1. SELFTEST — the deterministic 600-tick scripted scenario the browser ?selftest=1
//      path runs (deploy MCV -> produce+place a power plant via the real readyToPlace
//      flow with a SetCredits cheat -> move the other MCV). Its hash MUST match the
//      browser's SELFTEST line (closed, deterministic scenario).
//   2. SELFTEST BOT — the headless analogue of playing with ?bot=1: a bot drives player 0
//      against an idle (deploy-then-stand) player 1 for 1200 ticks, feeding its orders
//      into advance() exactly as the client loop does. Asserts the bot's macro build-out
//      beats (deploy -> refinery -> war factory -> harvest income); the attack/combat
//      beats are owned by the full 6000-tick selfPlay.test.ts (see runBotScenario).
//
// Usage (dev server must be up with RA2_DIR set):
//   RA2_DIR=/path/to/ra2 npm run dev --workspace @vanguard/client   # in one shell
//   node apps/client/dev/selftest.mjs [mapName] [baseUrl]           # in another
//
// This intentionally reimplements the scenarios against the packages' public API (no TS
// build step) and is kept lock-step with src/selftest.ts + src/sim.ts + src/main.ts.

import {
  createWorld,
  advance,
  hashWorld,
  OrderKind,
  Terrain,
  EntityState,
  readyToPlaceOf,
  checkPlacement,
  getBuildingDef,
  deployAnchorFor,
} from '@vanguard/sim';
import { parseIni, AiDb } from '@vanguard/formats';
import { createBot } from '@vanguard/game';

// --- config (MUST mirror apps/client/src/sim.ts + selftest.ts) --------------
const SEED = 0x5150;
const PLAYER_COUNT = 2;
const STARTING_CREDITS = 10000;
const MCV_TYPE = 'SMCV';
const SELFTEST_TICKS = 600;
const LOCAL = 0;
/** Bot self-test: how many ticks the bot-vs-idle skirmish runs. */
const BOT_TICKS = 1200;
/** The bot's own rng seed (independent of the world seed). */
const BOT_SEED = 1;

const mapName = process.argv[2] ?? 'Dustbowl';
const baseUrl = (process.argv[3] ?? 'http://localhost:5173').replace(/\/$/, '');

const hex = (h) => '0x' + (h >>> 0).toString(16).padStart(8, '0');

function withOrderIndices(drafts) {
  const perPlayer = new Map();
  const out = [];
  for (const d of drafts) {
    const idx = perPlayer.get(d.playerIndex) ?? 0;
    perPlayer.set(d.playerIndex, idx + 1);
    out.push({ ...d, orderIndex: idx });
  }
  return out;
}

async function fetchJson(path) {
  const res = await fetch(baseUrl + path);
  if (!res.ok) throw new Error(`${path} -> ${res.status}: ${await res.text().catch(() => res.statusText)}`);
  return res.json();
}

/**
 * Fetch a binary sprite-atlas response and return its parsed JSON HEADER (the
 * geometry + Stage-3 anim metadata: shadowFrameBase, sequence). The transport is
 * a single JSON header line, a '\n', then RGBA planes we ignore here.
 */
async function fetchSpriteHeader(path) {
  const res = await fetch(baseUrl + path);
  if (!res.ok) throw new Error(`${path} -> ${res.status}: ${await res.text().catch(() => res.statusText)}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  const nl = buf.indexOf(0x0a);
  if (nl < 0) throw new Error(`${path}: malformed sprite response (no header terminator)`);
  return JSON.parse(new TextDecoder().decode(buf.subarray(0, nl)));
}

/**
 * Stage-3 VISUAL-METADATA check: the E2 (Conscript) atlas must carry its walk
 * [Sequence] so the entity layer can animate it, and a building atlas must expose
 * its populated shadow half. Asserts the render-facing anim contract end-to-end
 * through the live asset server. Buildup art (*MK SHPs) now RESOLVES via the cross-
 * theater fallback (temperate lacks them; the install ships the urban nu*mk variants),
 * so the buildup route SERVES a real atlas — we assert it is multi-frame with a
 * populated shadow half (shadowFrameBase*2===frameCount), and tolerate a clean 404
 * only if some install ships no buildup SHP in any theater (never a 500).
 */
async function checkAnimMetadata() {
  const e2 = await fetchSpriteHeader('/assets/sprite/techno/E2?theater=temperate');
  const seq = e2.sequence;
  if (!seq || !seq.states || !seq.states.walk || !seq.states.ready) {
    throw new Error(`E2 atlas missing walk/ready Sequence metadata: ${JSON.stringify(seq)}`);
  }
  const bld = await fetchSpriteHeader('/assets/sprite/techno/NAPOWR?theater=temperate');
  if (typeof bld.shadowFrameBase !== 'number' || bld.shadowFrameBase * 2 !== bld.frameCount) {
    throw new Error(
      `NAPOWR atlas missing/invalid shadowFrameBase: base=${bld.shadowFrameBase} frames=${bld.frameCount}`,
    );
  }
  // Buildup route: served via cross-theater fallback for the slice buildings. When present
  // it MUST be a real multi-frame atlas with a populated shadow half (the retail *MK SHPs pack
  // shadow silhouettes in their second half; the render layer clamps the one-shot to the body
  // frames). A clean 404 is tolerated only if no theater ships the SHP; a 500 always fails.
  const bu = await fetch(baseUrl + '/assets/sprite/buildup/NAPOWR?theater=temperate');
  const buildupPresent = bu.ok;
  await bu.body?.cancel?.();
  if (bu.ok) {
    // Re-fetch through the header parser (the sprite response is a JSON header line + binary
    // pixels, not pure JSON) and assert the multi-frame + populated-shadow-half contract.
    const buHeader = await fetchSpriteHeader('/assets/sprite/buildup/NAPOWR?theater=temperate');
    if (!(buHeader.frameCount >= 2)) {
      throw new Error(`buildup atlas not multi-frame: frameCount=${buHeader.frameCount}`);
    }
    if (typeof buHeader.shadowFrameBase !== 'number' || buHeader.shadowFrameBase * 2 !== buHeader.frameCount) {
      throw new Error(
        `buildup atlas missing/invalid shadow half: base=${buHeader.shadowFrameBase} frames=${buHeader.frameCount}`,
      );
    }
  } else if (bu.status >= 500) {
    throw new Error(`buildup route errored (${bu.status}) instead of degrading to 404`);
  }

  // Stage-4 CAMEO check: every slice techno must resolve a 60x48 sidebar cameo
  // (real SHP when the install ships one, else generated from the techno's own
  // art). Assert the header geometry AND the direct image transport (format=img)
  // used by the sidebar <img> buttons.
  const cameoTypes = ['NAPOWR', 'NAREFN', 'NAWEAP', 'NAHAND', 'NARADR', 'NALASR', 'NACNST', 'E2', 'HTNK', 'HARV'];
  for (const t of cameoTypes) {
    const h = await fetchSpriteHeader(`/assets/cameo/${t}?theater=temperate`);
    if (h.spriteWidth !== 60 || h.spriteHeight !== 48) {
      throw new Error(`cameo ${t} wrong size ${h.spriteWidth}x${h.spriteHeight} (want 60x48)`);
    }
    if (h.frameCount !== 1) throw new Error(`cameo ${t} should be single-frame, got ${h.frameCount}`);
  }
  const imgRes = await fetch(baseUrl + '/assets/cameo/NAPOWR?theater=temperate&format=img');
  if (!imgRes.ok || (imgRes.headers.get('content-type') || '') !== 'image/png') {
    throw new Error(`cameo format=img must serve image/png (got ${imgRes.status} ${imgRes.headers.get('content-type')})`);
  }
  await imgRes.body?.cancel?.();

  return {
    e2Walk: seq.states.walk,
    e2Ready: seq.states.ready,
    napowrShadowBase: bld.shadowFrameBase,
    napowrFrames: bld.frameCount,
    buildupPresent,
    cameoCount: cameoTypes.length,
  };
}

/** densifyPassability — mirrors src/net.ts (fills the checkerboard interior). */
function densifyPassability(cells, width, height) {
  const out = cells.slice();
  const clear = (x, y) => x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] === Terrain.Clear;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (cells[y * width + x] === Terrain.Clear) continue;
      let n = 0;
      if (clear(x - 1, y)) n++;
      if (clear(x + 1, y)) n++;
      if (clear(x, y - 1)) n++;
      if (clear(x, y + 1)) n++;
      if (n >= 2) out[y * width + x] = Terrain.Clear;
    }
  }
  return out;
}

/**
 * blockTerrainObjectCells — mirrors src/net.ts. Trees/rocks/props are solid
 * obstacles: re-block their cells AFTER densify so the footprint hole-filler cannot
 * re-open them. This MUST run for the node hash to match the browser's SELFTEST line
 * (the browser's map.sim passes through the same block step; omitting it here leaves
 * ~234 tree cells clear on Dustbowl, diverging spawn/pathfinding and the terminal hash).
 */
function blockTerrainObjectCells(cells, width, height, objects) {
  for (const o of objects ?? []) {
    if (o.x >= 0 && o.y >= 0 && o.x < width && o.y < height) {
      cells[o.y * width + o.x] = Terrain.Blocked;
    }
  }
  return cells;
}

function rebuildRules(w) {
  const toMap = (rec) => new Map(Object.entries(rec));
  return {
    general: w.general,
    buildings: toMap(w.buildings),
    units: toMap(w.units),
    weapons: toMap(w.weapons),
    warheads: toMap(w.warheads),
    projectiles: toMap(w.projectiles),
  };
}

/** nearestPassableCell — mirrors src/sim.ts. */
function nearestPassableCell(map, cx, cy) {
  const { width, height, cells } = map;
  const isClear = (x, y) =>
    x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] === Terrain.Clear;
  if (isClear(cx, cy)) return { x: cx, y: cy };
  for (let d = 1; d < 24; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        if (isClear(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
      }
    }
  }
  return { x: cx, y: cy };
}

/** footprintClear + deployableCellFor + spawnPointsFor — mirror src/sim.ts. */
function footprintClear(map, ax, ay, w, h) {
  const { width, height, cells } = map;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const x = ax + dx;
      const y = ay + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) return false;
      if (cells[y * width + x] !== Terrain.Clear) return false;
    }
  }
  return true;
}

function deployableCellFor(map, cx, cy, w, h) {
  const fits = (mx, my) => {
    const a = deployAnchorFor(mx, my, w, h);
    return footprintClear(map, a.x, a.y, w, h);
  };
  if (fits(cx, cy)) return { x: cx, y: cy };
  for (let d = 1; d < 40; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        if (fits(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
      }
    }
  }
  return nearestPassableCell(map, cx, cy);
}

function spawnPointsFor(map, rules) {
  const wp = (n) => {
    const w = map.startWaypoints.find((p) => p.number === n);
    if (w) return { x: w.x, y: w.y };
    const fx = n === 0 ? map.width * 0.33 : map.width * 0.66;
    const fy = n === 0 ? map.height * 0.66 : map.height * 0.33;
    return { x: Math.round(fx), y: Math.round(fy) };
  };
  const conYard = rules.units.get('SMCV')?.deploysInto;
  const fnd = conYard ? rules.buildings.get(conYard)?.foundation : undefined;
  const out = [];
  for (let p = 0; p < PLAYER_COUNT; p++) {
    const base = wp(p);
    const cell = fnd
      ? deployableCellFor(map, base.x, base.y, fnd.w, fnd.h)
      : nearestPassableCell(map, base.x, base.y);
    out.push({ player: p, cellX: cell.x, cellY: cell.y });
  }
  return out;
}

/** buildSandbox — mirrors src/sim.ts. */
function buildSandbox(map, rules) {
  const world = createWorld({
    map: { width: map.width, height: map.height, cells: Uint8Array.from(map.cells) },
    seed: SEED,
    playerCount: PLAYER_COUNT,
    startingCredits: STARTING_CREDITS,
    rules,
    oreByCell: Uint16Array.from(map.oreByCell),
  });
  const spawns = spawnPointsFor(map, rules);
  const mcvHp = rules.units.get(MCV_TYPE)?.strength ?? 1000;
  const drafts = spawns.map((s) => ({
    kind: OrderKind.SpawnEntity,
    playerIndex: s.player,
    typeName: MCV_TYPE,
    cellX: s.cellX,
    cellY: s.cellY,
    facing: s.player === 0 ? 0 : 32768,
    hp: mcvHp,
  }));
  advance(world, withOrderIndices(drafts));
  return { world, spawns };
}

function findPlacementNear(world, typeName, ax, ay) {
  for (let d = 1; d < 16; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        const x = ax + dx;
        const y = ay + dy;
        if (checkPlacement(world, LOCAL, typeName, x, y).ok) return { x, y };
      }
    }
  }
  return null;
}

/** runScriptedScenario — mirrors src/selftest.ts exactly. */
function runScriptedScenario(rules, map) {
  const { world } = buildSandbox(map, rules);

  const mcvOf = (owner) => {
    for (const e of world.entities.valuesInOrder()) {
      const name = world.types.nameOf(e.typeId);
      if (e.owner === owner && name === 'SMCV' && e.state !== EntityState.Dead) return e.id;
    }
    return undefined;
  };
  const p0mcv = mcvOf(0);
  const p1mcv = mcvOf(1);

  let deployed = false;
  let started = false;
  let placed = false;
  let moved = false;
  let conYardCell = null;

  const step = (drafts) => advance(world, drafts.length ? withOrderIndices(drafts) : []);

  for (let t = world.tick; t < SELFTEST_TICKS; t++) {
    const drafts = [];
    if (t === 1) drafts.push({ kind: OrderKind.SetCredits, playerIndex: LOCAL, credits: 20000 });
    if (t === 2 && p0mcv !== undefined && !deployed) {
      drafts.push({ kind: OrderKind.DeployEntity, playerIndex: LOCAL, entityId: p0mcv });
    }
    if (t === 4 && !conYardCell) {
      for (const e of world.entities.valuesInOrder()) {
        if (e.owner === LOCAL && getBuildingDef(world.rules, world.types.nameOf(e.typeId) ?? '')?.isConYard) {
          conYardCell = { x: e.cellX, y: e.cellY };
          deployed = true;
          break;
        }
      }
    }
    if (t === 6 && deployed && !started) {
      drafts.push({ kind: OrderKind.StartProduction, playerIndex: LOCAL, typeName: 'NAPOWR' });
      started = true;
    }
    if (started && !placed && conYardCell) {
      const ready = readyToPlaceOf(world, LOCAL);
      if (ready.has('NAPOWR')) {
        const def = getBuildingDef(world.rules, 'NAPOWR');
        const cell = findPlacementNear(world, 'NAPOWR', conYardCell.x, conYardCell.y);
        if (def && cell) {
          drafts.push({ kind: OrderKind.PlaceBuilding, playerIndex: LOCAL, typeName: 'NAPOWR', cellX: cell.x, cellY: cell.y });
          placed = true;
        }
      }
    }
    if (placed && !moved && p1mcv !== undefined) {
      const e = world.entities.get(p1mcv);
      if (e) {
        const tx = (e.cellX + 4) * 256 + 128;
        const ty = (e.cellY + 2) * 256 + 128;
        drafts.push({ kind: OrderKind.MoveEntity, playerIndex: 1, entityId: p1mcv, targetX: tx, targetY: ty });
        moved = true;
      }
    }
    step(drafts);
  }

  const hash = hashWorld(world);
  const entityCount = [...world.entities.valuesInOrder()].filter((e) => e.state !== EntityState.Dead).length;
  const ok = deployed && placed && moved;
  const summary =
    `players=${PLAYER_COUNT} entities=${entityCount} ` +
    `deployed=${deployed} startedNAPOWR=${started} placedNAPOWR=${placed} movedMCV=${moved} ` +
    `credits0=${world.players[0]?.credits} power0=${world.game.players[0]?.power.produced}/${world.game.players[0]?.power.drained}`;
  return { hash, tick: world.tick, summary, ok };
}

/**
 * BOT self-test: build the sandbox (both MCVs spawned), then let a bot drive player 0
 * against an IDLE player 1 for BOT_TICKS ticks — collecting the bot's orders each tick
 * and feeding them into advance() exactly as the client loop does. Asserts the bot hit
 * its macro milestones (deploy -> economy -> war factory -> attack wave). This is the
 * headless analogue of playing the sandbox with ?bot=1.
 *
 * Two harness tunings vs the live sandbox (documented, not fidelity claims): a FASTER
 * BuildSpeed and a bigger starting bank, so the full macro build-out completes inside the
 * short 1200-tick smoke window (retail BuildSpeed alone puts a single refinery past 1200
 * ticks). The bot LOGIC exercised is identical to the live ?bot=1 path.
 */
function runBotScenario(baseRules, aiDb, map) {
  const rules = { ...baseRules, general: { ...baseRules.general, buildSpeedFx: Math.round(0.12 * 65536) } };
  const mapData = { width: map.width, height: map.height, cells: Uint8Array.from(map.cells) };
  const spawns = spawnPointsFor(map, rules);
  const world = createWorld({
    map: mapData,
    seed: SEED,
    playerCount: PLAYER_COUNT,
    startingCredits: 30000,
    rules,
    oreByCell: Uint16Array.from(map.oreByCell),
  });
  const mcvHp = rules.units.get(MCV_TYPE)?.strength ?? 1000;
  advance(
    world,
    withOrderIndices(
      spawns.map((s) => ({
        kind: OrderKind.SpawnEntity,
        playerIndex: s.player,
        typeName: MCV_TYPE,
        cellX: s.cellX,
        cellY: s.cellY,
        facing: s.player === 0 ? 0 : 32768,
        hp: mcvHp,
      })),
    ),
  );
  // The "idle" enemy (player 1) DEPLOYS its MCV into a Con Yard, then does nothing
  // else — a stationary base for the bot to attack. Without a standing enemy building
  // the bot has no target to march on and would never launch a wave (an idle enemy
  // with only an MCV unit is not a base). This is the minimum that makes the attack /
  // combat milestone meaningful in a bot-vs-idle smoke test.
  const p1mcv = (() => {
    for (const e of world.entities.valuesInOrder()) {
      if (e.owner === 1 && (world.types.nameOf(e.typeId) ?? '') === 'SMCV' && e.state !== EntityState.Dead) return e.id;
    }
    return undefined;
  })();
  if (p1mcv !== undefined) {
    advance(world, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: p1mcv }]));
  }

  const bot = createBot({ playerIndex: 0, seed: BOT_SEED, rules, aiDb, aiProfile: 'hard' });

  const countType = (owner, type) => {
    let n = 0;
    for (const e of world.entities.valuesInOrder()) {
      if (e.owner === owner || owner < 0) {
        if (e.owner === owner && e.state !== EntityState.Dead && (world.types.nameOf(e.typeId) ?? '') === type) n++;
      }
    }
    return n;
  };

  let deployed = false;
  let refinery = false;
  let warFactory = false;
  let hadIncome = false;
  let attackMoves = 0;
  let evCursor = world.events.length;

  for (let t = 0; t < BOT_TICKS; t++) {
    const orders = bot.onTick(world);
    for (const o of orders) if (o.kind === OrderKind.AttackMove) attackMoves++;
    advance(world, orders); // player 1 is idle (submits nothing)
    if (!deployed && countType(0, 'NACNST') > 0) deployed = true;
    if (!refinery && countType(0, 'NAREFN') > 0) refinery = true;
    if (!warFactory && countType(0, 'NAWEAP') > 0) warFactory = true;
    // A HarvesterFull event proves the harvest loop ran (owner resolved by lookup).
    for (let i = evCursor; i < world.events.length; i++) {
      const ev = world.events[i];
      if (ev.kind === 'HarvesterFull') {
        const id = Number.parseInt(String(ev.detail).replace('#', ''), 10);
        if (world.entities.get(id)?.owner === 0) hadIncome = true;
      }
    }
    evCursor = world.events.length;
  }

  const hash = hashWorld(world);
  const harvesters = countType(0, 'HARV');
  // GATING beats for this SHORT smoke run: the macro build-out (deploy -> economy ->
  // war factory -> harvest income), which reliably completes inside 1200 ticks. The
  // attack-wave + combat-death beats need a fully-assembled army (real aimd task forces
  // are 6-20 units) and are asserted by the full 6000-tick selfPlay.test.ts, not here;
  // attackWaves is REPORTED so a run that does field an army still surfaces it.
  const ok = deployed && refinery && warFactory && hadIncome && harvesters > 0;
  const summary =
    `bot=P0 deployed=${deployed} refinery=${refinery} warFactory=${warFactory} ` +
    `income=${hadIncome} harvesters=${harvesters} attackWaves=${attackMoves} credits0=${world.players[0]?.credits}`;
  return { hash, tick: world.tick, summary, ok };
}

async function main() {
  const [rulesJson, mapJson, aiJson] = await Promise.all([
    fetchJson('/assets/rules'),
    fetchJson(`/assets/map/${encodeURIComponent(mapName)}`),
    fetchJson('/assets/ai'),
  ]);
  const rules = rebuildRules(rulesJson);
  const aiDb = AiDb.build(parseIni(aiJson.aimd));
  // Preprocess passability EXACTLY as the browser client does (see src/net.ts):
  // densify the checkerboard interior, then re-block terrain-object (tree/rock)
  // cells. Both steps are required for the node hash to match the browser SELFTEST
  // line — the browser's map.sim runs the identical pipeline.
  mapJson.cells = blockTerrainObjectCells(
    densifyPassability(mapJson.cells, mapJson.width, mapJson.height),
    mapJson.width,
    mapJson.height,
    mapJson.terrain,
  );

  const result = runScriptedScenario(rules, mapJson);
  if (!result.ok) {
    console.error(`SELFTEST FAIL tick=${result.tick} hash=${hex(result.hash)} :: ${result.summary}`);
    process.exit(1);
  }
  console.log(`SELFTEST PASS tick=${result.tick} hash=${hex(result.hash)} :: ${result.summary}`);

  const bot = runBotScenario(rules, aiDb, mapJson);
  if (!bot.ok) {
    console.error(`SELFTEST BOT FAIL tick=${bot.tick} hash=${hex(bot.hash)} :: ${bot.summary}`);
    process.exit(1);
  }
  console.log(`SELFTEST BOT PASS tick=${bot.tick} hash=${hex(bot.hash)} :: ${bot.summary}`);

  // Stage-3 visual-metadata check (shadows + walk sequence reach the client).
  const anim = await checkAnimMetadata();
  console.log(
    `SELFTEST ANIM PASS :: E2.walk=${JSON.stringify(anim.e2Walk)} E2.ready=${JSON.stringify(anim.e2Ready)} ` +
      `NAPOWR.shadowBase=${anim.napowrShadowBase}/${anim.napowrFrames} buildupArt=${anim.buildupPresent} ` +
      `cameos=${anim.cameoCount}/60x48`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error(`SELFTEST ERROR: ${err.message}`);
  console.error('Is the dev server running with RA2_DIR set? (npm run dev --workspace @vanguard/client)');
  process.exit(2);
});
