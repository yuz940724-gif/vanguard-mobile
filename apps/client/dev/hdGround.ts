// HD GROUND-TEXTURE loader for the dev asset server (pure logic + PNG decode reuse).
//
// genGround.mjs writes ORIGINAL AI-generated SEAMLESS ground textures, already sliced
// into the 16 clear diamond sub-tiles, to apps/client/public/hd/ground/<theater>.png (a
// (16*60)x30 strip of masked 60x30 diamonds) plus a manifest.json. This module reads a
// theater's strip and hands back the 16 RGBA diamonds so the terrain route can OVERWRITE
// the clear tile family's pixels — used ONLY by the FREE-mode terrain path
// (buildFreeTerrainAtlas); the classic (retail) terrain route never consults committed
// ground, so classic rendering is pure install art (the classic-pure contract).

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeRgbaPng } from './hdBuildings.js';

/** One ground manifest entry (written by genGround.mjs --finalize). */
export interface HdGroundEntry {
  readonly file: string;
  readonly tileW: number;
  readonly tileH: number;
  readonly variants: number;
}

/** manifest.json shape: theater -> entry. */
export type HdGroundManifest = Readonly<Record<string, HdGroundEntry>>;

/** The 16 sliced clear diamonds for a theater: RGBA sub-tiles + geometry. */
export interface HdGround {
  readonly tileW: number;
  readonly tileH: number;
  readonly variants: number;
  /** subTiles[s] = one 60x30 RGBA diamond (tileW*tileH*4 bytes), s = (x&3)+((y&3)<<2). */
  readonly subTiles: readonly Uint8Array[];
}

/**
 * One LAT family manifest entry (written by genGround.mjs --finalize to families.json). Like
 * an HdGroundEntry plus the material tag and the TileSet FileName bases whose global tileNum
 * ranges this sheet overwrites (resolved at runtime via theater.tileNumRangeForFileName).
 */
export interface HdGroundFamilyEntry extends HdGroundEntry {
  readonly material: string;
  readonly fileNames: readonly string[];
}

/** families.json shape: theater -> the LAT families committed for it. */
export type HdGroundFamiliesManifest = Readonly<Record<string, readonly HdGroundFamilyEntry[]>>;

/** A loaded LAT family: its manifest entry + the sliced diamond sub-tiles. */
export interface HdGroundFamily {
  readonly entry: HdGroundFamilyEntry;
  readonly ground: HdGround;
}

/** Absolute path to the HD ground dir under the client's public/. */
export function hdGroundDir(clientDir: string): string {
  return join(clientDir, 'public', 'hd', 'ground');
}

/** Read + parse the ground manifest, or undefined when no ground art is committed. */
export function loadHdGroundManifest(clientDir: string): HdGroundManifest | undefined {
  const file = join(hdGroundDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as HdGroundManifest;
  } catch {
    return undefined;
  }
}

/**
 * Slice a decoded ground STRIP into its `variants` diamond sub-tiles. The strip is
 * variants*tileW wide, tileH tall; sub-tile s is the [s*tileW, (s+1)*tileW) column
 * band. Each returned diamond is a tightly-packed tileW*tileH RGBA buffer (alpha 0
 * outside the diamond mask, as written by the finalize slicer). Pure over the decode.
 */
export function sliceGroundStrip(
  png: { width: number; height: number; rgba: Uint8Array },
  entry: HdGroundEntry,
): HdGround {
  const { tileW, tileH, variants } = entry;
  const subTiles: Uint8Array[] = [];
  for (let s = 0; s < variants; s++) {
    const tile = new Uint8Array(tileW * tileH * 4);
    for (let py = 0; py < tileH; py++) {
      for (let px = 0; px < tileW; px++) {
        const srcX = s * tileW + px;
        if (srcX >= png.width || py >= png.height) continue;
        const src = (py * png.width + srcX) * 4;
        const dst = (py * tileW + px) * 4;
        tile[dst] = png.rgba[src]!;
        tile[dst + 1] = png.rgba[src + 1]!;
        tile[dst + 2] = png.rgba[src + 2]!;
        tile[dst + 3] = png.rgba[src + 3]!;
      }
    }
    subTiles.push(tile);
  }
  return { tileW, tileH, variants, subTiles };
}

/**
 * Load a theater's committed HD ground (16 clear diamonds), or undefined when none is
 * committed (the free terrain route then has no ground art and 404s tolerantly).
 * Theater is matched case-insensitively.
 */
export function loadHdGround(clientDir: string, theater: string): HdGround | undefined {
  const manifest = loadHdGroundManifest(clientDir);
  if (!manifest) return undefined;
  const entry = manifest[theater.toLowerCase()];
  if (!entry) return undefined;
  const file = join(hdGroundDir(clientDir), entry.file);
  if (!existsSync(file)) return undefined;
  const png = decodeRgbaPng(readFileSync(file));
  return sliceGroundStrip(png, entry);
}

/** Read + parse families.json, or undefined when no LAT ground families are committed. */
export function loadHdGroundFamiliesManifest(clientDir: string): HdGroundFamiliesManifest | undefined {
  const file = join(hdGroundDir(clientDir), 'families.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as HdGroundFamiliesManifest;
  } catch {
    return undefined;
  }
}

/**
 * Load a theater's committed LAT ground families (each: its manifest entry + sliced diamonds),
 * or [] when none are committed. Theater is matched case-insensitively. Each family's sheet is
 * decoded + sliced once here so the terrain route can overwrite the family's tiles in the atlas.
 */
export function loadHdGroundFamilies(clientDir: string, theater: string): HdGroundFamily[] {
  const manifest = loadHdGroundFamiliesManifest(clientDir);
  if (!manifest) return [];
  const list = manifest[theater.toLowerCase()];
  if (!list) return [];
  const out: HdGroundFamily[] = [];
  for (const entry of list) {
    const file = join(hdGroundDir(clientDir), entry.file);
    if (!existsSync(file)) continue;
    const png = decodeRgbaPng(readFileSync(file));
    out.push({ entry, ground: sliceGroundStrip(png, entry) });
  }
  return out;
}

/**
 * Build the tileNum -> variant map for a LAT family from the per-FileName tileNum lists the
 * route resolves (theater.tileNumsForFileName). All matched tileNums (deduped, ascending)
 * map to variant 0 for a single-diamond family (variants<=1); a multi-variant family assigns
 * variants round-robin by ascending tileNum so the choice is deterministic.
 */
export function buildFamilyVariantMap(
  tileNumsPerBase: readonly (readonly number[])[],
  variants: number,
): Map<number, number> {
  const all = [...new Set(tileNumsPerBase.flat())].sort((a, b) => a - b);
  const map = new Map<number, number>();
  all.forEach((tn, i) => map.set(tn, variants <= 1 ? 0 : i % variants));
  return map;
}

/**
 * Overwrite a LAT ground FAMILY's tiles in a packed terrain atlas with the committed HD
 * diamond(s). Every packed tile whose tileIndex is a key of `tileNumToVariant` has its atlas
 * rect replaced by sub-tile `variant mod variants` — so a variants=1 family (every tileNum
 * maps to 0) paints one seamless diamond across the whole region (the intended LAT behaviour).
 * Keying by an explicit tileNum set (not a range) is required because a LAT FileName spans
 * several non-adjacent tilesets. Tiles absent from the map are untouched. Mutates `atlasRgba`
 * in place; returns the number of tiles overwritten.
 */
export function applyHdGroundFamily(
  atlasRgba: Uint8Array,
  atlasWidth: number,
  tiles: readonly { tileIndex: number; subTile: number; x: number; y: number; anchorX: number; anchorY: number }[],
  tileNumToVariant: ReadonlyMap<number, number>,
  ground: HdGround,
): number {
  let n = 0;
  for (const t of tiles) {
    const variant = tileNumToVariant.get(t.tileIndex);
    if (variant === undefined) continue;
    const v = ground.variants;
    const sub = ground.subTiles[((variant % v) + v) % v];
    if (!sub) continue;
    const ox = t.x + t.anchorX;
    const oy = t.y + t.anchorY;
    for (let py = 0; py < ground.tileH; py++) {
      for (let px = 0; px < ground.tileW; px++) {
        const s = (py * ground.tileW + px) * 4;
        if (sub[s + 3] === 0) continue; // keep transparent outside the diamond
        const d = ((oy + py) * atlasWidth + (ox + px)) * 4;
        atlasRgba[d] = sub[s]!;
        atlasRgba[d + 1] = sub[s + 1]!;
        atlasRgba[d + 2] = sub[s + 2]!;
        atlasRgba[d + 3] = sub[s + 3]!;
      }
    }
    n++;
  }
  return n;
}

/**
 * Overwrite the CLEAR tile family's pixels in a packed terrain atlas with the committed
 * HD ground diamonds. For every packed tile whose tileIndex === clearTileNum, the tile's
 * atlas rect (its 60x30 diamond region at rect.x/rect.y, anchor 0,0) is replaced by the
 * matching sub-tile (by subTile index, wrapped to the variant count). Non-clear tiles
 * (cliffs/slopes/other tilesets) are left untouched — the flat-clear-only slice. Mutates
 * `atlasRgba` in place. Returns the number of clear tiles overwritten.
 */
export function applyHdGround(
  atlasRgba: Uint8Array,
  atlasWidth: number,
  tiles: readonly { tileIndex: number; subTile: number; x: number; y: number; anchorX: number; anchorY: number }[],
  clearTileNum: number,
  ground: HdGround,
): number {
  let n = 0;
  for (const t of tiles) {
    if (t.tileIndex !== clearTileNum) continue;
    const sub = ground.subTiles[((t.subTile % ground.variants) + ground.variants) % ground.variants];
    if (!sub) continue;
    const ox = t.x + t.anchorX;
    const oy = t.y + t.anchorY;
    for (let py = 0; py < ground.tileH; py++) {
      for (let px = 0; px < ground.tileW; px++) {
        const s = (py * ground.tileW + px) * 4;
        if (sub[s + 3] === 0) continue; // keep transparent outside the diamond
        const ax = ox + px;
        const ay = oy + py;
        const d = (ay * atlasWidth + ax) * 4;
        atlasRgba[d] = sub[s]!;
        atlasRgba[d + 1] = sub[s + 1]!;
        atlasRgba[d + 2] = sub[s + 2]!;
        atlasRgba[d + 3] = sub[s + 3]!;
      }
    }
    n++;
  }
  return n;
}
