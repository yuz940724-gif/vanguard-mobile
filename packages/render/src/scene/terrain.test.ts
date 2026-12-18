import * as THREE from 'three';
import { describe, it, expect, afterEach } from 'vitest';
import { buildTerrain, type TerrainMapView } from './terrain.js';
import { TextureCache } from './textures.js';
import type { TerrainTileSet } from '../assets/types.js';

/** A 1-tile tile set: a 60x30 diamond at atlas (0,0). */
function makeTileSet(): TerrainTileSet {
  const atlasBytes = new Uint8Array(64 * 64 * 4).fill(255);
  return {
    theater: 'temperate',
    tileWidth: 60,
    tileHeight: 30,
    atlas: { format: 'rgba', width: 64, height: 64, bytes: atlasBytes },
    tiles: [{ tileIndex: 0, subTile: 0, x: 0, y: 0, w: 60, h: 30, anchorX: 0, anchorY: 0, height: 0, rampType: 0 }],
  };
}

/** A tile set with ONE tall cliff tile: 60x60 raster, diamond anchored 30px down. */
function makeCliffTileSet(): TerrainTileSet {
  const atlasBytes = new Uint8Array(128 * 128 * 4).fill(255);
  return {
    theater: 'temperate',
    tileWidth: 60,
    tileHeight: 30,
    atlas: { format: 'rgba', width: 128, height: 128, bytes: atlasBytes },
    // Raster 60x60: the diamond occupies the BOTTOM half (anchorY=30), the cliff
    // face fills the top 30 rows rising above the diamond.
    tiles: [{ tileIndex: 0, subTile: 0, x: 0, y: 0, w: 60, h: 60, anchorX: 0, anchorY: 30, height: 0, rampType: 0 }],
  };
}

const textures = new TextureCache();
afterEach(() => textures.dispose());

describe('buildTerrain — merged floor geometry', () => {
  it('emits 4 vertices and 6 indices per ground cell (single merged mesh)', () => {
    const map: TerrainMapView = {
      width: 2,
      height: 2,
      cells: new Uint8Array(4).fill(0),
    };
    const layer = buildTerrain(map, makeTileSet(), textures);
    const pos = layer.floor.geometry.getAttribute('position');
    const idx = layer.floor.geometry.getIndex();
    expect(pos.count).toBe(4 * 4); // 4 cells * 4 corners
    expect(idx?.count).toBe(4 * 6); // 4 cells * 2 triangles * 3 indices
    layer.dispose();
  });

  it('has no ore mesh when the map carries no ore', () => {
    const map: TerrainMapView = { width: 1, height: 1, cells: new Uint8Array(1) };
    const layer = buildTerrain(map, makeTileSet(), textures);
    expect(layer.ore).toBeUndefined();
    layer.dispose();
  });

  it('builds an ore decal mesh for ore-bearing cells', () => {
    const map: TerrainMapView = {
      width: 2,
      height: 1,
      cells: new Uint8Array(2),
      oreByCell: new Uint16Array([0, 6]), // only cell (1,0) has ore
    };
    const layer = buildTerrain(map, makeTileSet(), textures);
    expect(layer.ore).toBeDefined();
    const orePos = layer.ore!.geometry.getAttribute('position');
    expect(orePos.count).toBe(4); // one ore cell -> one diamond quad
    // Ore alpha (vertex color w) scales with density; 6/12 bails -> 0.25 + 0.55*0.5.
    const oreColor = layer.ore!.geometry.getAttribute('color');
    expect(oreColor.getW(0)).toBeCloseTo(0.25 + 0.55 * 0.5, 5);
    layer.dispose();
  });

  it('UVs a ground cell to the FULL atlas rect (corner-to-corner), not the inset diamond', () => {
    // REGRESSION: the "black floor" bug. The old geometry drew a diamond quad whose
    // corners mapped to the rect's MID-EDGE texels; a TMP diamond is transparent at
    // those boundary texels (its widest row is h/2-1 and its bottom tip sits a row
    // shy of the rect edge), so alphaTest discarded almost every tile. The quad must
    // now be a full rect covering the whole atlas rect so the opaque diamond body is
    // sampled. We assert the four emitted UVs are exactly the rect's four corners.
    const set = makeTileSet(); // tile rect (0,0,60,30) in a 64x64 atlas
    const map: TerrainMapView = {
      width: 1,
      height: 1,
      cells: new Uint8Array(1),
      tileNum: Uint16Array.from([0]),
      subTile: Uint8Array.from([0]),
    };
    const layer = buildTerrain(map, set, textures);
    const uv = layer.floor.geometry.getAttribute('uv');
    const u0 = 0 / 64, u1 = 60 / 64, v0 = 0 / 64, v1 = 30 / 64;
    // Corner-to-corner with DIRECT V (no 1-v): the atlas DataTexture has
    // flipY=false, so data row 0 (the atlas/rect TOP) sits at V=0. Emitting 1-v
    // samples the vertical MIRROR of the atlas — on a real packed atlas every
    // tile then reads some other tile's pixels or transparent gutter (the
    // "sparse random floor" bug). These exact values pin the orientation.
    const got = Array.from({ length: 4 }, (_, i) => [uv.getX(i), uv.getY(i)]);
    expect(got[0]).toEqual([u0, v0]);
    expect(got[1]).toEqual([u1, v0]);
    expect(got[2]).toEqual([u1, v1]);
    expect(got[3]).toEqual([u0, v1]);
    // The U span covers the whole tile width and the V span the whole height.
    const us = got.map((g) => g[0]!);
    const vs = got.map((g) => g[1]!);
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(u1 - u0, 6);
    expect(Math.max(...vs) - Math.min(...vs)).toBeCloseTo(v1 - v0, 6);
    layer.dispose();
  });

  it('places a tall cliff tile so its diamond bottom sits at the cell, face rising above', () => {
    // REGRESSION: the "black cliff" bug. Cliff tiles carry a composited cliff-face
    // overlay taller than 30px; the quad must span the tile's full RASTER (w x h)
    // anchored so the diamond lands on the cell, not be cropped to 60x30 (voids).
    const set = makeCliffTileSet(); // 60x60 raster, anchorY=30
    const map: TerrainMapView = {
      width: 1,
      height: 1,
      cells: new Uint8Array(1),
      tileNum: Uint16Array.from([0]),
      subTile: Uint8Array.from([0]),
    };
    const layer = buildTerrain(map, set, textures);
    const pos = layer.floor.geometry.getAttribute('position');
    // Cell (0,0) center is screen (0,0) -> world (0,0). Diamond top-left is
    // (-30,-15) screen -> the raster top-left steps up by anchorY=30 to screen
    // (-30, -45). In +Y-up world that's the MAX world-Y corner. The bottom of the
    // raster is at screen y = -45 + 60 = 15 -> world y = -15.
    const worldYs = Array.from({ length: 4 }, (_, i) => pos.getY(i));
    expect(Math.max(...worldYs)).toBeCloseTo(45, 5); // top of the cliff face
    expect(Math.min(...worldYs)).toBeCloseTo(-15, 5); // diamond bottom at the cell
    // Width spans the full 60px raster in X.
    const worldXs = Array.from({ length: 4 }, (_, i) => pos.getX(i));
    expect(Math.max(...worldXs) - Math.min(...worldXs)).toBeCloseTo(60, 5);
    layer.dispose();
  });

  it('draws terrain before ore (renderOrder)', () => {
    const map: TerrainMapView = {
      width: 1,
      height: 1,
      cells: new Uint8Array(1),
      oreByCell: new Uint16Array([12]),
    };
    const layer = buildTerrain(map, makeTileSet(), textures);
    expect(layer.floor.renderOrder).toBeLessThan(layer.ore!.renderOrder);
    layer.dispose();
  });
});

describe('TerrainLayer.updateOre — live main-view ore decal', () => {
  /** alpha for a bail count, mirroring buildTerrain's formula. */
  const alphaFor = (bails: number): number =>
    bails > 0 ? 0.25 + 0.55 * (Math.min(bails, 12) / 12) : 0;

  it('deplete -> alpha 0, regrow -> alpha returns (per the live grid)', () => {
    // Two cells; cell (1,0) starts with 6 bails, cell (0,0) has none. Only the ore-bearing
    // cell gets an ore quad; updateOre drives its four vertex alphas from the LIVE grid.
    const map: TerrainMapView = {
      width: 2,
      height: 1,
      cells: new Uint8Array(2),
      oreByCell: new Uint16Array([0, 6]),
    };
    const layer = buildTerrain(map, makeTileSet(), textures);
    const color = layer.ore!.geometry.getAttribute('color');
    // Build-time alpha from the snapshot (6 bails).
    expect(color.getW(0)).toBeCloseTo(alphaFor(6), 6);

    // DEPLETE cell (1,0) to 0 -> its quad's four alphas all go to 0.
    layer.updateOre(new Uint16Array([0, 0]));
    for (let v = 0; v < 4; v++) expect(color.getW(v)).toBeCloseTo(0, 6);

    // REGROW to a different density -> alpha returns to the density-scaled value.
    layer.updateOre(new Uint16Array([0, 12]));
    for (let v = 0; v < 4; v++) expect(color.getW(v)).toBeCloseTo(alphaFor(12), 6);
    layer.dispose();
  });

  it('only re-uploads the color attribute when a bail count changed (per-quad cache)', () => {
    // MUTATION guard: without the lastBails change-check every call would set needsUpdate.
    // THREE's `needsUpdate` is a write-only setter that BUMPS the attribute `version`, so we
    // detect a re-upload by watching `version` change (reading needsUpdate yields undefined).
    const map: TerrainMapView = {
      width: 1,
      height: 1,
      cells: new Uint8Array(1),
      oreByCell: new Uint16Array([6]),
    };
    const layer = buildTerrain(map, makeTileSet(), textures);
    const color = layer.ore!.geometry.getAttribute('color') as THREE.BufferAttribute;

    // First call CHANGES nothing (grid still 6) -> no re-upload (version unchanged).
    let v = color.version;
    layer.updateOre(new Uint16Array([6]));
    expect(color.version).toBe(v);

    // A changed bail count DOES re-upload (version bumps once) and updates the alpha.
    v = color.version;
    layer.updateOre(new Uint16Array([3]));
    expect(color.version).toBe(v + 1);
    expect(color.getW(0)).toBeCloseTo(alphaFor(3), 6);

    // Re-issuing the SAME grid again -> unchanged -> no re-upload.
    v = color.version;
    layer.updateOre(new Uint16Array([3]));
    expect(color.version).toBe(v);
    layer.dispose();
  });

  it('is a no-op when the terrain carries no ore', () => {
    const map: TerrainMapView = { width: 1, height: 1, cells: new Uint8Array(1) };
    const layer = buildTerrain(map, makeTileSet(), textures);
    expect(layer.ore).toBeUndefined();
    // Must not throw with no ore mesh.
    expect(() => layer.updateOre(new Uint16Array([9]))).not.toThrow();
    layer.dispose();
  });
});
