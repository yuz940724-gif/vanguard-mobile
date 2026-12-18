// MapFile -> SimMapData (+ oreByCell) projection.
//
// Turns a parsed RA2/YR scenario (@vanguard/formats MapFile) into the plain-data
// map inputs the sim consumes: a row-major passability grid (SimMapData) and a
// matching per-cell ore-amount grid (oreByCell). Both are addressed in the GAME
// CELL coordinate space `index = y * width + x` — the same space the map's
// overlay array, object lists, and waypoints use.
//
// GRID DIMENSIONS
// ---------------
// RA2 stores the diamond map rotated inside a SQUARE cell array. The
// `[IsoMapPack5]` tile coordinates, `[Waypoints]`, `[OverlayPack]`, and the
// object lists all address cells in THIS SAME square space (verified against
// retail Dustbowl/Arena/Hills: a waypoint's decoded `(x,y)` lands exactly on an
// IsoMapPack tile's `(x,y)`, and every ore overlay cell sits on iso ground). Iso
// X and Y both range over `[1, Width+Height-1]`, so the true minimum square that
// contains every tile has side `Width + Height`. On a map with `Width > Height`
// the high-coordinate tiles land beyond the legacy `2*Height` side and were
// silently dropped (their terrain AND ore lost). We therefore size the grid to
// `Height + max(Width, Height)`: this equals the correct `Width+Height` bound
// whenever `Width >= Height`, and preserves the legacy padded `2*Height` side on
// every `Height >= Width` world (those already fully contained the diamond). We
// keep the legacy size where it is already sufficient because world width/height
// feed hashWorld, and regenerating every frozen golden for pure padding is not
// worth it. Cells outside the diamond are Blocked.
//
// IMPORTANT (fixed bug): earlier code rotated iso `(x,y)` through an
// `isoToGameCell` transform before indexing. That transform mapped BOTH iso
// parities onto a single even-parity sublattice — a CHECKERBOARD — so only half
// the ground tiles landed in the grid and the terrain rendered with black
// diamond gaps between every drawn tile. The iso coordinate IS the game cell; no
// rotation is applied.
//
// ORE (the load-bearing part for later economy stages)
// ----------------------------------------------------
// The `[OverlayPack]` array holds an overlay TYPE id per cell and `[OverlayDataPack]`
// holds its FRAME (fill level). RA2's Tiberium/ore overlays occupy fixed id ranges
// (verified against retail `[OverlayTypes]` + `[Tiberiums]`):
//   * Riparius / regular ore : ids 102..121 (TIB01..TIB20)
//   * Cruentus / gems        : ids  27..38  (GEM01..GEM12)
//   * Vinifera               : ids 127..146 (TIB2_01..TIB2_20)
//   * Aboreus                : ids 147..166 (TIB3_01..TIB3_20)
// The frame byte (0..11) is the cell's fill level; a cell holds `frame + 1` bails
// (a full cell is 12 bails). We record that bail count in oreByCell. Gems are
// worth more per bail but occupy the same grid; a later economy stage applies the
// per-Tiberium Value multiplier — Stage 1 records raw bail counts + which kind.
//
// PASSABILITY (FIDELITY: approximate for the v1 slice)
// ----------------------------------------------------
// True RA2 passability comes from each terrain tile's LAT / land type (Clear /
// Water / Rock / Beach) which requires theater tile (.tmp) metadata not wired into
// the sim yet. For Stage 1 we mark a cell Clear iff a terrain tile is present at
// that game cell (the map defines ground there) and Blocked otherwise. This is a
// documented approximation: water and impassable land tiles are treated as Clear
// until the tile-type pass lands. Ore/economy (which this stage must get right) is
// unaffected, as ore lives in overlay space independent of tile land type.

import type { MapFile } from '@vanguard/formats';
import { Terrain, type SimMapData } from '@vanguard/sim';

/** RA2 overlay id ranges that denote a harvestable resource cell. */
export interface OreRange {
  /** Inclusive low overlay id. */
  readonly lo: number;
  /** Inclusive high overlay id. */
  readonly hi: number;
  /** Human-readable Tiberium kind (documentation / later value lookup). */
  readonly kind: 'riparius' | 'cruentus' | 'vinifera' | 'aboreus';
}

/**
 * The resource overlay id ranges, verified against retail `[OverlayTypes]`. Order
 * is longest-standing-first; membership is disjoint so order is not significant.
 */
export const ORE_OVERLAY_RANGES: readonly OreRange[] = [
  { lo: 102, hi: 121, kind: 'riparius' }, // TIB01..TIB20 (regular ore)
  { lo: 27, hi: 38, kind: 'cruentus' }, //   GEM01..GEM12 (gems)
  { lo: 127, hi: 146, kind: 'vinifera' }, // TIB2_01..TIB2_20
  { lo: 147, hi: 166, kind: 'aboreus' }, //  TIB3_01..TIB3_20
];

/** Max bails a full ore cell holds (overlay frame 0..11 -> 1..12 bails). */
export const MAX_ORE_BAILS_PER_CELL = 12;

/** Fill byte for cells with no overlay (matches formats OVERLAY_EMPTY). */
const OVERLAY_EMPTY = 0xff;
/** Iso "clear/empty" tile marker (see IsoTile.tileNum doc). */
const ISO_CLEAR_TILE = 0xffff;
/** The overlay array is a fixed 512-wide grid. */
const OVERLAY_STRIDE = 512;

/** True if `overlayId` is any resource overlay. */
export function isOreOverlay(overlayId: number): boolean {
  for (const r of ORE_OVERLAY_RANGES) {
    if (overlayId >= r.lo && overlayId <= r.hi) return true;
  }
  return false;
}

/** The parsed sim-facing map: passability grid + ore-amount grid, same dims. */
export interface SimMapResult {
  readonly map: SimMapData;
  /** Ore bails per cell, row-major (y*width+x), aligned with `map`. */
  readonly oreByCell: Uint16Array;
  /** Grid width in cells. */
  readonly width: number;
  /** Grid height in cells. */
  readonly height: number;
}

/**
 * Map an iso tile coordinate `(isoX, isoY)` from `[IsoMapPack5]` into the
 * game-cell coordinate the overlay/object/waypoint arrays use.
 *
 * This is the IDENTITY: RA2's IsoMapPack `(x,y)` and the flat game-cell space
 * (waypoints, overlay `y*512+x`, object lists) are the SAME coordinate system —
 * verified against retail Dustbowl/Arena/Hills (a waypoint's decoded `(x,y)`
 * lands exactly on an IsoMapPack tile's `(x,y)`; all ore overlay cells sit on iso
 * ground). No rotation is applied.
 *
 */
export function isoToGameCell(isoX: number, isoY: number): { x: number; y: number } {
  return { x: isoX, y: isoY };
}

/**
 * Project a {@link MapFile} into a {@link SimMapResult}. Requires the map to carry
 * a `[Map] Size`; throws otherwise (a scenario with no size is not playable).
 */
export function toSimMap(mapFile: MapFile): SimMapResult {
  const size = mapFile.size;
  if (!size || size.width <= 0 || size.height <= 0) {
    throw new Error('toSimMap: map has no valid [Map] Size');
  }
  // Square grid whose side contains every iso tile. The minimum correct bound is
  // width+height (iso X and Y range over [1, W+H-1]); Math.max(...) never shrinks
  // below the legacy 2*height, so every height>=width world keeps its exact
  // current dimensions (and its frozen goldens/hashes stay byte-identical).
  const side = size.height + Math.max(size.width, size.height);
  const width = side;
  const height = side;
  const cellCount = width * height;

  const cells = new Uint8Array(cellCount).fill(Terrain.Blocked);
  const oreByCell = new Uint16Array(cellCount);

  const inGrid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;

  // --- Passability: mark cells that have a ground tile as Clear. ---
  for (const t of mapFile.tiles) {
    if (t.tileNum === ISO_CLEAR_TILE) continue; // no ground defined here
    const g = isoToGameCell(t.x, t.y);
    if (inGrid(g.x, g.y)) cells[g.y * width + g.x] = Terrain.Clear;
  }

  // --- Terrain objects: trees/rocks/props block their cell. ---
  // The map's `[Terrain]` section lists neutral decorations (TREEnn, rocks, signs,
  // poles) that occupy — and block movement through — a single cell each. RA2
  // treats every TerrainType as an impassable obstacle for ground units (they are
  // solid props, and the retail pathfinder routes around them). Marking them
  // Blocked keeps units from walking through visible trees. Objects addressed in
  // the same game-cell space as tiles/overlay (packed `y*1000+x`, decoded here).
  for (const obj of mapFile.terrainObjects) {
    if (inGrid(obj.x, obj.y)) cells[obj.y * width + obj.x] = Terrain.Blocked;
  }

  // --- Ore: read the overlay id/frame per cell in game-cell space. ---
  const overlay = mapFile.overlay;
  const overlayData = mapFile.overlayData;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const oi = y * OVERLAY_STRIDE + x;
      const id = overlay[oi]!;
      if (id === OVERLAY_EMPTY) continue;
      if (!isOreOverlay(id)) continue;
      // Frame (fill level) 0..11 -> bails 1..12. Clamp defensively.
      const frame = overlayData[oi]!;
      const bails = frame === OVERLAY_EMPTY ? 1 : Math.min(frame + 1, MAX_ORE_BAILS_PER_CELL);
      oreByCell[y * width + x] = bails;
    }
  }

  const map: SimMapData = { width, height, cells };
  return { map, oreByCell, width, height };
}
