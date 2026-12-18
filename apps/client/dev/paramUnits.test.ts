// LOCKS for the ROUND-5 parametric dimetric unit renderer (paramUnits.ts).
//
// The old free-mode placeholder drew one rotationally-symmetric iso ELLIPSE per facing —
// a colored blob. These locks pin the properties that make the new art REAL vehicles/
// infantry, all mechanically (no eyeballing), and are MUTATION-RED: the final block proves
// the legacy ellipse builder FAILS the same silhouette lock the models pass.
//
//   (a) DETERMINISM      — same spec renders byte-identical twice.
//   (b) ANTI-BLOB        — per vehicle: facing 0 vs facing 8 (90°) silhouettes differ
//                          substantially, the tight-bbox aspect changes front-on vs side-on,
//                          and the opaque pixel count sits in a sane band.
//   (c) TURRET           — the turret atlas rotates independently (facing 0 vs 8 differ).
//   (d) E2 WALK          — walk frame 0 vs 3 differ; all 8 ready facings are distinct.
//   (e) GEOMETRY CONTRACT— frame counts / turret / sequence match the route contract.

import { describe, expect, it } from 'vitest';
import { makeParamUnit } from './paramUnits.js';
import { makeVehicleFacingAtlas } from './proceduralUnits.js';
import type { ConvertedSprite, TurretPart } from './sprite.js';

type FrameSource = Pick<ConvertedSprite, 'colorRgba' | 'atlasWidth' | 'frames'> | Pick<TurretPart, 'colorRgba' | 'atlasWidth' | 'frames'>;

/** Extract a frame's ALPHA silhouette (1 where opaque) from a packed color atlas. */
function frameAlpha(src: FrameSource, i: number): { a: Uint8Array; w: number; h: number } {
  const f = src.frames[i]!;
  const a = new Uint8Array(f.w * f.h);
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) {
      const s = ((f.y + y) * src.atlasWidth + (f.x + x)) * 4;
      a[y * f.w + x] = src.colorRgba[s + 3]! > 8 ? 1 : 0;
    }
  }
  return { a, w: f.w, h: f.h };
}

/** Symmetric-difference / union of two equal-size silhouettes (0 = identical, 1 = disjoint). */
function silhouetteDiff(p: { a: Uint8Array; w: number; h: number }, q: { a: Uint8Array; w: number; h: number }): number {
  const n = Math.min(p.a.length, q.a.length);
  let diff = 0;
  let union = 0;
  for (let i = 0; i < n; i++) {
    const pa = p.a[i]!;
    const qa = q.a[i]!;
    if (pa || qa) union++;
    if (pa !== qa) diff++;
  }
  return union === 0 ? 0 : diff / union;
}

/** Tight opaque bounding box: pixel count + aspect (width/height) of the silhouette. */
function tight(p: { a: Uint8Array; w: number; h: number }): { count: number; aspect: number; frac: number } {
  let minx = p.w;
  let maxx = -1;
  let miny = p.h;
  let maxy = -1;
  let count = 0;
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      if (!p.a[y * p.w + x]) continue;
      count++;
      if (x < minx) minx = x;
      if (x > maxx) maxx = x;
      if (y < miny) miny = y;
      if (y > maxy) maxy = y;
    }
  }
  if (maxx < 0) return { count: 0, aspect: 1, frac: 0 };
  const bw = maxx - minx + 1;
  const bh = maxy - miny + 1;
  return { count, aspect: bw / bh, frac: count / (p.w * p.h) };
}

const VEHICLES = ['HTNK', 'HARV', 'SMCV'] as const;

describe('paramUnits — determinism', () => {
  it('renders byte-identical output for the same spec twice', () => {
    for (const t of [...VEHICLES, 'E2']) {
      const a = makeParamUnit(t)!;
      const b = makeParamUnit(t)!;
      expect(Buffer.from(a.colorRgba)).toEqual(Buffer.from(b.colorRgba));
      expect(a.maskRgba && Buffer.from(a.maskRgba)).toEqual(b.maskRgba && Buffer.from(b.maskRgba));
      expect(JSON.stringify(a.frames)).toBe(JSON.stringify(b.frames));
      if (a.turret) {
        expect(Buffer.from(a.turret.colorRgba)).toEqual(Buffer.from(b.turret!.colorRgba));
        expect(a.turret.pivot).toEqual(b.turret!.pivot);
      }
    }
  });
});

describe('paramUnits — anti-blob (mechanical)', () => {
  for (const t of VEHICLES) {
    it(`${t}: facing 0 vs facing 8 silhouettes differ substantially`, () => {
      const s = makeParamUnit(t)!;
      const f0 = frameAlpha(s, 0);
      const f8 = frameAlpha(s, 8);
      // A rotationally-symmetric blob would score ~0 here; a real hull turns its profile.
      expect(silhouetteDiff(f0, f8)).toBeGreaterThan(0.14);
    });

    it(`${t}: tight-bbox aspect VARIES across facings (a circle's would not)`, () => {
      const s = makeParamUnit(t)!;
      // A rotationally-symmetric ellipse keeps one aspect at every facing (spread ~0); a
      // real hull's silhouette stretches and squashes as it turns. Measure the spread of
      // the tight-bbox aspect over all 32 facings.
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < s.frameCount; i++) {
        const a = tight(frameAlpha(s, i)).aspect;
        if (a < min) min = a;
        if (a > max) max = a;
      }
      expect((max - min) / max).toBeGreaterThan(0.2);
    });

    it(`${t}: opaque pixel count sits in a sane band (not a dot, not a full square)`, () => {
      const s = makeParamUnit(t)!;
      for (let i = 0; i < s.frameCount; i += 4) {
        const frac = tight(frameAlpha(s, i)).frac;
        expect(frac).toBeGreaterThan(0.10);
        expect(frac).toBeLessThan(0.78);
      }
    });
  }
});

describe('paramUnits — turret rotates independently', () => {
  for (const t of ['HTNK', 'HARV'] as const) {
    it(`${t}: turret facing 0 vs facing 8 differ`, () => {
      const s = makeParamUnit(t)!;
      expect(s.turret).toBeDefined();
      const tur = s.turret!;
      const f0 = frameAlpha(tur, 0);
      const f8 = frameAlpha(tur, 8);
      expect(silhouetteDiff(f0, f8)).toBeGreaterThan(0.14);
      // A barrel makes the turret non-circular: aspect must move too (a bare drum -> ~0).
      const a0 = tight(f0).aspect;
      const a8 = tight(f8).aspect;
      expect(Math.abs(a0 - a8) / Math.max(a0, a8)).toBeGreaterThan(0.04);
    });
  }
});

describe('paramUnits — E2 walk cycle', () => {
  it('walk frame 0 vs frame 3 (same facing) differ', () => {
    const s = makeParamUnit('E2')!;
    // WALK run starts at frame 8 (after 8 ready facings), 6 frames per facing.
    const w0 = frameAlpha(s, 8 + 0);
    const w3 = frameAlpha(s, 8 + 3);
    expect(silhouetteDiff(w0, w3)).toBeGreaterThan(0.06);
  });

  it('all 8 ready facings are pairwise distinct (and clearly varied on average)', () => {
    const s = makeParamUnit('E2')!;
    let min = Infinity;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 8; i++) {
      for (let j = i + 1; j < 8; j++) {
        const d = silhouetteDiff(frameAlpha(s, i), frameAlpha(s, j));
        if (d < min) min = d;
        sum += d;
        n++;
      }
    }
    expect(min).toBeGreaterThan(0.03); // no two facings collapse to the same silhouette
    expect(sum / n).toBeGreaterThan(0.15); // the set genuinely turns, not a fixed blob
  });
});

describe('paramUnits — geometry contract unchanged', () => {
  it('HTNK/HARV: 32-facing body + 32-facing turret + placeholder + mask', () => {
    for (const t of ['HTNK', 'HARV'] as const) {
      const s = makeParamUnit(t)!;
      expect(s.frameCount).toBe(32);
      expect(s.placeholder).toBe(true);
      expect(s.maskRgba).toBeDefined();
      expect(s.turret?.frameCount).toBe(32);
      expect(s.turret?.pivot.length).toBe(3);
    }
  });
  it('SMCV: 32-facing body, no turret', () => {
    const s = makeParamUnit('SMCV')!;
    expect(s.frameCount).toBe(32);
    expect(s.turret).toBeUndefined();
  });
  it('E2: 56 frames (8 ready + 8*6 walk) carrying ready/walk sequence', () => {
    const s = makeParamUnit('E2')!;
    expect(s.frameCount).toBe(56);
    expect(s.sequence?.facings).toBe(8);
    expect(s.sequence?.states['ready']).toBeDefined();
    expect(s.sequence?.states['walk']).toBeDefined();
  });
  it('unknown type -> undefined', () => {
    expect(makeParamUnit('NAPOWR')).toBeUndefined();
  });
});

describe('paramUnits — MUTATION LOCK: the legacy ellipse blob is RED', () => {
  it('the old iso-ellipse placeholder FAILS the facing-0-vs-8 silhouette lock', () => {
    // Swapping makeProceduralUnit back to this builder is the documented mutation; the
    // rotationally-symmetric ellipse body scores near-zero silhouette change, well under
    // the 0.14 threshold the authored models clear — so the anti-blob locks go RED.
    const blob = makeVehicleFacingAtlas('HTNK', { turret: true });
    const diff = silhouetteDiff(frameAlpha(blob, 0), frameAlpha(blob, 8));
    expect(diff).toBeLessThan(0.14);
    // ...and its tight-bbox aspect barely moves across facings (a disc, not a hull).
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < blob.frameCount; i++) {
      const a = tight(frameAlpha(blob, i)).aspect;
      if (a < min) min = a;
      if (a > max) max = a;
    }
    expect((max - min) / max).toBeLessThan(0.2);
  });
});
