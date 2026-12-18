import { describe, expect, it } from 'vitest';
import {
  CAMEO_WIDTH,
  CAMEO_HEIGHT,
  opaqueBounds,
  paintCameoBackground,
  composeCameo,
  cameoFrameIndex,
  type RgbaImage,
} from './cameo.js';

/** Build an RgbaImage of `w x h`, painting `fn(x,y)` -> [r,g,b,a] per pixel. */
function makeImage(w: number, h: number, fn: (x: number, y: number) => [number, number, number, number]): RgbaImage {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = fn(x, y);
      const d = (y * w + x) * 4;
      rgba[d] = r; rgba[d + 1] = g; rgba[d + 2] = b; rgba[d + 3] = a;
    }
  }
  return { width: w, height: h, rgba };
}

describe('opaqueBounds', () => {
  it('finds the tight bbox of non-transparent pixels within the rect', () => {
    // 10x10 image; opaque pixels only in the 3x2 block at (4,5)..(6,6).
    const img = makeImage(10, 10, (x, y) =>
      x >= 4 && x <= 6 && y >= 5 && y <= 6 ? [255, 0, 0, 255] : [0, 0, 0, 0],
    );
    const b = opaqueBounds(img, { x: 0, y: 0, w: 10, h: 10 });
    expect(b).toEqual({ x: 4, y: 5, w: 3, h: 2 });
  });

  it('returns null when the rect is fully transparent', () => {
    const img = makeImage(8, 8, () => [0, 0, 0, 0]);
    expect(opaqueBounds(img, { x: 0, y: 0, w: 8, h: 8 })).toBeNull();
  });

  it('only considers pixels inside the given rect (ignores opaque pixels outside it)', () => {
    const img = makeImage(10, 10, (x, y) => (x < 3 && y < 3 ? [1, 2, 3, 255] : [0, 0, 0, 0]));
    // Search a rect that excludes the opaque corner.
    expect(opaqueBounds(img, { x: 4, y: 4, w: 4, h: 4 })).toBeNull();
    // Search a rect that includes it.
    expect(opaqueBounds(img, { x: 0, y: 0, w: 5, h: 5 })).toEqual({ x: 0, y: 0, w: 3, h: 3 });
  });

  it('clamps a rect that overflows the image bounds', () => {
    const img = makeImage(6, 6, (x, y) => (x === 5 && y === 5 ? [9, 9, 9, 255] : [0, 0, 0, 0]));
    const b = opaqueBounds(img, { x: 3, y: 3, w: 100, h: 100 });
    expect(b).toEqual({ x: 5, y: 5, w: 1, h: 1 });
  });
});

describe('paintCameoBackground', () => {
  it('fills the whole 60x48 panel fully opaque', () => {
    const out = new Uint8Array(CAMEO_WIDTH * CAMEO_HEIGHT * 4);
    paintCameoBackground(out);
    let allOpaque = true;
    for (let i = 3; i < out.length; i += 4) if (out[i] !== 0xff) allOpaque = false;
    expect(allOpaque).toBe(true);
  });

  it('bevels the border: top-left lighter than the interior, bottom-right darker', () => {
    const out = new Uint8Array(CAMEO_WIDTH * CAMEO_HEIGHT * 4);
    paintCameoBackground(out);
    const lum = (x: number, y: number): number => {
      const d = (y * CAMEO_WIDTH + x) * 4;
      return out[d]! + out[d + 1]! + out[d + 2]!;
    };
    const interior = lum(30, 24);
    const topLeft = lum(0, 0);
    const bottomRight = lum(CAMEO_WIDTH - 1, CAMEO_HEIGHT - 1);
    expect(topLeft).toBeGreaterThan(interior);
    expect(bottomRight).toBeLessThan(interior);
  });
});

describe('composeCameo', () => {
  it('produces a single-frame 60x48 sprite flagged generatedCameo', () => {
    const src = makeImage(20, 20, (x, y) => (x >= 6 && x < 14 && y >= 6 && y < 14 ? [200, 40, 40, 255] : [0, 0, 0, 0]));
    const cameo = composeCameo('TEST', src, { x: 0, y: 0, w: 20, h: 20 });
    expect(cameo.frameCount).toBe(1);
    expect(cameo.spriteWidth).toBe(CAMEO_WIDTH);
    expect(cameo.spriteHeight).toBe(CAMEO_HEIGHT);
    expect(cameo.atlasWidth).toBe(CAMEO_WIDTH);
    expect(cameo.atlasHeight).toBe(CAMEO_HEIGHT);
    expect(cameo.generatedCameo).toBe(true);
    expect(cameo.colorRgba.length).toBe(CAMEO_WIDTH * CAMEO_HEIGHT * 4);
    expect(cameo.maskRgba).toBeUndefined();
  });

  it('composites the source art near the centre (icon pixels differ from background)', () => {
    // Bright green 8x8 blob centred in a 20x20 source.
    const src = makeImage(20, 20, (x, y) => (x >= 6 && x < 14 && y >= 6 && y < 14 ? [0, 255, 0, 255] : [0, 0, 0, 0]));
    const cameo = composeCameo('TEST', src, { x: 0, y: 0, w: 20, h: 20 });
    // Centre pixel should carry strong green from the art, not the steel-blue bg.
    const cx = CAMEO_WIDTH >> 1;
    const cy = CAMEO_HEIGHT >> 1;
    const d = (cy * CAMEO_WIDTH + cx) * 4;
    expect(cameo.colorRgba[d + 1]).toBeGreaterThan(150); // green channel dominant
    expect(cameo.colorRgba[d + 3]).toBe(0xff);
  });

  it('leaves the background visible in the padded corners (no art there)', () => {
    const src = makeImage(20, 20, (x, y) => (x >= 8 && x < 12 && y >= 8 && y < 12 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
    const cameo = composeCameo('TEST', src, { x: 0, y: 0, w: 20, h: 20 });
    // Top-left corner is the bevel highlight, never white art.
    const d = 0;
    const isWhite = cameo.colorRgba[d]! > 230 && cameo.colorRgba[d + 1]! > 230 && cameo.colorRgba[d + 2]! > 230;
    expect(isWhite).toBe(false);
    expect(cameo.colorRgba[d + 3]).toBe(0xff);
  });

  it('handles a fully-transparent source by returning just the background', () => {
    const src = makeImage(16, 16, () => [0, 0, 0, 0]);
    const cameo = composeCameo('EMPTY', src, { x: 0, y: 0, w: 16, h: 16 });
    // Still a valid, fully-opaque panel.
    let allOpaque = true;
    for (let i = 3; i < cameo.colorRgba.length; i += 4) if (cameo.colorRgba[i] !== 0xff) allOpaque = false;
    expect(allOpaque).toBe(true);
  });
});

describe('cameoFrameIndex', () => {
  it('returns 0 for a single-frame (building) atlas', () => {
    expect(cameoFrameIndex(1, false)).toBe(0);
    expect(cameoFrameIndex(1, true)).toBe(0);
  });

  it('picks the 3/4 front-right facing (index 4) for a 32-facing vehicle', () => {
    expect(cameoFrameIndex(32, true)).toBe(4);
    expect(cameoFrameIndex(64, true)).toBe(4);
  });

  it('returns 0 for multi-frame non-facing sheets (infantry)', () => {
    expect(cameoFrameIndex(602, false)).toBe(0);
  });

  it('clamps to the available frame count', () => {
    expect(cameoFrameIndex(3, true)).toBe(2);
  });
});
