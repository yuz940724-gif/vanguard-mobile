import { describe, expect, it } from 'vitest';
import { Palette, ShpFile } from '@vanguard/formats';
import { PAL_FILE_SIZE, SHP_FRAME_HEADER_SIZE, SHP_HEADER_SIZE } from '@vanguard/formats';
import {
  convertShpToAtlas,
  makeVehiclePlaceholder,
  remapRampPosition,
} from './sprite.js';

/**
 * Build a synthetic single-frame raw (uncompressed) SHP of cx*cy from a flat
 * pixel array. compression 0 -> raw bytes.
 */
function buildRawShp(cx: number, cy: number, pixels: number[]): ShpFile {
  const headerBytes = SHP_HEADER_SIZE + SHP_FRAME_HEADER_SIZE;
  const buf = new Uint8Array(headerBytes + pixels.length);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 0, true);
  dv.setUint16(2, cx, true);
  dv.setUint16(4, cy, true);
  dv.setUint16(6, 1, true); // one frame
  const p = SHP_HEADER_SIZE;
  dv.setInt16(p, 0, true); // x
  dv.setInt16(p + 2, 0, true); // y
  dv.setInt16(p + 4, cx, true);
  dv.setInt16(p + 6, cy, true);
  dv.setInt32(p + 8, 0, true); // compression: raw
  dv.setInt32(p + 20, headerBytes, true); // offset
  buf.set(pixels, headerBytes);
  return ShpFile.parse(buf);
}

/**
 * Build a synthetic multi-frame raw SHP. Each entry in `frames` is a flat
 * `cx*cy` pixel array (all frames share the sprite bounding box cx*cy). An empty
 * (length-0) frame array is stored as a placeholder header with offset 0 — the
 * shadow-half shape cons.shp ships (present headers, no pixels).
 */
function buildMultiFrameShp(cx: number, cy: number, frames: number[][]): ShpFile {
  const n = frames.length;
  const headerBytes = SHP_HEADER_SIZE + n * SHP_FRAME_HEADER_SIZE;
  const bodies = frames.map((f) => new Uint8Array(f));
  const total = headerBytes + bodies.reduce((s, b) => s + b.length, 0);
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 0, true);
  dv.setUint16(2, cx, true);
  dv.setUint16(4, cy, true);
  dv.setUint16(6, n, true);
  let bodyOff = headerBytes;
  for (let i = 0; i < n; i++) {
    const p = SHP_HEADER_SIZE + i * SHP_FRAME_HEADER_SIZE;
    const empty = bodies[i]!.length === 0;
    dv.setInt16(p, 0, true); // x
    dv.setInt16(p + 2, 0, true); // y
    dv.setInt16(p + 4, empty ? 0 : cx, true); // cx (0 => empty placeholder)
    dv.setInt16(p + 6, empty ? 0 : cy, true);
    dv.setInt32(p + 8, 0, true); // raw
    dv.setInt32(p + 20, empty ? 0 : bodyOff, true); // offset (0 => empty)
    if (!empty) {
      buf.set(bodies[i]!, bodyOff);
      bodyOff += bodies[i]!.length;
    }
  }
  return ShpFile.parse(buf);
}

/**
 * Build a synthetic palette where entry i has a recognizable color derived from
 * i, so tests can assert the exact resolved RGBA.
 */
function buildPalette(): Palette {
  const raw = new Uint8Array(PAL_FILE_SIZE);
  for (let i = 0; i < 256; i++) {
    // 6-bit values; keep them distinct and inside 0..63.
    raw[i * 3] = i & 0x3f;
    raw[i * 3 + 1] = (i * 2) & 0x3f;
    raw[i * 3 + 2] = (i * 3) & 0x3f;
  }
  return Palette.parse(raw);
}

describe('remapRampPosition', () => {
  it('maps index 16 -> 0 and index 31 -> 255 across the 16 shades', () => {
    expect(remapRampPosition(16)).toBe(0);
    expect(remapRampPosition(31)).toBe(255);
    // Monotonic increasing across the ramp.
    for (let i = 16; i < 31; i++) {
      expect(remapRampPosition(i + 1)).toBeGreaterThan(remapRampPosition(i));
    }
  });
});

describe('convertShpToAtlas', () => {
  it('resolves non-remap pixels through the palette and marks index 0 transparent', () => {
    const pal = buildPalette();
    // 2x1 frame: [transparent(0), color(200)].
    const shp = buildRawShp(2, 1, [0, 200]);
    const out = convertShpToAtlas('t.shp', shp, pal, 0);

    // Frame 0 rect at origin.
    const f = out.frames[0]!;
    // Pixel (0,0) is index 0 -> fully transparent.
    const a0 = out.colorRgba[(f.y * out.atlasWidth + f.x) * 4 + 3];
    expect(a0).toBe(0);
    // Pixel (1,0) is index 200 -> palette color, opaque.
    const base = (f.y * out.atlasWidth + (f.x + 1)) * 4;
    const c = pal.color(200);
    expect([out.colorRgba[base], out.colorRgba[base + 1], out.colorRgba[base + 2], out.colorRgba[base + 3]])
      .toEqual([c.r, c.g, c.b, 255]);
  });

  it('has no mask plane when the sprite has no remap pixels', () => {
    const pal = buildPalette();
    const shp = buildRawShp(2, 1, [5, 200]);
    const out = convertShpToAtlas('t.shp', shp, pal, 0);
    expect(out.maskRgba).toBeUndefined();
  });

  it('extracts a remap mask for remap-range pixels (16..31)', () => {
    const pal = buildPalette();
    // 3x1: [normal(5), remap-dark(16), remap-light(31)].
    const shp = buildRawShp(3, 1, [5, 16, 31], );
    const out = convertShpToAtlas('t.shp', shp, pal, 0);
    expect(out.maskRgba).toBeDefined();
    const mask = out.maskRgba!;
    const f = out.frames[0]!;
    const at = (dx: number): number[] => {
      const b = (f.y * out.atlasWidth + (f.x + dx)) * 4;
      return [mask[b]!, mask[b + 1]!, mask[b + 2]!, mask[b + 3]!];
    };
    // Non-remap pixel: mask fully zero (alpha 0).
    expect(at(0)).toEqual([0, 0, 0, 0]);
    // Remap index 16: ramp position 0, alpha 255.
    expect(at(1)).toEqual([0, 0, 0, 255]);
    // Remap index 31: ramp position 255, alpha 255.
    expect(at(2)).toEqual([255, 255, 255, 255]);
  });

  it('color plane for remap pixels uses the neutral palette (not baked to a player)', () => {
    const pal = buildPalette();
    const shp = buildRawShp(1, 1, [20]); // a remap-range index
    const out = convertShpToAtlas('t.shp', shp, pal, 0);
    const f = out.frames[0]!;
    const b = (f.y * out.atlasWidth + f.x) * 4;
    const c = pal.color(20);
    // Color plane holds the neutral palette color for index 20.
    expect([out.colorRgba[b], out.colorRgba[b + 1], out.colorRgba[b + 2]]).toEqual([c.r, c.g, c.b]);
  });
});

describe('convertShpToAtlas shadow-half detection', () => {
  it('sets shadowFrameBase when the second-half frames are populated (buildings)', () => {
    const pal = buildPalette();
    // 4 frames on a 1x1 box: bodies [10,20], shadows [1,1] (index-1 like real SHPs).
    const shp = buildMultiFrameShp(1, 1, [[10], [20], [1], [1]]);
    const out = convertShpToAtlas('bld.shp', shp, pal, 0);
    expect(out.frameCount).toBe(4);
    expect(out.shadowFrameBase).toBe(2); // frameCount/2
  });

  it('omits shadowFrameBase when the shadow half is EMPTY (cons.shp shape)', () => {
    const pal = buildPalette();
    // 4 frames: bodies [10,20], shadow-half headers present but empty.
    const shp = buildMultiFrameShp(1, 1, [[10], [20], [], []]);
    const out = convertShpToAtlas('inf.shp', shp, pal, 0);
    expect(out.frameCount).toBe(4);
    expect(out.shadowFrameBase).toBeUndefined();
  });

  it('omits shadowFrameBase for an odd frame count (no clean split)', () => {
    const pal = buildPalette();
    const shp = buildMultiFrameShp(1, 1, [[10], [20], [1]]);
    const out = convertShpToAtlas('odd.shp', shp, pal, 0);
    expect(out.shadowFrameBase).toBeUndefined();
  });

  it('attaches a passed-through sequence table', () => {
    const pal = buildPalette();
    const shp = buildMultiFrameShp(1, 1, [[10], [1]]);
    const seq = { facings: 8, states: { ready: { start: 0, count: 1, facingStride: 1 } } };
    const out = convertShpToAtlas('seq.shp', shp, pal, 0, seq);
    expect(out.sequence).toEqual(seq);
  });
});

describe('makeVehiclePlaceholder', () => {
  it('produces a single-frame, fully-remap placeholder marked as such', () => {
    const p = makeVehiclePlaceholder('HTNK', 16);
    expect(p.placeholder).toBe(true);
    expect(p.frameCount).toBe(1);
    expect(p.maskRgba).toBeDefined();
    // Some body pixels exist (center is inside the diamond).
    const center = ((8 * 16) + 8) * 4;
    expect(p.colorRgba[center + 3]).toBe(255);
    // And they are remap (mask alpha set at center).
    expect(p.maskRgba![center + 3]).toBe(255);
  });
});
