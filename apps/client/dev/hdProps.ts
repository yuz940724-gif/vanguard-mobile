// HD terrain-PROP loader for the dev asset server (pure logic + PNG decode reuse).
//
// genProps.mjs writes ORIGINAL AI-generated, ALREADY-DOWNSCALED single-frame sprites
// for the highest-frequency neutral map props (desert-scrub trees) to
// apps/client/public/hd/props/<TYPE>.png plus a manifest.json. This module turns one
// of those PNGs into a single-frame {@link ConvertedSprite} the existing
// sendSpriteAtlas transport serves, so the /assets/terrainobj route can prefer the
// committed HD prop over the retail SHP.
//
// KEY DIFFERENCE vs hdBuildings.ts: props are drawn by the RENDER props layer
// (packages/render/src/scene/props.ts), which draws each frame at its RAW pixel w/h
// and does NOT honour a `renderScale`. So the committed PNG is finalized SMALL (the
// genProps --finalize downscales the trimmed art to a retail-comparable footprint),
// and this loader serves it 1:1 (no renderScale) with a full-image single frame.
//
// The PNG decode + alpha-trim helpers are reused from hdBuildings.ts so both the HD
// building and HD prop paths share one tested decoder.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConvertedSprite } from './sprite.js';
import { decodeRgbaPng, alphaBboxTrim, cropRgba, type DecodedPng } from './hdBuildings.js';

/** One prop manifest entry (written by genProps.mjs --finalize). */
export interface HdPropEntry {
  readonly file: string;
  readonly foundationW: number;
  readonly foundationH: number;
  /** The committed PNG's pixel dims AFTER finalize downscale (drawn 1:1 by props.ts). */
  readonly width: number;
  readonly height: number;
  readonly anchor: string;
}

/** manifest.json shape: prop type id -> entry. */
export type HdPropManifest = Readonly<Record<string, HdPropEntry>>;

/** Absolute path to the HD props dir under the client's public/. */
export function hdPropsDir(clientDir: string): string {
  return join(clientDir, 'public', 'hd', 'props');
}

/** Read + parse the props manifest, or undefined when no prop art is committed. */
export function loadHdPropManifest(clientDir: string): HdPropManifest | undefined {
  const file = join(hdPropsDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as HdPropManifest;
  } catch {
    return undefined;
  }
}

/**
 * Build a single-frame ConvertedSprite from a decoded (already-small) prop PNG. The
 * served frame is CROPPED to the tight alpha bbox so the bottom-center hotspot math
 * in props.ts anchors the visible art (not the transparent margin) on the cell; the
 * crop keeps its position via offsetX/offsetY against the full-image box. NO
 * renderScale — the finalize step already sized the art in real pixels, and the props
 * layer draws frames 1:1.
 */
export function hdPropFromPng(typeName: string, png: DecodedPng): ConvertedSprite {
  const { width, height, rgba } = png;
  const box = alphaBboxTrim(png);
  const isFull = box.x === 0 && box.y === 0 && box.w === width && box.h === height;
  const colorRgba = isFull ? rgba : cropRgba(png, box);
  return {
    name: `prop:${typeName.toLowerCase()}`,
    frameCount: 1,
    spriteWidth: width,
    spriteHeight: height,
    atlasWidth: box.w,
    atlasHeight: box.h,
    colorRgba,
    frames: [{ x: 0, y: 0, w: box.w, h: box.h, offsetX: box.x, offsetY: box.y }],
  };
}

/**
 * Resolve a terrain-object type id to its committed HD prop ConvertedSprite, or
 * undefined when no HD art exists for it (the caller then falls back to the retail
 * terrain-object SHP). Reads the manifest + PNG off disk under public/hd/props.
 */
export function loadHdProp(clientDir: string, typeName: string): ConvertedSprite | undefined {
  const manifest = loadHdPropManifest(clientDir);
  if (!manifest) return undefined;
  const entry = manifest[typeName.toUpperCase()];
  if (!entry) return undefined;
  const file = join(hdPropsDir(clientDir), entry.file);
  if (!existsSync(file)) return undefined;
  const png = decodeRgbaPng(readFileSync(file));
  return hdPropFromPng(typeName, png);
}
