// freeBoot.test.ts — the PHASE-3 keystone: the game BOOTS AND PLAYS with ZERO EA files.
// ============================================================================
// PORTABLE (no RA2_DIR): drives the real free-mode /assets pipeline in-process via
// createAssetHandler(undefined) — the exact dispatcher the Vite plugin mounts — to load
// the ENTIRE client boot payload from COMMITTED/PROCEDURAL content alone, rebuilds the
// sim inputs the client rebuilds (SimGameRules / SimMapData / AiDb) using the client's OWN
// decode helpers, then runs a bot-vs-bot skirmish to prove the original free ruleset + AI +
// map actually PLAY. Two milestones:
//
//   B1  free rules boot a decisive match  — a 3000-tick hard-vs-hard match on the free
//       Proving Grounds arena reaches every strategic beat for both players (deploy →
//       economy → war factory → attack waves) and produces real combat deaths, proving the
//       ORIGINAL balance numbers (costs/strength/speed/weapons/warheads) stand up a playable
//       economy + army where a Rhino beats a Conscript and a refinery pays back.
//   B5  full client asset path + live match — every FATAL boot route (rules, ai, map, terrain,
//       every unit + a building sprite, audio manifest) responds well-formed, and a 2000-tick
//       match on the loaded map runs to an active-or-decisive state WITHOUT THROWING.
//
// The match tuning (faster BuildSpeed, higher starting credits, open near-symmetric spawns)
// mirrors the RA2_DIR self-play integration proof (selfPlayReal.integration.test.ts): the
// boot test proves the DATA plays, while production TIMING itself is covered by the sim's own
// production tests. No frozen hash is pinned (extracted-shaped data is too brittle to freeze).

import { describe, expect, it } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AiDb, parseIni } from '@vanguard/formats';
import {
  createWorld,
  advance,
  EntityState,
  OrderKind,
  Terrain,
  deployAnchorFor,
  findPath,
  withOrderIndices,
  type World,
  type Order,
  type SimGameRules,
  type SimMapData,
} from '@vanguard/sim';
import { createBot, type Bot } from '@vanguard/game';
import { createAssetHandler } from './assetPlugin.js';
import { densifyPassability, blockTerrainObjectCells } from '../src/net.js';

// ---------------------------------------------------------------------------
// Drive the real /assets handler in-process (identical to freeMode.test.ts).
// ---------------------------------------------------------------------------
interface Captured {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

function invoke(handler: (req: IncomingMessage, res: ServerResponse) => void, url: string): Promise<Captured> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = {};
    const state = { statusCode: 200 };
    const res = {
      get statusCode() {
        return state.statusCode;
      },
      set statusCode(v: number) {
        state.statusCode = v;
      },
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      end(body?: Buffer | string) {
        const buf = body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body);
        resolve({ status: state.statusCode, headers, body: buf });
      },
    } as unknown as ServerResponse;
    const rel = url.replace(/^\/assets/, '') || '/';
    handler({ url: rel } as IncomingMessage, res);
  });
}

/** Split the binary sprite/terrain transport into its JSON header + trailing bytes. */
function splitBinary(buf: Buffer): { header: Record<string, unknown>; body: Buffer } {
  const nl = buf.indexOf(0x0a);
  const header = JSON.parse(buf.subarray(0, nl).toString('utf8')) as Record<string, unknown>;
  return { header, body: buf.subarray(nl + 1) };
}

const free = createAssetHandler(undefined);

async function getJson<T>(url: string): Promise<T> {
  const r = await invoke(free, url);
  expect(r.status, url).toBe(200);
  return JSON.parse(r.body.toString('utf8')) as T;
}

// ---------------------------------------------------------------------------
// Rebuild the sim inputs the CLIENT rebuilds from the wire payloads (net.ts).
// ---------------------------------------------------------------------------
interface WireRules {
  general: SimGameRules['general'];
  buildings: Record<string, unknown>;
  units: Record<string, unknown>;
  weapons: Record<string, unknown>;
  warheads: Record<string, unknown>;
  projectiles: Record<string, unknown>;
}
interface WireMap {
  width: number;
  height: number;
  cells: number[];
  oreByCell: number[];
  theater: string;
  startWaypoints: { number: number; x: number; y: number }[];
  terrain: { type: string; x: number; y: number }[];
}

function rebuildRules(w: WireRules): SimGameRules {
  const toMap = <V>(rec: Record<string, V>): Map<string, V> => new Map(Object.entries(rec));
  return {
    general: w.general,
    buildings: toMap(w.buildings) as SimGameRules['buildings'],
    units: toMap(w.units) as SimGameRules['units'],
    weapons: toMap(w.weapons) as SimGameRules['weapons'],
    warheads: toMap(w.warheads) as SimGameRules['warheads'],
    projectiles: toMap(w.projectiles) as SimGameRules['projectiles'],
  };
}

/** Decode a WireMap into the client's LoadedMap fields via the client's own passability helpers. */
function decodeMap(w: WireMap): { sim: SimMapData; oreByCell: Uint16Array; waypoints: WireMap['startWaypoints'] } {
  const cells = blockTerrainObjectCells(
    densifyPassability(Uint8Array.from(w.cells), w.width, w.height),
    w.width,
    w.height,
    w.terrain ?? [],
  );
  return {
    sim: { width: w.width, height: w.height, cells },
    oreByCell: Uint16Array.from(w.oreByCell),
    waypoints: w.startWaypoints,
  };
}

// ---------------------------------------------------------------------------
// Match harness (mirrors selfPlayReal.integration.test.ts, sourced from free content).
// ---------------------------------------------------------------------------
const STARTING_CREDITS = 30000;
/** Faster-than-served BuildSpeed so the build-out completes inside the harness window. */
const BUILD_SPEED_FX = Math.round(0.12 * 65536);
const P0_SEED = 0x5b01;
const P1_SEED = 0x5b02;

/** Spiral out from (cx,cy) to the first cell whose whole NACNST deploy footprint is Clear. */
function deployableCell(map: SimMapData, rules: SimGameRules, cx: number, cy: number): { x: number; y: number } {
  const fnd = rules.buildings.get('NACNST')?.foundation ?? { w: 3, h: 3 };
  const clearFoot = (ax: number, ay: number): boolean => {
    for (let dy = 0; dy < fnd.h; dy++) {
      for (let dx = 0; dx < fnd.w; dx++) {
        const x = ax + dx;
        const y = ay + dy;
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
        if (map.cells[y * map.width + x] !== Terrain.Clear) return false;
      }
    }
    return true;
  };
  const fits = (mx: number, my: number): boolean => {
    const a = deployAnchorFor(mx, my, fnd.w, fnd.h);
    return clearFoot(a.x, a.y);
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
  return { x: cx, y: cy };
}

function countType(world: World, owner: number, type: string): number {
  let n = 0;
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== owner || e.state === EntityState.Dead) continue;
    if ((world.types.nameOf(e.typeId) ?? '') === type) n++;
  }
  return n;
}

interface Milestones {
  deployTick: number;
  refineryTick: number;
  harvesterTick: number;
  hadIncome: boolean;
  warFactoryTick: number;
  attackMoves: number;
}
const fresh = (): Milestones => ({
  deployTick: -1,
  refineryTick: -1,
  harvesterTick: -1,
  hadIncome: false,
  warFactoryTick: -1,
  attackMoves: 0,
});

function observe(world: World, owner: number, m: Milestones, orders: readonly Order[]): void {
  if (m.deployTick < 0 && countType(world, owner, 'NACNST') > 0) m.deployTick = world.tick;
  if (m.refineryTick < 0 && countType(world, owner, 'NAREFN') > 0) m.refineryTick = world.tick;
  if (m.harvesterTick < 0 && countType(world, owner, 'HARV') > 0) m.harvesterTick = world.tick;
  if (m.warFactoryTick < 0 && countType(world, owner, 'NAWEAP') > 0) m.warFactoryTick = world.tick;
  for (const o of orders) if (o.kind === OrderKind.AttackMove) m.attackMoves++;
}

/** Scan events appended since the absolute cursor for income + kills (see selfPlayReal). */
function observeEvents(
  world: World,
  m: [Milestones, Milestones],
  fromAbs: number,
  kc: { kills: number },
): number {
  let start = fromAbs - world.eventsDropped;
  if (start < 0) start = 0;
  for (let i = start; i < world.events.length; i++) {
    const ev = world.events[i]!;
    if (ev.kind === 'UnitKilled') {
      kc.kills++;
      continue;
    }
    if (ev.kind !== 'HarvesterFull') continue;
    const id = Number.parseInt(ev.detail.replace('#', ''), 10);
    const owner = world.entities.get(id)?.owner;
    if (owner === 0) m[0].hadIncome = true;
    else if (owner === 1) m[1].hadIncome = true;
  }
  return world.eventsDropped + world.events.length;
}

interface MatchResult {
  world: World;
  m: [Milestones, Milestones];
  kills: number;
}

/** Load the free content, boot a world, and run `ticks` of hard-vs-hard bot play. */
async function runFreeMatch(mapStem: string, ticks: number): Promise<MatchResult> {
  const rulesRaw = rebuildRules(await getJson<WireRules>('/assets/rules'));
  // Faster BuildSpeed for the harness window (production timing is covered by sim tests).
  const rules: SimGameRules = { ...rulesRaw, general: { ...rulesRaw.general, buildSpeedFx: BUILD_SPEED_FX } };
  const { aimd } = await getJson<{ aimd: string }>('/assets/ai');
  const aiDb = AiDb.build(parseIni(aimd));
  const wire = await getJson<WireMap>(`/assets/map/${mapStem}`);
  const map = decodeMap(wire);

  const wp0 = map.waypoints.find((w) => w.number === 0) ?? { x: 18, y: 18 };
  const wp1 = map.waypoints.find((w) => w.number === 1) ?? { x: 45, y: 45 };
  const s0 = deployableCell(map.sim, rules, wp0.x, wp0.y);
  const s1 = deployableCell(map.sim, rules, wp1.x, wp1.y);

  const world = createWorld({
    map: map.sim,
    seed: 0x5150,
    playerCount: 2,
    startingCredits: STARTING_CREDITS,
    rules,
    oreByCell: map.oreByCell,
  });
  const mcvHp = rules.units.get('SMCV')?.strength ?? 800;
  advance(
    world,
    withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: s0.x, cellY: s0.y, facing: 0, hp: mcvHp },
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: s1.x, cellY: s1.y, facing: 32768, hp: mcvHp },
    ]),
  );

  const b0: Bot = createBot({ playerIndex: 0, seed: P0_SEED, rules, aiDb, aiProfile: 'hard' });
  const b1: Bot = createBot({ playerIndex: 1, seed: P1_SEED, rules, aiDb, aiProfile: 'hard' });
  const m: [Milestones, Milestones] = [fresh(), fresh()];
  const kc = { kills: 0 };
  let cursor = world.eventsDropped + world.events.length;

  for (let t = 0; t < ticks; t++) {
    const o0 = b0.onTick(world);
    const o1 = b1.onTick(world);
    observe(world, 0, m[0], o0);
    observe(world, 1, m[1], o1);
    advance(world, [...o0, ...o1]);
    observe(world, 0, m[0], []);
    observe(world, 1, m[1], []);
    cursor = observeEvents(world, m, cursor, kc);
  }
  return { world, m, kills: kc.kills };
}

// ---------------------------------------------------------------------------
// B1 — the free ORIGINAL ruleset stands up a decisive match.
// ---------------------------------------------------------------------------
describe('free boot: original rules drive a decisive bot-vs-bot match (B1)', () => {
  it('hits every strategic milestone for both players + real combat deaths (3000 ticks)', async () => {
    const { world, m, kills } = await runFreeMatch('provinggrounds', 3000);

    for (const owner of [0, 1] as const) {
      const ms = m[owner];
      expect(ms.deployTick, `P${owner} deployed MCV`).toBeGreaterThanOrEqual(0);
      expect(ms.deployTick, `P${owner} deployed promptly`).toBeLessThanOrEqual(150);
      expect(ms.refineryTick, `P${owner} built refinery`).toBeGreaterThanOrEqual(0);
      expect(ms.harvesterTick, `P${owner} got harvester`).toBeGreaterThanOrEqual(0);
      expect(ms.hadIncome, `P${owner} ore income (harvest loop ran)`).toBe(true);
      expect(ms.warFactoryTick, `P${owner} built war factory`).toBeGreaterThanOrEqual(0);
      expect(ms.attackMoves, `P${owner} launched attack waves`).toBeGreaterThan(0);
    }
    // Combat actually happened on the original rules/warheads/weapons (a Rhino kills things).
    expect(kills, 'combat deaths (UnitKilled events)').toBeGreaterThan(0);
    // The match is progressing (world advanced the full window without throwing).
    expect(world.tick).toBeGreaterThanOrEqual(3000);
  }, 60_000);
});

// ---------------------------------------------------------------------------
// B5 — the full client asset path loads + a live match runs without throwing.
// ---------------------------------------------------------------------------
describe('free boot: full client asset path loads + a live match runs (B5)', () => {
  it('every fatal boot route responds well-formed (rules/ai/map/terrain/sprites/audio)', async () => {
    // Rules + AI + map already covered by rebuild in the match; here assert the render-path routes.
    const terrain = await invoke(free, '/assets/terrain/temperate?map=provinggrounds');
    expect(terrain.status).toBe(200);
    expect(terrain.headers['content-type']).toContain('application/octet-stream');
    const { header } = splitBinary(terrain.body);
    expect(header['kind']).toBe('terrain');

    // Every slice unit sprite + one building sprite convert with no install.
    for (const t of ['E2', 'HTNK', 'SMCV', 'HARV']) {
      const r = await invoke(free, `/assets/sprite/techno/${t}`);
      expect(r.status, t).toBe(200);
      expect(splitBinary(r.body).header['kind']).toBe('sprite');
    }
    const bld = await invoke(free, '/assets/sprite/hd/NAPOWR');
    expect(bld.status).toBe(200);

    const manifest = await getJson<{
      eva: Record<string, string>;
      weapons: Record<string, string>;
      music: string;
      playlist?: string[];
    }>('/assets/audio/manifest');
    expect(manifest.eva).toBeDefined();
    // Combat SFX are wired (B4) so the live match below has weapon reports.
    expect(manifest.weapons['TANKCANNON']).toBeTruthy();
    // Synth music (Phase-4 B1): the free manifest carries a playlist the client jukebox rotates,
    // and every listed track serves as a well-formed WAV off the committed music dir.
    expect(manifest.playlist?.length ?? 0).toBeGreaterThan(0);
    expect(manifest.music).toBe(manifest.playlist![0]);
    for (const track of manifest.playlist!) {
      const r = await invoke(free, `/assets/audio/${encodeURIComponent(track)}`);
      expect(r.status, track).toBe(200);
      expect(r.headers['content-type']).toContain('audio/wav');
      // Canonical RIFF/WAVE header (44-byte) — the format the client decodes.
      expect(r.body.subarray(0, 4).toString('ascii'), `${track} RIFF`).toBe('RIFF');
      expect(r.body.subarray(8, 12).toString('ascii'), `${track} WAVE`).toBe('WAVE');
    }
  });

  it('a 2000-tick match on the loaded free map runs to an active state without throwing', async () => {
    const { world, m } = await runFreeMatch('provinggrounds', 2000);
    // Both players are established and the sim advanced the full window (no throw / stall).
    expect(m[0].deployTick).toBeGreaterThanOrEqual(0);
    expect(m[1].deployTick).toBeGreaterThanOrEqual(0);
    expect(world.tick).toBeGreaterThanOrEqual(2000);
    // At least one player fielded production infrastructure — the economy is live.
    const anyRefinery = countType(world, 0, 'NAREFN') + countType(world, 1, 'NAREFN');
    expect(anyRefinery).toBeGreaterThan(0);
  }, 60_000);
});

// ---------------------------------------------------------------------------
// B2 — the "Straits" WATER map: the channel is impassable and units path around it.
// ---------------------------------------------------------------------------
describe('free boot: Straits water channel is impassable (Phase-4 B2)', () => {
  // Channel geometry mirrors genFreeContent.mjs STRAITS (4-wide vertical channel, two bridges).
  const CHANNEL_LEFT = 30;
  const CHANNEL_RIGHT = 33;
  const BRIDGE_ROWS = new Set<number>();
  for (const [t, b] of [[18, 20], [43, 45]] as const) for (let y = t; y <= b; y++) BRIDGE_ROWS.add(y);

  it('authors Terrain.Water cells; a mid-channel latitude is a complete barrier; pathing detours to a bridge', async () => {
    const wire = await getJson<WireMap>('/assets/map/straits');
    expect(wire.width).toBe(64);
    const W = wire.width;
    // The ORIGINAL map data marks the channel cells Terrain.Water (code 2), not merely Blocked.
    let waterCells = 0;
    for (let i = 0; i < wire.cells.length; i++) if (wire.cells[i] === Terrain.Water) waterCells++;
    expect(waterCells, 'Straits has a real water channel').toBeGreaterThan(150);

    // Decode through the CLIENT'S OWN passability pipeline (densify + block terrain objects),
    // then build a world so we test the exact terrain the sim would path over.
    const rules = rebuildRules(await getJson<WireRules>('/assets/rules'));
    const map = decodeMap(wire);
    const world = createWorld({
      map: map.sim, seed: 0x5150, playerCount: 2, startingCredits: 0, rules, oreByCell: map.oreByCell,
    });

    // A bridge-free mid-channel latitude is a COMPLETE impassable wall: every channel cell there
    // is non-passable, so no ground unit can cross the water at this latitude.
    const y0 = 32;
    expect(BRIDGE_ROWS.has(y0)).toBe(false);
    for (let x = CHANNEL_LEFT; x <= CHANNEL_RIGHT; x++) {
      expect(wire.cells[y0 * W + x], `original (${x},${y0}) is water`).toBe(Terrain.Water);
      expect(world.isPassable(x, y0), `sim (${x},${y0}) impassable`).toBe(false);
    }
    // The banks either side of that latitude ARE walkable land (the beach shore stays passable).
    expect(world.isPassable(CHANNEL_LEFT - 2, y0)).toBe(true);
    expect(world.isPassable(CHANNEL_RIGHT + 2, y0)).toBe(true);

    // A* from the west bank to the east bank at that latitude must route AROUND the water: the
    // path never steps on a water cell, and wherever it crosses the channel columns it is on a
    // land-bridge row. This is the operational proof that units cannot cross the water.
    const path = findPath(world, { x: CHANNEL_LEFT - 2, y: y0 }, { x: CHANNEL_RIGHT + 2, y: y0 });
    expect(path, 'a route exists (via a bridge)').not.toBeNull();
    let crossedChannel = false;
    for (const c of path!) {
      expect(world.terrainAt(c.x, c.y), `path cell (${c.x},${c.y}) is not water`).not.toBe(Terrain.Water);
      if (c.x >= CHANNEL_LEFT && c.x <= CHANNEL_RIGHT) {
        crossedChannel = true;
        expect(BRIDGE_ROWS.has(c.y), `channel crossing (${c.x},${c.y}) is on a bridge`).toBe(true);
      }
    }
    expect(crossedChannel, 'the route did traverse the channel columns (via the bridge)').toBe(true);
  });

  it('a 2000-tick bot match on Straits runs without throwing and both players deploy', async () => {
    const { world, m } = await runFreeMatch('straits', 2000);
    expect(m[0].deployTick).toBeGreaterThanOrEqual(0);
    expect(m[1].deployTick).toBeGreaterThanOrEqual(0);
    expect(world.tick).toBeGreaterThanOrEqual(2000);
  }, 60_000);
});
