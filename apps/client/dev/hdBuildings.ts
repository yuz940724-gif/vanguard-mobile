// HD building-art loader for the dev asset server (pure logic + a tiny PNG decode).
//
// The genHdBuildings.mjs tool writes MODERN AI-generated building sprites (original
// art, committed) to apps/client/public/hd/buildings/<TYPE>.png plus a manifest.json
// describing each building's foundation + trimmed pixel dims. This module turns one
// of those PNGs into a single-frame {@link ConvertedSprite} the existing
// sendSpriteAtlas transport already knows how to serve — so the client draws HD art
// wherever an SHP building used to be, with a `renderScale` that shrinks the hi-dpi
// source to the SAME iso footprint the SHP occupied (retina benefit from the 2x px).
//
// SCALE MATH (documented so the render side and this producer agree):
//   A WxH-foundation building occupies an iso footprint whose screen WIDTH is
//   (W + H) * HALF_TILE_W px (HALF_TILE_W = 30, the RA2 diamond half-width). We fit
//   the trimmed HD art's WIDTH to EXACTLY that footprint and keep its own aspect ratio
//   for height (buildings rise well above their footprint). So:
//     targetW    = (fw + fh) * HALF_TILE_W          // on-screen CSS px, resolution-independent
//     renderScale = targetW / trimmedW
//   The atlas frame is the ALPHA-TRIMMED content box (see alphaBboxTrim) positioned by its
//   offset within the full-image box; the render layer multiplies frame w/h AND the
//   box-center by renderScale (entities.ts), so the
//   DRAWN width = trimmedW * renderScale = targetW = (fw+fh)*HALF_TILE_W exactly — the
//   invariant, regardless of the source PNG's pixel resolution.
//
//   HI-DPI SOURCE (texture density only, NOT on-screen size): the generator bakes the
//   art at ~2x the on-screen footprint so the GPU has a denser texture to downsample
//   (retina crispness). That density lives entirely in trimmedW: a 2x-denser source has
//   a 2x-larger trimmedW, which renderScale divides straight back out — the DRAWN width
//   is unchanged. The old code multiplied targetW by a FOOTPRINT_GAIN of 2, which leaked
//   the density factor into the on-screen size and drew every building ~2x too big; the
//   gain is gone (density is already free via trimmedW). FOOTPRINT_GAIN is retained as a
//   deprecated `1` constant for one release so external importers don't break.
//
// Only node:fs + node:zlib are used for the decode; no native image deps (mirrors
// png.ts's encoder, which likewise leans on zlib). Kept dependency-light + pure so
// it is unit-testable with a synthetic PNG.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { ConvertedSprite } from './sprite.js';

/** RA2 iso diamond half-width in px (mirrors render/iso/transform HALF_TILE_W). */
export const HALF_TILE_W = 30;
/**
 * @deprecated On-screen footprint gain — now always 1. The hi-dpi (~2x) source density
 * lives in `trimmedW` and is divided straight back out by {@link hdRenderScale}, so it
 * must NOT multiply the target on-screen width. A value of 2 (the old default) leaked the
 * texture-density factor into the DRAWN size and rendered every building ~2x too big
 * (a ConYard 4x4 spanned ~480px instead of 240px). Kept as an exported `1` for one release
 * so external importers keep compiling; the invariant is DRAWN width = (fw+fh)*HALF_TILE_W.
 */
export const FOOTPRINT_GAIN = 1;

/** One manifest entry (written by genHdBuildings.mjs --finalize). */
export interface HdManifestEntry {
  readonly file: string;
  readonly foundationW: number;
  readonly foundationH: number;
  /**
   * The TRIMMED content dimensions (the tight alpha bounding box, {@link ALPHA_TRIM_MIN}
   * threshold) in source px — NOT the full PNG size. {@link hdRenderScale} fits THIS width
   * to the iso footprint, so the visible art fills its cells with no empty margin. Regenerated
   * by genHdBuildings.mjs --finalize; recomputed defensively at load ({@link alphaBboxTrim}).
   */
  readonly trimmedW: number;
  readonly trimmedH: number;
  /**
   * Top-left of the trimmed content within the full PNG (px). The drawn crop keeps its
   * original position relative to the full-image box so the anchor is unchanged. Optional
   * for back-compat with pre-trim manifests (defaults 0,0 => full image).
   */
  readonly trimX?: number;
  readonly trimY?: number;
  /**
   * RETAIL DRAW-DISPLACEMENT (resolution-independent), baked so HD art lands EXACTLY where
   * the retail SHP lands. A retail SHP frame0 is NOT box-centered: Westwood authored a per-
   * frame draw offset (`frame.x`/`frame.y`) so the art sits off-center within the SHP box
   * (`shp.cx`/`shp.cy`). The render layer's box-center formula therefore draws retail at a
   * displacement of `retailDx = frame0.x + frame0.w/2 - shp.cx/2` screen px from the anchor
   * (likewise `retailDy` in y). HD atlases are box-centered (displacement ~0), so without a
   * correction they plant several px sideways vs retail (probe-verified on NAWEAP/NAPOWR).
   *
   * These fields carry that retail displacement as a FRACTION of the drawn iso-footprint
   * width/height ((fw+fh)*HALF_TILE_W and the retail box height at the same scale), so it is
   * independent of both the HD source resolution and the retail SHP resolution. When present,
   * {@link hdSpriteFromPng} bakes an equivalent `offsetX`/`offsetY` into the HD frame so the
   * render layer's UNCHANGED box-center math lands the HD art on the retail hotspot (<=2px).
   * OMITTED for HD art with no retail counterpart (kept box-centered) and for pre-existing
   * manifests (behaviour unchanged — this is a pure additive metadata correction, no regen).
   */
  readonly retailOffsetXFrac?: number;
  readonly retailOffsetYFrac?: number;
  readonly anchor: string;
}

/**
 * The retail draw-displacement of a building's SHP frame0, as a FRACTION of the drawn iso
 * footprint, from the raw retail SHP box geometry. This is the value genHdBuildings bakes
 * into the manifest (retailOffsetXFrac/YFrac) once retail SHP metadata is available; exported
 * + pure so the producer and this loader agree on the exact formula (and so it is unit-tested).
 *
 * A retail SHP draws 1:1, so its on-screen displacement from the foundation anchor is exactly
 * the box-center delta of frame0 in SHP px: `dx = frameX + frameW/2 - shpCx/2` (and `dy`
 * analogously). The retail box is presented at the shared iso footprint by a UNIFORM scale
 * (footW / shpCx), so the on-screen displacement is `dx * footW/shpCx`, and its FRACTION of the
 * drawn footprint width is `(dx*footW/shpCx)/footW = dx/shpCx` — footW cancels, leaving a pure
 * box-fraction independent of both the retail and the HD source resolution. The scale is UNIFORM
 * (footW/shpCx) for both axes, so the y delta divides by the SAME shpCx (never shpCy).
 */
export function retailDrawOffsetFrac(
  frameX: number,
  frameY: number,
  frameW: number,
  frameH: number,
  shpCx: number,
  shpCy: number,
): { x: number; y: number } {
  if (shpCx <= 0) return { x: 0, y: 0 };
  const dx = frameX + frameW / 2 - shpCx / 2;
  const dy = frameY + frameH / 2 - shpCy / 2;
  return { x: dx / shpCx, y: dy / shpCx };
}

/**
 * Alpha threshold below which a pixel is treated as an empty SPECK (stray anti-alias dust)
 * and excluded from the trim bounding box. RA2/CD HD art has faint AA fringe that would
 * otherwise defeat trimming; ignoring alpha < 8 finds the true opaque content box.
 */
export const ALPHA_TRIM_MIN = 8;

/** The manifest.json shape: building type -> entry. */
export type HdManifest = Readonly<Record<string, HdManifestEntry>>;

/** Absolute path to the HD buildings dir under the client's public/. */
export function hdBuildingsDir(clientDir: string): string {
  return join(clientDir, 'public', 'hd', 'buildings');
}

/** Read + parse manifest.json, or undefined when the HD art hasn't been generated. */
export function loadHdManifest(clientDir: string): HdManifest | undefined {
  const file = join(hdBuildingsDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as HdManifest;
  } catch {
    return undefined;
  }
}

// --- Minimal PNG decode (8-bit RGBA, non-interlaced) -------------------------

function readU32(b: Uint8Array, o: number): number {
  return ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** A decoded RGBA image. */
export interface DecodedPng {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

/**
 * Decode an 8-bit RGBA, non-interlaced PNG (color type 6) to straight RGBA. Handles
 * the five standard row filters. Throws on any other PNG variant (the generator only
 * ever writes this variant). Small + pure so a synthetic PNG round-trips in tests.
 */
export function decodeRgbaPng(buf: Uint8Array): DecodedPng {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error('not a PNG');
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idat: Uint8Array[] = [];
  let p = 8;
  while (p < buf.length) {
    const len = readU32(buf, p);
    const type = String.fromCharCode(buf[p + 4]!, buf[p + 5]!, buf[p + 6]!, buf[p + 7]!);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = readU32(data, 0);
      height = readU32(data, 4);
      bitDepth = data[8]!;
      colorType = data[9]!;
    } else if (type === 'IDAT') {
      idat.push(data.slice());
    } else if (type === 'IEND') {
      break;
    }
    p += 12 + len;
  }
  if (bitDepth !== 8 || colorType !== 6) {
    throw new Error(`unsupported PNG (bitDepth=${bitDepth}, colorType=${colorType}); need 8-bit RGBA`);
  }
  const merged = Buffer.concat(idat.map((d) => Buffer.from(d.buffer, d.byteOffset, d.byteLength)));
  const raw = inflateSync(merged);
  const stride = width * 4;
  const rgba = new Uint8Array(width * height * 4);
  let prevRow = new Uint8Array(stride);
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++]!;
    const row = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[src++]!;
      const a = x >= 4 ? row[x - 4]! : 0;
      const b = prevRow[x]!;
      const c = x >= 4 ? prevRow[x - 4]! : 0;
      let val: number;
      switch (filter) {
        case 0: val = rawByte; break;
        case 1: val = rawByte + a; break;
        case 2: val = rawByte + b; break;
        case 3: val = rawByte + ((a + b) >> 1); break;
        case 4: val = rawByte + paeth(a, b, c); break;
        default: throw new Error(`bad PNG row filter ${filter}`);
      }
      row[x] = val & 0xff;
    }
    rgba.set(row, y * stride);
    prevRow = row;
  }
  return { width, height, rgba };
}

// --- Alpha-bbox trim ---------------------------------------------------------

/** A tight bounding box of a decoded PNG's non-transparent content (source px). */
export interface TrimBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Compute the tight alpha bounding box of an RGBA image: the smallest rect containing every
 * pixel whose alpha >= {@link ALPHA_TRIM_MIN}. Pixels below that alpha are treated as empty
 * AA specks and excluded, so the box is the real opaque-content extent — NOT the full PNG.
 * A fully-transparent image returns the whole image (nothing to trim). Pure + tested.
 */
export function alphaBboxTrim(png: DecodedPng): TrimBox {
  const { width, height, rgba } = png;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (rgba[row + x * 4 + 3]! >= ALPHA_TRIM_MIN) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return { x: 0, y: 0, w: width, h: height };
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Crop an RGBA image to a sub-rect, returning a fresh tightly-packed RGBA buffer. */
export function cropRgba(png: DecodedPng, box: TrimBox): Uint8Array {
  const { width, rgba } = png;
  const out = new Uint8Array(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    const src = ((box.y + y) * width + box.x) * 4;
    out.set(rgba.subarray(src, src + box.w * 4), y * box.w * 4);
  }
  return out;
}

// --- Atlas assembly ----------------------------------------------------------

/**
 * On-screen (CSS px) drawn WIDTH of an HD building of the given foundation: the iso
 * footprint width `(fw + fh) * HALF_TILE_W`. This is the render invariant — the drawn
 * width is exactly this regardless of the source PNG's pixel resolution. Pure.
 */
export function hdFootprintWidth(foundationW: number, foundationH: number): number {
  return (foundationW + foundationH) * HALF_TILE_W;
}

/**
 * The renderScale that fits an HD building's trimmed width to its foundation's iso
 * footprint width (see the module header's SCALE MATH): renderScale = targetW / trimmedW,
 * where targetW = (fw+fh)*HALF_TILE_W. The render layer draws frame.w * renderScale, so the
 * DRAWN width is exactly targetW — the hi-dpi source density in trimmedW divides out. Pure
 * so it is unit-testable independent of any file I/O.
 */
export function hdRenderScale(entry: HdManifestEntry): number {
  const targetW = hdFootprintWidth(entry.foundationW, entry.foundationH);
  if (entry.trimmedW <= 0) return 1;
  return targetW / entry.trimmedW;
}

/**
 * Build a single-frame ConvertedSprite from a decoded HD PNG + its manifest entry.
 *
 * REAL ALPHA-BBOX TRIM: the served frame is CROPPED to the PNG's tight opaque-content box
 * ({@link alphaBboxTrim}), not the full image — so the empty AA margin around the art no
 * longer pads the footprint math. The crop keeps its ORIGINAL position via the frame's
 * offsetX/offsetY (= trim origin) against the full-image `spriteWidth/spriteHeight` box, so
 * the on-screen anchor is unchanged; only the empty border is removed. `renderScale` fits the
 * TRIMMED width to the iso footprint (via `entry.trimmedW`, which the manifest stores as the
 * trimmed dims), so the visible art fills its cells exactly. The color plane carries the
 * cropped RGBA directly (HD art is house-neutral — no remap plane).
 */
export function hdSpriteFromPng(
  typeName: string,
  png: DecodedPng,
  entry: HdManifestEntry,
): ConvertedSprite {
  const { width, height, rgba } = png;
  const box = alphaBboxTrim(png);
  // When the opaque content already fills the whole image the box IS the full PNG — keep the
  // original buffer (no copy) so a fully-covered sprite is a zero-cost pass-through.
  const isFull = box.x === 0 && box.y === 0 && box.w === width && box.h === height;
  const colorRgba = isFull ? rgba : cropRgba(png, box);
  // Fit the ACTUAL trimmed width (box.w) to the footprint, so the invariant
  // drawn-width = box.w * renderScale = targetW holds even if the manifest's cached
  // trimmedW drifts from the real crop. The manifest trimmedW/H is metadata that should
  // match box.w/h (see genHdBuildings --finalize); we derive the scale from the crop.
  const targetW = hdFootprintWidth(entry.foundationW, entry.foundationH);
  const renderScale = box.w > 0 ? targetW / box.w : 1;
  // RETAIL ANCHOR BAKE: HD art is box-centered, but a retail SHP frame0 sits off-center in its
  // box (Westwood's authored draw offset). When the manifest carries the retail displacement
  // (as a fraction of the drawn footprint — see retailDrawOffsetFrac), inject an equivalent
  // pixel offset into the HD frame so the render layer's UNCHANGED box-center formula lands the
  // HD art on the retail hotspot. The render displacement is s*(offsetX + w/2 - spriteWidth/2)
  // with s = renderScale = targetW/box.w; adding fracX*box.w to offsetX contributes
  // s*fracX*box.w = fracX*targetW = the retail on-screen displacement. box.w scales BOTH axes
  // (the fraction is of the drawn footprint width; renderScale is uniform). Absent frac -> 0
  // (box-centered, unchanged) so pre-existing manifests and no-retail-counterpart art regress
  // to exactly the current behaviour.
  const bakeX = (entry.retailOffsetXFrac ?? 0) * box.w;
  const bakeY = (entry.retailOffsetYFrac ?? 0) * box.w;
  return {
    name: `hd:${typeName.toLowerCase()}`,
    frameCount: 1,
    // The BOX is the full PNG so the frame's offset positions the crop where it was.
    spriteWidth: width,
    spriteHeight: height,
    // The color atlas is the tightly-cropped content (trimmed bbox), or the full image
    // when nothing was trimmable.
    atlasWidth: box.w,
    atlasHeight: box.h,
    colorRgba,
    frames: [{ x: 0, y: 0, w: box.w, h: box.h, offsetX: box.x + bakeX, offsetY: box.y + bakeY }],
    renderScale,
  };
}

/**
 * Resolve a techno id to its HD building ConvertedSprite, or undefined when no HD
 * art exists for it (the caller then falls back to the retail SHP). Reads the
 * manifest + PNG off disk under the client's public/hd/buildings dir.
 */
export function loadHdBuilding(clientDir: string, typeName: string): ConvertedSprite | undefined {
  const manifest = loadHdManifest(clientDir);
  if (!manifest) return undefined;
  const entry = manifest[typeName.toUpperCase()];
  if (!entry) return undefined;
  const file = join(hdBuildingsDir(clientDir), entry.file);
  if (!existsSync(file)) return undefined;
  const png = decodeRgbaPng(readFileSync(file));
  return hdSpriteFromPng(typeName, png, entry);
}
