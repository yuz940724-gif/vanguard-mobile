import { readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MapFile } from './mapFile.js';
import { OVERLAY_ARRAY_SIZE } from './overlayPack.js';

const RA2_DIR = process.env.RA2_DIR;

// Real skirmish maps shipped as MIX packages in the install root. Includes a
// Yuri's Revenge (.yro) map to cover that variant. These are read from the
// on-disk install via RA2_DIR and never copied into the repo.
const PACKAGES = ['Arena.mmx', 'Bermuda.mmx', 'CrctBrd.yro'];

describe.skipIf(!RA2_DIR)('MapFile integration (real RA2/YR maps)', () => {
  for (const pkg of PACKAGES) {
    it(`parses ${pkg}`, () => {
      const path = join(RA2_DIR!, pkg);
      const stem = basename(pkg, extname(pkg));
      const map = MapFile.fromPackage(readFileSync(path), stem);

      // [Map] Size parses to a positive playfield.
      const size = map.size;
      expect(size).toBeDefined();
      expect(size!.width).toBeGreaterThan(0);
      expect(size!.height).toBeGreaterThan(0);
      expect(map.theater.length).toBeGreaterThan(0);

      // IsoMapPack5 decodes to a tile count consistent with the map size. A
      // fully-tiled iso diamond of W x H has ~2*W*H cells; real maps get close
      // (some border cells are omitted). Assert we are within 10% of that.
      const expectedCells = 2 * size!.width * size!.height;
      expect(map.tiles.length).toBeGreaterThan(expectedCells * 0.9);
      expect(map.tiles.length).toBeLessThanOrEqual(expectedCells + 4);
      // Every decoded tile carries in-range coordinates.
      for (const t of map.tiles) {
        expect(t.x).toBeGreaterThanOrEqual(0);
        expect(t.y).toBeGreaterThanOrEqual(0);
        expect(t.subTile).toBeLessThan(256);
      }

      // Overlay arrays are exactly 512x512.
      expect(map.overlay.length).toBe(OVERLAY_ARRAY_SIZE);
      expect(map.overlayData.length).toBe(OVERLAY_ARRAY_SIZE);
      // A real skirmish map has some overlay (walls, tiberium/ore, etc.).
      const nonEmpty = map.overlay.reduce((n, b) => (b !== 0xff ? n + 1 : n), 0);
      expect(nonEmpty).toBeGreaterThan(0);

      // Waypoints exist (player starts at minimum).
      expect(map.waypoints.length).toBeGreaterThan(0);
    });
  }

  it('decodes a Yuri (.yro) map with valid overlay data pairing', () => {
    const path = join(RA2_DIR!, 'CrctBrd.yro');
    const map = MapFile.fromPackage(readFileSync(path), 'CrctBrd');
    // Wherever an overlay id is set, its data byte should be readable (0..255).
    let checked = 0;
    for (let i = 0; i < map.overlay.length && checked < 50; i++) {
      if (map.overlay[i] !== 0xff) {
        expect(map.overlayData[i]).toBeGreaterThanOrEqual(0);
        expect(map.overlayData[i]).toBeLessThan(256);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
