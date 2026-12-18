import { describe, it, expect, vi, afterEach } from 'vitest';
import { currentMapName, freeAssetsEnabled, buildClientAssets } from './assets.js';

// Mock the render-side asset fetchers so buildClientAssets can run headless and we can
// observe EXACTLY which asset URLs the client requests per asset mode (the classic-pure
// lock below). Only the values assets.ts touches are provided.
vi.mock('@vanguard/render', () => ({
  fetchSpriteAtlas: vi.fn(),
  fetchTerrainTileSet: vi.fn(),
  VEHICLE_32_FACING_LAYOUT: { facings: 32 },
}));
import { fetchSpriteAtlas, fetchTerrainTileSet } from '@vanguard/render';

// currentMapName() is the deep-link map resolver. It must CLAMP an unknown ?map= to a
// known stem (Dustbowl) so a bad link (`?map=BadMap`, a would-be 404) boots the fallback
// map with a console.warn instead of a fatal "Failed to load assets" — matching the menu.

function withMap(search: string): void {
  vi.stubGlobal('location', { search } as Location);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('currentMapName', () => {
  it('returns a known map verbatim', () => {
    withMap('?map=Dustbowl');
    expect(currentMapName()).toBe('Dustbowl');
    withMap('?map=Arena');
    expect(currentMapName()).toBe('Arena');
  });

  it('falls back to Dustbowl (with a warn) for an unknown map', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withMap('?map=BadMap');
    expect(currentMapName()).toBe('Dustbowl');
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]![0]).toContain('BadMap');
  });

  it('defaults to Dustbowl with NO warn when ?map= is absent', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withMap('');
    expect(currentMapName()).toBe('Dustbowl');
    expect(warn).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// CLASSIC-PURE asset selection: which art family the client fetches is decided
// by the ASSETS mode selector ALONE (?assets=free), never a separate art flag.
// ---------------------------------------------------------------------------

describe('freeAssetsEnabled', () => {
  it('is true ONLY for ?assets=free (no legacy ?hd flag has any effect)', () => {
    withMap('');
    expect(freeAssetsEnabled()).toBe(false);
    withMap('?map=Dustbowl&hd=1'); // stale pre-classic-pure deep link
    expect(freeAssetsEnabled()).toBe(false);
    withMap('?assets=free');
    expect(freeAssetsEnabled()).toBe(true);
    withMap('?map=provinggrounds&assets=free');
    expect(freeAssetsEnabled()).toBe(true);
  });
});

/** Minimal rules/map stubs: one building type, no units, no terrain objects. */
function stubRulesAndMap(): { rules: never; map: never } {
  const rules = {
    buildings: new Map([['NAPOWR', { foundation: { w: 3, h: 2 }, strength: 500 }]]),
    units: new Map(),
  };
  const map = {
    theater: 'temperate',
    width: 2,
    height: 2,
    sim: { cells: new Uint8Array(4) },
    tileNum: new Uint16Array(4),
    subTile: new Uint8Array(4),
    heightLevel: new Uint8Array(4),
    oreByCell: new Uint16Array(4),
    terrainObjects: [],
  };
  return { rules: rules as never, map: map as never };
}

describe('buildClientAssets asset-URL selection (classic-pure LOCK)', () => {
  const terrainStub = { theater: 'temperate', stats: undefined };
  const atlasStub = {
    name: 'x', frameCount: 1, spriteWidth: 1, spriteHeight: 1,
    color: { format: 'rgba', width: 1, height: 1, bytes: new Uint8Array(4) },
    frames: [{ x: 0, y: 0, w: 1, h: 1, offsetX: 0, offsetY: 0 }],
  };

  async function requestedUrls(search: string): Promise<string[]> {
    withMap(search);
    vi.mocked(fetchTerrainTileSet).mockResolvedValue(terrainStub as never);
    vi.mocked(fetchSpriteAtlas).mockReset();
    vi.mocked(fetchSpriteAtlas).mockResolvedValue(atlasStub as never);
    const { rules, map } = stubRulesAndMap();
    await buildClientAssets(rules, map);
    return vi.mocked(fetchSpriteAtlas).mock.calls.map((c) => String(c[0]));
  }

  it('CLASSIC (install, no ?assets=free): NEVER requests /assets/sprite/hd/* — pure retail art', async () => {
    const urls = await requestedUrls('?map=Dustbowl');
    // The load-bearing purity lock: zero committed-art sprite requests in classic.
    expect(urls.filter((u) => u.startsWith('/assets/sprite/hd/'))).toEqual([]);
    // And the building still fetches its RETAIL techno atlas.
    expect(urls.some((u) => u.startsWith('/assets/sprite/techno/NAPOWR'))).toBe(true);
  });

  it('CLASSIC: a stale ?hd=1 deep link does NOT re-enable committed art', async () => {
    const urls = await requestedUrls('?map=Dustbowl&hd=1');
    expect(urls.filter((u) => u.startsWith('/assets/sprite/hd/'))).toEqual([]);
  });

  it('FREE (?assets=free): requests the committed building art FIRST', async () => {
    const urls = await requestedUrls('?map=provinggrounds&assets=free');
    expect(urls.some((u) => u === '/assets/sprite/hd/NAPOWR')).toBe(true);
  });

  it('CLASSIC terrain fetch carries NO committed-ground override param', async () => {
    withMap('?map=Dustbowl&freeground=1'); // stale pre-classic-pure opt-in link
    vi.mocked(fetchTerrainTileSet).mockClear();
    vi.mocked(fetchTerrainTileSet).mockResolvedValue(terrainStub as never);
    vi.mocked(fetchSpriteAtlas).mockResolvedValue(atlasStub as never);
    const { rules, map } = stubRulesAndMap();
    await buildClientAssets(rules, map);
    const url = String(vi.mocked(fetchTerrainTileSet).mock.calls[0]![0]);
    expect(url).not.toContain('freeground');
  });
});
