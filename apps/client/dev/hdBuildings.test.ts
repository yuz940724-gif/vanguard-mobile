// Unit tests for the HD building-art pipeline (hdBuildings.ts) + the genHdBuildings
// pure helpers (trim/decode). NO OpenAI calls: every image is a synthetic PNG built
// in-test with the repo's own encoder, so the suite is hermetic and fast.

import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.js';
import {
  decodeRgbaPng,
  hdRenderScale,
  hdFootprintWidth,
  hdSpriteFromPng,
  alphaBboxTrim,
  cropRgba,
  ALPHA_TRIM_MIN,
  loadHdBuilding,
  loadHdManifest,
  HALF_TILE_W,
  FOOTPRINT_GAIN,
  retailDrawOffsetFrac,
  type HdManifestEntry,
  type HdManifest,
} from './hdBuildings.js';

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(CLIENT_DIR, 'public', 'hd', 'buildings', 'manifest.json');

/** A solid RGBA rectangle (r,g,b,255) as a flat buffer. */
function solid(w: number, h: number, r = 10, g = 20, b = 30): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

describe('decodeRgbaPng', () => {
  it('round-trips a synthetic 8-bit RGBA PNG (encode -> decode)', () => {
    const w = 7, h = 5;
    const rgba = solid(w, h, 11, 22, 33);
    // Poke a distinct pixel so we verify positional fidelity, not just dims.
    rgba[(3 * w + 4) * 4] = 200;
    rgba[(3 * w + 4) * 4 + 3] = 128;
    const png = encodePng(rgba, w, h);
    const decoded = decodeRgbaPng(png);
    expect(decoded.width).toBe(w);
    expect(decoded.height).toBe(h);
    expect(Array.from(decoded.rgba)).toEqual(Array.from(rgba));
  });

  it('rejects a non-PNG buffer', () => {
    expect(() => decodeRgbaPng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(/not a PNG/);
  });
});

describe('hdRenderScale (SCALE MATH)', () => {
  const entry = (fw: number, fh: number, trimmedW: number): HdManifestEntry => ({
    file: 'X.png', foundationW: fw, foundationH: fh, trimmedW, trimmedH: trimmedW, anchor: 'bottomCenter',
  });

  /**
   * The ON-SCREEN drawn width the render layer produces for a frame, mirroring
   * entities.ts drawSprite: mesh.scale.x = frame.w * renderScale. For an HD sprite the
   * whole trimmed image is one frame, so frame.w === trimmedW. This is the exact number a
   * canvas probe would measure — the load-bearing invariant.
   */
  const drawnWidth = (fw: number, fh: number, trimmedW: number): number =>
    trimmedW * hdRenderScale(entry(fw, fh, trimmedW));

  it('FOOTPRINT_GAIN is 1 (density lives in trimmedW, not on-screen size)', () => {
    expect(FOOTPRINT_GAIN).toBe(1);
  });

  it('hdFootprintWidth is (fw+fh)*HALF_TILE_W (ConYard 4x4 -> 240, NAPOWR 3x2 -> 150)', () => {
    expect(HALF_TILE_W).toBe(30);
    expect(hdFootprintWidth(4, 4)).toBe(240); // ConYard
    expect(hdFootprintWidth(3, 2)).toBe(150); // NAPOWR power plant
  });

  it('DRAWN width == (fw+fh)*HALF_TILE_W regardless of source PNG resolution', () => {
    // ConYard 4x4 must draw at EXACTLY 240 CSS px whether the source is 300px or 2000px wide.
    for (const trimmed of [120, 240, 700, 962, 2000]) {
      expect(drawnWidth(4, 4, trimmed)).toBeCloseTo(240, 6);
    }
    // NAPOWR 3x2 must draw at EXACTLY 150 CSS px at any source resolution.
    for (const trimmed of [75, 150, 875, 1600]) {
      expect(drawnWidth(3, 2, trimmed)).toBeCloseTo(150, 6);
    }
  });

  it('a 2x hi-dpi source draws the SAME on-screen size as a 1x source (density is free)', () => {
    const oneX = drawnWidth(4, 4, 240); // source == footprint
    const twoX = drawnWidth(4, 4, 480); // 2x-denser source
    expect(twoX).toBeCloseTo(oneX, 6);
    expect(twoX).toBeCloseTo(240, 6);
  });

  it('fits trimmed width to the iso footprint width (no gain): 2x source -> scale 0.5', () => {
    // 3x2 building: targetW = (3+2)*30 = 150. A trimmedW of 2*targetW -> scale 0.5.
    const targetW = (3 + 2) * HALF_TILE_W;
    const s = hdRenderScale(entry(3, 2, targetW * 2));
    expect(s).toBeCloseTo(0.5, 6);
  });

  it('larger foundations scale UP a same-size source', () => {
    const small = hdRenderScale(entry(2, 2, 800));
    const big = hdRenderScale(entry(4, 4, 800));
    expect(big).toBeGreaterThan(small);
  });

  it('never divides by zero (degenerate trimmedW -> scale 1)', () => {
    expect(hdRenderScale(entry(3, 2, 0))).toBe(1);
  });
});

describe('alphaBboxTrim / cropRgba (REAL alpha-bbox trim)', () => {
  /** Build a transparent WxH buffer with an opaque box at (bx,by,bw,bh), alpha=`a`. */
  function bordered(w: number, h: number, bx: number, by: number, bw: number, bh: number, a = 255): Uint8Array {
    const rgba = new Uint8Array(w * h * 4);
    for (let y = by; y < by + bh; y++) {
      for (let x = bx; x < bx + bw; x++) {
        const i = (y * w + x) * 4;
        rgba[i] = 100; rgba[i + 1] = 150; rgba[i + 2] = 200; rgba[i + 3] = a;
      }
    }
    return rgba;
  }

  it('finds the tight opaque-content box, ignoring the transparent margin', () => {
    const png = { width: 20, height: 16, rgba: bordered(20, 16, 4, 3, 10, 8) };
    expect(alphaBboxTrim(png)).toEqual({ x: 4, y: 3, w: 10, h: 8 });
  });

  it('treats sub-threshold alpha as empty specks (excluded from the box)', () => {
    // A faint 1px border at alpha 4 (< ALPHA_TRIM_MIN) around an opaque core must be ignored.
    const rgba = bordered(12, 12, 0, 0, 12, 12, ALPHA_TRIM_MIN - 4); // whole faint
    // Opaque core at (3,3,6,6).
    for (let y = 3; y < 9; y++) for (let x = 3; x < 9; x++) rgba[(y * 12 + x) * 4 + 3] = 255;
    expect(alphaBboxTrim({ width: 12, height: 12, rgba })).toEqual({ x: 3, y: 3, w: 6, h: 6 });
  });

  it('returns the full image when the content already fills it (no trim)', () => {
    const png = { width: 8, height: 8, rgba: solid(8, 8) };
    expect(alphaBboxTrim(png)).toEqual({ x: 0, y: 0, w: 8, h: 8 });
  });

  it('returns the whole image for a fully transparent PNG (nothing to trim)', () => {
    const png = { width: 5, height: 4, rgba: new Uint8Array(5 * 4 * 4) };
    expect(alphaBboxTrim(png)).toEqual({ x: 0, y: 0, w: 5, h: 4 });
  });

  it('cropRgba extracts the sub-rect tightly-packed', () => {
    const png = { width: 4, height: 3, rgba: bordered(4, 3, 1, 1, 2, 1) };
    const out = cropRgba(png, { x: 1, y: 1, w: 2, h: 1 });
    expect(out).toHaveLength(2 * 1 * 4);
    expect(Array.from(out)).toEqual([100, 150, 200, 255, 100, 150, 200, 255]);
  });
});

describe('hdSpriteFromPng — trim wiring', () => {
  it('crops a bordered PNG and fits the TRIMMED width to the footprint', () => {
    // 3x2 foundation -> targetW = (3+2)*30 = 150. A 100x80 PNG with opaque content only in
    // a 60x50 box must draw the 60px-wide content at 150px (renderScale = 150/60), and the
    // frame offset positions the crop where it sat in the full image.
    const png = { width: 100, height: 80, rgba: (() => {
      const r = new Uint8Array(100 * 80 * 4);
      for (let y = 10; y < 60; y++) for (let x = 20; x < 80; x++) { const i = (y * 100 + x) * 4; r[i + 3] = 255; }
      return r;
    })() };
    const entry: HdManifestEntry = {
      file: 'X.png', foundationW: 3, foundationH: 2, trimmedW: 60, trimmedH: 50, anchor: 'bottomCenter',
    };
    const sprite = hdSpriteFromPng('X', png, entry);
    expect(sprite.frames[0]).toEqual({ x: 0, y: 0, w: 60, h: 50, offsetX: 20, offsetY: 10 });
    expect(sprite.atlasWidth).toBe(60);
    expect(sprite.atlasHeight).toBe(50);
    // Full-image BOX preserves the anchor; renderScale fits the trimmed content to targetW.
    expect(sprite.spriteWidth).toBe(100);
    expect(sprite.spriteHeight).toBe(80);
    expect(sprite.renderScale).toBeCloseTo(150 / 60, 6);
    // Drawn width invariant: frame.w * renderScale === targetW.
    expect(sprite.frames[0]!.w * sprite.renderScale!).toBeCloseTo(150, 6);
  });
});

describe('hdSpriteFromPng', () => {
  it('wraps a decoded PNG as a single-frame neutral atlas with renderScale', () => {
    const w = 40, h = 24;
    const png = { width: w, height: h, rgba: solid(w, h) };
    const entry: HdManifestEntry = {
      file: 'NAPOWR.png', foundationW: 3, foundationH: 2, trimmedW: w, trimmedH: h, anchor: 'bottomCenter',
    };
    const sprite = hdSpriteFromPng('NAPOWR', png, entry);
    expect(sprite.frameCount).toBe(1);
    expect(sprite.frames).toHaveLength(1);
    expect(sprite.frames[0]).toEqual({ x: 0, y: 0, w, h, offsetX: 0, offsetY: 0 });
    expect(sprite.atlasWidth).toBe(w);
    expect(sprite.atlasHeight).toBe(h);
    expect(sprite.colorRgba).toBe(png.rgba);
    // House-neutral: no remap plane.
    expect(sprite.maskRgba).toBeUndefined();
    // renderScale matches the pure math.
    expect(sprite.renderScale).toBeCloseTo(hdRenderScale(entry), 6);
    expect(sprite.name).toContain('hd:');
  });
});

describe('retail anchor bake (HD art lands where retail lands)', () => {
  /**
   * The render layer's drawSprite box-center displacement (screen px from the anchor) for a
   * frame, mirroring entities.ts EXACTLY: s*(offsetX + w/2 - spriteWidth/2), where
   * s = renderScale ?? 1. This is the number the QA pixel probe compares HD vs retail.
   */
  const drawDisp = (sprite: {
    spriteWidth: number; spriteHeight: number; renderScale?: number;
    frames: readonly { w: number; h: number; offsetX: number; offsetY: number }[];
  }): { x: number; y: number } => {
    const s = sprite.renderScale ?? 1;
    const f = sprite.frames[0]!;
    return {
      x: s * (f.offsetX + f.w / 2 - sprite.spriteWidth / 2),
      y: s * (f.offsetY + f.h / 2 - sprite.spriteHeight / 2),
    };
  };

  /** A synthetic HD PNG: solid opaque content filling the whole image (no trim). */
  const solidPng = (w: number, h: number) => ({ width: w, height: h, rgba: solid(w, h) });

  it('retailDrawOffsetFrac is the box-center delta divided by the retail box width', () => {
    // frameX=100, frameW=40 -> frame center 120; shpCx=200 -> box center 100; +20 delta -> 0.1.
    // frameY=0, frameH=40 -> frame center 20; shpCy=200 -> box center 100; -80 delta -> -0.4.
    expect(retailDrawOffsetFrac(100, 0, 40, 40, 200, 200)).toEqual({ x: 0.1, y: -0.4 });
    // A centered frame has zero displacement.
    expect(retailDrawOffsetFrac(50, 50, 100, 100, 200, 200)).toEqual({ x: 0, y: 0 });
    // Degenerate box width -> zero (never NaN).
    expect(retailDrawOffsetFrac(10, 10, 5, 5, 0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('bakes the frame offset so HD draws at the SAME screen displacement as retail (<=2px)', () => {
    // A 5x3 NAWEAP-like building: retail SHP box 100x80, frame0 shifted off-center.
    const fw = 5, fh = 3, shpCx = 100, shpCy = 80;
    const frameX = 30, frameY = 12, frameW = 50, frameH = 44; // off-center art in the SHP box
    const footW = hdFootprintWidth(fw, fh); // (5+3)*30 = 240
    // Retail draws 1:1, so its on-screen displacement IS its SHP-px box-center delta.
    const retailDisp = {
      x: frameX + frameW / 2 - shpCx / 2,
      y: frameY + frameH / 2 - shpCy / 2,
    };
    const frac = retailDrawOffsetFrac(frameX, frameY, frameW, frameH, shpCx, shpCy);
    // The HD art at a totally DIFFERENT source resolution (907px) than retail.
    const entry: HdManifestEntry = {
      file: 'NAWEAP.png', foundationW: fw, foundationH: fh, trimmedW: 907, trimmedH: 907,
      retailOffsetXFrac: frac.x, retailOffsetYFrac: frac.y, anchor: 'bottomCenter',
    };
    const hd = hdSpriteFromPng('NAWEAP', solidPng(907, 907), entry);
    const hdDisp = drawDisp(hd);
    // The retail displacement scaled to the drawn footprint (retail box shpCx -> footW).
    const scale = footW / shpCx;
    expect(hdDisp.x).toBeCloseTo(retailDisp.x * scale, 4);
    expect(hdDisp.y).toBeCloseTo(retailDisp.y * scale, 4);
    // And within 2px of the retail hotspot after both are drawn at the same footprint.
    expect(Math.abs(hdDisp.x - retailDisp.x * scale)).toBeLessThanOrEqual(2);
    expect(Math.abs(hdDisp.y - retailDisp.y * scale)).toBeLessThanOrEqual(2);
  });

  it('is resolution-independent: 1x and 2x HD sources land at the same displacement', () => {
    const entry = (trimmedW: number): HdManifestEntry => ({
      file: 'X.png', foundationW: 3, foundationH: 2, trimmedW, trimmedH: trimmedW,
      retailOffsetXFrac: 0.12, retailOffsetYFrac: -0.08, anchor: 'bottomCenter',
    });
    const oneX = drawDisp(hdSpriteFromPng('X', solidPng(150, 150), entry(150)));
    const twoX = drawDisp(hdSpriteFromPng('X', solidPng(300, 300), entry(300)));
    expect(twoX.x).toBeCloseTo(oneX.x, 6);
    expect(twoX.y).toBeCloseTo(oneX.y, 6);
    // Fraction 0.12 of the (3+2)*30 = 150 footprint -> +18px displacement, at ANY resolution.
    expect(oneX.x).toBeCloseTo(0.12 * 150, 4);
    expect(oneX.y).toBeCloseTo(-0.08 * 150, 4);
  });

  it('without a retail frac the frame stays box-centered (zero displacement, no regression)', () => {
    const entry: HdManifestEntry = {
      file: 'X.png', foundationW: 4, foundationH: 4, trimmedW: 240, trimmedH: 240, anchor: 'bottomCenter',
    };
    const hd = hdSpriteFromPng('X', solidPng(240, 240), entry);
    // Full-image box (no trim) box-centered -> the frame offset is exactly the trim origin (0),
    // so the drawn displacement is 0 — identical to the pre-fix behaviour.
    expect(hd.frames[0]!.offsetX).toBe(0);
    expect(hd.frames[0]!.offsetY).toBe(0);
    expect(drawDisp(hd)).toEqual({ x: 0, y: 0 });
  });
});

describe('loadHdBuilding / loadHdManifest — route fallback', () => {
  it('returns undefined for a missing HD dir (client falls back to SHP)', () => {
    // A dir with no public/hd/buildings/manifest.json -> no HD art at all.
    expect(loadHdManifest('/nonexistent/client/dir')).toBeUndefined();
    expect(loadHdBuilding('/nonexistent/client/dir', 'NAPOWR')).toBeUndefined();
  });

  it('returns undefined for a type absent from the real manifest', () => {
    // A type that never has HD art (a unit) must 404 -> undefined so the route falls back.
    expect(loadHdBuilding(CLIENT_DIR, 'HTNK')).toBeUndefined();
    expect(loadHdBuilding(CLIENT_DIR, 'E2')).toBeUndefined();
  });
});

// The committed manifest.json must satisfy the schema the loader + tests rely on.
// Skipped cleanly if HD art hasn't been generated in this checkout.
describe.skipIf(!existsSync(MANIFEST))('committed manifest.json schema', () => {
  // Read lazily: the describe BODY runs even when skipped, so guard the file read
  // (the manifest may not exist in a fresh checkout before generation).
  const manifest: HdManifest = existsSync(MANIFEST)
    ? (JSON.parse(readFileSync(MANIFEST, 'utf8')) as HdManifest)
    : {};

  it('has at least one entry', () => {
    expect(Object.keys(manifest).length).toBeGreaterThan(0);
  });

  it('every entry has valid dims + foundation + an existing PNG', () => {
    for (const [type, e] of Object.entries(manifest)) {
      expect(type).toMatch(/^[A-Z0-9]+$/);
      expect(e.foundationW).toBeGreaterThan(0);
      expect(e.foundationH).toBeGreaterThan(0);
      expect(e.trimmedW).toBeGreaterThan(0);
      expect(e.trimmedH).toBeGreaterThan(0);
      expect(e.anchor).toBe('bottomCenter');
      const png = join(CLIENT_DIR, 'public', 'hd', 'buildings', e.file);
      expect(existsSync(png), `${e.file} exists`).toBe(true);
      // renderScale is finite + positive for every committed entry.
      const s = hdRenderScale(e);
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBeGreaterThan(0);
    }
  });

  it('decodes each committed PNG to sane RGBA within the manifest dims', () => {
    for (const e of Object.values(manifest)) {
      const png = decodeRgbaPng(readFileSync(join(CLIENT_DIR, 'public', 'hd', 'buildings', e.file)));
      expect(png.width).toBe(e.trimmedW);
      expect(png.height).toBe(e.trimmedH);
      // Alpha coverage sane: the trimmed image is mostly (not entirely) opaque art.
      let opaque = 0;
      for (let i = 3; i < png.rgba.length; i += 4) if (png.rgba[i]! > 8) opaque++;
      const cov = opaque / (png.width * png.height);
      expect(cov).toBeGreaterThan(0.2);
    }
  });
});
