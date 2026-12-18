// harvesterDockTrap.selfplay.test.ts — the HARD bot must never wall in its refinery docks.
// ============================================================================
// Regression probe (verifier-reproduced P1): the hard bot's placement ring scan
// (baseBuilder.findPlacementAnchor) packed buildings so tightly around the base that a
// placement could remove the LAST reachable approach to an own refinery's dock cell.
// Reproduced on the selfPlay harness (seed 0x5150, hard vs hard, 8000 ticks): a refinery's
// dock ended FULLY ENCLOSED by adjacent building footprints — a harvester docked there is
// permanently trapped inside the base ring, and with a single refinery the whole
// harvest->unload->credits loop dies (economy collapses to 0 credits).
//
// The fix (baseBuilder.blocksRefineryDockApproach) rejects any candidate anchor whose
// footprint covers the DOCK APPROACH RING — the cells within Chebyshev distance 1 of an own
// refinery's dock cell — so the dock always keeps its adjacent approach cells open.
//
// This probe re-runs the exact reproducing scenario and asserts:
//   1. DOCK-OPEN INVARIANT — at the end of the run, EVERY live refinery keeps at least one
//      free (passable, building-free) cell adjacent to its dock. Pre-fix this fails: the
//      probe run walls a dock in completely.
//   2. INCOME KEEPS FLOWING — unload deposits (positive CreditsChanged) land in the FINAL
//      3000-tick window (after the base ring is fully built), and a healthy number landed
//      over the whole run, with credits > 0 at the end.
// Deterministic: fixed seeds, no wall-clock; the same harness constants as selfPlay.test.ts.

import { describe, it, expect } from 'vitest';
import {
  createWorld,
  advance,
  Terrain,
  OrderKind,
  withOrderIndices,
  dockCellFor,
  getBuildingDef,
  type World,
  type SimMapData,
  type SimGameRules,
} from '@vanguard/sim';
import { parseIni, AiDb } from '@vanguard/formats';

import { buildFixtureRules } from '../fixture.js';
import { createBot, type Bot } from './bot.js';

/** Probe length: long enough for both hard bots' full build-out + sustained harvesting. */
const TICKS = 8000;
/** Income observed in the final window proves the loop still runs AFTER the ring closes. */
const LATE_WINDOW_START = TICKS - 3000;
const MAP_SIZE = 64;
const P0_SPAWN = { x: 12, y: 12 };
const P1_SPAWN = { x: 50, y: 50 };
const P0_SEED = 0x51501;
const P1_SEED = 0x51502;
const WORLD_SEED = 0x5150; // the seed the dock trap was reproduced under
const STARTING_CREDITS = 30000;
const BUILD_SPEED_FX = Math.round(0.15 * 65536);
/** Minimum unload deposits (positive p0 CreditsChanged events) over the whole run. */
const MIN_TOTAL_DEPOSITS = 100;

const AIMD = [
  '[TaskForces]', '0=TF_RHINO',
  '[ScriptTypes]', '0=SC_ATTACK',
  '[TeamTypes]', '0=TEAM_RHINO',
  '[TF_RHINO]', 'Name=2 Rhino', 'Group=-1', '0=2,HTNK',
  '[SC_ATTACK]', 'Name=Attack Base', '0=3,0',
  '[TEAM_RHINO]', 'Name=Soviet Armor', 'TaskForce=TF_RHINO', 'Script=SC_ATTACK', 'Priority=5', 'Max=3', 'TechLevel=1',
  '',
].join('\n');

function makeWorld(rules: SimGameRules): World {
  const cells = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(Terrain.Clear);
  const ore = new Uint16Array(MAP_SIZE * MAP_SIZE).fill(12);
  const map: SimMapData = { width: MAP_SIZE, height: MAP_SIZE, cells };
  const world = createWorld({
    map, seed: WORLD_SEED, playerCount: 2, startingCredits: STARTING_CREDITS, rules, oreByCell: ore,
  });
  const mcvHp = rules.units.get('SMCV')?.strength ?? 1000;
  advance(world, withOrderIndices([
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: P0_SPAWN.x, cellY: P0_SPAWN.y, facing: 0, hp: mcvHp },
    { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: P1_SPAWN.x, cellY: P1_SPAWN.y, facing: 32768, hp: mcvHp },
  ]));
  return world;
}

interface ProbeResult {
  world: World;
  /** Per-player count of positive CreditsChanged events (unload deposits), whole run. */
  totalDeposits: [number, number];
  /** Per-player deposits in the final window (tick >= LATE_WINDOW_START). */
  lateDeposits: [number, number];
}

/** Run hard-vs-hard for {@link TICKS}, counting each side's harvest income events. */
function runProbe(): ProbeResult {
  const rules = buildFixtureRules({ buildSpeedFx: BUILD_SPEED_FX });
  const world = makeWorld(rules);
  const b0: Bot = createBot({ playerIndex: 0, seed: P0_SEED, rules, aiDb: AiDb.build(parseIni(AIMD)), aiProfile: 'hard' });
  const b1: Bot = createBot({ playerIndex: 1, seed: P1_SEED, rules, aiDb: AiDb.build(parseIni(AIMD)), aiProfile: 'hard' });
  const totalDeposits: [number, number] = [0, 0];
  const lateDeposits: [number, number] = [0, 0];
  // Absolute events cursor: the log is front-bounded (drop-from-front), so track the absolute
  // index (eventsDropped + i) and scan only what was appended each tick.
  let evAbs = world.events.length + world.eventsDropped;
  for (let t = 0; t < TICKS; t++) {
    advance(world, [...b0.onTick(world), ...b1.onTick(world)]);
    const dropped = world.eventsDropped;
    for (let i = Math.max(evAbs - dropped, 0); i < world.events.length; i++) {
      const ev = world.events[i]!;
      if (ev.kind !== 'CreditsChanged') continue;
      const m = /^p([01]) \+/.exec(ev.detail);
      if (m === null) continue;
      const p = Number(m[1]) as 0 | 1;
      totalDeposits[p]++;
      if (t >= LATE_WINDOW_START) lateDeposits[p]++;
    }
    evAbs = world.events.length + dropped;
  }
  return { world, totalDeposits, lateDeposits };
}

/**
 * The DOCK-OPEN INVARIANT: every live refinery has at least one adjacent-to-dock cell that is
 * OUTSIDE its own footprint, in-bounds, passable, and free of building occupancy — i.e. a
 * harvester can still drive up to the dock. (Resting units do not count as blockage: they move.)
 */
function walledInRefineries(world: World): string[] {
  const bad: string[] = [];
  const occ = world.game.global.occupancy;
  for (const e of world.entities.valuesInOrder()) {
    const name = world.types.nameOf(e.typeId);
    const def = name !== undefined ? getBuildingDef(world.rules, name) : undefined;
    if (def === undefined || !def.isRefinery) continue;
    const dock = dockCellFor(def, e.cellX, e.cellY);
    const fx1 = e.cellX + def.foundation.w - 1;
    const fy1 = e.cellY + def.foundation.h - 1;
    let open = false;
    for (let dy = -1; dy <= 1 && !open; dy++) {
      for (let dx = -1; dx <= 1 && !open; dx++) {
        if (dx === 0 && dy === 0) continue;
        const x = dock.x + dx;
        const y = dock.y + dy;
        // Skip cells inside the refinery's own footprint (they carry its own occupancy).
        if (x >= e.cellX && x <= fx1 && y >= e.cellY && y <= fy1) continue;
        if (!world.inBounds(x, y) || !world.isPassable(x, y)) continue;
        if ((occ[y * MAP_SIZE + x] as number) !== 0) continue;
        open = true;
      }
    }
    if (!open) bad.push(`refinery #${e.id} (p${e.owner}) dock ${dock.x},${dock.y} walled in`);
  }
  return bad;
}

describe('hard bot base placement never traps its own harvester (dock approach kept open)', () => {
  it(`seed 0x5150 hard-vs-hard: docks stay approachable and income flows through ${TICKS} ticks`, () => {
    const r = runProbe();
    // 1. DOCK-OPEN INVARIANT — pre-fix the packed base ring fully encloses a refinery dock.
    expect(walledInRefineries(r.world), 'every refinery dock keeps a free approach cell').toEqual([]);
    // 2. INCOME KEEPS FLOWING for BOTH bots, including AFTER the base ring is fully built.
    for (const p of [0, 1] as const) {
      expect(r.totalDeposits[p], `p${p} unload deposits over the whole run`).toBeGreaterThanOrEqual(MIN_TOTAL_DEPOSITS);
      expect(r.lateDeposits[p], `p${p} income events after tick ${LATE_WINDOW_START}`).toBeGreaterThan(0);
      expect(r.world.players[p]!.credits, `p${p} credits at end of run`).toBeGreaterThan(0);
    }
  });
});
