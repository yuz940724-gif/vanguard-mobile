// JSON serialization for sim types that use Map/typed-array fields.
//
// SimGameRules stores buildings/units/weapons/warheads/projectiles as Maps,
// which JSON.stringify drops to `{}`. These helpers convert to plain objects so
// the rules/map endpoints can serve real data the browser can rebuild into Maps.
//
// SimMapData carries a Uint8Array cells grid and toSimMap adds a Uint16Array ore
// grid; those are serialized as plain number arrays (small maps) — the client
// rebuilds typed arrays. This keeps the dev endpoints pure JSON with no binary
// framing for the rules/map routes (sprites/terrain use the binary route).

import type { SimGameRules } from '@vanguard/sim';
import type { SimMapResult } from '@vanguard/game';
import { isoToGameCell } from '@vanguard/game';
import type { MapFile } from '@vanguard/formats';

/** Convert a Map to a plain record for JSON. */
function mapToObject<V>(m: ReadonlyMap<string, V>): Record<string, V> {
  const out: Record<string, V> = {};
  for (const [k, v] of m) out[k] = v;
  return out;
}

/** A JSON-safe SimGameRules: every Map is a plain record. */
export interface SerializedRules {
  readonly general: SimGameRules['general'];
  readonly buildings: Record<string, unknown>;
  readonly units: Record<string, unknown>;
  readonly weapons: Record<string, unknown>;
  readonly warheads: Record<string, unknown>;
  readonly projectiles: Record<string, unknown>;
}

/** Project SimGameRules into a JSON-serializable shape. */
export function serializeRules(rules: SimGameRules): SerializedRules {
  return {
    general: rules.general,
    buildings: mapToObject(rules.buildings),
    units: mapToObject(rules.units),
    weapons: mapToObject(rules.weapons),
    warheads: mapToObject(rules.warheads),
    projectiles: mapToObject(rules.projectiles),
  };
}

/** A JSON-safe map projection: passability + ore as plain number arrays. */
export interface SerializedMap {
  readonly width: number;
  readonly height: number;
  /** Row-major passability grid (Terrain enum values), length width*height. */
  readonly cells: number[];
  /** Row-major ore bail counts, length width*height. */
  readonly oreByCell: number[];
  /** Theater name from the source map (e.g. `temperate`). */
  readonly theater: string;
  /**
   * Per-cell theater tile template id, row-major (y*width+x) in the SAME game-cell
   * space as {@link cells}. `0xffff` (clear) or absent-of-tile cells are 0xffff.
   * The render layer keys the terrain atlas by (tileNum, subTile).
   */
  readonly tileNum: number[];
  /** Per-cell sub-tile index, row-major, aligned with {@link tileNum}. */
  readonly subTile: number[];
  /** Per-cell height LEVEL, row-major, aligned with {@link tileNum}. */
  readonly heightLevel: number[];
  /**
   * Player start waypoints (numbers 0..7). Each carries the DECODED game-cell
   * (x,y) — which is the SAME coordinate space the sim grid uses (see toSimMap:
   * the grid is 2*mapSize on each axis in game-cell space, and waypoints pack as
   * `y*1000+x` in that space). The client spawns MCVs at waypoint 0 / 1.
   */
  readonly startWaypoints: { readonly number: number; readonly x: number; readonly y: number }[];
  /**
   * Neutral `[Terrain]` decorations (trees, rocks, signs, poles) as `(type, x, y)`
   * in game-cell space. The client renders each as a static neutral sprite at its
   * cell (depth-sorted with buildings/units); toSimMap blocks the same cells.
   */
  readonly terrain: { readonly type: string; readonly x: number; readonly y: number }[];
}

/** A clear/empty terrain cell marker (matches IsoMapPack's 0xffff). */
const CLEAR_TILE = 0xffff;

/**
 * Project a toSimMap result + the source MapFile into a JSON-serializable shape
 * carrying passability, ore, per-cell terrain tile grids, and player waypoints.
 *
 * The tile grids are built in GAME-CELL space (index = y*width+x with
 * width=2*mapSize.width, height=2*mapSize.height) using the SAME iso->game-cell
 * projection toSimMap uses, so the client's terrain floor lines up 1:1 with the
 * sim's passability grid and the terrain atlas served by /assets/terrain.
 */
export function serializeMap(
  result: SimMapResult,
  theater: string,
  mapFile: MapFile,
  clear?: { readonly tileNum: number; readonly variants: number },
): SerializedMap {
  const width = result.width;
  const height = result.height;

  const tileNum = new Array<number>(width * height).fill(CLEAR_TILE);
  const subTile = new Array<number>(width * height).fill(0);
  const heightLevel = new Array<number>(width * height).fill(0);

  for (const t of mapFile.tiles) {
    const g = isoToGameCell(t.x, t.y);
    if (g.x < 0 || g.y < 0 || g.x >= width || g.y >= height) continue;
    const idx = g.y * width + g.x;
    if (t.tileNum === CLEAR_TILE) {
      // IsoMapPack stores the default ground implicitly: substitute the
      // theater's clear tileset, varying the sub-tile by cell position the way
      // the retail engine does (a 4x4 repeating pattern over the variants).
      if (clear !== undefined && clear.variants > 0) {
        tileNum[idx] = clear.tileNum;
        subTile[idx] = ((g.x & 3) + ((g.y & 3) << 2)) % clear.variants;
      }
      heightLevel[idx] = t.z;
      continue;
    }
    tileNum[idx] = t.tileNum;
    subTile[idx] = t.subTile;
    heightLevel[idx] = t.z;
  }

  const startWaypoints = mapFile.waypoints
    .filter((w) => w.number >= 0 && w.number < 8)
    .map((w) => ({ number: w.number, x: w.x, y: w.y }));

  const terrain = mapFile.terrainObjects
    .filter((o) => o.x >= 0 && o.y >= 0 && o.x < width && o.y < height)
    .map((o) => ({ type: o.type, x: o.x, y: o.y }));

  return {
    width,
    height,
    cells: Array.from(result.map.cells),
    oreByCell: Array.from(result.oreByCell),
    theater,
    tileNum,
    subTile,
    heightLevel,
    startWaypoints,
    terrain,
  };
}
