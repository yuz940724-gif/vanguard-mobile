// Headless scripted self-test — the four-system demo with NO renderer/DOM.
//
// The SAME scenario runs two ways:
//   * In the browser via ?selftest=1 (this file) — fetches rules+map from the dev
//     server, runs 600 ticks, console.logs the terminal world hash.
//   * In Node via dev/selftest.mjs — imports {runScriptedScenario} and does the
//     same against a running dev server, printing the hash. Because the sim is
//     deterministic and the scenario is closed, BOTH must print the identical hash.
//
// Scenario (exercises construction -> power -> production -> economy -> movement):
//   t0  : SetCredits 20000 (cheat) so production can complete promptly.
//   t2  : DeployEntity the player-0 MCV -> Construction Yard.
//   t6  : StartProduction NAPOWR (needs the Con Yard; charges over build ticks).
//   poll: once NAPOWR is readyToPlace, PlaceBuilding adjacent to the Con Yard.
//   then: MoveEntity the player-1 MCV a few cells (proves pathing/movement ticks).
//   run to tick 600 and hash.

import {
  advance,
  hashWorld,
  OrderKind,
  readyToPlaceOf,
  checkPlacement,
  getBuildingDef,
  EntityState,
  type World,
  type Order,
  type OrderDraft,
} from '@vanguard/sim';
import { buildSandbox, withOrderIndices, PLAYER_COUNT } from './sim.js';
import type { LoadedMap } from './net.js';
import type { SimGameRules } from '@vanguard/sim';

/** Total ticks the scenario runs before hashing. */
export const SELFTEST_TICKS = 600;
const LOCAL = 0;

/** Result of a scripted run: the final world, its hash, and a human summary. */
export interface ScenarioResult {
  readonly world: World;
  readonly hash: number;
  readonly tick: number;
  readonly summary: string;
  /** True if every scripted milestone (deploy, place, move) was observed. */
  readonly ok: boolean;
}

/** Format a 32-bit hash as 0x-prefixed hex. */
export function hex(h: number): string {
  return '0x' + (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Run the deterministic scripted scenario to {@link SELFTEST_TICKS} and return the
 * terminal state + hash. Pure over (rules, map): no DOM, no renderer, no wall clock
 * beyond the tick counter. Reusable from the browser and from Node.
 */
export function runScriptedScenario(rules: SimGameRules, map: LoadedMap): ScenarioResult {
  const { world } = buildSandbox(map, rules);

  // Find each player's MCV (spawned during buildSandbox).
  const mcvOf = (owner: number): number | undefined => {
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
  let conYardCell: { x: number; y: number } | null = null;

  const step = (drafts: OrderDraft[]): void => {
    const orders: Order[] = drafts.length ? withOrderIndices(drafts) : [];
    advance(world, orders);
  };

  for (let t = world.tick; t < SELFTEST_TICKS; t++) {
    const drafts: OrderDraft[] = [];

    if (t === 1) drafts.push({ kind: OrderKind.SetCredits, playerIndex: LOCAL, credits: 20000 });

    if (t === 2 && p0mcv !== undefined && !deployed) {
      drafts.push({ kind: OrderKind.DeployEntity, playerIndex: LOCAL, entityId: p0mcv });
    }

    // After deploy, record the Con Yard cell (a building owned by player 0).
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

    // Poll for NAPOWR readiness, then place it adjacent to the Con Yard.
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

    // Once placed, order the player-1 MCV to move a few cells (movement path ticks).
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
  return { world, hash, tick: world.tick, summary, ok };
}

/**
 * Find a legal placement anchor for `typeName` near an anchor cell by scanning an
 * outward ring and returning the first cell checkPlacement accepts. Deterministic.
 */
function findPlacementNear(world: World, typeName: string, ax: number, ay: number): { x: number; y: number } | null {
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

/** Browser entry: fetch assets from the dev server, run the scenario, log the hash. */
export async function runSelftest(): Promise<void> {
  const { fetchRules, fetchMap } = await import('./net.js');
  const { currentMapName } = await import('./assets.js');
  try {
    const [rules, map] = await Promise.all([fetchRules(), fetchMap(currentMapName())]);
    const result = runScriptedScenario(rules, map);
    if (result.ok) {
      console.log(`SELFTEST PASS tick=${result.tick} hash=${hex(result.hash)} :: ${result.summary}`);
    } else {
      console.error(`SELFTEST FAIL tick=${result.tick} hash=${hex(result.hash)} :: ${result.summary}`);
    }
    const el = document.getElementById('boot');
    if (el) {
      el.className = result.ok ? 'boot' : 'boot err';
      el.textContent =
        (result.ok ? 'SELFTEST PASS ' : 'SELFTEST FAIL ') +
        `tick=${result.tick} hash=${hex(result.hash)}\n${result.summary}`;
    }
  } catch (err) {
    console.error(`SELFTEST ERROR: ${(err as Error).message}`);
    const el = document.getElementById('boot');
    if (el) {
      el.className = 'boot err';
      el.textContent = `SELFTEST ERROR: ${(err as Error).message}`;
    }
  }
}
