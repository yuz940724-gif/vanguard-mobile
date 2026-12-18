import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni } from '../ini/iniFile.js';
import { MixFile } from '../mix/mixFile.js';
import { Vfs } from '../mix/vfs.js';
import { TmpFile } from './tmpFile.js';

const RA2_DIR = process.env.RA2_DIR;

/** Load a MIX from the real install (never copied into the repo). */
function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Build the list of candidate temperate tile filenames from a theater INI.
 * Each `[TileSetNNNN]` section names a `FileName` base and a `TilesInSet` count;
 * the on-disk tiles are `<FileName><NN>.tem` (1-based, zero-padded to 2 digits),
 * matching FinalAlert2's loader.
 */
function tileNamesFromTheater(iniBytes: Uint8Array): string[] {
  const ini = parseIni(new TextDecoder('latin1').decode(iniBytes));
  const names: string[] = [];
  for (const sec of ini.sectionNames()) {
    if (!/^TileSet\d+$/i.test(sec)) continue;
    const s = ini.getSection(sec);
    if (!s) continue;
    const fileName = s.getString('FileName');
    const tilesInSet = s.getInt('TilesInSet');
    if (!fileName || tilesInSet <= 0) continue;
    for (let e = 1; e <= tilesInSet; e++) {
      names.push(`${fileName.toLowerCase()}${String(e).padStart(2, '0')}.tem`);
    }
  }
  return names;
}

describe.skipIf(!RA2_DIR)('TMP(TS) integration (real RA2/YR temperate theater)', () => {
  // Assemble a VFS reaching the base isotemp tiles (nested inside ra2.mix) and
  // the temperate theater INI (nested inside localmd.mix inside ra2md.mix).
  const buildVfs = (): { vfs: Vfs; tileNames: string[] } => {
    const ra2 = MixFile.parse(loadMix('ra2.mix'));
    const ra2md = MixFile.parse(loadMix('ra2md.mix'));
    const vfs = new Vfs();
    vfs.mount(ra2);
    vfs.mount(ra2md);
    // The temperate tile graphics live in the base game's isotemp mix, which is
    // packed inside ra2.mix. Its filename-CRC id is stable across retail RA2/YR.
    const iso = vfs.mountNested(ra2, 'isotemp.mix');
    expect(iso, 'isotemp.mix must be present inside ra2.mix').toBeDefined();

    // The theater tile-set list lives in temperatmd.ini inside localmd.mix.
    vfs.mountNested(ra2md, 'localmd.mix');
    const iniBytes = vfs.openFile('temperatmd.ini');
    expect(iniBytes, 'temperatmd.ini must be reachable').toBeDefined();
    const tileNames = tileNamesFromTheater(iniBytes!);
    expect(tileNames.length).toBeGreaterThan(100);
    return { vfs, tileNames };
  };

  it('discovers a large set of real temperate tiles via CRC probing', () => {
    const { vfs, tileNames } = buildVfs();
    const present = tileNames.filter((n) => vfs.exists(n));
    // Retail temperate has hundreds of real tiles; require a healthy majority.
    expect(present.length).toBeGreaterThan(200);
  });

  it('parses every tile in several real .tem files without error', () => {
    const { vfs, tileNames } = buildVfs();
    const present = tileNames.filter((n) => vfs.exists(n));

    let filesParsed = 0;
    let tilesParsed = 0;
    let filesWithMultipleTiles = 0;
    let tilesWithExtra = 0;
    let tilesWithZ = 0;

    // Parse a broad sample: enough files to exercise multi-tile, extra-graphics
    // and z-data paths, but bounded so the test stays fast.
    for (const name of present.slice(0, 120)) {
      const bytes = vfs.openFile(name);
      expect(bytes, `${name} should open`).toBeDefined();
      const tmp = TmpFile.parse(bytes!);
      filesParsed++;

      // Every RA2 temperate tile is 60x30.
      expect(tmp.tileWidth).toBe(60);
      expect(tmp.tileHeight).toBe(30);
      expect(tmp.tileCount).toBeGreaterThan(0);
      if (tmp.tileCount > 1) filesWithMultipleTiles++;

      for (let i = 0; i < tmp.tileCount; i++) {
        const tile = tmp.getTile(i);
        if (!tile) {
          // Empty slots must report as empty and yield nothing.
          expect(tmp.isEmpty(i)).toBe(true);
          continue;
        }
        tilesParsed++;

        // The expanded bitmap must be exactly one tile in size.
        expect(tile.bitmap.length).toBe(60 * 30);

        // Height and ramp are small non-negative in-range values in retail data.
        expect(tile.height).toBeGreaterThanOrEqual(0);
        expect(tile.height).toBeLessThanOrEqual(15);
        expect(tile.rampType).toBeGreaterThanOrEqual(0);
        expect(tile.rampType).toBeLessThanOrEqual(255);

        // Radar colours are bytes by construction; sanity-check the shape.
        expect(tile.radarLeft.red).toBeGreaterThanOrEqual(0);
        expect(tile.radarLeft.red).toBeLessThanOrEqual(255);

        if (tile.hasExtraData) {
          tilesWithExtra++;
          expect(tile.extra).toBeDefined();
          expect(tile.extra!.width).toBeGreaterThan(0);
          expect(tile.extra!.height).toBeGreaterThan(0);
          expect(tile.extra!.bitmap.length).toBe(
            tile.extra!.width * tile.extra!.height,
          );
        }
        if (tile.hasZData) {
          tilesWithZ++;
          expect(tile.zData).toBeDefined();
          expect(tile.zData!.length).toBe(tmp.diamondByteCount);
        }
      }
    }

    // Confirm we exercised the interesting code paths against real data.
    expect(filesParsed).toBeGreaterThan(50);
    expect(tilesParsed).toBeGreaterThan(50);
    expect(filesWithMultipleTiles).toBeGreaterThan(0);
    expect(tilesWithExtra).toBeGreaterThan(0);
    expect(tilesWithZ).toBeGreaterThan(0);
  });
});
