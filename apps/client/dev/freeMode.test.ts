// PORTABLE free-mode asset-server tests (NO RA2_DIR required).
//
// Drives the real /assets request pipeline in-process via createAssetHandler(undefined)
// — the exact dispatcher the Vite plugin mounts — with a mock req/res, and asserts every
// FATAL boot route responds 200 with a well-formed payload from committed/procedural art
// alone. Also pins the tolerant-404 behaviour for retail-only sub-routes, and that the
// `?assets=free` override serves free content WITHOUT ever opening an AssetSource (so it
// works even when a bogus RA2_DIR is configured).
//
// These run in CI with no game install, guaranteeing the ZERO-EA-files boot path stays green.

import { describe, expect, it } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AiDb, parseIni } from '@vanguard/formats';
import { createAssetHandler } from './assetPlugin.js';

/** A captured HTTP response: status, lowercased headers, and the raw body bytes. */
interface CapturedResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/** Invoke a handler with a URL and resolve when it writes its response. */
function invoke(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  url: string,
  reqHeaders: Record<string, string> = {},
): Promise<CapturedResponse> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = {};
    const state = { statusCode: 200 };
    const res = {
      get statusCode() {
        return state.statusCode;
      },
      set statusCode(v: number) {
        state.statusCode = v;
      },
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      end(body?: Buffer | string) {
        const buf = body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body);
        resolve({ status: state.statusCode, headers, body: buf });
      },
    } as unknown as ServerResponse;
    // The Vite middleware mounts at '/assets', so req.url is RELATIVE to that mount
    // (e.g. '/rules'). Strip the prefix here so tests can use the full path.
    const rel = url.replace(/^\/assets/, '') || '/';
    handler({ url: rel, headers: reqHeaders } as unknown as IncomingMessage, res);
  });
}

/** Split the binary sprite/terrain transport into its JSON header + trailing bytes. */
function splitBinary(buf: Buffer): { header: Record<string, unknown>; body: Buffer } {
  const nl = buf.indexOf(0x0a);
  expect(nl).toBeGreaterThan(0);
  const header = JSON.parse(buf.subarray(0, nl).toString('utf8')) as Record<string, unknown>;
  return { header, body: buf.subarray(nl + 1) };
}

/** The free-mode handler (no install mounted). */
const free = createAssetHandler(undefined);

describe('free mode: fatal boot routes respond 200 with well-formed payloads', () => {
  it('/assets/rules serves the committed original rules with the slice technos', async () => {
    const r = await invoke(free, '/assets/rules');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/json');
    const rules = JSON.parse(r.body.toString('utf8')) as {
      general: Record<string, number>;
      buildings: Record<string, unknown>;
      units: Record<string, unknown>;
      weapons: Record<string, unknown>;
      warheads: Record<string, unknown>;
      projectiles: Record<string, unknown>;
    };
    expect(rules.buildings['NAPOWR']).toBeDefined();
    expect(rules.buildings['NACNST']).toBeDefined();
    expect(rules.units['HTNK']).toBeDefined();
    expect(rules.units['E2']).toBeDefined();
    // General economy fields are present + Q16.16-shaped (integers).
    expect(Number.isInteger(rules.general['buildSpeedFx'])).toBe(true);
    expect(rules.general['baseUnit']).toBe('SMCV');
    // Weapons/warheads/projectiles the sim's combat needs — keyed CANONICAL UPPERCASE so the
    // sim's canonType() lookups resolve them (a mixed-case key reads back as "unarmed").
    expect(rules.weapons['TANKCANNON']).toBeDefined();
    expect(rules.warheads['ARMORPIERCING']).toBeDefined();
    expect(rules.projectiles['SHELL']).toBeDefined();
    // The HTNK's weapon ref is canonical too, so primaryWeaponOfDef resolves it.
    expect((rules.units['HTNK'] as { primaryWeapon: string }).primaryWeapon).toBe('TANKCANNON');
  });

  it('/assets/rules has no zero-damage shooter-vs-target pair (combat floors damage, no min-1 clamp)', async () => {
    // r5 cycle-2 P1: SMALLARMS vs armor 8 was 5%, so Rifle(18) dealt floor(0.9)=0 to EVERY
    // building — structures were literally immune to the slice's only infantry. The sim's
    // combat model floors dealt damage with no minimum clamp, so any weapon x armor cell whose
    // percentage rounds to zero is a permanent dead-end matchup. Census the whole matrix:
    // every armed techno must deal >= 1 damage to every techno in the slice.
    const r = await invoke(free, '/assets/rules');
    const rules = JSON.parse(r.body.toString('utf8')) as {
      buildings: Record<string, { armor: number; primaryWeapon?: string }>;
      units: Record<string, { armor: number; primaryWeapon?: string }>;
      weapons: Record<string, { damage: number; warhead: string }>;
      warheads: Record<string, { versesByArmor: number[] }>;
    };
    const technos = { ...rules.buildings, ...rules.units };
    for (const [shooter, def] of Object.entries(technos)) {
      if (!def.primaryWeapon) continue;
      const weapon = rules.weapons[def.primaryWeapon];
      if (!weapon) throw new Error(`${shooter}: weapon ${def.primaryWeapon} missing from rules`);
      const warhead = rules.warheads[weapon.warhead];
      if (!warhead) throw new Error(`${shooter}: warhead ${weapon.warhead} missing from rules`);
      for (const [target, tdef] of Object.entries(technos)) {
        const dealt = Math.floor((weapon.damage * (warhead.versesByArmor[tdef.armor] ?? 0)) / 100);
        expect(dealt, `${shooter} vs ${target} (armor ${tdef.armor})`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('/assets/ai serves an ai.ini the client rebuilds into a non-empty AiDb', async () => {
    const r = await invoke(free, '/assets/ai');
    expect(r.status).toBe(200);
    const { aimd } = JSON.parse(r.body.toString('utf8')) as { aimd: string };
    expect(typeof aimd).toBe('string');
    const db = AiDb.build(parseIni(aimd));
    expect(db.taskForceCount).toBeGreaterThan(0);
    expect(db.teamTypeCount).toBeGreaterThan(0);
    // Every registered TeamType resolves a defined TaskForce (no dangling refs authored).
    for (const team of db.allTeamTypes()) {
      const resolved = db.resolveTeam(team.id);
      expect(resolved?.taskForce, `${team.id} taskforce`).toBeDefined();
    }
  });

  it('/assets/map/<name> serves the committed original map (menu stem falls back to default)', async () => {
    // 'Dustbowl' has no free file -> the manifest default ('provinggrounds') is served, so the
    // menu's default map still boots in free mode.
    const r = await invoke(free, '/assets/map/Dustbowl');
    expect(r.status).toBe(200);
    const map = JSON.parse(r.body.toString('utf8')) as {
      width: number;
      height: number;
      cells: number[];
      tileNum: number[];
      subTile: number[];
      heightLevel: number[];
      oreByCell: number[];
      startWaypoints: { number: number; x: number; y: number }[];
      terrain: { type: string; x: number; y: number }[];
      theater: string;
    };
    const n = map.width * map.height;
    expect(n).toBeGreaterThan(0);
    for (const key of ['cells', 'tileNum', 'subTile', 'heightLevel', 'oreByCell'] as const) {
      expect(map[key].length, key).toBe(n);
    }
    expect(map.startWaypoints.length).toBeGreaterThanOrEqual(2);
    expect(map.theater).toBe('temperate');
    // Ground exists (some cell references the free clear tile 0).
    expect(map.tileNum.some((t) => t === 0)).toBe(true);
    // Some ore is present so both economies can run.
    expect(map.oreByCell.some((v) => v > 0)).toBe(true);
  });

  it('/assets/map/plains serves the exact committed stem', async () => {
    const r = await invoke(free, '/assets/map/plains');
    expect(r.status).toBe(200);
  });

  it('/assets/maps reports free mode + the committed original stems for the menu', async () => {
    const r = await invoke(free, '/assets/maps');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/json');
    const m = JSON.parse(r.body.toString('utf8')) as { free: boolean; maps: string[]; default: string };
    expect(m.free).toBe(true);
    // The flagship + plains are offered, and the default is a real committed stem.
    expect(m.maps).toContain('provinggrounds');
    expect(m.maps).toContain('plains');
    expect(m.maps).toContain('straits'); // the Phase-4 B2 water map
    expect(m.maps).toContain(m.default);
  });

  it('/assets/map/straits serves the water-channel map (Terrain.Water cells + shore tileNums)', async () => {
    const r = await invoke(free, '/assets/map/straits');
    expect(r.status).toBe(200);
    const map = JSON.parse(r.body.toString('utf8')) as {
      width: number;
      cells: number[];
      tileNum: number[];
      startWaypoints: { number: number; x: number; y: number }[];
    };
    // A real water channel: many Terrain.Water (code 2) cells keyed to the deep-water tileNum 10.
    let water = 0;
    let shore = 0;
    for (let i = 0; i < map.cells.length; i++) {
      if (map.cells[i] === 2) {
        water++;
        expect(map.tileNum[i], 'water cell -> deep-water tileNum').toBe(10);
      }
      if (map.tileNum[i]! >= 20) shore++; // FREE_SHORE_TILE_BASE
    }
    expect(water).toBeGreaterThan(150);
    expect(shore).toBeGreaterThan(0); // a sand-beach shore ring frames the water
    expect(map.startWaypoints.length).toBe(2);
  });

  it('/assets/map/provinggrounds serves the flagship symmetric arena', async () => {
    const r = await invoke(free, '/assets/map/provinggrounds');
    expect(r.status).toBe(200);
    const map = JSON.parse(r.body.toString('utf8')) as {
      width: number;
      height: number;
      oreByCell: number[];
      startWaypoints: { number: number; x: number; y: number }[];
    };
    // Point-symmetric ore (fair 2-player): every ore cell mirrors under 180deg rotation.
    const { width: w, height: h, oreByCell } = map;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        expect(oreByCell[y * w + x]).toBe(oreByCell[(h - 1 - y) * w + (w - 1 - x)]);
      }
    }
    expect(map.startWaypoints.length).toBe(2);
  });

  it('no free map authors ore under a terrain object (blocked cells are unharvestable)', async () => {
    // r5 cycle-3 P3: provinggrounds' contested ore patch overlapped its centre tree pair.
    // Terrain objects block their cell, so such ore is permanently dead: the sim keeps
    // nominating the cell, harvesters blacklist it and idle, and the minimap tints it gold
    // forever. Census every committed map: a cell may carry ore or an object, never both.
    for (const name of ['plains', 'provinggrounds', 'straits']) {
      const r = await invoke(free, `/assets/map/${name}`);
      expect(r.status).toBe(200);
      const map = JSON.parse(r.body.toString('utf8')) as {
        width: number;
        oreByCell: number[];
        terrain: { type: string; x: number; y: number }[];
      };
      for (const t of map.terrain) {
        expect(
          map.oreByCell[t.y * map.width + t.x],
          `${name}: ore under ${t.type} at (${t.x},${t.y})`,
        ).toBe(0);
      }
    }
  });

  it('/assets/terrain/<theater> packs an atlas from the committed HD ground alone', async () => {
    const r = await invoke(free, '/assets/terrain/temperate?map=Dustbowl');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/octet-stream');
    const { header, body } = splitBinary(r.body);
    expect(header['kind']).toBe('terrain');
    expect(header['theater']).toBe('temperate');
    const tiles = header['tiles'] as { tileIndex: number }[];
    // The 16 clear variants (tileIndex 0) at minimum.
    expect(tiles.length).toBeGreaterThanOrEqual(16);
    // The Phase-4 B2 water family is packed too: the deep-water diamond (tileNum 10) + at least
    // one shore transition diamond (tileNum >= 20) so free water maps have real terrain art.
    const idxs = new Set(tiles.map((t) => t.tileIndex));
    expect(idxs.has(10), 'deep-water tile packed').toBe(true);
    expect([...idxs].some((i) => i >= 20 && i < 30), 'a shore tile packed').toBe(true);
    expect(body.length).toBe(header['atlasBytes'] as number);
    expect(body.length).toBe((header['atlasWidth'] as number) * (header['atlasHeight'] as number) * 4);
  });

  it('/assets/sprite/techno/HTNK serves a 32-facing procedural body + turret', async () => {
    const r = await invoke(free, '/assets/sprite/techno/HTNK');
    expect(r.status).toBe(200);
    const { header, body } = splitBinary(r.body);
    expect(header['kind']).toBe('sprite');
    expect(header['frameCount']).toBe(32);
    expect(header['placeholder']).toBe(true);
    const turret = header['turret'] as { frameCount: number } | undefined;
    expect(turret?.frameCount).toBe(32);
    // Body has a remap mask (whole hull tints to the house color).
    const colorBytes = header['colorBytes'] as number;
    const maskBytes = header['maskBytes'] as number;
    expect(maskBytes).toBeGreaterThan(0);
    // The trailing buffer holds body color + body mask + turret color (+ turret mask).
    expect(body.length).toBeGreaterThanOrEqual(colorBytes + maskBytes);
  });

  it('/assets/sprite/techno/SMCV serves a 32-facing body with NO turret', async () => {
    const r = await invoke(free, '/assets/sprite/techno/SMCV');
    expect(r.status).toBe(200);
    const { header } = splitBinary(r.body);
    expect(header['frameCount']).toBe(32);
    expect(header['turret']).toBeUndefined();
  });

  it('/assets/sprite/techno/E2 serves an 8-facing walk atlas carrying a sequence', async () => {
    const r = await invoke(free, '/assets/sprite/techno/E2');
    expect(r.status).toBe(200);
    const { header } = splitBinary(r.body);
    const seq = header['sequence'] as { facings: number; states: Record<string, unknown> } | undefined;
    expect(seq?.facings).toBe(8);
    expect(seq?.states['ready']).toBeDefined();
    expect(seq?.states['walk']).toBeDefined();
    // 8 ready + 8*6 walk = 56 frames.
    expect(header['frameCount']).toBe(56);
  });

  it('/assets/sprite/hd/NAPOWR serves the committed HD building (portable)', async () => {
    const r = await invoke(free, '/assets/sprite/hd/NAPOWR');
    expect(r.status).toBe(200);
    const { header } = splitBinary(r.body);
    expect(header['kind']).toBe('sprite');
    expect(header['frameCount']).toBeGreaterThanOrEqual(1);
  });

  it('/assets/cameo serves committed unit + building cameos', async () => {
    const unit = await invoke(free, '/assets/cameo/HTNK');
    expect(unit.status).toBe(200);
    const building = await invoke(free, '/assets/cameo/NAPOWR');
    expect(building.status).toBe(200);
  });

  it('phantom RA2_DIR values ("undefined", "") behave exactly like no install', async () => {
    // OSS-audit F2: a launcher assigned `process.env.RA2_DIR = undefined`, which
    // stringifies to "undefined" — truthy — so a fresh clone advertised
    // installAvailable:true and 500'd every asset route instead of engaging free
    // mode. The handler must treat phantom values as unset: maps advertises free
    // with no install, and the fatal boot route serves the committed free rules.
    for (const phantom of ['undefined', '']) {
      const h = createAssetHandler(phantom);
      const maps = await invoke(h, '/assets/maps');
      expect(maps.status, `maps with RA2_DIR=${JSON.stringify(phantom)}`).toBe(200);
      const info = JSON.parse(maps.body.toString('utf8')) as {
        free: boolean;
        installAvailable: boolean;
      };
      expect(info.free, `free flag for ${JSON.stringify(phantom)}`).toBe(true);
      expect(info.installAvailable, `install flag for ${JSON.stringify(phantom)}`).toBe(false);
      const rules = await invoke(h, '/assets/rules');
      expect(rules.status, `rules with RA2_DIR=${JSON.stringify(phantom)}`).toBe(200);
    }
  });

  it('free cameos ignore stale ?hd params (every slice techno, hd=0 and hd=1)', async () => {
    // r5 cycle-5 P3: the free cameo path once keyed on ?hd, so a stale hd=0 deep link
    // (from the era when the toggle existed) 404'd EVERY sidebar cameo — all build icons
    // rendered as broken images. Mode alone decides the art source now; the hd param is
    // dead and must stay dead. Census all 9 slice technos under both stale values.
    for (const t of ['NAPOWR', 'NAREFN', 'NAHAND', 'NAWEAP', 'NARADR', 'NALASR', 'E2', 'HTNK', 'HARV']) {
      for (const stale of ['?hd=0', '?hd=1']) {
        const r = await invoke(free, `/assets/cameo/${t}${stale}`);
        expect(r.status, `${t}${stale}`).toBe(200);
      }
    }
  });

  it('/assets/sprite/effect/flash serves the committed HD effect sheet', async () => {
    const r = await invoke(free, '/assets/sprite/effect/flash');
    expect(r.status).toBe(200);
    const { header } = splitBinary(r.body);
    expect(header['kind']).toBe('sprite');
    expect(header['frameCount']).toBeGreaterThanOrEqual(1);
  });

  it('/assets/audio/manifest serves the committed voice-pack overlay (JSON)', async () => {
    const r = await invoke(free, '/assets/audio/manifest');
    expect(r.status).toBe(200);
    const m = JSON.parse(r.body.toString('utf8')) as {
      eva: Record<string, string>;
      units: Record<string, unknown>;
      music: string;
    };
    expect(m.eva).toBeDefined();
    expect(m.units).toBeDefined();
  });

  it('/assets/audio/manifest overlays the synth combat SFX (weapons + effects)', async () => {
    const r = await invoke(free, '/assets/audio/manifest');
    expect(r.status).toBe(200);
    const m = JSON.parse(r.body.toString('utf8')) as {
      weapons: Record<string, string>;
      effects: Record<string, string>;
    };
    // Every free-rules weapon id resolves a report the client can play (soundBridge keys
    // manifest.weapons by canonical UPPER weapon id).
    for (const w of ['RIFLE', 'SENTRYGUN', 'TANKCANNON']) {
      expect(m.weapons[w], `report for ${w}`).toBeTruthy();
    }
    // Every impact/explosion effect key soundBridge reads resolves a boom.
    for (const e of ['impactSmall', 'impactLarge', 'explosionBig']) {
      expect(m.effects[e], `boom for ${e}`).toBeTruthy();
    }
  });

  it('/assets/audio/<report> serves a synth combat WAV (RIFF/WAVE PCM16)', async () => {
    // Resolve a report name from the manifest, then fetch it back through the audio route.
    const man = JSON.parse(
      (await invoke(free, '/assets/audio/manifest')).body.toString('utf8'),
    ) as { weapons: Record<string, string>; effects: Record<string, string> };
    const names = [man.weapons['TANKCANNON']!, man.effects['explosionBig']!];
    for (const name of names) {
      const r = await invoke(free, `/assets/audio/${name}`);
      expect(r.status, name).toBe(200);
      expect(r.headers['content-type']).toContain('audio/wav');
      // Canonical RIFF/WAVE header + PCM16 body.
      expect(r.body.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(r.body.subarray(8, 12).toString('ascii')).toBe('WAVE');
      expect(r.body.length).toBeGreaterThan(44);
    }
  });
});

describe('free mode: retail-only sub-routes 404 tolerantly (never 500)', () => {
  const cases: readonly [string, string][] = [
    ['buildup', '/assets/sprite/buildup/NAPOWR'],
    ['anim', '/assets/sprite/anim/NAPOWR?which=a'],
    ['raw shp', '/assets/sprite/napowr.shp'],
    ['terrainobj without HD art', '/assets/terrainobj/ZZZNONE'],
    ['palette', '/assets/palette/unittem.pal'],
    ['audio clip miss', '/assets/audio/zzz_no_such_clip'],
    ['non-slice techno', '/assets/sprite/techno/GACNST'],
  ];
  for (const [label, url] of cases) {
    it(`${label} -> 404 (not 500)`, async () => {
      const r = await invoke(free, url);
      expect(r.status).toBe(404);
    });
  }
});

describe('free mode: ?assets=free overrides a configured install without opening it', () => {
  // A handler with a BOGUS RA2_DIR must still serve free content for ?assets=free — proving
  // the free path never calls AssetSource.open (which would throw 500 on this bad dir).
  const overridden = createAssetHandler('/definitely/not/an/ra2/install');

  it('serves free rules for ?assets=free (no 500 from the bad install dir)', async () => {
    const r = await invoke(overridden, '/assets/rules?assets=free');
    expect(r.status).toBe(200);
    const rules = JSON.parse(r.body.toString('utf8')) as { units: Record<string, unknown> };
    expect(rules.units['HTNK']).toBeDefined();
  });

  it('serves the free terrain atlas for ?assets=free', async () => {
    const r = await invoke(overridden, '/assets/terrain/temperate?assets=free');
    expect(r.status).toBe(200);
    const { header } = splitBinary(r.body);
    expect(header['kind']).toBe('terrain');
  });

  it('serves a procedural unit for ?assets=free', async () => {
    const r = await invoke(overridden, '/assets/sprite/techno/HTNK?assets=free');
    expect(r.status).toBe(200);
  });

  it('/assets/maps reports free:false in retail mode (no install opened, menu keeps MENU_MAPS)', async () => {
    // No ?assets=free + a configured (bogus) RA2_DIR -> retail branch. sendMapsList must NOT open
    // the install (that bad dir would 500), it just signals free:false so the client keeps MENU_MAPS.
    const r = await invoke(overridden, '/assets/maps');
    expect(r.status).toBe(200);
    const m = JSON.parse(r.body.toString('utf8')) as { free: boolean; maps: string[] };
    expect(m.free).toBe(false);
    expect(m.maps).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Phase-3 live-found fix: a page loaded as `/?assets=free` issues asset fetches that do
// NOT carry the page query, so the handler must also honor the flag from the REFERER
// query — otherwise free mode silently no-ops whenever an install is mounted.
// ---------------------------------------------------------------------------
describe('free opt-in via Referer query (install mounted)', () => {
  // A retail-mounted handler pointed at a directory that is NOT a real install: any retail
  // path that actually opens the source would throw/500, so a 200 from /maps proves the
  // request took the FREE branch without touching the install.
  const retailMounted = createAssetHandler('/nonexistent-install-dir');

  it('referer ?assets=free flips the request to free mode', async () => {
    const r = await invoke(retailMounted, '/assets/maps', {
      referer: 'http://localhost:5199/?assets=free',
    });
    expect(r.status).toBe(200);
    const m = JSON.parse(r.body.toString('utf8')) as { free: boolean };
    expect(m.free, 'referer flag must select the free branch').toBe(true);
  });

  it('no flag anywhere stays retail (free:false) — byte-identical default', async () => {
    const r = await invoke(retailMounted, '/assets/maps', {
      referer: 'http://localhost:5199/',
    });
    const m = JSON.parse(r.body.toString('utf8')) as { free: boolean };
    expect(m.free).toBe(false);
  });

  it('a malformed referer never crashes the handler', async () => {
    const r = await invoke(retailMounted, '/assets/maps', { referer: '::not a url::' });
    expect(r.status).toBe(200);
    const m = JSON.parse(r.body.toString('utf8')) as { free: boolean };
    expect(m.free).toBe(false);
  });
});

describe('/assets/maps advertises BOTH modes (menu selector contract)', () => {
  it('free handler (no install): installAvailable=false, free stems listed', async () => {
    const r = await invoke(free, '/assets/maps');
    const m = JSON.parse(r.body.toString('utf8')) as {
      free: boolean; installAvailable: boolean; freeMaps: string[]; freeDefault: string | null;
    };
    expect(m.free).toBe(true);
    expect(m.installAvailable, 'no RA2_DIR -> Classic impossible').toBe(false);
    expect(m.freeMaps.length).toBeGreaterThan(0);
    expect(m.freeDefault).toBeTruthy();
  });

  it('retail-mounted handler: free:false BUT freeMaps still advertised (selector needs them)', async () => {
    const retailMounted = createAssetHandler('/nonexistent-install-dir');
    const r = await invoke(retailMounted, '/assets/maps');
    const m = JSON.parse(r.body.toString('utf8')) as {
      free: boolean; installAvailable: boolean; freeMaps: string[]; freeDefault: string | null;
    };
    expect(m.free).toBe(false);
    expect(m.installAvailable).toBe(true);
    // The menu's Classic/Original selector swaps lists WITHOUT a second request: the free
    // stems must ride along even in a retail-scoped response.
    expect(m.freeMaps.length).toBeGreaterThan(0);
    expect(m.freeDefault).toBeTruthy();
  });
});
