// Unit-occupancy grid maintenance — the Stage-1 soft-collision cell reservation.
//
// WHAT THIS IS (and why it is separate from building occupancy)
// ------------------------------------------------------------
// RA2 units do not stack: each mobile unit reserves the cell it rests in, pathfinding
// avoids other units' cells for a move's FINAL destination, and a unit arriving at an
// occupied cell diverts to a nearby free one. But movement is VANILLA-STYLE SOFT: units
// may pass THROUGH each other's cells while travelling (only the resting destination is
// blocked). This module owns `world.game.global.unitOccupancy`, a per-cell COUNT of live
// mobile units whose current resting cell is that cell (see game/state.ts for the encoding
// rationale — a count, not an entityId index, so transient same-cell overlaps stay a
// faithful boolean-occupancy signal and updates are order-independent). The grid is HASHED.
//
// WHAT COUNTS AS A "UNIT" HERE
// ----------------------------
// Only MOBILE units occupy this grid. BUILDINGS never do — they reserve the separate
// building `occupancy` grid (construction.ts) and are blocked by pathfinding for ALL
// cells (intermediate and goal). A building entity has a building def; a unit does not.
// We do not import the rules resolver here (to keep this a leaf module with no cycle);
// instead callers add/remove ONLY unit entities (spawn paths, movement, unit death), and
// the deploy path removes the unit BEFORE it becomes a building. The single predicate is
// therefore "this entity currently occupies a unit cell", tracked by add/removeUnitCell.
//
// MAINTENANCE CONTRACT (callers must uphold)
// ------------------------------------------
//   * On a unit ENTERING the world at a cell: addUnitCell(world, cellX, cellY).
//   * On a unit LEAVING the world (death / deploy-transform): removeUnitCell at its
//     last cell.
//   * On a unit CHANGING cells (movement integrator): moveUnitCell(old -> new).
// Every path that spawns/removes/moves a unit calls exactly one of these so the grid
// stays a faithful count. Buildings are excluded at the call sites (they use the building
// occupancy grid), so this module needs no rules access and stays cycle-free.
//
// DETERMINISM: integer-only, bounds-checked, no float/Date/random. Counts saturate at 0
// on underflow (defensive) and are folded into hashWorld.ts.

import type { World } from './world.js';

/** Read the unit-occupancy COUNT at a cell. Out-of-bounds reads as 0 (no unit). */
export function unitCountAt(world: World, x: number, y: number): number {
  if (!world.inBounds(x, y)) return 0;
  return world.game.global.unitOccupancy[y * world.width + x] as number;
}

/** True iff at least one live mobile unit rests on (x, y). Out-of-bounds -> false. */
export function cellHasUnit(world: World, x: number, y: number): boolean {
  return unitCountAt(world, x, y) > 0;
}

/** Increment the unit count at (x, y) (a unit now rests here). Ignores out-of-bounds. */
export function addUnitCell(world: World, x: number, y: number): void {
  if (!world.inBounds(x, y)) return;
  const g = world.game.global;
  const idx = y * world.width + x;
  g.unitOccupancy[idx] = ((g.unitOccupancy[idx] as number) + 1) & 0xffff;
}

/**
 * Decrement the unit count at (x, y) (a unit left here). Ignores out-of-bounds and never
 * underflows below 0 (defensive: a double-remove leaves the cell at 0 rather than wrapping
 * to 65535, which would falsely mark the cell permanently occupied).
 */
export function removeUnitCell(world: World, x: number, y: number): void {
  if (!world.inBounds(x, y)) return;
  const g = world.game.global;
  const idx = y * world.width + x;
  const v = g.unitOccupancy[idx] as number;
  if (v > 0) g.unitOccupancy[idx] = (v - 1) & 0xffff;
}

/**
 * Move a unit's reservation from (oldX, oldY) to (newX, newY). A no-op when the cell is
 * unchanged. The single call the movement integrator uses when an entity crosses a cell
 * boundary, keeping the count faithful across the move.
 */
export function moveUnitCell(world: World, oldX: number, oldY: number, newX: number, newY: number): void {
  if (oldX === newX && oldY === newY) return;
  removeUnitCell(world, oldX, oldY);
  addUnitCell(world, newX, newY);
}
