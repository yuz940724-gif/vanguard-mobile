import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MapFile } from '@vanguard/formats';
import { createWorld, Terrain } from '@vanguard/sim';
import { toSimMap, MAX_ORE_BAILS_PER_CELL } from './toSimMap.js';

const RA2_DIR = process.env.RA2_DIR;

function loadFile(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** Open a real .mmx scenario package from the install. */
function openMap(file: string, stem: string): MapFile {
  return MapFile.fromPackage(loadFile(file), stem);
}

describe.skipIf(!RA2_DIR)('toSimMap integration (real .mmx maps)', () => {
  it('Hills.mmx: grid is 2x the map Size and carries golden ore facts', () => {
    const map = openMap('Hills.mmx', 'hills');
    const size = map.size!;
    expect(size.width).toBe(80);
    expect(size.height).toBe(80);

    const r = toSimMap(map);
    expect(r.width).toBe(160);
    expect(r.height).toBe(160);
    expect(r.map.width).toBe(160);
    expect(r.map.height).toBe(160);
    expect(r.map.cells.length).toBe(160 * 160);
    expect(r.oreByCell.length).toBe(160 * 160);

    // Golden ore facts extracted-then-logged from retail Hills data:
    //   443 regular-ore cells (id 102..121) + 247 gem cells (id 27..38) = 690.
    let oreCells = 0;
    let maxBail = 0;
    for (let i = 0; i < r.oreByCell.length; i++) {
      const v = r.oreByCell[i]!;
      if (v > 0) {
        oreCells++;
        if (v > maxBail) maxBail = v;
      }
    }
    expect(oreCells).toBe(690);
    // A full cell holds 12 bails; the map has at least one full cell.
    expect(maxBail).toBe(MAX_ORE_BAILS_PER_CELL);

    // Passability: a substantial number of cells are Clear (ground present),
    // and every ore cell sits somewhere in the grid (bounds respected above).
    let clear = 0;
    for (let i = 0; i < r.map.cells.length; i++) if (r.map.cells[i] === Terrain.Clear) clear++;
    expect(clear).toBeGreaterThan(1000);
  });

  it('Bermuda.mmx: gem-heavy urban map also yields a sane ore grid', () => {
    const map = openMap('Bermuda.mmx', 'bermuda');
    const r = toSimMap(map);
    // Retail Bermuda: 442 gem cells + 388 ore cells = 830 resource cells.
    let oreCells = 0;
    for (let i = 0; i < r.oreByCell.length; i++) if (r.oreByCell[i]! > 0) oreCells++;
    expect(oreCells).toBe(830);
  });

  it('the result feeds directly into a World (passability + ore seeded)', () => {
    const map = openMap('Hills.mmx', 'hills');
    const r = toSimMap(map);
    const w = createWorld({
      map: r.map,
      seed: 1,
      playerCount: 2,
      oreByCell: r.oreByCell,
    });
    expect(w.width).toBe(160);
    expect(w.height).toBe(160);
    // Ore grid was seeded into world.game.
    let seeded = 0;
    for (let i = 0; i < w.game.global.oreByCell.length; i++) {
      if (w.game.global.oreByCell[i]! > 0) seeded++;
    }
    expect(seeded).toBe(690);
    // Terrain reflects the passability mask.
    let clear = 0;
    for (let y = 0; y < w.height; y++) {
      for (let x = 0; x < w.width; x++) if (w.isPassable(x, y)) clear++;
    }
    expect(clear).toBeGreaterThan(1000);
  });
});
