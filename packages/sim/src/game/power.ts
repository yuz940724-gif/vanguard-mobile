// Power ledger — recompute each player's produced/drained power from their live
// buildings and derive the low-power flag.
//
// SCOPE (Stage 3 of the game layer, part 1)
// -----------------------------------------
// A player's power balance is a pure FUNCTION of the buildings they currently own:
// each building def carries a signed `power` (vanilla `Power=`), positive = output,
// negative = draw. This module recomputes that balance from scratch every tick (see
// RECOMPUTE-VS-INCREMENTAL below) and writes it into two mirrored places:
//   * world.game.players[i].power.{produced,drained,isLowPower}  (game-layer view)
//   * world.players[i].{powerProduced,powerDrained}              (base Player mirror)
// Both are already hashed (state.ts / world.ts), so no hash-schema shift here.
//
// RECOMPUTE VS INCREMENTAL (documented choice)
// --------------------------------------------
// RA2's real engine keeps a running total and adjusts it as buildings are built,
// sold, destroyed, or damaged (low-hp buildings output reduced power). A full
// recompute each tick and an incremental running total are DETERMINISTICALLY
// EQUIVALENT as long as both sum the same set in the same order. We choose the full
// recompute because it is trivially correct (no drift, no missed edge on removal)
// and the v1 skirmish base count is tiny. Iteration is over the entity store's fixed
// insertion order, so the sum is order-stable. A later stage may switch to an
// incremental total; it must produce the identical value.
//
// FIDELITY: DAMAGED-BUILDING POWER FALLOFF
// ----------------------------------------
// Vanilla scales a power PLANT's output down as it takes damage (a building at half
// health produces roughly half its rated power, stepped by the health bar). The v1
// slice treats power output as binary — a live building contributes its full rated
// `power`, a dead one contributes nothing. This is a documented deviation; the hook
// point (per-building output) is isolated in {@link buildingPowerOutput} so a later
// stage can add the health-ratio falloff there without touching the ledger loop.
//
// LOW POWER
// ---------
// isLowPower === drained > produced. When low, production is slowed PROPORTIONALLY to
// the shortfall (see production.ts + the `powerShortFx` fraction computed here) and radar
// is gated (a later stage). The transition edges emit EVA hooks (LowPower / PowerRestored)
// so the audio/UI layer can react; see {@link recomputePower}.
//
// DETERMINISM: integer-only, no float/Date/random, ordered iteration only.

import type { World, Entity } from '../world/world.js';
import { EntityState } from '../world/world.js';
import { buildingDefOfEntity } from './construction.js';

/** SimEvent kind strings emitted by the power ledger (EVA hooks). Stable. */
export const POWER_EVENTS = {
  /** A player crossed from adequate power into low power this tick. */
  LowPower: 'LowPower',
  /** A player crossed from low power back to adequate power this tick. */
  PowerRestored: 'PowerRestored',
} as const;

/**
 * A single live building's power contribution. Positive = output, negative = draw.
 * Isolated so the FIDELITY damaged-falloff hook lives in exactly one place.
 *
 * A live building contributes its full rated `power`; a dead building contributes
 * nothing (callers skip Dead entities before reaching here, but this is defensive).
 */
export function buildingPowerOutput(world: World, e: Entity): number {
  if (e.state === EntityState.Dead) return 0;
  const def = buildingDefOfEntity(world, e);
  if (def === undefined) return 0;
  return def.power | 0;
}

/** Resolved power tallies for one player (produced/drained are both non-negative). */
export interface PowerTally {
  readonly produced: number;
  readonly drained: number;
}

/**
 * Sum a single player's produced (sum of positive `power`) and drained (sum of the
 * magnitudes of negative `power`) over their live buildings, in entity insertion
 * order. Pure — no world mutation. Non-building and dead entities contribute 0.
 */
export function computePlayerPower(world: World, playerIndex: number): PowerTally {
  let produced = 0;
  let drained = 0;
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== playerIndex) continue;
    const p = buildingPowerOutput(world, e);
    if (p > 0) produced = (produced + p) | 0;
    else if (p < 0) drained = (drained - p) | 0; // subtract a negative -> add magnitude
  }
  return { produced, drained };
}

/**
 * Recompute every player's power balance from their live buildings and write it to
 * both the game-layer view (world.game.players[i].power) and the base Player mirror
 * (world.players[i].powerProduced/Drained). Emits LowPower / PowerRestored events on
 * the tick a player's low-power flag TRANSITIONS, so EVA fires once per edge (not
 * every tick while low). Deterministic: players are visited in index order and each
 * player's buildings in entity insertion order.
 */
export function recomputePower(world: World): void {
  for (let i = 0; i < world.players.length; i++) {
    const player = world.players[i]!;
    const g = world.game.players[i]!;
    const { produced, drained } = computePlayerPower(world, i);
    const nowLow = drained > produced;
    const wasLow = g.power.isLowPower;

    g.power.produced = produced;
    g.power.drained = drained;
    g.power.isLowPower = nowLow;
    // Power-shortfall fraction (Q16.16) for the proportional production penalty: when drained
    // exceeds produced, ((drained - produced) << 16) / drained in [0, 65536); 0 otherwise. Pure
    // integer division (drained > 0 in this branch since drained > produced >= 0).
    g.power.powerShortFx =
      nowLow && drained > 0 ? Math.trunc(((drained - produced) * 65536) / drained) | 0 : 0;
    // Mirror onto the base Player so consumers that read the raw totals agree.
    player.powerProduced = produced;
    player.powerDrained = drained;

    if (nowLow && !wasLow) {
      world.pushEvent({ tick: world.tick, kind: POWER_EVENTS.LowPower, detail: `p${i}` });
    } else if (!nowLow && wasLow) {
      world.pushEvent({ tick: world.tick, kind: POWER_EVENTS.PowerRestored, detail: `p${i}` });
    }
  }
}
