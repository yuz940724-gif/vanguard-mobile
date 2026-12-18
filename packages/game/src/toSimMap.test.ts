// Synthetic (no-RA2) unit tests for toSimMap's passability projection, focused on
// the Stage-1 terrain-object blocking behaviour.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MapFile } from '@vanguard/formats';
import type { IsoTile } from '@vanguard/formats';
import { Terrain } from '@vanguard/sim';
import { toSimMap } from './toSimMap.js';

const RA2_DIR = process.env.RA2_DIR;
/** Iso "clear/empty" tile marker (a cell with no ground). */
const ISO_CLEAR_TILE = 0xffff;

/** [OverlayPack] is a fixed 512-wide array indexed `y*512+x` (see toSimMap). */
const OVERLAY_STRIDE = 512;
/** A cell with no overlay holds 0xFF in both overlay arrays. */
const OVERLAY_EMPTY = 0xff;

/**
 * Build a fake {@link MapFile} carrying exactly the surface `toSimMap` reads:
 * `size`, `tiles`, `terrainObjects`, `overlay`, `overlayData`. Synthesizing a real
 * `[IsoMapPack5]` (LZO + base64) by hand is not worth it; this pins the same
 * observable outcome — tiles projected into the grid — without RA2 assets.
 */
function fakeMap(opts: {
  width: number;
  height: number;
  tileCells: ReadonlyArray<[number, number]>;
  oreCells?: ReadonlyArray<[number, number]>;
}): MapFile {
  const tiles: IsoTile[] = opts.tileCells.map(([x, y]) => ({
    x,
    y,
    tileNum: 1, // any non-0xFFFF value => a real ground tile (Clear)
    subTile: 0,
    z: 0,
    flags: 0,
  }));
  const overlay = new Uint8Array(OVERLAY_STRIDE * OVERLAY_STRIDE).fill(OVERLAY_EMPTY);
  const overlayData = new Uint8Array(OVERLAY_STRIDE * OVERLAY_STRIDE).fill(OVERLAY_EMPTY);
  for (const [x, y] of opts.oreCells ?? []) {
    overlay[y * OVERLAY_STRIDE + x] = 102; // riparius (regular ore) id range 102..121
    overlayData[y * OVERLAY_STRIDE + x] = 5; // frame 5 => 6 bails
  }
  return {
    size: { x: 0, y: 0, width: opts.width, height: opts.height },
    tiles,
    terrainObjects: [],
    overlay,
    overlayData,
  } as unknown as MapFile;
}

/**
 * A minimal map INI with an IsoMapPack is awkward to synthesize by hand, so these
 * tests build the map from an INI that carries a `[Terrain]` object and rely on
 * toSimMap treating every terrain-object cell as Blocked regardless of tile
 * presence. Size height=4 -> a 8x8 game grid.
 */
function mapWithTerrain(terrainLines: string[]): MapFile {
  return MapFile.parse(
    [
      '[Map]',
      'Size=0,0,4,4',
      'Theater=TEMPERATE',
      '',
      '[Terrain]',
      ...terrainLines,
      '',
    ].join('\n'),
  );
}

describe('toSimMap — terrain-object blocking', () => {
  it('marks a [Terrain] object cell Blocked', () => {
    // 3003 -> x=3, y=3 (packed y*1000+x).
    const m = mapWithTerrain(['3003=TREE07']);
    const r = toSimMap(m);
    expect(r.width).toBe(8);
    expect(r.height).toBe(8);
    expect(r.map.cells[3 * 8 + 3]).toBe(Terrain.Blocked);
  });

  it('blocks multiple objects and ignores out-of-grid cells', () => {
    const m = mapWithTerrain([
      '1002=TREE01', // x=2, y=1 in-grid
      '5005=TREE02', // x=5, y=5 in-grid
      '99099=TREE03', // x=99, y=99 out of the 8x8 grid -> ignored (no throw)
    ]);
    const r = toSimMap(m);
    expect(r.map.cells[1 * 8 + 2]).toBe(Terrain.Blocked);
    expect(r.map.cells[5 * 8 + 5]).toBe(Terrain.Blocked);
  });

  it('leaves cells with no tile and no object Blocked (default) — a no-op map', () => {
    const r = toSimMap(mapWithTerrain([]));
    // With no tiles and no objects every cell is the Blocked default.
    expect(r.map.cells.every((c) => c === Terrain.Blocked)).toBe(true);
  });
});

describe('toSimMap — wide-map grid bound (width > height)', () => {
  // Regression lock for the grid-sizing bug: the flat grid was sized `2*height`
  // on both axes, but iso tile coords span [1, width+height-1]. On a map with
  // width > height every tile past the legacy 2*height side fell outside the grid
  // and was silently dropped (terrain AND its ore lost). Grid side must be
  // height + max(width, height) = width+height here so NO tile is lost.
  it('keeps every tile of a 6x3 map (side 9) — zero lost, high-x ore survives', () => {
    // Distinct cells; five of them (x or y >= 6) sit beyond the legacy 2*height=6
    // side and would be dropped by the buggy bound. Ore sits on the far x=8 tile.
    const tileCells: ReadonlyArray<[number, number]> = [
      [1, 1],
      [2, 2],
      [3, 1],
      [4, 4],
      [5, 2],
      [6, 3], // x >= 6: beyond legacy side
      [7, 1], // x >= 6
      [8, 2], // x >= 6, carries ore
      [8, 8], // far corner
      [6, 6], // both >= 6
    ];
    const r = toSimMap(fakeMap({ width: 6, height: 3, tileCells, oreCells: [[8, 2]] }));

    // Correct square side = height + max(width, height) = 3 + 6 = 9.
    expect(r.width).toBe(9);
    expect(r.height).toBe(9);

    // OUTCOME: every ground tile lands in-grid — Clear count == tile count.
    let clear = 0;
    for (const c of r.map.cells) if (c === Terrain.Clear) clear++;
    expect(clear).toBe(tileCells.length);

    // OUTCOME: ore on the far high-x tile (x=8) survives (6 bails from frame 5).
    expect(r.oreByCell[2 * r.width + 8]).toBe(6);
  });

  it('preserves the legacy 2*height side on a height >= width map (byte-identical)', () => {
    // Dustbowl-shape (width < height): side stays 2*height, no golden shift.
    const r = toSimMap(fakeMap({ width: 4, height: 7, tileCells: [[1, 1]] }));
    expect(r.width).toBe(14);
    expect(r.height).toBe(14);
  });
});

describe.skipIf(!RA2_DIR)('toSimMap — real wide maps lose no terrain (RA2-gated)', () => {
  function openMap(file: string, stem: string): MapFile {
    const buf = readFileSync(join(RA2_DIR!, file));
    return MapFile.fromPackage(
      new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      stem,
    );
  }
  /** Distinct in-grid ground-tile cells the projected grid can address. */
  function inGridGroundTiles(map: MapFile, side: number): number {
    const seen = new Set<number>();
    for (const t of map.tiles) {
      if (t.tileNum === ISO_CLEAR_TILE) continue;
      if (t.x >= 0 && t.y >= 0 && t.x < side && t.y < side) seen.add(t.y * side + t.x);
    }
    return seen.size;
  }

  it('Roulette.mmx (157x83, width>height): all 25651 ground tiles retained, zero lost', () => {
    const map = openMap('Roulette.mmx', 'roulette');
    expect(map.size!.width).toBe(157);
    expect(map.size!.height).toBe(83);
    const totalGround = map.tiles.filter((t) => t.tileNum !== ISO_CLEAR_TILE).length;
    expect(totalGround).toBe(25651);

    const r = toSimMap(map);
    // Correct side = height + max(width,height) = 83 + 157 = 240.
    expect(r.width).toBe(240);
    // OUTCOME: every ground tile lands inside the projected grid — none dropped.
    // (Legacy 2*height=166 side dropped 10935 of them.)
    expect(inGridGroundTiles(map, r.width)).toBe(25651);
    // OUTCOME: resulting passability grid — 24783 Clear (868 ground cells carry
    // blocking [Terrain] objects). Legacy bound yielded only 14212.
    let clear = 0;
    for (const c of r.map.cells) if (c === Terrain.Clear) clear++;
    expect(clear).toBe(24783);
  });

  it('Lostlake.mmx (120x83, width>height): all 18917 ground tiles retained, zero lost', () => {
    const map = openMap('Lostlake.mmx', 'lostlake');
    const totalGround = map.tiles.filter((t) => t.tileNum !== ISO_CLEAR_TILE).length;
    const r = toSimMap(map);
    expect(r.width).toBe(203); // 83 + 120
    expect(inGridGroundTiles(map, r.width)).toBe(totalGround);
    expect(totalGround).toBe(18917);
    let clear = 0;
    for (const c of r.map.cells) if (c === Terrain.Clear) clear++;
    expect(clear).toBe(17897); // legacy bound yielded only 15313
  });
});
