// HD combat-VFX EFFECT loader for the dev asset server (pure logic + PNG decode reuse).
//
// genEffects.mjs writes ORIGINAL AI-generated effect sprite-SHEETS (an NxN square grid
// of animation frames, already downscaled to retail-comparable per-frame size) to
// apps/client/public/hd/effects/<name>.png plus a manifest.json giving the grid
// geometry. This module slices one of those sheets into a multi-frame
// {@link ConvertedSprite} the existing sendSpriteAtlas transport serves, so the
// /assets/sprite/effect route can prefer the committed HD effect over the retail SHP.
//
// The atlas IS the committed sheet; the frames are the first `frameCount` grid cells
// (row-major). The render EFFECTS layer (packages/render/src/scene/effects.ts) draws
// each frame at its raw pixel size centered on the impact point — effects are a linear
// forward anim (frame 0..N-1, no facing, no shadow half), so no shadowFrameBase is set
// and the client's effectColorFrameCount falls back to the full frame count.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConvertedSprite } from './sprite.js';
import { decodeRgbaPng } from './hdBuildings.js';

/** One effect manifest entry (written by genEffects.mjs --finalize). */
export interface HdEffectEntry {
  readonly file: string;
  /** Grid columns (== rows; the sheet is a square NxN contact sheet). */
  readonly cols: number;
  readonly rows: number;
  /** Number of anim frames consumed, row-major (may be < cols*rows). */
  readonly frameCount: number;
  /** Per-cell pixel size after the finalize downscale (each cell is cellW x cellH). */
  readonly cellW: number;
  readonly cellH: number;
}

/** manifest.json shape: logical effect name -> entry. */
export type HdEffectManifest = Readonly<Record<string, HdEffectEntry>>;

/** Absolute path to the HD effects dir under the client's public/. */
export function hdEffectsDir(clientDir: string): string {
  return join(clientDir, 'public', 'hd', 'effects');
}

/** Read + parse the effects manifest, or undefined when no effect art is committed. */
export function loadHdEffectManifest(clientDir: string): HdEffectManifest | undefined {
  const file = join(hdEffectsDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as HdEffectManifest;
  } catch {
    return undefined;
  }
}

/**
 * Slice a decoded effect sheet into a linear-anim ConvertedSprite: `frameCount` frames
 * taken row-major from the NxN grid, each a cellW x cellH rect. The atlas is the sheet
 * itself; per-frame anchoring in effects.ts uses spriteWidth/spriteHeight (= one cell)
 * so each frame is centered on the impact point. Pure over the decoded PNG + geometry.
 */
export function hdEffectFromPng(
  name: string,
  png: { width: number; height: number; rgba: Uint8Array },
  entry: HdEffectEntry,
): ConvertedSprite {
  const { cols, rows, cellW, cellH } = entry;
  const count = Math.max(1, Math.min(entry.frameCount, cols * rows));
  const frames = [];
  for (let i = 0; i < count; i++) {
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    frames.push({ x: cx * cellW, y: cy * cellH, w: cellW, h: cellH, offsetX: 0, offsetY: 0 });
  }
  return {
    name: `effect:${name.toLowerCase()}`,
    frameCount: count,
    spriteWidth: cellW,
    spriteHeight: cellH,
    atlasWidth: png.width,
    atlasHeight: png.height,
    colorRgba: png.rgba,
    frames,
  };
}

/**
 * Resolve a logical effect name (flash/piff/explomed/explolrg — accepting either the
 * client's key or the sheet name) to its committed HD effect ConvertedSprite, or
 * undefined when no HD art exists (the caller then falls back to the retail SHP).
 */
export function loadHdEffect(clientDir: string, name: string): ConvertedSprite | undefined {
  const manifest = loadHdEffectManifest(clientDir);
  if (!manifest) return undefined;
  const entry = manifest[name.toLowerCase()];
  if (!entry) return undefined;
  const file = join(hdEffectsDir(clientDir), entry.file);
  if (!existsSync(file)) return undefined;
  const png = decodeRgbaPng(readFileSync(file));
  return hdEffectFromPng(name, png, entry);
}
