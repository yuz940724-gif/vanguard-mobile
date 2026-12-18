// HD generated-UNIT-SPRITE loader for the dev asset server (pure logic + PNG decode reuse).
//
// genUnitSprites.mjs writes ORIGINAL AI-generated unit art (committed) to
// apps/client/public/hd/units/<TYPE>.png plus a manifest.json. The committed PNG is a
// NORMALIZED horizontal STRIP of `facings` (8) equal cells — the unit drawn from
// N, NE, E, SE, S, SW, W, NW in the established dimetric game view, each cell already
// alpha-trimmed and centered at a fixed frameW x frameH by the generator's --slice step.
// Turreted vehicles (HTNK/HARV) additionally commit a <TYPE>_tur.png turret strip.
//
// This module turns one of those strips into the SAME ConvertedSprite the procedural
// path emits, so free-mode /assets/sprite/techno serves the generated art wherever a
// procedural placeholder used to be — RETAIL MODE IS UNTOUCHED (it still renders VXL):
//
//   * VEHICLE — a 32-facing body atlas built by NEAREST-FACING duplication: each of the
//     8 committed views covers 4 of the 32 sectors VEHICLE_32_FACING_LAYOUT expects
//     (sector s -> source view round(s/4) mod 8), so the render layer's straight
//     sector->frame mapping draws the nearest generated view. Turreted units get a
//     matching 32-facing turret atlas + hull pivot, exactly the shape drawTurret draws.
//   * INFANTRY (E2) — an 8-facing atlas whose WALK cycle is synthesized procedurally
//     from the single committed standing view per facing (a small vertical stride bob),
//     laid out as READY (frames 0..7) + WALK (frames 8..55) with the SequenceTable
//     infantryFrame()/the render layer expect — identical framing to makeInfantryWalkAtlas.
//
// HOUSE COLOR: the generated art is house-NEUTRAL RGBA (no remap plane), exactly like the
// committed HD BUILDING art (hdBuildings.ts) — units do not tint per player in free mode.
// This is a deliberate, stated limitation of the generated-art path; the procedural path
// (proceduralUnits.ts) keeps its full magenta-ramp remap for whatever falls back to it.
//
// Only node:fs + the shared PNG decode (hdBuildings.decodeRgbaPng) + the pure atlas packer
// are used, so the whole module is unit-testable against a synthetic committed strip.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { packAtlas, type PackInput } from './atlas.js';
import type { ConvertedSprite, TurretPart } from './sprite.js';
import type { SequenceTable } from './sequence.js';
import { decodeRgbaPng, type DecodedPng } from './hdBuildings.js';

/** Facings the committed unit strips provide (N, NE, E, SE, S, SW, W, NW). */
export const HD_UNIT_FACINGS = 8;
/** Body facings the render layer draws vehicles with (VEHICLE_32_FACING_LAYOUT). */
export const HD_VEHICLE_RENDER_FACINGS = 32;
/** Walk-cycle stride frames synthesized per infantry facing (matches makeInfantryWalkAtlas). */
export const HD_WALK_FRAMES = 6;

/** A turret strip's manifest sub-entry. */
export interface HdUnitTurretEntry {
  readonly file: string;
  readonly frameW: number;
  readonly frameH: number;
  /** Turret pivot in the body render frame (x right, y forward, z up). */
  readonly pivot: readonly [number, number, number];
}

/** One committed unit's manifest entry (written by genUnitSprites.mjs --slice). */
export interface HdUnitEntry {
  readonly file: string;
  /** 'vehicle' (32-facing body) or 'infantry' (8-facing walk). */
  readonly kind: 'vehicle' | 'infantry';
  /** Views packed in the committed strip; always {@link HD_UNIT_FACINGS} today. */
  readonly facings: number;
  readonly frameW: number;
  readonly frameH: number;
  /** Present for turreted vehicles (HTNK/HARV): the separate turret strip. */
  readonly turret?: HdUnitTurretEntry;
}

/** manifest.json shape: unit type id -> entry. */
export type HdUnitManifest = Readonly<Record<string, HdUnitEntry>>;

/** Absolute path to the HD units dir under the client's public/. */
export function hdUnitsDir(clientDir: string): string {
  return join(clientDir, 'public', 'hd', 'units');
}

/** Read + parse the units manifest, or undefined when no generated unit art is committed. */
export function loadHdUnitManifest(clientDir: string): HdUnitManifest | undefined {
  const file = join(hdUnitsDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as HdUnitManifest;
  } catch {
    return undefined;
  }
}

/** Copy cell `k` (frameW-wide column) out of a horizontal strip PNG into a fresh RGBA buffer. */
function cellRgba(strip: DecodedPng, k: number, frameW: number, frameH: number): Uint8Array {
  const out = new Uint8Array(frameW * frameH * 4);
  const x0 = k * frameW;
  for (let y = 0; y < frameH; y++) {
    if (y >= strip.height) break;
    for (let x = 0; x < frameW; x++) {
      const sx = x0 + x;
      if (sx >= strip.width) break;
      const s = (y * strip.width + sx) * 4;
      const d = (y * frameW + x) * 4;
      out[d] = strip.rgba[s]!;
      out[d + 1] = strip.rgba[s + 1]!;
      out[d + 2] = strip.rgba[s + 2]!;
      out[d + 3] = strip.rgba[s + 3]!;
    }
  }
  return out;
}

/**
 * Map a 32-facing render sector to the nearest committed 8-view index: sector s (0..31)
 * -> round(s/4) mod 8, so each generated view covers the 4 sectors centered on it
 * (view 0 = N covers sectors 30,31,0,1,2; view 1 = NE covers 3..6; ...). Pure + exported
 * so the duplication is unit-tested independent of any file I/O.
 */
export function nearestHdFacing(sector: number, facings = HD_UNIT_FACINGS): number {
  const step = HD_VEHICLE_RENDER_FACINGS / facings; // 4
  return Math.round(sector / step) % facings;
}

/** Small per-stride vertical bob (px, upward) for the synthesized infantry walk cycle. */
const WALK_BOB = [0, -1, -2, -1, 0, -1] as const;

/** Blit an already-frameW x frameH cell into a packed atlas at rect (rx,ry), shifted up by `bob`. */
function blitCell(
  cell: Uint8Array,
  frameW: number,
  frameH: number,
  atlas: Uint8Array,
  atlasW: number,
  rx: number,
  ry: number,
  bob: number,
): boolean {
  let any = false;
  for (let y = 0; y < frameH; y++) {
    const sy = y - bob; // bob upward: source row is BELOW the destination row
    if (sy < 0 || sy >= frameH) continue;
    for (let x = 0; x < frameW; x++) {
      const s = (sy * frameW + x) * 4;
      if (cell[s + 3] === 0) continue;
      const d = ((ry + y) * atlasW + (rx + x)) * 4;
      atlas[d] = cell[s]!;
      atlas[d + 1] = cell[s + 1]!;
      atlas[d + 2] = cell[s + 2]!;
      atlas[d + 3] = cell[s + 3]!;
      any = true;
    }
  }
  return any;
}

/** Pack `count` frames of a fixed frameW x frameH size, filling each via `paint`. */
function buildAtlas(
  count: number,
  frameW: number,
  frameH: number,
  paint: (frameIndex: number, atlas: Uint8Array, atlasW: number, rx: number, ry: number) => void,
): { atlasWidth: number; atlasHeight: number; rgba: Uint8Array; frames: ConvertedSprite['frames'] } {
  const inputs: PackInput[] = Array.from({ length: count }, () => ({ w: frameW, h: frameH }));
  const pack = packAtlas(inputs, 1);
  const rgba = new Uint8Array(pack.width * pack.height * 4);
  const frames = pack.rects.map((rect, i) => {
    paint(i, rgba, pack.width, rect.x, rect.y);
    return { x: rect.x, y: rect.y, w: frameW, h: frameH, offsetX: 0, offsetY: 0 };
  });
  return { atlasWidth: pack.width, atlasHeight: pack.height, rgba, frames };
}

/** Build the 32-facing turret atlas from an 8-view turret strip (nearest-facing dup). */
function buildTurret(strip: DecodedPng, entry: HdUnitTurretEntry, facings: number): TurretPart {
  const cells = Array.from({ length: facings }, (_v, k) => cellRgba(strip, k, entry.frameW, entry.frameH));
  const built = buildAtlas(HD_VEHICLE_RENDER_FACINGS, entry.frameW, entry.frameH, (i, atlas, aw, rx, ry) => {
    const cell = cells[nearestHdFacing(i, facings)]!;
    blitCell(cell, entry.frameW, entry.frameH, atlas, aw, rx, ry, 0);
  });
  return {
    colorRgba: built.rgba,
    frameCount: HD_VEHICLE_RENDER_FACINGS,
    spriteWidth: entry.frameW,
    spriteHeight: entry.frameH,
    atlasWidth: built.atlasWidth,
    atlasHeight: built.atlasHeight,
    frames: built.frames,
    pivot: [entry.pivot[0], entry.pivot[1], entry.pivot[2]],
  };
}

/** Build the 32-facing vehicle body ConvertedSprite (optionally with a turret). */
function buildVehicle(clientDir: string, typeName: string, entry: HdUnitEntry): ConvertedSprite {
  const strip = decodeRgbaPng(readFileSync(join(hdUnitsDir(clientDir), entry.file)));
  const cells = Array.from({ length: entry.facings }, (_v, k) => cellRgba(strip, k, entry.frameW, entry.frameH));
  const body = buildAtlas(HD_VEHICLE_RENDER_FACINGS, entry.frameW, entry.frameH, (i, atlas, aw, rx, ry) => {
    const cell = cells[nearestHdFacing(i, entry.facings)]!;
    blitCell(cell, entry.frameW, entry.frameH, atlas, aw, rx, ry, 0);
  });

  let turret: TurretPart | undefined;
  if (entry.turret) {
    const tFile = join(hdUnitsDir(clientDir), entry.turret.file);
    if (existsSync(tFile)) {
      turret = buildTurret(decodeRgbaPng(readFileSync(tFile)), entry.turret, entry.facings);
    }
  }

  return {
    name: `hdunit:${typeName.toLowerCase()}`,
    frameCount: HD_VEHICLE_RENDER_FACINGS,
    spriteWidth: entry.frameW,
    spriteHeight: entry.frameH,
    atlasWidth: body.atlasWidth,
    atlasHeight: body.atlasHeight,
    colorRgba: body.rgba,
    frames: body.frames,
    ...(turret ? { turret } : {}),
  };
}

/**
 * Build the 8-facing infantry ConvertedSprite: READY (frames 0..7, the committed standing
 * view per facing) + WALK (frames 8..55, {@link HD_WALK_FRAMES} stride frames per facing,
 * each the standing view bobbed vertically). Carries the SAME SequenceTable as
 * makeInfantryWalkAtlas so the render layer animates the walk identically.
 */
function buildInfantry(clientDir: string, typeName: string, entry: HdUnitEntry): ConvertedSprite {
  const strip = decodeRgbaPng(readFileSync(join(hdUnitsDir(clientDir), entry.file)));
  const facings = entry.facings;
  const walk = HD_WALK_FRAMES;
  const cells = Array.from({ length: facings }, (_v, k) => cellRgba(strip, k, entry.frameW, entry.frameH));
  const count = facings + facings * walk;
  const built = buildAtlas(count, entry.frameW, entry.frameH, (i, atlas, aw, rx, ry) => {
    if (i < facings) {
      blitCell(cells[i]!, entry.frameW, entry.frameH, atlas, aw, rx, ry, 0);
    } else {
      const j = i - facings;
      const facing = Math.floor(j / walk);
      const stride = j % walk;
      blitCell(cells[facing]!, entry.frameW, entry.frameH, atlas, aw, rx, ry, WALK_BOB[stride]!);
    }
  });

  const sequence: SequenceTable = {
    facings,
    states: {
      ready: { start: 0, count: 1, facingStride: 1 },
      guard: { start: 0, count: 1, facingStride: 1 },
      walk: { start: facings, count: walk, facingStride: walk },
    },
  };

  return {
    name: `hdunit:${typeName.toLowerCase()}`,
    frameCount: count,
    spriteWidth: entry.frameW,
    spriteHeight: entry.frameH,
    atlasWidth: built.atlasWidth,
    atlasHeight: built.atlasHeight,
    colorRgba: built.rgba,
    frames: built.frames,
    sequence,
  };
}

/**
 * Resolve a slice unit id to its committed GENERATED sprite atlas, or undefined when no
 * generated art is committed for it (the caller then falls back to makeProceduralUnit).
 * Reads the manifest + strip PNG(s) off disk under the client's public/hd/units dir.
 * RETAIL MODE never calls this (it renders VXL); free mode prefers it over procedural.
 */
export function loadHdUnit(clientDir: string, typeName: string): ConvertedSprite | undefined {
  const manifest = loadHdUnitManifest(clientDir);
  if (!manifest) return undefined;
  const entry = manifest[typeName.toUpperCase()];
  if (!entry) return undefined;
  if (!existsSync(join(hdUnitsDir(clientDir), entry.file))) return undefined;
  return entry.kind === 'infantry'
    ? buildInfantry(clientDir, typeName, entry)
    : buildVehicle(clientDir, typeName, entry);
}
