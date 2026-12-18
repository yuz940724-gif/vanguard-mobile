// FREE-MODE committed-content loaders for the dev asset server.
//
// In free mode (no RA2_DIR, or ?assets=free) the plugin serves ORIGINAL-AUTHORED
// game data committed under apps/client/public/free/ instead of reading a Red Alert 2
// install. This module reads those committed files and builds the free terrain atlas:
//
//   public/free/rules.json         -> the /assets/rules payload (already the WireRules
//                                     shape fetchRules parses: general + record maps).
//   public/free/ai.ini             -> the /assets/ai payload text (fetchAiDb parses it).
//   public/free/maps/<name>.json   -> a /assets/map payload (the SerializedMap shape
//                                     fetchMap parses); falls back to the manifest default.
//   (HD ground sheets)             -> the free terrain atlas, packed from the committed
//                                     clear + LAT family diamonds alone (no TMP/install).
//
// Everything is ORIGINAL content: the numbers are authored for this project, similar in
// spirit to RA2 but never a verbatim copy of EA's rules/ai/maps. The slice techno ids
// (NAPOWR, HTNK, ...) are used only as identifiers.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { packAtlas, type PackInput } from './atlas.js';
import { extrudeBorder, type ConvertedTerrain } from './terrain.js';
import { loadHdGround, loadHdGroundFamilies, hdGroundDir, type HdGround } from './hdGround.js';
import { decodeRgbaPng } from './hdBuildings.js';

/** Absolute path to the committed free-content dir under the client's public/. */
export function freeDir(clientDir: string): string {
  return join(clientDir, 'public', 'free');
}

/** Absolute path to the committed free maps dir. */
export function freeMapsDir(clientDir: string): string {
  return join(freeDir(clientDir), 'maps');
}

/** Read the committed free rules.json (the WireRules payload), or undefined when absent. */
export function loadFreeRules(clientDir: string): unknown | undefined {
  const file = join(freeDir(clientDir), 'rules.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/** Read the committed free ai.ini text, or undefined when absent. */
export function loadFreeAiIni(clientDir: string): string | undefined {
  const file = join(freeDir(clientDir), 'ai.ini');
  if (!existsSync(file)) return undefined;
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

/** The maps manifest: an optional default stem served when a requested map is absent. */
interface FreeMapsManifest {
  readonly default?: string;
}

function loadFreeMapsManifest(clientDir: string): FreeMapsManifest | undefined {
  const file = join(freeMapsDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as FreeMapsManifest;
  } catch {
    return undefined;
  }
}

/**
 * The committed free maps as the menu-facing list: the ordered playable stems plus the
 * default (fallback) stem. Empty list + undefined default when no manifest is committed.
 * Used by the /assets/maps route so a FREE-mode menu can offer the ORIGINAL maps by name
 * (retail keeps its own static MENU_MAPS — the route reports free:false there).
 */
export function loadFreeMapsList(clientDir: string): { maps: string[]; default?: string } {
  interface Manifest {
    readonly default?: string;
    readonly maps?: readonly string[];
  }
  const file = join(freeMapsDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return { maps: [] };
  try {
    const m = JSON.parse(readFileSync(file, 'utf8')) as Manifest;
    const maps = Array.isArray(m.maps) ? m.maps.filter((s) => typeof s === 'string') : [];
    return m.default !== undefined ? { maps, default: m.default } : { maps };
  } catch {
    return { maps: [] };
  }
}

/** Read a committed free map JSON by stem (case-insensitive), or undefined. */
function readFreeMapFile(clientDir: string, stem: string): unknown | undefined {
  const dir = freeMapsDir(clientDir);
  if (!existsSync(dir)) return undefined;
  const wanted = `${stem.toLowerCase()}.json`;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return undefined;
  }
  const match = entries.find((e) => e.toLowerCase() === wanted && e.toLowerCase() !== 'manifest.json');
  if (!match) return undefined;
  try {
    return JSON.parse(readFileSync(join(dir, match), 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Resolve a requested map NAME to a committed free map payload. Tries an exact stem file
 * first (so `?map=Foo` serves free/maps/foo.json when present), else falls back to the
 * manifest's `default` stem — so the menu's stems (which the free build does not author
 * verbatim maps for) still boot the default original map. Undefined when nothing resolves.
 */
export function loadFreeMap(clientDir: string, name: string): unknown | undefined {
  const stem = name.replace(/\.(mmx|yrm|map|mpr|json)$/i, '');
  const exact = readFreeMapFile(clientDir, stem);
  if (exact !== undefined) return exact;
  const manifest = loadFreeMapsManifest(clientDir);
  if (manifest?.default) return readFreeMapFile(clientDir, manifest.default);
  return undefined;
}

/**
 * The free terrain tileNum convention (also used by the free map generator):
 *   * tileIndex 0            -> the flat CLEAR ground family (16 sub-tile variants).
 *   * tileIndex FAMILY_BASE+i -> LAT family i's single seamless diamond (sub-tile 0).
 * The free map keys its ground cells by these ids so the packed atlas resolves them.
 */
export const FREE_CLEAR_TILE_NUM = 0;
export const FREE_FAMILY_TILE_BASE = 100;

/**
 * The free WATER family tileNum convention (genFreeWater.mjs writes the art, genFreeContent.mjs
 * keys map cells to these ids):
 *   * FREE_WATER_TILE_NUM        -> the deep-water diamond (impassable Terrain.Water cell).
 *   * FREE_SHORE_TILE_BASE + i   -> shore transition diamond i, in water.json's `shores` order
 *                                   (the 4 diamond edges N/E/S/W + the 4 vertex corners). Shore
 *                                   cells stay Clear (walkable beach) — only deep water blocks.
 * Kept off the family range (100+) so both are stable regardless of how many LAT families exist.
 */
export const FREE_WATER_TILE_NUM = 10;
export const FREE_SHORE_TILE_BASE = 20;

/** water.json entry: theater -> the deep-water diamond + the ordered shore transition diamonds. */
interface FreeWaterManifestEntry {
  readonly water: { readonly file: string };
  readonly shores: readonly { readonly dir: string; readonly file: string }[];
}
type FreeWaterManifest = Readonly<Record<string, FreeWaterManifestEntry>>;

/** A loaded free-water family: the deep-water diamond + shore diamonds (RGBA, in manifest order). */
export interface FreeWater {
  readonly tileW: number;
  readonly tileH: number;
  readonly water: Uint8Array; // tileW*tileH*4
  /** Shore diamonds in water.json order; index i -> tileNum FREE_SHORE_TILE_BASE + i. */
  readonly shores: readonly { readonly dir: string; readonly rgba: Uint8Array }[];
}

function loadFreeWaterManifest(clientDir: string): FreeWaterManifest | undefined {
  const file = join(hdGroundDir(clientDir), 'water.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as FreeWaterManifest;
  } catch {
    return undefined;
  }
}

/**
 * Load a theater's committed WATER family (deep-water diamond + ordered shore diamonds), or
 * undefined when none is committed (free maps then render water cells as the clear fallback,
 * but the cell stays Terrain.Water so passability is unaffected). Theater matched case-insensitively.
 */
export function loadFreeWater(clientDir: string, theater: string): FreeWater | undefined {
  const manifest = loadFreeWaterManifest(clientDir);
  if (!manifest) return undefined;
  const entry = manifest[theater.toLowerCase()];
  if (!entry) return undefined;
  const dir = hdGroundDir(clientDir);
  const readDiamond = (rel: string): Uint8Array | undefined => {
    const path = join(dir, rel);
    if (!existsSync(path)) return undefined;
    const png = decodeRgbaPng(readFileSync(path));
    return png.rgba;
  };
  const water = readDiamond(entry.water.file);
  if (!water) return undefined;
  const shores: { dir: string; rgba: Uint8Array }[] = [];
  for (const s of entry.shores) {
    const rgba = readDiamond(s.file);
    if (rgba) shores.push({ dir: s.dir, rgba });
  }
  return { tileW: BASE_TILE_W, tileH: BASE_TILE_H, water, shores };
}

/** One RGBA diamond to pack into the free terrain atlas. */
interface FreeTile {
  readonly tileIndex: number;
  readonly subTile: number;
  readonly rgba: Uint8Array; // tileW*tileH*4
  readonly tileW: number;
  readonly tileH: number;
}

/** Collect the committed ground diamonds (clear + LAT families) for a theater. */
function collectFreeTiles(clientDir: string, theater: string): FreeTile[] {
  const tiles: FreeTile[] = [];
  const clear: HdGround | undefined = loadHdGround(clientDir, theater);
  if (clear) {
    for (let s = 0; s < clear.subTiles.length; s++) {
      tiles.push({
        tileIndex: FREE_CLEAR_TILE_NUM,
        subTile: s,
        rgba: clear.subTiles[s]!,
        tileW: clear.tileW,
        tileH: clear.tileH,
      });
    }
  }
  const families = loadHdGroundFamilies(clientDir, theater);
  families.forEach((fam, i) => {
    const g = fam.ground;
    if (g.subTiles[0]) {
      tiles.push({
        tileIndex: FREE_FAMILY_TILE_BASE + i,
        subTile: 0,
        rgba: g.subTiles[0],
        tileW: g.tileW,
        tileH: g.tileH,
      });
    }
  });
  // WATER family: the deep-water diamond at FREE_WATER_TILE_NUM + each shore diamond at
  // FREE_SHORE_TILE_BASE+i (water.json order). Absent when no water art is committed.
  const wf = loadFreeWater(clientDir, theater);
  if (wf) {
    tiles.push({ tileIndex: FREE_WATER_TILE_NUM, subTile: 0, rgba: wf.water, tileW: wf.tileW, tileH: wf.tileH });
    wf.shores.forEach((s, i) => {
      tiles.push({ tileIndex: FREE_SHORE_TILE_BASE + i, subTile: 0, rgba: s.rgba, tileW: wf.tileW, tileH: wf.tileH });
    });
  }
  return tiles;
}

/** The base RA2 cell diamond footprint the render layer projects each cell onto. */
const BASE_TILE_W = 60;
const BASE_TILE_H = 30;

/**
 * Build the FREE terrain atlas for a theater from the committed HD ground diamonds ALONE
 * (no TMP tiles / install). Packs the clear family's 16 variants plus each LAT family's
 * seamless diamond into a pow2 RGBA atlas with the same {@link ConvertedTerrain} shape the
 * retail terrain route emits. Cliffs/slopes are simply absent (free maps are flat).
 * Returns undefined when no committed ground art exists for the theater.
 */
export function buildFreeTerrainAtlas(clientDir: string, theater: string): ConvertedTerrain | undefined {
  const src = collectFreeTiles(clientDir, theater);
  if (src.length === 0) return undefined;

  const inputs: PackInput[] = src.map((t) => ({ w: t.tileW, h: t.tileH }));
  const pack = packAtlas(inputs, 1);
  const atlasRgba = new Uint8Array(pack.width * pack.height * 4);

  const tiles: ConvertedTerrain['tiles'] = src.map((t, i) => {
    const rect = pack.rects[i]!;
    for (let py = 0; py < t.tileH; py++) {
      for (let px = 0; px < t.tileW; px++) {
        const s = (py * t.tileW + px) * 4;
        if (t.rgba[s + 3] === 0) continue; // transparent outside the diamond mask
        const d = ((rect.y + py) * pack.width + (rect.x + px)) * 4;
        atlasRgba[d] = t.rgba[s]!;
        atlasRgba[d + 1] = t.rgba[s + 1]!;
        atlasRgba[d + 2] = t.rgba[s + 2]!;
        atlasRgba[d + 3] = t.rgba[s + 3]!;
      }
    }
    extrudeBorder(atlasRgba, pack.width, rect.x, rect.y, t.tileW, t.tileH);
    return {
      tileIndex: t.tileIndex,
      subTile: t.subTile,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      anchorX: 0,
      anchorY: 0,
      height: 0,
      rampType: 0,
    };
  });

  return {
    tileWidth: BASE_TILE_W,
    tileHeight: BASE_TILE_H,
    atlasWidth: pack.width,
    atlasHeight: pack.height,
    atlasRgba,
    tiles,
  };
}

/** True when a theater has committed free ground art (so the free terrain route can serve). */
export function hasFreeGround(clientDir: string): boolean {
  return existsSync(join(hdGroundDir(clientDir), 'manifest.json'));
}
