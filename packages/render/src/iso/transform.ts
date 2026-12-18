// PURE isometric screen<->world math for the RA2 2:1 diamond projection.
//
// NO three.js, NO DOM, NO floats-in-sim concerns — this is plain arithmetic the
// renderer and the picker both consume. It is the single source of truth for how
// a sim CELL / LEPTON position maps to a screen pixel and back, so terrain,
// entities and mouse-picking never disagree about where a tile lives.
//
// THE PROJECTION (derived from the TMP tile geometry)
// ---------------------------------------------------
// An RA2 terrain tile rasterizes to a 60x30 pixel diamond (TmpFile: TILE_W=60,
// TILE_H=30 — see @vanguard/formats tmp/). Neighbouring cells tile that diamond
// edge-to-edge, so stepping ONE cell moves the tile's CENTER by half a diamond on
// each screen axis:
//   * +1 in cell X  -> screen (+30, +15)   (down-right along the diamond's E edge)
//   * +1 in cell Y  -> screen (-30, +15)   (down-left  along the diamond's S edge)
// Solving those two basis vectors gives the forward map for a cell (cx, cy):
//   sx = (cx - cy) * 30
//   sy = (cx + cy) * 15
// i.e. HALF_TILE_W = 30 = TILE_W/2 and HALF_TILE_H = 15 = TILE_H/2. Cell (0,0)
// maps to screen (0,0); +X goes screen-right, +Y goes screen-left, both go down.
// This is the classic 2:1 "diamond" (a.k.a. staggered) iso the retail engine uses.
//
// HEIGHT
// ------
// RA2 terrain has discrete height LEVELS (TMP `height` is in half-cell steps). One
// height level raises a tile on screen by HALF_TILE_H = 15 px (a tile climbed one
// level sits exactly half a diamond higher, which is why cliff ramps read as a
// smooth staircase). So a cell at height level `z` draws at:
//   sy_with_height = (cx + cy) * 15 - z * 15
// Height only shifts the screen Y (up); it never changes screen X. We expose the
// per-level constant as HEIGHT_STEP_Y so callers stay honest about the convention.
//
// LEPTON PRECISION
// ----------------
// Units move in leptons (256 per cell edge — LEPTONS_PER_CELL). The forward map is
// linear, so a lepton position projects by dividing into fractional cells first:
// fx = leptonX / 256, fy = leptonY / 256, then the same basis. This keeps unit
// motion smooth between cell centers (the sim stores exact sub-cell leptons; we
// only turn them into pixels here). Floats are fine — this is outside the sim wall.
//
// INVERSE / PICKING (v1: height-agnostic)
// ---------------------------------------
// Screen->cell inverts the 2x2 basis. Given screen (sx, sy):
//   cx = sx/60 + sy/30
//   cy = sy/30 - sx/60
// v1 picking IGNORES terrain height: we invert at z=0 and floor to the containing
// cell. On raised terrain the pick lands one-ish cell short of the visually-topmost
// tile; correcting that needs a per-pixel height buffer and is deferred (FIDELITY).
// The floor handles the diamond correctly for the flat plane, including negative
// coordinates (arithmetic floor, not truncation-toward-zero).

/** Terrain diamond width in pixels (TMP TILE_W). */
export const TILE_W = 60;
/** Terrain diamond height in pixels (TMP TILE_H). */
export const TILE_H = 30;
/** Half a tile on screen X — one cell step's X magnitude. */
export const HALF_TILE_W = TILE_W / 2; // 30
/** Half a tile on screen Y — one cell step's Y magnitude. */
export const HALF_TILE_H = TILE_H / 2; // 15
/** Screen-Y raise per terrain height LEVEL (half-cell step), in pixels. */
export const HEIGHT_STEP_Y = HALF_TILE_H; // 15
/** Leptons per cell edge — mirrors @vanguard/sim LEPTONS_PER_CELL. */
export const LEPTONS_PER_CELL = 256;

/** A screen-space pixel position (floats allowed — render side of the wall). */
export interface ScreenPoint {
  readonly sx: number;
  readonly sy: number;
}

/** An integer cell coordinate. */
export interface Cell {
  readonly x: number;
  readonly y: number;
}

/**
 * Project a (possibly fractional) cell position to a screen pixel, with an
 * optional integer height LEVEL that raises the point by {@link HEIGHT_STEP_Y}
 * per level. Pass fractional cx/cy for sub-cell precision (see {@link leptonToScreen}).
 * `z` defaults to 0 (flat ground).
 */
export function cellToScreen(cx: number, cy: number, z = 0): ScreenPoint {
  return {
    sx: (cx - cy) * HALF_TILE_W,
    sy: (cx + cy) * HALF_TILE_H - z * HEIGHT_STEP_Y,
  };
}

/**
 * Project an exact LEPTON position (sim sub-cell units, 256/cell) to a screen
 * pixel. This is the smooth-motion path: it converts leptons to fractional cells
 * and applies the same linear basis, so a unit gliding between two cell centers
 * traces a straight screen line. `z` is the terrain height LEVEL under the unit.
 */
export function leptonToScreen(leptonX: number, leptonY: number, z = 0): ScreenPoint {
  return cellToScreen(leptonX / LEPTONS_PER_CELL, leptonY / LEPTONS_PER_CELL, z);
}

/**
 * Invert the projection: screen pixel -> the fractional cell coordinate on the
 * FLAT (z=0) ground plane. Exposed for callers that want the continuous position
 * (e.g. a hover indicator); {@link screenToCell} floors this to a tile index.
 *
 * Derivation — invert
 *   sx = (cx - cy)*30
 *   sy = (cx + cy)*15
 * giving
 *   cx = sx/60 + sy/30
 *   cy = sy/30 - sx/60.
 */
export function screenToCellFractional(sx: number, sy: number): { cx: number; cy: number } {
  const a = sx / TILE_W; // sx/60
  const b = sy / TILE_H; // sy/30
  return { cx: a + b, cy: b - a };
}

/**
 * Pick the integer CELL under a screen pixel on the flat ground plane (v1,
 * height-agnostic — see the module doc). Uses arithmetic floor so the diamond is
 * partitioned correctly for negative coordinates too. Round-trips with
 * {@link cellToScreen} at any cell's own screen position.
 */
export function screenToCell(sx: number, sy: number): Cell {
  const { cx, cy } = screenToCellFractional(sx, sy);
  return { x: Math.floor(cx), y: Math.floor(cy) };
}

/**
 * A convenient stable DEPTH key for painter's-order sorting: cells further "down"
 * the screen (larger cx+cy) draw on top. Returning cx+cy (not the pixel sy) keeps
 * depth independent of height so a raised tile still sorts by its ground cell,
 * which is what the retail draw order does. Entities add a small epsilon over
 * their ground cell so they layer above the terrain of the same cell.
 */
export function depthKey(cx: number, cy: number): number {
  return cx + cy;
}
