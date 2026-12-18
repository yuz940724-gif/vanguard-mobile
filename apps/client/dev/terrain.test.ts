import { describe, expect, it } from 'vitest';
import { Palette } from '@vanguard/formats';
import type { TmpTile } from '@vanguard/formats';
import { PAL_FILE_SIZE } from '@vanguard/formats';
import {
  convertTilesToAtlas,
  extrudeBorder,
  tileInputFromTmp,
  type TerrainTileInput,
} from './terrain.js';

function palette(): Palette {
  const raw = new Uint8Array(PAL_FILE_SIZE);
  for (let i = 0; i < 256; i++) {
    raw[i * 3] = i & 0x3f;
    raw[i * 3 + 1] = (i + 10) & 0x3f;
    raw[i * 3 + 2] = (i + 20) & 0x3f;
  }
  return Palette.parse(raw);
}

/** A tiny 2x2 tile with a known index pattern (0 is transparent). */
function tile(tileIndex: number, subTile: number, indices: number[]): TerrainTileInput {
  return {
    tileIndex,
    subTile,
    width: 2,
    height: 2,
    bitmap: Uint8Array.from(indices),
    anchorX: 0,
    anchorY: 0,
    cellHeight: tileIndex,
    rampType: subTile,
  };
}

describe('convertTilesToAtlas', () => {
  it('resolves indices through the palette and keeps index 0 transparent', () => {
    const pal = palette();
    const out = convertTilesToAtlas([tile(3, 0, [0, 100, 0, 200])], pal, 0);
    const t = out.tiles[0]!;
    const px = (dx: number, dy: number): number[] => {
      const b = ((t.y + dy) * out.atlasWidth + (t.x + dx)) * 4;
      return [out.atlasRgba[b]!, out.atlasRgba[b + 1]!, out.atlasRgba[b + 2]!, out.atlasRgba[b + 3]!];
    };
    // (0,0) index 0 -> transparent.
    expect(px(0, 0)[3]).toBe(0);
    // (1,0) index 100 -> palette color, opaque.
    const c = pal.color(100);
    expect(px(1, 0)).toEqual([c.r, c.g, c.b, 255]);
  });

  it('carries per-tile slope metadata and rects', () => {
    const pal = palette();
    const out = convertTilesToAtlas(
      [tile(7, 1, [1, 1, 1, 1]), tile(8, 2, [2, 2, 2, 2])],
      pal,
      1,
    );
    expect(out.tiles).toHaveLength(2);
    expect(out.tiles[0]).toMatchObject({ tileIndex: 7, subTile: 1, height: 7, rampType: 1, w: 2, h: 2 });
    expect(out.tiles[1]).toMatchObject({ tileIndex: 8, subTile: 2, height: 8, rampType: 2 });
    // Second tile packs to the right of the first (with padding).
    expect(out.tiles[1]!.x).toBeGreaterThan(out.tiles[0]!.x);
  });

  it('atlas dimensions are power-of-two and hold every tile', () => {
    const pal = palette();
    const inputs = Array.from({ length: 5 }, (_, i) => tile(i, 0, [1, 1, 1, 1]));
    const out = convertTilesToAtlas(inputs, pal, 1);
    const isPow2 = (n: number): boolean => (n & (n - 1)) === 0;
    expect(isPow2(out.atlasWidth)).toBe(true);
    expect(isPow2(out.atlasHeight)).toBe(true);
    for (const t of out.tiles) {
      expect(t.x + t.w).toBeLessThanOrEqual(out.atlasWidth);
      expect(t.y + t.h).toBeLessThanOrEqual(out.atlasHeight);
    }
  });

  it('carries an anchor (0,0) for base tiles', () => {
    const out = convertTilesToAtlas([tile(1, 0, [1, 1, 1, 1])], palette(), 1);
    expect(out.tiles[0]).toMatchObject({ anchorX: 0, anchorY: 0 });
  });
});

/** Build a minimal TmpTile stand-in for compositing tests. */
function tmpTile(
  diamondW: number,
  diamondH: number,
  fill: number,
  extra?: { x: number; y: number; width: number; height: number; fill: number },
): TmpTile {
  const bitmap = new Uint8Array(diamondW * diamondH).fill(fill);
  const base: Omit<TmpTile, 'extra'> = {
    index: 0,
    x: 0,
    y: 0,
    height: 0,
    rampType: 0,
    terrainType: 0,
    radarLeft: { red: 0, green: 0, blue: 0 },
    radarRight: { red: 0, green: 0, blue: 0 },
    hasExtraData: !!extra,
    hasZData: false,
    hasDamagedData: false,
    bitmap,
  };
  if (!extra) return base as TmpTile;
  return {
    ...base,
    extra: {
      x: extra.x,
      y: extra.y,
      width: extra.width,
      height: extra.height,
      bitmap: new Uint8Array(extra.width * extra.height).fill(extra.fill),
    },
  };
}

describe('tileInputFromTmp — cliff-face compositing', () => {
  it('a plain diamond composites to a 60x30 raster with anchor (0,0)', () => {
    const inp = tileInputFromTmp(5, 2, tmpTile(60, 30, 7), 60, 30);
    expect(inp).toMatchObject({ width: 60, height: 30, anchorX: 0, anchorY: 0 });
    expect(inp.bitmap.length).toBe(60 * 30);
    expect(inp.bitmap.every((v) => v === 7)).toBe(true);
  });

  it('an extra overlay BELOW the diamond grows the raster downward (cliff face)', () => {
    // Diamond 60x30 at origin; extra 30x29 at rel (0, +30) — entirely below.
    const t = tmpTile(60, 30, 7, { x: 0, y: 30, width: 30, height: 29, fill: 9 });
    const inp = tileInputFromTmp(1, 0, t, 60, 30);
    expect(inp.width).toBe(60); // extra fits within 60 wide
    expect(inp.height).toBe(59); // 30 diamond + 29 face
    expect(inp.anchorX).toBe(0);
    expect(inp.anchorY).toBe(0); // diamond top-left stays at raster top
    // Face pixels land in rows [30,59): sample a face pixel.
    expect(inp.bitmap[35 * 60 + 5]).toBe(9);
    // Diamond pixels still present up top.
    expect(inp.bitmap[5 * 60 + 5]).toBe(7);
  });

  it('an extra overlay ABOVE/LEFT the diamond sets a positive anchor', () => {
    // Extra 33x44 at rel (-3, -15): rises 15 above and juts 3 left of the diamond.
    const t = tmpTile(60, 30, 7, { x: -3, y: -15, width: 33, height: 44, fill: 9 });
    const inp = tileInputFromTmp(1, 0, t, 60, 30);
    expect(inp.anchorX).toBe(3); // diamond sits 3px right of raster left edge
    expect(inp.anchorY).toBe(15); // and 15px below raster top
    expect(inp.width).toBe(63); // -3..60
    expect(inp.height).toBe(45); // -15..30
    // The extra overlay (rel -3..30 x, -15..29 y) draws ON TOP where it overlaps;
    // sample a DIAMOND-only pixel (bottom-right, outside the extra's x<33 span):
    // diamond local (59,29) -> raster (62, 44).
    expect(inp.bitmap[44 * 63 + 62]).toBe(7);
    // And an extra pixel over the top-left reads the face colour.
    expect(inp.bitmap[0 * 63 + 0]).toBe(9);
  });
});

describe('extrudeBorder — gutter speckle fix', () => {
  it('replicates a tile edge pixel into the surrounding gutter', () => {
    // 4x4 atlas, a 2x2 opaque tile packed at (1,1) with a 1px gutter all around.
    const W = 4;
    const rgba = new Uint8Array(W * W * 4); // all transparent
    const setPx = (x: number, y: number, r: number): void => {
      const b = (y * W + x) * 4;
      rgba[b] = r; rgba[b + 1] = r; rgba[b + 2] = r; rgba[b + 3] = 255;
    };
    setPx(1, 1, 10); setPx(2, 1, 20); setPx(1, 2, 30); setPx(2, 2, 40);
    extrudeBorder(rgba, W, 1, 1, 2, 2);
    const alphaAt = (x: number, y: number): number => rgba[(y * W + x) * 4 + 3]!;
    // Gutter above the tile's top-left now carries the top-left pixel.
    expect(alphaAt(1, 0)).toBe(255);
    expect(rgba[(0 * W + 1) * 4]).toBe(10);
    // Gutter left of the tile carries the left column.
    expect(alphaAt(0, 1)).toBe(255);
    expect(rgba[(1 * W + 0) * 4]).toBe(10);
    // Corner diagonal.
    expect(alphaAt(0, 0)).toBe(255);
  });
});
