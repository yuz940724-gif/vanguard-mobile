import { describe, expect, it } from 'vitest';
import { parseIni } from '@vanguard/formats';
import { buildTileSlots, theaterIniName, CLEAR_TILE_NUM } from './theater.js';

const THEATER_INI = `
[TileSet0000]
FileName=clear
TilesInSet=2

[TileSet0001]
FileName=water
TilesInSet=3
`;

describe('buildTileSlots', () => {
  it('assigns global sequential tileNums across tile-sets in order', () => {
    const ini = parseIni(THEATER_INI);
    const slots = buildTileSlots(ini, 'temperate');
    expect(slots.length).toBe(5);
    expect(slots[0]).toEqual({ tileNum: 0, file: 'clear01.tem' });
    expect(slots[1]).toEqual({ tileNum: 1, file: 'clear02.tem' });
    expect(slots[2]).toEqual({ tileNum: 2, file: 'water01.tem' });
    expect(slots[4]).toEqual({ tileNum: 4, file: 'water03.tem' });
  });

  it('uses the theater-specific tile extension', () => {
    const ini = parseIni(THEATER_INI);
    expect(buildTileSlots(ini, 'snow')[0]!.file).toBe('clear01.sno');
    expect(buildTileSlots(ini, 'urban')[0]!.file).toBe('clear01.urb');
  });

  it('skips sets with no filename or zero tiles', () => {
    const ini = parseIni(`
[TileSet0000]
FileName=a
TilesInSet=1
[TileSet0001]
TilesInSet=5
[TileSet0002]
FileName=b
TilesInSet=0
`);
    const slots = buildTileSlots(ini, 'temperate');
    expect(slots.map((s) => s.file)).toEqual(['a01.tem']);
  });
});

describe('theaterIniName', () => {
  it('maps theater names to their INI file, defaulting to temperate', () => {
    expect(theaterIniName('temperate')).toBe('temperatmd.ini');
    expect(theaterIniName('SNOW')).toBe('snowmd.ini');
    expect(theaterIniName('unknown')).toBe('temperatmd.ini');
  });
});

describe('CLEAR_TILE_NUM', () => {
  it('is the 0xFFFF sentinel', () => {
    expect(CLEAR_TILE_NUM).toBe(0xffff);
  });
});
