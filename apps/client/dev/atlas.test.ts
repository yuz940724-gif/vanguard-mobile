import { describe, expect, it } from 'vitest';
import { chooseAtlasWidth, nextPowerOfTwo, packAtlas } from './atlas.js';

describe('nextPowerOfTwo', () => {
  it('rounds up to the next power of two', () => {
    expect(nextPowerOfTwo(1)).toBe(1);
    expect(nextPowerOfTwo(2)).toBe(2);
    expect(nextPowerOfTwo(3)).toBe(4);
    expect(nextPowerOfTwo(60)).toBe(64);
    expect(nextPowerOfTwo(129)).toBe(256);
  });
  it('treats non-positive as 1', () => {
    expect(nextPowerOfTwo(0)).toBe(1);
    expect(nextPowerOfTwo(-5)).toBe(1);
  });
});

describe('chooseAtlasWidth', () => {
  it('is at least the widest padded frame and a power of two', () => {
    const w = chooseAtlasWidth([{ w: 100, h: 10 }], 0);
    expect(w).toBeGreaterThanOrEqual(100);
    expect(nextPowerOfTwo(w)).toBe(w);
  });
  it('accounts for padding when sizing to the widest frame', () => {
    const w = chooseAtlasWidth([{ w: 127, h: 4 }], 2);
    expect(w).toBeGreaterThanOrEqual(129);
    expect(w).toBe(256);
  });
});

describe('packAtlas', () => {
  it('packs a single frame into a power-of-two atlas at origin', () => {
    const r = packAtlas([{ w: 30, h: 20 }], 0);
    expect(r.rects[0]).toEqual({ x: 0, y: 0, w: 30, h: 20 });
    expect(nextPowerOfTwo(r.width)).toBe(r.width);
    expect(nextPowerOfTwo(r.height)).toBe(r.height);
    expect(r.width).toBeGreaterThanOrEqual(30);
    expect(r.height).toBeGreaterThanOrEqual(20);
  });

  it('lays frames left-to-right then wraps to a new shelf', () => {
    // Four 32x16 frames into a 64-wide atlas -> 2 per shelf, 2 shelves.
    const frames = Array.from({ length: 4 }, () => ({ w: 30, h: 16 }));
    const r = packAtlas(frames, 0);
    // Deterministic width from chooseAtlasWidth: area 4*30*16=1920 -> sqrt~44 -> 64.
    expect(r.width).toBe(64);
    // First two share y=0; next two wrap to y=16.
    expect(r.rects[0]!.y).toBe(0);
    expect(r.rects[1]!.y).toBe(0);
    expect(r.rects[1]!.x).toBe(30);
    expect(r.rects[2]!.x).toBe(0);
    expect(r.rects[2]!.y).toBe(16);
    expect(r.rects[3]!.x).toBe(30);
  });

  it('gives empty (0-area) frames a zero rect and consumes no space', () => {
    // Two 8x8 real frames + one empty. Area 128 -> width 16, so both reals fit
    // on the first shelf (8+8=16). The empty frame between them takes no space.
    const r = packAtlas([{ w: 8, h: 8 }, { w: 0, h: 0 }, { w: 8, h: 8 }], 0);
    expect(r.rects[1]).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    expect(r.rects[0]).toEqual({ x: 0, y: 0, w: 8, h: 8 });
    // The second real frame packs immediately after the first (empty skipped).
    expect(r.rects[2]).toEqual({ x: 8, y: 0, w: 8, h: 8 });
  });

  it('no two non-empty rects overlap', () => {
    const frames = [
      { w: 20, h: 30 }, { w: 40, h: 10 }, { w: 15, h: 25 },
      { w: 33, h: 33 }, { w: 8, h: 60 }, { w: 50, h: 12 },
    ];
    const r = packAtlas(frames, 1);
    const rects = r.rects.filter((x) => x.w > 0 && x.h > 0);
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const disjoint =
          a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(disjoint, `rects ${i} and ${j} overlap`).toBe(true);
      }
    }
    // Everything fits inside the atlas bounds.
    for (const a of rects) {
      expect(a.x + a.w).toBeLessThanOrEqual(r.width);
      expect(a.y + a.h).toBeLessThanOrEqual(r.height);
    }
  });

  it('advances the shelf cursor by the PADDED frame width (gutter between frames)', () => {
    // Three 4x4 frames with padding 1 -> padded 5x5, area 75 -> width 16, all on
    // one shelf. The X stride must include the padding so frames do not abut:
    // x = 0, 5, 10 (not 0, 4, 8). This pins the horizontal gutter that prevents
    // bilinear bleed between adjacent sprite frames.
    const r = packAtlas([{ w: 4, h: 4 }, { w: 4, h: 4 }, { w: 4, h: 4 }], 1);
    expect(r.width).toBe(16);
    expect(r.rects[0]!.x).toBe(0);
    expect(r.rects[1]!.x).toBe(5);
    expect(r.rects[2]!.x).toBe(10);
    // A 1px transparent gutter separates neighbouring frames.
    expect(r.rects[1]!.x - (r.rects[0]!.x + r.rects[0]!.w)).toBe(1);
  });

  it('handles an empty input', () => {
    const r = packAtlas([], 0);
    expect(r.rects).toEqual([]);
    expect(r.width).toBe(1);
    expect(r.height).toBe(1);
  });
});
