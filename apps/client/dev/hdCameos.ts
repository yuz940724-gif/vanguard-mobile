// HD UNIT-CAMEO loader for the dev asset server (pure logic + PNG decode reuse).
//
// genUnitCameos.mjs writes ORIGINAL AI-generated unit PORTRAITS (the unit on a
// transparent background, trimmed + downscaled) to apps/client/public/hd/cameos/
// <TYPE>.png plus a manifest.json. This module composes one of those portraits onto
// the SAME 60x48 dark bevel cameo panel the HD-building cameos use (composeCameo), so
// the sidebar icon for E2 / HTNK / HARV / SMCV matches the rest of the generated art.
//
// The compose step is the pure cameo.ts pipeline (trim to opaque bounds, aspect-fit
// into the padded panel, blit over the bevel), identical to how the cameo route builds
// a building cameo from its HD PNG — only the source is a committed unit portrait
// instead of the HD building sprite.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConvertedSprite } from './sprite.js';
import { decodeRgbaPng } from './hdBuildings.js';
import { composeCameo, type RgbaImage } from './cameo.js';

/** One unit-cameo manifest entry (written by genUnitCameos.mjs --finalize). */
export interface HdCameoEntry {
  readonly file: string;
  readonly width: number;
  readonly height: number;
}

/** manifest.json shape: unit type id -> entry. */
export type HdCameoManifest = Readonly<Record<string, HdCameoEntry>>;

/** Absolute path to the HD cameos dir under the client's public/. */
export function hdCameosDir(clientDir: string): string {
  return join(clientDir, 'public', 'hd', 'cameos');
}

/** Read + parse the cameo manifest, or undefined when no unit cameo art is committed. */
export function loadHdCameoManifest(clientDir: string): HdCameoManifest | undefined {
  const file = join(hdCameosDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as HdCameoManifest;
  } catch {
    return undefined;
  }
}

/**
 * Compose a committed unit portrait into a 60x48 cameo ConvertedSprite, or undefined
 * when no committed portrait exists for the type (the caller then falls back to the
 * generated-from-techno-art cameo). The portrait's whole image is passed to
 * composeCameo, which trims it to its opaque bounds and fits it into the bevel panel.
 */
export function loadHdUnitCameo(clientDir: string, typeName: string): ConvertedSprite | undefined {
  const manifest = loadHdCameoManifest(clientDir);
  if (!manifest) return undefined;
  const entry = manifest[typeName.toUpperCase()];
  if (!entry) return undefined;
  const file = join(hdCameosDir(clientDir), entry.file);
  if (!existsSync(file)) return undefined;
  const png = decodeRgbaPng(readFileSync(file));
  const img: RgbaImage = { width: png.width, height: png.height, rgba: png.rgba };
  return composeCameo(typeName.toUpperCase(), img, { x: 0, y: 0, w: png.width, h: png.height });
}
