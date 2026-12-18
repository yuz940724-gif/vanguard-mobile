// Unit tests for the PHASE-4 generated-UNIT-SPRITE loader (hdUnits.ts). NO OpenAI calls:
// every committed strip is a synthetic PNG built in-test with the repo's own encoder and
// written into a throwaway temp clientDir. Pins the two behaviours the free techno route
// relies on, plus the exact atlas geometry the render layer draws:
//   * committed art PRESENT -> loadHdUnit returns a ConvertedSprite (route serves it)
//   * committed art ABSENT  -> loadHdUnit returns undefined (route falls back to procedural)
//   * VEHICLE: 32-facing body (nearest-facing dup of 8), optional 32-facing turret + pivot
//   * INFANTRY: 8 ready + 8*6 walk = 56 frames carrying the ready/walk SequenceTable

import { describe, expect, it, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { encodePng } from './png.js';
import {
  loadHdUnit,
  nearestHdFacing,
  hdUnitsDir,
  HD_UNIT_FACINGS,
  type HdUnitManifest,
} from './hdUnits.js';

/** A horizontal strip of `facings` opaque cells, cell k painted solid (k*30, 10, 200). */
function stripPng(facings: number, frameW: number, frameH: number): Uint8Array {
  const w = facings * frameW;
  const rgba = new Uint8Array(w * frameH * 4);
  for (let k = 0; k < facings; k++) {
    for (let y = 0; y < frameH; y++) {
      for (let x = 0; x < frameW; x++) {
        const d = (y * w + (k * frameW + x)) * 4;
        rgba[d] = k * 30; rgba[d + 1] = 10; rgba[d + 2] = 200; rgba[d + 3] = 255;
      }
    }
  }
  return encodePng(rgba, w, frameH);
}

/** Build a temp clientDir with public/hd/units/ populated from `files` + a manifest. */
function makeClient(manifest: HdUnitManifest, files: Record<string, Uint8Array>): string {
  const client = mkdtempSync(join(tmpdir(), 'hdunits-'));
  const dir = hdUnitsDir(client);
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return client;
}

const clients: string[] = [];
function client(manifest: HdUnitManifest, files: Record<string, Uint8Array>): string {
  const c = makeClient(manifest, files);
  clients.push(c);
  return c;
}
afterAll(() => { for (const c of clients) rmSync(c, { recursive: true, force: true }); });

describe('nearestHdFacing (8 views cover 32 sectors, 4 each)', () => {
  it('maps sector s -> round(s/4) mod 8', () => {
    expect(nearestHdFacing(0)).toBe(0);
    expect(nearestHdFacing(1)).toBe(0);
    expect(nearestHdFacing(2)).toBe(1); // round(2/4)=round(0.5)=1 (ties up, half-open)
    expect(nearestHdFacing(4)).toBe(1);
    expect(nearestHdFacing(16)).toBe(4);
    expect(nearestHdFacing(30)).toBe(0); // round(30/4)=8 -> mod 8 = 0 (wraps to N)
    expect(nearestHdFacing(31)).toBe(0);
  });
});

describe('loadHdUnit — vehicle body', () => {
  it('builds a 32-facing body atlas from an 8-view strip', () => {
    const c = client(
      { SMCV: { file: 'SMCV.png', kind: 'vehicle', facings: 8, frameW: 48, frameH: 48 } },
      { 'SMCV.png': stripPng(8, 48, 48) },
    );
    const s = loadHdUnit(c, 'SMCV')!;
    expect(s).toBeDefined();
    expect(s.frameCount).toBe(32);
    expect(s.spriteWidth).toBe(48);
    expect(s.spriteHeight).toBe(48);
    expect(s.frames.length).toBe(32);
    expect(s.turret).toBeUndefined();
    // House-NEUTRAL: no remap plane (deliberate — same as HD buildings).
    expect(s.maskRgba).toBeUndefined();
    expect(s.placeholder).toBeUndefined();
  });

  it('duplicates the nearest of 8 source views into each of 32 sectors', () => {
    const c = client(
      { SMCV: { file: 'SMCV.png', kind: 'vehicle', facings: 8, frameW: 48, frameH: 48 } },
      { 'SMCV.png': stripPng(8, 48, 48) },
    );
    const s = loadHdUnit(c, 'SMCV')!;
    // Frame at a given sector must carry the color of source view nearestHdFacing(sector).
    for (const sector of [0, 4, 8, 12, 16, 20, 24, 28]) {
      const f = s.frames[sector]!;
      const d = (f.y * s.atlasWidth + f.x) * 4;
      expect(s.colorRgba[d]).toBe(nearestHdFacing(sector) * 30);
      expect(s.colorRgba[d + 2]).toBe(200);
    }
  });

  it('is case-insensitive on the type id', () => {
    const c = client(
      { HTNK: { file: 'HTNK.png', kind: 'vehicle', facings: 8, frameW: 48, frameH: 48 } },
      { 'HTNK.png': stripPng(8, 48, 48) },
    );
    expect(loadHdUnit(c, 'htnk')?.frameCount).toBe(32);
  });
});

describe('loadHdUnit — turreted vehicle', () => {
  it('builds a 32-facing turret atlas + carries the pivot', () => {
    const c = client(
      {
        HTNK: {
          file: 'HTNK.png', kind: 'vehicle', facings: 8, frameW: 48, frameH: 48,
          turret: { file: 'HTNK_tur.png', frameW: 32, frameH: 32, pivot: [0, 0, 6] },
        },
      },
      { 'HTNK.png': stripPng(8, 48, 48), 'HTNK_tur.png': stripPng(8, 32, 32) },
    );
    const s = loadHdUnit(c, 'HTNK')!;
    expect(s.turret).toBeDefined();
    expect(s.turret!.frameCount).toBe(32);
    expect(s.turret!.spriteWidth).toBe(32);
    expect(s.turret!.spriteHeight).toBe(32);
    expect(s.turret!.frames.length).toBe(32);
    expect(s.turret!.pivot).toEqual([0, 0, 6]);
  });

  it('omits the turret when the turret strip file is missing', () => {
    const c = client(
      {
        HARV: {
          file: 'HARV.png', kind: 'vehicle', facings: 8, frameW: 48, frameH: 48,
          turret: { file: 'HARV_tur.png', frameW: 32, frameH: 32, pivot: [0, 0, 6] },
        },
      },
      { 'HARV.png': stripPng(8, 48, 48) }, // turret file intentionally absent
    );
    const s = loadHdUnit(c, 'HARV')!;
    expect(s.frameCount).toBe(32);
    expect(s.turret).toBeUndefined();
  });
});

describe('loadHdUnit — infantry', () => {
  it('builds a 56-frame ready+walk atlas carrying the sequence', () => {
    const c = client(
      { E2: { file: 'E2.png', kind: 'infantry', facings: 8, frameW: 24, frameH: 36 } },
      { 'E2.png': stripPng(8, 24, 36) },
    );
    const s = loadHdUnit(c, 'E2')!;
    expect(s.frameCount).toBe(HD_UNIT_FACINGS + HD_UNIT_FACINGS * 6); // 8 + 48 = 56
    expect(s.spriteWidth).toBe(24);
    expect(s.spriteHeight).toBe(36);
    expect(s.sequence?.facings).toBe(8);
    expect(s.sequence?.states['ready']).toEqual({ start: 0, count: 1, facingStride: 1 });
    expect(s.sequence?.states['walk']).toEqual({ start: 8, count: 6, facingStride: 6 });
    expect(s.turret).toBeUndefined();
  });
});

describe('loadHdUnit — absent art falls back', () => {
  it('returns undefined when there is no manifest at all', () => {
    const c = mkdtempSync(join(tmpdir(), 'hdunits-empty-'));
    clients.push(c);
    expect(loadHdUnit(c, 'HTNK')).toBeUndefined();
  });

  it('returns undefined for a type not in the manifest', () => {
    const c = client(
      { SMCV: { file: 'SMCV.png', kind: 'vehicle', facings: 8, frameW: 48, frameH: 48 } },
      { 'SMCV.png': stripPng(8, 48, 48) },
    );
    expect(loadHdUnit(c, 'HTNK')).toBeUndefined();
  });

  it('returns undefined when the manifest entry names a missing strip file', () => {
    const c = client(
      { SMCV: { file: 'SMCV.png', kind: 'vehicle', facings: 8, frameW: 48, frameH: 48 } },
      {}, // no PNG written
    );
    expect(loadHdUnit(c, 'SMCV')).toBeUndefined();
  });
});
