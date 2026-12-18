// Fog of war — per-player visibility over the cell grid (Stage 3).
//
// WHAT THIS OWNS
// --------------
// Two bit-grids PER PLAYER, packed into Uint32Array words (one BIT per cell,
// `word[cellIndex>>5] & (1<<(cellIndex&31))`), stored on each PlayerGameState.fog:
//   * explored — has this player EVER seen this cell? Sticky: a bit set here is never
//                cleared for the rest of the game (the "grey" remembered terrain).
//   * visible  — is this cell currently in a friendly unit/building's sight THIS tick?
//                Recomputed from scratch every tick (bits both set and cleared).
// The words are HASHED (see hashWorld.ts) so a fog desync between peers is caught.
//
// WHY BIT-GRIDS (packed): a full byte/entry-per-cell grid would 8x the hashed state and
// the per-tick scan; a bit per cell is the natural encoding for a boolean per-cell map,
// keeps the hash compact (we fold the WORDS, not per-cell bits), and makes the render/
// minimap membership test a single mask. Uint32 words (not Uint8) minimize the number of
// hashed elements and match the 32-bit SyncHash write unit.
//
// REVEAL MODEL (deterministic integer circle)
// -------------------------------------------
// Each tick, for each player: clear `visible`, then every LIVE entity that player owns
// reveals a FILLED circle of radius = its def `Sight` (cells) centered on each of its
// resting/footprint cells. A cell (cx+dx, cy+dy) is revealed iff dx*dx + dy*dy <= r*r
// (pure integer compare, no sqrt) — a symmetric disc, identical on every peer. Buildings
// reveal from EVERY footprint cell (so a 4x4 con yard lights a fat blob, matching retail);
// units reveal from their single resting cell. Revealing sets the bit in BOTH `visible`
// (this tick) and `explored` (forever). Sight 0 reveals only the entity's own cell(s).
//
// PERF CHOICE (documented): FULL SCAN each tick, not incremental. Rationale: (1) the v1
// skirmish has O(tens) of entities per side and small maps (<=128x128), so a full rebuild
// of `visible` is a few thousand bit-writes per player per tick — negligible next to
// movement/combat; (2) an incremental diff (add on the leading edge, remove on the trailing
// edge of every mover) is far more code and a determinism hazard (order-sensitive removes),
// for no measurable win at this scale. The 6000-tick selfplay budget (<60s) is unaffected —
// measured well under. If maps/entity counts grow 10x, the incremental hook goes HERE
// (recompute only movers' before/after discs and OR the static-building disc once).
//
// PLAYER SCOPE: fog is tracked for EVERY player index (the human AND the bot). The bot's
// AI does not READ fog (vanilla AI cheats — see game/README FIDELITY note); we still
// compute the bot's grids so the state shape + hash are symmetric and a future fog-aware
// AI needs no new plumbing. Only the RENDER/order-rejection layers consult a grid.
//
// DETERMINISM: integer-only, bounded, iterates entities in the store's insertion (id)
// order and players in index order. No float/Date/random. Folded into hashWorld.ts.

import type { World, Entity } from '../world/world.js';
import { EntityState } from '../world/world.js';
import { buildingDefOfEntity } from './construction.js';
import { getUnitDef } from './rules.js';

/**
 * Per-player fog bit-grids. Each is a Uint32Array of {@link fogWordCount} words; bit
 * `1<<(i&31)` of word `i>>5` is cell index `i = y*width + x`. Created zeroed (nothing
 * explored/visible) at world setup.
 */
export interface PlayerFogGrids {
  /** Ever-seen bits (sticky; only ever set, never cleared). */
  readonly explored: Uint32Array;
  /** Currently-in-sight bits (recomputed from scratch each tick). */
  readonly visible: Uint32Array;
}

/** Number of Uint32 words needed to hold `cellCount` one-bit cells. */
export function fogWordCount(cellCount: number): number {
  return (cellCount + 31) >> 5;
}

/** Build zeroed fog grids for a `width*height` map (nothing explored or visible). */
export function createPlayerFog(width: number, height: number): PlayerFogGrids {
  const words = fogWordCount((width | 0) * (height | 0));
  return { explored: new Uint32Array(words), visible: new Uint32Array(words) };
}

/** True iff bit `cellIndex` is set in the packed grid `words`. Bounds-safe (false OOB). */
export function fogBit(words: Uint32Array, cellIndex: number): boolean {
  if (cellIndex < 0) return false;
  const w = cellIndex >> 5;
  if (w >= words.length) return false;
  return (words[w]! & (1 << (cellIndex & 31))) !== 0;
}

/** True iff cell (x,y) is currently visible to `player` (in-sight this tick). OOB -> false. */
export function isCellVisible(world: World, player: number, x: number, y: number): boolean {
  if (!world.inBounds(x, y)) return false;
  const fog = world.game.players[player]?.fog;
  if (fog === undefined) return false;
  return fogBit(fog.visible, y * world.width + x);
}

/** True iff cell (x,y) has ever been explored by `player`. OOB -> false. */
export function isCellExplored(world: World, player: number, x: number, y: number): boolean {
  if (!world.inBounds(x, y)) return false;
  const fog = world.game.players[player]?.fog;
  if (fog === undefined) return false;
  return fogBit(fog.explored, y * world.width + x);
}

/** The Sight radius (cells) of an entity's def (building or unit), or 0 when unknown. */
export function sightOfEntity(world: World, e: Entity): number {
  const b = buildingDefOfEntity(world, e);
  if (b !== undefined) return b.sight > 0 ? b.sight : 0;
  const name = world.types.nameOf(e.typeId);
  const u = name !== undefined ? getUnitDef(world.rules, name) : undefined;
  const s = u?.sight ?? 0;
  return s > 0 ? s : 0;
}

/**
 * Reveal the filled integer disc of radius `r` (cells) centered on cell (cx,cy) into the
 * grids: set the bit in BOTH `visible` and `explored` for every in-bounds cell whose
 * squared distance from the center is <= r*r. Pure integer math (no sqrt). Exported for
 * the reveal-math tests. `r <= 0` reveals only the center cell.
 */
export function revealDisc(
  fog: PlayerFogGrids,
  width: number,
  height: number,
  cx: number,
  cy: number,
  r: number,
): void {
  const rad = r | 0;
  const rSq = rad * rad;
  const y0 = cy - rad < 0 ? 0 : cy - rad;
  const y1 = cy + rad >= height ? height - 1 : cy + rad;
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const dySq = dy * dy;
    // The x half-span at this row: dx*dx <= rSq - dySq. Compute the widest dx once so the
    // inner loop is a straight run of set-bits rather than a per-cell squared compare.
    const rem = rSq - dySq;
    if (rem < 0) continue; // row outside the disc entirely (only when rad<0 degenerate)
    let span = 0;
    while ((span + 1) * (span + 1) <= rem) span++;
    let x0 = cx - span;
    let x1 = cx + span;
    if (x0 < 0) x0 = 0;
    if (x1 >= width) x1 = width - 1;
    const rowBase = y * width;
    for (let x = x0; x <= x1; x++) {
      const idx = rowBase + x;
      const w = idx >> 5;
      const mask = 1 << (idx & 31);
      fog.visible[w]! |= mask;
      fog.explored[w]! |= mask;
    }
  }
}

/**
 * Recompute every player's `visible` grid from scratch and OR the newly-seen cells into
 * `explored`. The fog pipeline slot (world/systems.ts SLOT_FOG) calls this once per tick
 * AFTER movement + combat, so it observes the tick's FINAL entity positions and the
 * post-death entity set (a unit killed this tick no longer reveals).
 *
 * ALGORITHM: zero every player's `visible` words, then a single ordered pass over the
 * entity store (insertion == id order) reveals each live entity's disc into its owner's
 * grids. Neutral/unowned entities (owner < 0) reveal nothing (no player owns their sight).
 */
export function recomputeFog(world: World): void {
  const players = world.game.players;
  // 1. Clear this tick's visibility for every player (explored is sticky — untouched).
  for (let p = 0; p < players.length; p++) {
    players[p]!.fog.visible.fill(0);
  }
  // 2. Reveal each live entity's disc into its owner's grids, in ordered entity iteration.
  const w = world.width;
  const h = world.height;
  for (const e of world.entities.valuesInOrder()) {
    if (e.state === EntityState.Dead) continue;
    const owner = e.owner;
    if (owner < 0 || owner >= players.length) continue; // neutral/unowned reveal nothing
    const fog = players[owner]!.fog;
    const r = sightOfEntity(world, e);
    const b = buildingDefOfEntity(world, e);
    if (b !== undefined) {
      // A building reveals from EVERY footprint cell (fat blob for large foundations).
      const fw = b.foundation.w;
      const fh = b.foundation.h;
      for (let dy = 0; dy < fh; dy++) {
        for (let dx = 0; dx < fw; dx++) {
          revealDisc(fog, w, h, e.cellX + dx, e.cellY + dy, r);
        }
      }
    } else {
      revealDisc(fog, w, h, e.cellX, e.cellY, r);
    }
  }
}
