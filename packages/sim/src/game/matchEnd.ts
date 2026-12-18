// Match end — per-player ELIMINATION detection and the match-over/winner decision.
// This is the SLOT_MATCH_END body (see world/systems.ts), the pipeline's LAST slot.
//
// SCOPE (Stage: match end)
// ------------------------
// This module owns the discrete "who has lost / is the match decided" state:
//   * per-player `defeated` latch (world.game.players[i].defeated, HASHED in state.ts)
//     — set exactly once when a still-alive player has been eliminated;
//   * the global `matchOver` latch + `winner` index (world.game.global, HASHED) — set
//     exactly once when at most one non-defeated player remains;
//   * SimEvents PlayerDefeated / MatchOver (unhashed observability, for EVA/UI).
//
// VANILLA RA2 ELIMINATION RULE (short game)
// -----------------------------------------
// Retail RA2 short-game defeat: "you lose when all your STRUCTURES are destroyed". A
// player with units but no buildings and no way to rebuild a base is out. We model this
// as: a player is DEFEATED the tick it has
//   (a) ZERO live buildings (no entity whose type resolves to a SimBuildingDef), AND
//   (b) no owned STRUCTURE-IN-WAITING — an undeployed MCV/SMCV (a unit whose def has a
//       `deploysInto` building) that could redeploy a Construction Yard and rebuild.
// An undeployed MCV therefore counts as "not yet defeated" (a base-in-waiting) — this is
// the documented vanilla nuance: losing your last building while your MCV is still packed
// (or produced from a war factory) does NOT lose you the game; you may redeploy.
//
// WHY buildings-in-production do NOT keep you alive: a Ready/queued Building item can only
// exist because a Construction Yard drove it, and it can only be PLACED adjacent to a live
// BaseNormal building. With zero live buildings there is no ConYard and nothing to place
// against, so a held Building item is unplaceable and does not count as a structure-in-
// waiting. (Only an MCV, which places its own base seed via DeployEntity, does.)
//
// LATCH SEMANTICS. Both `defeated` and `matchOver`/`winner` are WRITE-ONCE latches: once a
// player is defeated it stays defeated even if it somehow regains a structure (it cannot —
// its orders are rejected — but the latch is defensive and keeps the hash monotone), and
// once matchOver is set neither it nor `winner` ever changes. The sim keeps advancing after
// match-over (spectate / mop-up); this system simply stops re-deciding.
//
// PIPELINE POSITION. Runs LAST in Phase B (after combat + fog) so it observes the tick's
// FINAL entity set — a building destroyed THIS tick is already gone from the store, so the
// owner is evaluated against the post-death world and can be marked defeated the same tick.
//
// DETERMINISM. Integer-only, no float/Date/random. Players are visited in ascending index
// order; entities in the store's deterministic insertion order. No rng consumed.

import type { World, Entity } from '../world/world.js';
import { EntityState } from '../world/world.js';
import { buildingDefOfEntity } from './construction.js';
import { getUnitDef } from './rules.js';

/** SimEvent kind strings emitted by the match-end system (EVA/UI hooks). Stable. */
export const MATCH_END_EVENTS = {
  /** A player was eliminated this tick (`detail` = `p<index>`). */
  PlayerDefeated: 'PlayerDefeated',
  /**
   * The match was decided this tick. `detail` = `winner=<index>` for a sole survivor, or
   * `winner=-1` for a mutual-destruction draw (all remaining players eliminated together).
   */
  MatchOver: 'MatchOver',
} as const;

/**
 * True if `e` is a LIVE building owned by `playerIndex` — an alive entity whose interned
 * type resolves to a SimBuildingDef. Dead entities are excluded (they are already removed
 * from the store when killed, but the guard is defensive).
 */
function isLiveBuildingOf(world: World, e: Entity, playerIndex: number): boolean {
  if (e.owner !== playerIndex) return false;
  if (e.state === EntityState.Dead) return false;
  return buildingDefOfEntity(world, e) !== undefined;
}

/**
 * True if `e` is a LIVE owned STRUCTURE-IN-WAITING for `playerIndex`: an alive, non-building
 * unit whose def has a non-empty `deploysInto` (an MCV/SMCV that can redeploy a base). Such a
 * unit keeps its owner in the game even with zero buildings (vanilla nuance, documented above).
 */
function isDeployableBaseSeedOf(world: World, e: Entity, playerIndex: number): boolean {
  if (e.owner !== playerIndex) return false;
  if (e.state === EntityState.Dead) return false;
  if (buildingDefOfEntity(world, e) !== undefined) return false; // already a building
  const name = world.types.nameOf(e.typeId);
  if (name === undefined) return false;
  const def = getUnitDef(world.rules, name);
  return def !== undefined && def.deploysInto !== undefined && def.deploysInto !== '';
}

/**
 * True if `playerIndex` currently owns any live building OR deployable base-seed unit — i.e.
 * it has a "structure or structure-in-waiting" right now. Pure; a single insertion-order pass.
 */
export function hasBaseOrSeed(world: World, playerIndex: number): boolean {
  for (const e of world.entities.valuesInOrder()) {
    if (isLiveBuildingOf(world, e, playerIndex)) return true;
    if (isDeployableBaseSeedOf(world, e, playerIndex)) return true;
  }
  return false;
}

/**
 * ELIMINATION TEST (pure): is `playerIndex` eliminated in the CURRENT world? True iff the
 * player has been ESTABLISHED (once owned a base/MCV) yet now owns NEITHER a live building NOR
 * a deployable base-seed unit. The `established` guard is essential: a player that has NEVER
 * held a structure (a unit-only sandbox, or a player before its MCV spawns) is NOT eliminated —
 * it simply hasn't entered the match yet. Exported so tests / callers can query without
 * mutating latches. NOTE: this reads the hashed `established` latch, so run the establish pass
 * (runMatchEndSystem) first, or pass an already-established player.
 */
export function isPlayerEliminated(world: World, playerIndex: number): boolean {
  const pg = world.game.players[playerIndex];
  if (pg === undefined || !pg.established) return false;
  return !hasBaseOrSeed(world, playerIndex);
}

/**
 * SLOT_MATCH_END body. Runs LAST each tick. For every not-yet-defeated player, test
 * elimination against the tick's final world and latch `defeated` (emitting PlayerDefeated)
 * on the transition. Then, if the match is not already over, count the non-defeated players:
 * when <= 1 remain, latch `matchOver` + `winner` (the sole survivor's index, or -1 for a draw)
 * and emit MatchOver exactly once.
 *
 * ORDER: defeats are latched in ascending player index (deterministic); the match-over check
 * runs after all defeats for the tick are resolved, so a tick that eliminates the last two
 * players simultaneously is a draw (winner -1), not a spurious win for the lower index.
 */
export function runMatchEndSystem(world: World): void {
  const players = world.game.players;

  // 1. Latch establishment (a player that now holds a base/MCV has entered the match) and
  //    then newly-eliminated players (ascending index). Establishment must be latched BEFORE
  //    the elimination test so a player that gains and loses a base within the same session is
  //    correctly eliminable, while a never-established player is never spuriously defeated.
  for (let i = 0; i < players.length; i++) {
    const pg = players[i]!;
    if (pg.defeated) continue;
    if (!pg.established && hasBaseOrSeed(world, i)) pg.established = true;
    // Only an established player (once had a base) can be eliminated by losing it all.
    if (pg.established && !hasBaseOrSeed(world, i)) {
      pg.defeated = true;
      world.pushEvent({
        tick: world.tick,
        kind: MATCH_END_EVENTS.PlayerDefeated,
        detail: `p${i}`,
      });
    }
  }

  // 2. Decide the match once, after all this tick's defeats are latched.
  const g = world.game.global;
  if (g.matchOver) return; // already decided — sim keeps running (spectate), no re-decision.
  let aliveCount = 0;
  let lastAlive = -1;
  for (let i = 0; i < players.length; i++) {
    if (!players[i]!.defeated) {
      aliveCount++;
      lastAlive = i;
    }
  }
  // The match is over when at most one player remains standing. Guard playerCount>=2 so a
  // degenerate single-player world never "ends" on tick 0 before anything is built.
  if (players.length >= 2 && aliveCount <= 1) {
    g.matchOver = true;
    g.winner = aliveCount === 1 ? lastAlive : -1; // -1 == mutual-destruction draw
    world.pushEvent({
      tick: world.tick,
      kind: MATCH_END_EVENTS.MatchOver,
      detail: `winner=${g.winner}`,
    });
  }
}

/**
 * True if `playerIndex` is currently DEFEATED (its latch is set). A tiny convenience the
 * order-application layer (advance() Phase A) and the bot use to reject/stop a defeated
 * player's actions. Out-of-range indices read as not-defeated (defensive).
 */
export function isPlayerDefeated(world: World, playerIndex: number): boolean {
  const pg = world.game.players[playerIndex];
  return pg !== undefined && pg.defeated;
}
