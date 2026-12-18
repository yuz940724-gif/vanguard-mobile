// Vite dev-server plugin: serves the user's real RA2/YR assets, converted on the
// fly, to the browser. DEV ONLY — this plugin is never part of a production
// build, and no game data is ever written into the repo or bundled.
//
// Endpoints (all under /assets):
//   GET /assets/rules
//       -> JSON: SimGameRules (via toSimRules over the real rulesmd/artmd),
//          Maps serialized to plain objects (see serialize.ts).
//   GET /assets/ai
//       -> JSON: { aimd: <raw aimd.ini text> }. The client rebuilds the skirmish
//          bot's AiDb (task forces / team types) with AiDb.build(parseIni(aimd)).
//   GET /assets/map/<name>
//       -> JSON: SimMapData passability + ore grid + theater (via toSimMap over
//          a real .mmx package from RA2_DIR). `<name>` is the map stem; the
//          plugin looks for `<Name>.mmx` in RA2_DIR (case-insensitive stem).
//   GET /assets/sprite/<shpName>?pal=<palName>&format=<rgba|png>
//       -> the decoded SHP packed into a color atlas + optional remap-mask atlas.
//          Default transport is BINARY: a small JSON header line, a NUL byte,
//          then the color RGBA bytes, then (if present) the mask RGBA bytes. Pass
//          `format=png` to receive the atlas as a PNG data URL inside JSON.
//          Requesting a slice VXL vehicle (smcv/harv/htnk) yields the procedural
//          placeholder sprite (fully remap) — FIDELITY: VXL rendering is M7+.
//   GET /assets/sprite/techno/<typeName>
//       -> resolves a slice techno id (e.g. NAPOWR, E2, HTNK) to the right SHP
//          (theater-substituted) or a placeholder, then serves as above.
//   GET /assets/sprite/hd/<typeName>   (FREE MODE ONLY)
//       -> a building's committed (AI-generated) sprite from
//          apps/client/public/hd/buildings/<TYPE>.png, as a single-frame atlas with
//          a `renderScale` so it draws at the SHP's iso footprint. 404 when no
//          committed art exists — and ALWAYS 404 for a classic (retail) request:
//          the asset mode selector alone decides which art family is served.
//   GET /assets/terrain/<theater>?map=<name>
//       -> the theater tile atlas (RGBA) for the tiles the named map uses, plus
//          per-tile rects + slope metadata. Binary framed like sprites.
//   GET /assets/palette/<palName>
//       -> JSON: { name, rgb: number[768] }.
//
// On any error the plugin responds with a clear text message and an HTTP status:
// 500 when RA2_DIR is unset or the install is unreadable, 404 for a missing
// asset name, 400 for a malformed request.
//
// Transport format (BINARY sprite/terrain route), documented so the client and
// tests agree:
//   line 1: a single-line JSON header (no embedded newline), then '\n'
//   then:   raw little-endian RGBA bytes: color plane, then mask plane (sprites
//           only, when the header says maskBytes>0).
// The JSON header carries all geometry (atlas dims, frame rects, offsets, byte
// lengths) so the client can slice the trailing buffer without guessing.

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer } from 'vite';
import { MapFile } from '@vanguard/formats';
import type { IniFile, TmpFile } from '@vanguard/formats';
import { toSimRules, toSimMap } from '@vanguard/game';
import { AssetError, AssetSource } from './assetSource.js';
import { convertShpToAtlas, makeVehiclePlaceholder, type ConvertedSprite } from './sprite.js';
import { composeCameo, cameoFrameIndex, type RgbaImage } from './cameo.js';
import { getVoxelSprite, type TurretSource } from './voxelCache.js';
import { convertTilesToAtlas, tileInputFromTmp, type TerrainTileInput } from './terrain.js';
import { serializeRules, serializeMap } from './serialize.js';
import { AudioSource } from './audioSource.js';
import { buildAudioManifest } from './audioManifest.js';
import { resolveShpNameWithFallback, sliceArtFor } from './spriteCatalog.js';
import { buildTileSlots, theaterIniName, theaterArtExt, clearTileGlobalNum, CLEAR_TILE_NUM } from './theater.js';
import { encodePng, encodePngDataUrl } from './png.js';
import { loadHdBuilding } from './hdBuildings.js';
import { loadHdProp } from './hdProps.js';
import { loadHdEffect } from './hdEffects.js';
import { loadHdUnitCameo } from './hdCameos.js';
import { loadHdAudioWav, mergeHdAudioManifest, mergeHdCombatAudio, mergeHdMusic } from './hdAudio.js';
import { makeProceduralUnit } from './proceduralUnits.js';
import { loadHdUnit } from './hdUnits.js';
import {
  loadFreeRules,
  loadFreeAiIni,
  loadFreeMap,
  loadFreeMapsList,
  buildFreeTerrainAtlas,
} from './freeContent.js';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The client app root (apps/client), used to locate public/hd building art. */
const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Palette used for units/infantry/buildings in the temperate theater. */
const UNIT_PALETTE_TEMPERATE = 'unittem.pal';
/** Palette used for terrain tiles in the temperate theater. */
const ISO_PALETTE_TEMPERATE = 'isotem.pal';

/** ISO (theater) palette per theater — used for terrain tiles AND terrain objects. */
const ISO_PALETTE: Readonly<Record<string, string>> = {
  temperate: 'isotem.pal',
  snow: 'isosno.pal',
  urban: 'isourb.pal',
  newurban: 'isoubn.pal',
  lunar: 'isolun.pal',
  desert: 'isodes.pal',
};

/** The iso palette name for a theater (defaults to temperate). */
function isoPaletteFor(theater: string): string {
  return ISO_PALETTE[theater.toLowerCase()] ?? ISO_PALETTE_TEMPERATE;
}

/**
 * Build the /assets request handler for a given install directory. Exposed (separately
 * from {@link assetPlugin}) so the free-mode test suite can drive the exact same request
 * pipeline in-process with a mock req/res and no live Vite server.
 *
 * FREE MODE: when `ra2Dir` is unset (or a request passes `?assets=free`) the handler
 * serves ONLY committed/procedural art — it never opens an {@link AssetSource}. With
 * `ra2Dir` set and no `?assets=free`, behaviour is BYTE-IDENTICAL to the retail path.
 */
export function createAssetHandler(
  ra2Dir: string | undefined,
): (req: IncomingMessage, res: ServerResponse) => void {
  // Phantom env values mean NO install. `process.env.X = undefined` stringifies to
  // "undefined" (a launcher wrote exactly that on fresh clones, OSS-audit F2), and an
  // empty string is equally meaningless as a path — both must engage free mode, not
  // 500 every route pretending an install is mounted.
  if (ra2Dir === 'undefined' || ra2Dir === '') ra2Dir = undefined;
  let source: AssetSource | undefined;
  let audio: AudioSource | undefined;

  /** Get (or lazily open) the mounted source; throws AssetError(500) if unset. */
  const getSource = (): AssetSource => {
    if (!source) source = AssetSource.open(ra2Dir);
    return source;
  };

  /** Get (or lazily open) the mounted audio source (needs the rules for voices). */
  const getAudio = (): AudioSource => {
    if (!audio) {
      const src = getSource();
      audio = AudioSource.open(ra2Dir, src.rulesIni(), src.rulesDb());
    }
    return audio;
  };

  return (req, res) => {
    void handle(req, res, ra2Dir, getSource, getAudio);
  };
}

/**
 * The Vite plugin. Lazily mounts the install on the first asset request and
 * caches the {@link AssetSource} for the dev-server lifetime.
 */
export function assetPlugin(): Plugin {
  const handler = createAssetHandler(process.env.RA2_DIR);
  return {
    name: 'vanguard-asset-server',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/assets', (req, res) => {
        handler(req, res);
      });
    },
  };
}

/** Route and dispatch a single /assets request, translating errors to HTTP. */
async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  ra2Dir: string | undefined,
  getSource: () => AssetSource,
  getAudio: () => AudioSource,
): Promise<void> {
  try {
    // req.url is relative to the '/assets' mount, e.g. '/rules', '/sprite/x.shp?pal=y'.
    const url = new URL(req.url ?? '/', 'http://localhost');
    const parts = url.pathname.split('/').filter((p) => p.length > 0);
    const route = parts[0] ?? '';

    // FREE MODE: no install to read (RA2_DIR unset), or an explicit ?assets=free opt-in.
    // Free routes serve committed/procedural art and NEVER call getSource(); retail-only
    // sub-routes (raw SHP, buildup, anim, palette) return a tolerant 404 instead of 500.
    //
    // The opt-in is ALSO honored from the request's Referer query: a page loaded as
    // `/?assets=free` issues dozens of asset fetches (`fetch()`, `<img>`, audio) that do NOT
    // carry the page's query string, and threading the flag through every client call site
    // is churn for a dev-only mode. Same-origin requests keep the full referrer path+query
    // under Vite's default policy, so one check here covers the whole boot. Retail behaviour
    // with no flag anywhere is byte-identical.
    const refererFree = (() => {
      const ref = req.headers?.referer;
      if (!ref) return false;
      try {
        return new URL(ref).searchParams.get('assets') === 'free';
      } catch {
        return false;
      }
    })();
    const free = !ra2Dir || url.searchParams.get('assets') === 'free' || refererFree;

    if (route === 'audio') {
      // getAudio is passed LAZILY: a committed HD voice-pack clip serves without the
      // install (portable), and only a miss opens the retail AudioSource.
      if (parts[1] === 'manifest') return sendAudioManifest(res, getAudio, free);
      return sendAudio(res, getAudio, decodeURIComponent(parts[1] ?? ''), free);
    }
    if (route === 'rules') {
      if (free) return sendRulesFree(res);
      return sendRules(res, getSource());
    }
    if (route === 'ai') {
      if (free) return sendAiFree(res);
      return sendAi(res, getSource());
    }
    if (route === 'palette') {
      // Palettes are a retail-install artifact (diagnostic only; the client never fetches
      // them on the boot path). Free mode has none -> tolerant 404.
      if (free) return fail(res, 404, `palette '${decodeURIComponent(parts[1] ?? '')}' unavailable in free mode`);
      return sendPalette(res, getSource(), decodeURIComponent(parts[1] ?? ''));
    }
    if (route === 'maps') {
      // The menu's map picker: in FREE mode the committed original stems + default; in retail a
      // free:false signal so the client keeps its own static MENU_MAPS. Never opens the install.
      return sendMapsList(res, free, !!ra2Dir);
    }
    if (route === 'map') {
      if (free) return sendMapFree(res, decodeURIComponent(parts[1] ?? ''));
      return sendMap(res, getSource(), decodeURIComponent(parts[1] ?? ''));
    }
    if (route === 'terrain') {
      if (free) return sendTerrainFree(res, decodeURIComponent(parts[1] ?? ''));
      return sendTerrain(res, getSource(), decodeURIComponent(parts[1] ?? ''), url.searchParams);
    }
    if (route === 'terrainobj') return sendTerrainObject(res, getSource, decodeURIComponent(parts[1] ?? ''), url.searchParams, free);
    if (route === 'cameo') {
      return sendCameo(res, getSource, decodeURIComponent(parts[1] ?? ''), url.searchParams, free);
    }
    if (route === 'sprite') {
      if (parts[1] === 'hd') {
        return sendHdSprite(res, decodeURIComponent(parts[2] ?? ''), url.searchParams, free);
      }
      if (parts[1] === 'techno') {
        if (free) return sendTechnoSpriteFree(res, decodeURIComponent(parts[2] ?? ''), url.searchParams);
        return sendTechnoSprite(res, getSource(), decodeURIComponent(parts[2] ?? ''), url.searchParams);
      }
      if (parts[1] === 'buildup') {
        if (free) return fail(res, 404, `techno '${decodeURIComponent(parts[2] ?? '')}' has no buildup art in free mode`);
        return sendBuildupSprite(res, getSource(), decodeURIComponent(parts[2] ?? ''), url.searchParams);
      }
      if (parts[1] === 'anim') {
        if (free) return fail(res, 404, `techno '${decodeURIComponent(parts[2] ?? '')}' has no active-anim art in free mode`);
        return sendAnimSprite(res, getSource(), decodeURIComponent(parts[2] ?? ''), url.searchParams);
      }
      if (parts[1] === 'effect') {
        return sendEffectSprite(res, getSource, decodeURIComponent(parts[2] ?? ''), url.searchParams, free);
      }
      if (free) return fail(res, 404, `raw SHP '${decodeURIComponent(parts[1] ?? '')}' unavailable in free mode`);
      return sendSprite(res, getSource(), decodeURIComponent(parts[1] ?? ''), url.searchParams);
    }
    fail(res, 404, `unknown asset route: /assets/${route}`);
  } catch (err) {
    if (err instanceof AssetError) {
      fail(res, err.status, err.message);
    } else {
      fail(res, 500, `asset conversion failed: ${(err as Error).message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Free-mode route handlers (committed / procedural content; no AssetSource)
// ---------------------------------------------------------------------------

/** GET /assets/rules (free) — the committed original rules.json, served verbatim. */
function sendRulesFree(res: ServerResponse): void {
  const rules = loadFreeRules(CLIENT_DIR);
  if (rules === undefined) return fail(res, 404, 'free rules.json not committed');
  sendJson(res, rules);
}

/** GET /assets/ai (free) — the committed original ai.ini text (client rebuilds the AiDb). */
function sendAiFree(res: ServerResponse): void {
  const aimd = loadFreeAiIni(CLIENT_DIR);
  if (aimd === undefined) return fail(res, 404, 'free ai.ini not committed');
  sendJson(res, { aimd });
}

/**
 * GET /assets/maps — the menu's map picker source.
 *   * FREE: `{ free: true, maps: [stems...], default }` from the committed maps manifest, so the
 *     start menu can offer the ORIGINAL free maps by name and boot honours the exact stem.
 *   * RETAIL: `{ free: false, maps: [], default: null }` — the client keeps its static MENU_MAPS,
 *     so the menu is byte-identical to before in an install build.
 * Additive + install-free: no existing route or the retail menu changes.
 */
function sendMapsList(res: ServerResponse, free: boolean, installAvailable: boolean): void {
  // ALWAYS advertise the committed free stems + whether an install is mounted, so the menu can
  // offer a Classic/Original ASSET-MODE SELECTOR without a second round-trip: the picker swaps
  // between MENU_MAPS and freeMaps client-side as the user toggles. `free/maps/default` keep
  // their original request-scoped meaning (back-compat with the phase-3 boot path).
  const { maps, default: def } = loadFreeMapsList(CLIENT_DIR);
  const freeDefault = def ?? maps[0] ?? null;
  if (!free) {
    return sendJson(res, {
      free: false,
      maps: [],
      default: null,
      installAvailable,
      freeMaps: maps,
      freeDefault,
    });
  }
  sendJson(res, {
    free: true,
    maps,
    default: freeDefault,
    installAvailable,
    freeMaps: maps,
    freeDefault,
  });
}

/** GET /assets/map/<name> (free) — a committed original map (falls back to the default). */
function sendMapFree(res: ServerResponse, name: string): void {
  if (!name) return fail(res, 400, 'map name required: /assets/map/<name>');
  const map = loadFreeMap(CLIENT_DIR, name);
  if (map === undefined) return fail(res, 404, `no free map for '${name}' (and no default committed)`);
  sendJson(res, map);
}

/** GET /assets/terrain/<theater> (free) — the atlas packed from committed HD ground alone. */
function sendTerrainFree(res: ServerResponse, theater: string): void {
  const th = (theater || 'temperate').toLowerCase();
  const converted = buildFreeTerrainAtlas(CLIENT_DIR, th);
  if (!converted) return fail(res, 404, `no free ground art for theater '${th}'`);
  // Free maps are flat clear ground: every packed tile IS drawable, none missed.
  const stats: TerrainStats = {
    totalCells: converted.tiles.length,
    clearCells: 0,
    resolvedCells: converted.tiles.length,
    missCells: 0,
    distinctTiles: converted.tiles.length,
    packedTiles: converted.tiles.length,
  };
  sendTerrainAtlas(res, th, converted, null, stats);
}

/**
 * GET /assets/sprite/techno/<type> (free) — procedural art for the four slice units, or a
 * committed HD building PNG for buildings (so the free techno route also serves building art).
 * 404s for a non-slice type. No AssetSource is opened.
 */
function sendTechnoSpriteFree(res: ServerResponse, typeName: string, params: URLSearchParams): void {
  if (!typeName) return fail(res, 400, 'techno name required: /assets/sprite/techno/<typeName>');
  const rec = sliceArtFor(typeName.toUpperCase());
  if (!rec) return fail(res, 404, `techno '${typeName}' is not in the Soviet v1 slice`);
  // Committed GENERATED unit art (public/hd/units/) is preferred over the procedural
  // placeholder when present; a unit with no committed sheet falls back to procedural.
  const hdUnit = loadHdUnit(CLIENT_DIR, typeName);
  if (hdUnit) return sendSpriteAtlas(res, hdUnit, params.get('format'));
  // Procedural units (E2 walk + vehicle bodies) — the free-mode substitute for VXL/cons.shp.
  const unit = makeProceduralUnit(typeName);
  if (unit) return sendSpriteAtlas(res, unit, params.get('format'));
  // Buildings: reuse the committed HD PNG so the techno route also serves building art.
  const hd = loadHdBuilding(CLIENT_DIR, typeName.toUpperCase());
  if (hd) return sendSpriteAtlas(res, hd, params.get('format'));
  return fail(res, 404, `no free art for techno '${typeName}'`);
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

/** GET /assets/rules — SimGameRules for the Soviet slice as JSON. */
function sendRules(res: ServerResponse, src: AssetSource): void {
  const rules = toSimRules(src.rulesDb(), src.rulesIni());
  sendJson(res, serializeRules(rules));
}

/** GET /assets/ai — the raw aimd.ini text (client rebuilds the AiDb from it). */
function sendAi(res: ServerResponse, src: AssetSource): void {
  sendJson(res, { aimd: src.aimdText() });
}

/**
 * In-memory decoded-WAV cache for RETAIL (install) audio, keyed by lower-cased sound
 * name. Dev-server lifetime. Kept STRICTLY separate from {@link freeAudioWavCache}: a
 * committed free clip must never be served to a classic request (and vice versa), even
 * when both modes are exercised against one dev server.
 */
const audioWavCache = new Map<string, Uint8Array | null>();
/** In-memory cache of committed FREE voice-pack WAV bytes, keyed by lower-cased name. */
const freeAudioWavCache = new Map<string, Uint8Array>();

/**
 * GET /assets/audio/<name> — the named sound decoded to a PCM16 RIFF/WAVE. `<name>`
 * is a speech/theme stem, a bank sample name, or a soundmd section name (resolved by
 * the AudioSource). Cached in memory so repeat plays are instant; a retail name that
 * does not resolve is cached as a 404 so we don't re-probe the mixes each miss.
 *
 * ASSET PURITY: FREE requests serve ONLY the committed voice-pack clips (no install);
 * CLASSIC (retail) requests serve ONLY install-decoded audio — the committed clips are
 * never consulted, so every voice/report/theme heard in classic is the user's real RA2
 * audio even when a committed clip shares the same served name (e.g. `csof048`).
 */
function sendAudio(res: ServerResponse, getAudio: () => AudioSource, name: string, free: boolean): void {
  if (!name) return fail(res, 400, 'sound name required: /assets/audio/<name>');
  const key = name.toLowerCase();
  if (free) {
    let hd = freeAudioWavCache.get(key);
    if (hd === undefined) {
      hd = loadHdAudioWav(CLIENT_DIR, name);
      if (hd) freeAudioWavCache.set(key, hd);
    }
    // A miss is a tolerant 404 (nothing retail may back-fill a free request).
    if (!hd) return fail(res, 404, `sound not found in free voice pack: ${name}`);
    return sendWav(res, hd);
  }
  let wav = audioWavCache.get(key);
  if (wav === undefined) {
    wav = getAudio().encodeWav(name) ?? null;
    audioWavCache.set(key, wav);
  }
  if (!wav) return fail(res, 404, `sound not found in install: ${name}`);
  sendWav(res, wav);
}

/** Send a RIFF/WAVE payload with the audio headers. */
function sendWav(res: ServerResponse, wav: Uint8Array): void {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Cache-Control', 'no-store');
  res.end(Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength));
}

/** Cached audio manifest JSON (built once per dev-server lifetime). */
let audioManifestCache: string | undefined;
/** Cached FREE audio manifest JSON (committed voice pack only), kept separate from retail. */
let freeAudioManifestCache: string | undefined;

/** An empty manifest base the free voice-pack merge overlays its committed clips onto. */
const EMPTY_AUDIO_MANIFEST = { eva: {}, units: {}, weapons: {}, effects: {}, music: '' };

/**
 * GET /assets/audio/manifest — the logical-event -> sound-name map (EVA speech, unit
 * select/move voices, weapon reports, effect + music names), resolved from the real
 * sound/eva/theme/rules INIs. Only names that actually resolve are emitted.
 *
 * FREE MODE: no install to read, so the manifest is JUST the committed HD voice-pack
 * overlay (mergeHdAudioManifest over an empty base). The client requests those served
 * names back through /assets/audio/<name>, which the free path serves from the committed
 * WAVs. When no voice pack is committed the manifest is empty (client plays no voices).
 *
 * CLASSIC (retail) MODE: the manifest is built PURELY from the install's sound/eva/
 * theme/rules INIs — no committed overlay of any kind, so every logical event resolves
 * to a real retail sound name and /assets/audio serves the install's audio for it.
 */
function sendAudioManifest(res: ServerResponse, getAudio: () => AudioSource, free: boolean): void {
  if (free) {
    if (freeAudioManifestCache === undefined) {
      // Overlay the committed voice pack (eva/units), the synth combat SFX (weapons/effects),
      // AND the synth music playlist onto the empty base. All three overlays are free-only (see
      // hdAudio.mergeHdCombatAudio / mergeHdMusic) so retail's install-resolved reports + thememd
      // playlist below stay byte-identical.
      const withVoices = mergeHdAudioManifest(EMPTY_AUDIO_MANIFEST, CLIENT_DIR);
      const withCombat = mergeHdCombatAudio(withVoices, CLIENT_DIR);
      freeAudioManifestCache = JSON.stringify(mergeHdMusic(withCombat, CLIENT_DIR));
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return void res.end(freeAudioManifestCache);
  }
  if (audioManifestCache === undefined) {
    // PURE install manifest — classic mode must not merge any committed voice-pack
    // overrides (asset purity: retail requests hear retail audio only).
    audioManifestCache = JSON.stringify(buildAudioManifest(getAudio()));
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(audioManifestCache);
}

/** GET /assets/palette/<name> — a palette's 768-byte RGB as a number array. */
function sendPalette(res: ServerResponse, src: AssetSource, name: string): void {
  if (!name) return fail(res, 400, 'palette name required: /assets/palette/<name>');
  const pal = src.palette(name);
  sendJson(res, { name, rgb: Array.from(pal.rgb) });
}

/** GET /assets/map/<name> — passability + ore + theater from a real .mmx. */
function sendMap(res: ServerResponse, src: AssetSource, name: string): void {
  if (!name) return fail(res, 400, 'map name required: /assets/map/<name>');
  const { mapFile, theater } = openMap(src, name);
  const result = toSimMap(mapFile);
  const th = theater.toLowerCase();
  sendJson(res, serializeMap(result, th, mapFile, clearInfo(src, th)));
}

/**
 * The theater's clear tileset (global tileNum + usable sub-tile variant count),
 * used to substitute the implicit 0xffff ground cells. Undefined when the
 * theater INI/tileset cannot be resolved — the floor then simply has no clear
 * substitution (the serialized grid keeps 0xffff there).
 */
function clearInfo(
  src: AssetSource,
  theater: string,
): { tileNum: number; variants: number } | undefined {
  const iniName = theaterIniName(theater);
  if (!src.has(iniName)) return undefined;
  const ini: IniFile = src.iniLatin1(iniName);
  const num = clearTileGlobalNum(ini);
  if (num === undefined) return undefined;
  const slots = buildTileSlots(ini, theater);
  const slot = slots[num];
  if (!slot || !src.has(slot.file)) return undefined;
  const tmp: TmpFile = src.tmp(slot.file);
  // Vanilla clear tiles carry up to a 4x4 = 16-variant pattern in one TMP.
  const variants = Math.min(16, tmp.tileCount);
  return variants > 0 ? { tileNum: num, variants } : undefined;
}

/** GET /assets/sprite/<shpName> — a SHP packed into an atlas (binary or PNG). */
function sendSprite(
  res: ServerResponse,
  src: AssetSource,
  shpName: string,
  params: URLSearchParams,
): void {
  if (!shpName) return fail(res, 400, 'sprite name required: /assets/sprite/<shpName>');
  const palName = params.get('pal') ?? UNIT_PALETTE_TEMPERATE;
  const shp = src.shp(shpName.toLowerCase());
  const pal = src.palette(palName);
  const converted = convertShpToAtlas(shpName.toLowerCase(), shp, pal);
  sendSpriteAtlas(res, converted, params.get('format'));
}

/**
 * Convert a slice techno id to its color/remap sprite atlas (the shared body of
 * the /assets/sprite/techno route and the /assets/cameo generator). Resolves
 * VXL placeholders, real voxel art, and theater-substituted building/infantry
 * SHPs exactly as {@link sendTechnoSprite} serves them.
 */
function convertTechno(
  src: AssetSource,
  typeName: string,
  params: URLSearchParams,
): ConvertedSprite | undefined {
  const rec = sliceArtFor(typeName);
  if (!rec) return undefined;
  if (rec.kind === 'vxl-placeholder') return makeVehiclePlaceholder(typeName.toUpperCase());
  if (rec.kind === 'vxl') return renderVehicleVoxel(src, rec.defaultStem, typeName.toUpperCase());

  const theater = (params.get('theater') ?? 'temperate').toLowerCase();
  const image = src.imageStemFor(typeName.toUpperCase());
  // Cross-theater fallback: a NewTheater building's theater-specific SHP (e.g. urban `nupowr.shp`)
  // may be absent from an install that still ships the theater's TILES; fall back to a theater whose
  // building SHP IS present (temperate `ngpowr.shp`) so the building renders instead of 404ing.
  const shpName = resolveShpNameWithFallback(
    typeName.toUpperCase(),
    image,
    theater,
    (name) => src.has(name),
  );
  const shp = src.shp(shpName);
  const palName = params.get('pal') ?? UNIT_PALETTE_TEMPERATE;
  const pal = src.palette(palName);
  // Infantry carry an artmd [Sequence] driving their walk cycle; buildings do not.
  const sequence = src.sequenceFor(typeName.toUpperCase());
  return convertShpToAtlas(shpName, shp, pal, 1, sequence);
}

/**
 * GET /assets/sprite/hd/<typeName> — a building's committed (AI-generated) sprite,
 * served as a single-frame atlas when the art exists under
 * apps/client/public/hd/buildings/ (see genHdBuildings.mjs + hdBuildings.ts). The
 * atlas carries a `renderScale` so the client draws the hi-dpi art at the SAME iso
 * footprint the retail SHP occupied. 404s cleanly when no committed art exists for
 * the type. No AssetSource / RA2_DIR needed: this route reads only committed PNGs.
 *
 * FREE-MODE ONLY: a CLASSIC (retail) request 404s unconditionally — committed art
 * must never mix into an install-backed match. The asset mode selector alone
 * (`assets=free`, or a server with no install) opens this route.
 */
function sendHdSprite(res: ServerResponse, typeName: string, params: URLSearchParams, free: boolean): void {
  if (!typeName) return fail(res, 400, 'hd techno name required: /assets/sprite/hd/<typeName>');
  if (!free) return fail(res, 404, `committed art for '${typeName}' is free-mode only; classic serves pure retail SHP art`);
  const converted = loadHdBuilding(CLIENT_DIR, typeName);
  if (!converted) return fail(res, 404, `no HD art for '${typeName}'`);
  sendSpriteAtlas(res, converted, params.get('format'));
}

/** GET /assets/sprite/techno/<typeName> — resolve a slice techno to its art. */
function sendTechnoSprite(
  res: ServerResponse,
  src: AssetSource,
  typeName: string,
  params: URLSearchParams,
): void {
  if (!typeName) return fail(res, 400, 'techno name required: /assets/sprite/techno/<typeName>');
  const converted = convertTechno(src, typeName, params);
  if (!converted) return fail(res, 404, `techno '${typeName}' is not in the Soviet v1 slice`);
  sendSpriteAtlas(res, converted, params.get('format'));
}

/**
 * GET /assets/cameo/<typeName>?theater=<name> — the 60x48 sidebar build icon.
 *
 * Resolution order:
 *   0. FREE MODE ONLY — committed-art cameo: compose the cameo FROM the committed
 *      building PNG / unit portrait so the sidebar icon matches the art that actually
 *      gets placed. NEVER consulted for a classic (retail) request: classic cameos are
 *      always derived from the install's own art (paths 1-2 below).
 *   1. A REAL cameo SHP: artmd `Cameo=<stem>` (e.g. NAPOWR -> NPWRICON), loaded
 *      from the mounted mixes if present, converted straight to an atlas. In the
 *      probed retail install these are absent (YR PCX cameos live in unmounted
 *      ecache archives), so this path is dormant but lights up for installs that
 *      ship the SHP cameos.
 *   2. GENERATED: composite the techno's OWN art (its converted color atlas) onto
 *      a dark bevelled cameo panel (see cameo.ts). Always available for the slice,
 *      giving real per-unit pixel-art icons.
 *
 * The remap plane is intentionally dropped for generated cameos: sidebar icons
 * render house-neutral (RA2 cameos are not team-colored), so the color plane's
 * neutral remap ramp is exactly what we want.
 */
function sendCameo(
  res: ServerResponse,
  getSource: () => AssetSource,
  typeName: string,
  params: URLSearchParams,
  free: boolean,
): void {
  if (!typeName) return fail(res, 400, 'cameo techno name required: /assets/cameo/<typeName>');
  const upper = typeName.toUpperCase();
  if (!sliceArtFor(upper)) return fail(res, 404, `techno '${typeName}' is not in the Soviet v1 slice`);

  // 0 (FREE MODE ONLY). Committed-art cameos: 0a builds a BUILDING cameo from the same
  // committed PNG the free sprite routes serve; 0b composes a committed UNIT portrait
  // (E2/HTNK/HARV/SMCV) onto the same bevel panel. Both read only committed PNGs.
  // A CLASSIC (retail) request never reaches this block — its cameo is always derived
  // from the install's own art below, keeping classic 100% retail.
  if (free) {
    const hd = loadHdBuilding(CLIENT_DIR, upper);
    if (hd) {
      const img: RgbaImage = { width: hd.atlasWidth, height: hd.atlasHeight, rgba: hd.colorRgba };
      const rect = hd.frames[0]!;
      const cameo = composeCameo(upper, img, { x: rect.x, y: rect.y, w: rect.w, h: rect.h });
      return sendSpriteAtlas(res, cameo, params.get('format'));
    }
    const unitCameo = loadHdUnitCameo(CLIENT_DIR, upper);
    if (unitCameo) return sendSpriteAtlas(res, unitCameo, params.get('format'));
    // No install for retail SHP cameos / techno art. Every slice techno has committed
    // cameo art above; anything that reaches here has no free cameo -> tolerant 404
    // (client draws a text/blank icon).
    return fail(res, 404, `no free cameo for techno '${typeName}'`);
  }

  // Everything below needs the mounted install (retail SHP cameos / techno art).
  const src = getSource();

  // 1. Real cameo SHP if the install exposes one. Retail cameos are indexed
  // against the dedicated cameo palette (cameo.pal), NOT the unit theater
  // palette — using unittem.pal renders them dark/desaturated.
  const cameoStem = src.cameoImageFor(upper);
  if (cameoStem) {
    const shpName = `${cameoStem.toLowerCase()}.shp`;
    if (src.has(shpName)) {
      let pal;
      const requested = params.get('pal');
      if (requested) {
        pal = src.palette(requested);
      } else {
        // Prefer the dedicated cameo palette; fall back to the unit palette on
        // installs that don't ship it. palette() resolves through the mixes,
        // which a bare has() name check can miss.
        try {
          pal = src.palette('cameo.pal');
        } catch {
          pal = src.palette(UNIT_PALETTE_TEMPERATE);
        }
      }
      const converted = convertShpToAtlas(shpName, src.shp(shpName), pal);
      return sendSpriteAtlas(res, converted, params.get('format'));
    }
  }

  // 2. Generated cameo from the techno's own art.
  const atlas = convertTechno(src, upper, params);
  if (!atlas) return fail(res, 404, `no art to build a cameo for '${typeName}'`);
  const img: RgbaImage = { width: atlas.atlasWidth, height: atlas.atlasHeight, rgba: atlas.colorRgba };
  const is32 = atlas.frameCount === 32 || atlas.frameCount === 64;
  const frameIdx = cameoFrameIndex(atlas.frameCount, is32);
  const rect = atlas.frames[frameIdx] ?? atlas.frames[0]!;
  const cameo = composeCameo(upper, img, { x: rect.x, y: rect.y, w: rect.w, h: rect.h });
  sendSpriteAtlas(res, cameo, params.get('format'));
}

/**
 * GET /assets/sprite/buildup/<typeName>?theater=<name> — a building's ONE-SHOT
 * buildup animation SHP (artmd `Buildup=<image>`, theater-substituted like the
 * building art). Served as a normal sprite atlas so the render layer plays it once
 * before swapping to the idle building.
 *
 * FIDELITY NOTE (re-verified against the mounted install via HTTP probe): the TEMPERATE
 * `*MK` buildup SHPs are absent here, but the `resolveShpNameWithFallback` cross-theater
 * step below finds the buildup SHP the install DOES ship (the urban/other-theater variant),
 * exactly as the body + active-anim paths do. So this route now SERVES a real buildup atlas
 * for the slice buildings rather than 404ing — the render layer plays the one-shot instead
 * of fading in. (A building for which no theater ships a buildup SHP still 404s cleanly and
 * falls back to a fade-in.) The served urban `*MK` atlases pack a shadow half, so the render
 * layer clamps the one-shot to the body frames (buildingBodyFrames) and draws the shadow half
 * as a translucent shadow pass — see entities.ts drawEntity.
 * NOTE: the ACTIVE-anim overlays (ngpowr_a, ngradr_a, ngrefnl1, …) — the running-structure
 * idle anims, whose SHP name is the artmd `ActiveAnim=` stem (arbitrary per building, NOT
 * always `<image>_A`) — are served separately by /assets/sprite/anim (sendAnimSprite).
 */
function sendBuildupSprite(
  res: ServerResponse,
  src: AssetSource,
  typeName: string,
  params: URLSearchParams,
): void {
  if (!typeName) return fail(res, 400, 'buildup techno name required: /assets/sprite/buildup/<typeName>');
  const upper = typeName.toUpperCase();
  const rec = sliceArtFor(upper);
  if (!rec || rec.kind !== 'shp') return fail(res, 404, `techno '${typeName}' has no buildup art`);
  const theater = (params.get('theater') ?? 'temperate').toLowerCase();
  // Buildup image: artmd `Buildup=`, else the building image + 'MK' suffix.
  const artBuildup = src.buildupImageFor(upper);
  const stem = (artBuildup || `${src.imageStemFor(upper) || upper}MK`).toLowerCase();
  // Cross-theater fallback, matching the body + active-anim paths: an install may ship the
  // temperate buildup SHP but not the urban one, so on Arena the buildup would 404 while the
  // body falls back fine. Fall back to a theater whose buildup SHP is present.
  const shpName = resolveShpNameWithFallback(upper, stem, theater, (name) => src.has(name));
  if (!src.has(shpName)) {
    return fail(res, 404, `buildup art not found: ${shpName}`);
  }
  const shp = src.shp(shpName);
  const pal = src.palette(params.get('pal') ?? UNIT_PALETTE_TEMPERATE);
  const converted = convertShpToAtlas(shpName, shp, pal);
  sendSpriteAtlas(res, converted, params.get('format'));
}

/**
 * GET /assets/sprite/anim/<typeName>?which=<a|b>&theater=<name> — a building's IDLE
 * ACTIVE-ANIMATION overlay SHP (the "power plant hum", "radar dish rotation", refinery
 * pumps). RA2 ships these as a SEPARATE SHP (NewTheater-substituted like the body) whose
 * frames + offsets align exactly with the body sprite, so the render layer composites the
 * current {@link loopFrame} frame straight over the idle body at the SAME anchor (see
 * entities.ts idleAnim path).
 *
 * The overlay SHP name is NOT `<image>_A` — it is the artmd `ActiveAnim=<image>` value,
 * which is arbitrary per building. `[NAPOWR] ActiveAnim=NAPOWR_A` (-> ngpowr_a.shp) but
 * `[NAREFN] ActiveAnim=NAREFNL1` (-> ngrefnl1.shp, 12 f). Hardcoding `_A` made NAREFN
 * derive the non-existent ngrefn_a.shp, so the refinery drew permanently static. We read
 * artmd instead (which=a -> ActiveAnim), so every building serves its declared overlay.
 *
 * Verified present in the probed retail install: NAPOWR ActiveAnim=NAPOWR_A (ngpowr_a,
 * 76 f), NARADR=NARADR_A (ngradr_a — dish sweep), NAWEAP=NAWEAP_A (ngweap_a), NACNST=
 * NACNST_A (ngcnst_a), NAREFN=NAREFNL1 (ngrefnl1, 12 f, 210x184). Buildings whose artmd
 * declares NO ActiveAnim (NAHAND, NALASR) 404 here and the render layer draws no overlay
 * — matching retail (the con-yard hand / laser turret have no idle hum). Served as a normal
 * sprite atlas so the render layer plays it as a forward loop.
 *
 * TODO(cd-parity): RA2 also declares ActiveAnimTwo..Four + SpecialAnim for NAREFN (the
 * L2-L4 pump chain + the ore-refine flash). The render layer wires ONE overlay per building
 * today, so we serve only the PRIMARY ActiveAnim; wire the rest once entities.ts composites
 * multiple active overlays. `which=b` is a raw `<body>_b` fallback kept for that future
 * multi-overlay contract (the client only requests which=a today).
 */
function sendAnimSprite(
  res: ServerResponse,
  src: AssetSource,
  typeName: string,
  params: URLSearchParams,
): void {
  if (!typeName) return fail(res, 400, 'anim techno name required: /assets/sprite/anim/<typeName>');
  const upper = typeName.toUpperCase();
  const rec = sliceArtFor(upper);
  if (!rec || rec.kind !== 'shp') return fail(res, 404, `techno '${typeName}' has no active-anim art`);
  const theater = (params.get('theater') ?? 'temperate').toLowerCase();
  const which = (params.get('which') ?? 'a').toLowerCase();
  if (which !== 'a' && which !== 'b') return fail(res, 400, `anim 'which' must be a|b, got '${which}'`);
  // which=a -> the artmd-declared PRIMARY ActiveAnim stem (arbitrary art name), then the same
  // NewTheater 2nd-char substitution the body uses (NAREFNL1 -> ngrefnl1.shp for temperate).
  // A building with no ActiveAnim= declared has no primary overlay -> 404 (render draws none).
  // which=b keeps the legacy raw `<body>_b` fallback for the future multi-overlay contract.
  let shpName: string;
  if (which === 'a') {
    const animStem = src.activeAnimImageFor(upper);
    if (!animStem) return fail(res, 404, `techno '${typeName}' declares no ActiveAnim`);
    // Cross-theater fallback, exactly like the body path (:convertTechno): an install may
    // ship the temperate active-anim SHP (ngpowr_a.shp) but not the urban one (nupowr_a.shp),
    // so on Arena (urban) the anim would 404 and buildings render frozen while the body falls
    // back fine. Fall back to a theater whose anim SHP IS present so the overlay animates.
    shpName = resolveShpNameWithFallback(upper, animStem, theater, (name) => src.has(name));
  } else {
    const bodyShp = resolveShpNameWithFallback(
      upper,
      src.imageStemFor(upper),
      theater,
      (name) => src.has(name),
    ); // e.g. 'ngpowr.shp'
    shpName = bodyShp.replace(/\.shp$/i, '_b.shp');
  }
  if (!src.has(shpName)) {
    return fail(res, 404, `active-anim art not found: ${shpName}`);
  }
  const shp = src.shp(shpName);
  const pal = src.palette(params.get('pal') ?? UNIT_PALETTE_TEMPERATE);
  const converted = convertShpToAtlas(shpName, shp, pal);
  sendSpriteAtlas(res, converted, params.get('format'));
}

/**
 * Palette RA2 renders combat-effect animations (explosions, muzzle flashes, piffs)
 * against. These SHPs are indexed to the shared ANIM palette, NOT the unit theater
 * palette; using unittem.pal desaturates the fire/flash colours. Falls back to the
 * unit palette when an install lacks anim.pal.
 */
const ANIM_PALETTE = 'anim.pal';

/**
 * Canonical combat-VFX effect SHPs (Stage 2), keyed by the render layer's logical
 * effect name. Verified present in the probed retail install (frameCount / dims):
 *   flash        -> gunfire.shp  (muzzle flash, 4f, shadow half; 2 colour frames)
 *   impactSmall  -> piff.shp     (small bullet puff, 7f linear)
 *   impactLarge  -> explomed.shp (medium explosion, 15f — cannon impacts + unit deaths)
 *   explosionBig -> explolrg.shp (large explosion, 21f — building destruction)
 * Requesting an unknown logical name 404s; requesting one whose SHP is absent from a
 * given install also 404s (the client tolerates the miss and skips that effect).
 */
const EFFECT_SHP: Readonly<Record<string, string>> = {
  flash: 'gunfire.shp',
  impactsmall: 'piff.shp',
  impactlarge: 'explomed.shp',
  explosionbig: 'explolrg.shp',
};

/**
 * Logical effect name (the client's key, or the raw SHP stem) -> the committed HD
 * effect-sheet name (see genEffects.mjs EFFECTS). Lets the effect route prefer the
 * ORIGINAL AI sheet for both the client's `impactLarge`-style keys and a raw
 * `explomed.shp` request. Unmapped names have no HD art (retail SHP only).
 */
const EFFECT_HD_NAME: Readonly<Record<string, string>> = {
  flash: 'flash',
  'gunfire.shp': 'flash',
  impactsmall: 'piff',
  'piff.shp': 'piff',
  impactlarge: 'explomed',
  'explomed.shp': 'explomed',
  explosionbig: 'explolrg',
  'explolrg.shp': 'explolrg',
};

/**
 * GET /assets/sprite/effect/<name>?format=<...> — a combat-VFX effect atlas.
 *
 * Resolves a LOGICAL effect name (flash / impactSmall / impactLarge / explosionBig)
 * to its real RA2 SHP (see {@link EFFECT_SHP}) and serves it indexed against the ANIM
 * palette so fire/flash colours are correct. A raw `<name>.shp` may also be passed
 * (contains a dot) to fetch an arbitrary effect SHP directly. 404 when neither the
 * logical name nor the SHP resolves — the client then skips that effect kind.
 */
function sendEffectSprite(
  res: ServerResponse,
  getSource: () => AssetSource,
  name: string,
  params: URLSearchParams,
  free: boolean,
): void {
  if (!name) return fail(res, 400, 'effect name required: /assets/sprite/effect/<name>');
  // Accept either a logical key (flash) or a raw SHP name (gunfire.shp).
  const lower = name.toLowerCase();

  // 0 (FREE MODE ONLY). Committed HD effect sheet (portable — no AssetSource/RA2_DIR
  // needed). A classic (retail) request never consults committed art: its effects are
  // always the install's SHPs below.
  if (free) {
    const hdName = EFFECT_HD_NAME[lower];
    if (hdName) {
      const effect = loadHdEffect(CLIENT_DIR, hdName);
      if (effect) return sendSpriteAtlas(res, effect, params.get('format'));
    }
    // No retail effect SHPs in free mode: a miss on the committed HD sheet is a
    // tolerant 404 (the client skips that effect kind).
    return fail(res, 404, `no free effect art for '${name}'`);
  }

  // 1. Retail effect SHP (needs the mounted install).
  const src = getSource();
  const shpName = lower.includes('.') ? lower : EFFECT_SHP[lower];
  if (!shpName) return fail(res, 404, `unknown effect '${name}' (logical: flash|impactSmall|impactLarge|explosionBig)`);
  if (!src.has(shpName)) return fail(res, 404, `effect art not found: ${shpName}`);
  const shp = src.shp(shpName);
  let pal;
  const requested = params.get('pal');
  if (requested) {
    pal = src.palette(requested);
  } else {
    try {
      pal = src.palette(ANIM_PALETTE);
    } catch {
      pal = src.palette(UNIT_PALETTE_TEMPERATE);
    }
  }
  const converted = convertShpToAtlas(shpName, shp, pal);
  sendSpriteAtlas(res, converted, params.get('format'));
}

/**
 * Prerender a vehicle's VXL/HVA voxel model into a 32-facing sprite atlas, using
 * the unit palette for colour. Falls back to the procedural placeholder if the
 * install is missing the .vxl or .hva (some slice installs may lack them). The
 * render is memoized + disk-cached by content hash so repeat requests are fast.
 */
function renderVehicleVoxel(
  src: AssetSource,
  stem: string,
  displayName: string,
): ConvertedSprite {
  const vxlName = `${stem}.vxl`;
  const hvaName = `${stem}.hva`;
  const vxlBytes = src.tryRead(vxlName);
  const hvaBytes = src.tryRead(hvaName);
  if (!vxlBytes || !hvaBytes) {
    // No voxel art in this install — degrade to the placeholder rather than 404.
    return makeVehiclePlaceholder(displayName);
  }
  const vxl = src.vxl(vxlName);
  const hva = src.hva(hvaName);
  const palette = src.palette(UNIT_PALETTE_TEMPERATE);
  // TURRET part: RA2 stores a turreted vehicle's turret as `<stem>tur.vxl` (+ HVA)
  // and its gun barrel as `<stem>barl.vxl`, alongside the body. When present, render
  // a separate turret atlas + pivot so the render layer can rotate it by turretFacing
  // independently of the body. Absent parts simply mean a body-only vehicle.
  const turret = loadTurretSource(src, stem);
  return getVoxelSprite(displayName, vxlBytes, hvaBytes, vxl, hva, palette, undefined, turret);
}

/**
 * Load a turreted voxel vehicle's turret (and barrel) source, or undefined when the
 * install has no `<stem>tur.vxl`. The barrel (`<stem>barl.vxl`) is optional — some
 * turrets have no separate barrel. Both need their HVA to pose; a turret VXL without
 * a matching HVA is treated as absent (can't be posed deterministically).
 */
function loadTurretSource(src: AssetSource, stem: string): TurretSource | undefined {
  const turVxlName = `${stem}tur.vxl`;
  const turHvaName = `${stem}tur.hva`;
  const turretVxlBytes = src.tryRead(turVxlName);
  const turretHvaBytes = src.tryRead(turHvaName);
  if (!turretVxlBytes || !turretHvaBytes) return undefined;
  const turretVxl = src.vxl(turVxlName);
  const turretHva = src.hva(turHvaName);

  const barVxlName = `${stem}barl.vxl`;
  const barHvaName = `${stem}barl.hva`;
  const barrelVxlBytes = src.tryRead(barVxlName);
  const barrelHvaBytes = src.tryRead(barHvaName);
  const hasBarrel = !!barrelVxlBytes && !!barrelHvaBytes;

  return {
    turretVxlBytes,
    turretHvaBytes,
    turretVxl,
    turretHva,
    ...(hasBarrel
      ? {
          barrelVxlBytes,
          barrelHvaBytes,
          barrelVxl: src.vxl(barVxlName),
          barrelHva: src.hva(barHvaName),
        }
      : {}),
  };
}

/** GET /assets/terrain/<theater>?map=<name> — packed tile atlas for a map. */
function sendTerrain(
  res: ServerResponse,
  src: AssetSource,
  theater: string,
  params: URLSearchParams,
): void {
  const th = (theater || 'temperate').toLowerCase();
  const mapName = params.get('map');
  if (!mapName) return fail(res, 400, 'terrain requires ?map=<name> to know which tiles to pack');

  const { mapFile } = openMap(src, mapName);
  // Build the global tileNum -> file table from the theater INI.
  const iniName = theaterIniName(th);
  if (!src.has(iniName)) return fail(res, 404, `theater INI not found: ${iniName}`);
  const ini: IniFile = src.iniLatin1(iniName);
  const slots = buildTileSlots(ini, th);

  const pal = src.palette(isoPaletteFor(th));

  // Collect the distinct (tileNum, subTile) the map actually uses, resolve each
  // to a TMP file + sub-tile, decode, and pack. Missing files/tiles are skipped,
  // but every miss is counted so the client can surface silent coverage gaps.
  const seen = new Set<string>();
  const inputs: TerrainTileInput[] = [];
  const stats = {
    totalCells: 0,
    clearCells: 0,
    resolvedCells: 0,
    missCells: 0,
    distinctTiles: 0,
    packedTiles: 0,
  };
  // Track resolution per (tileNum,subTile) key so per-CELL counts are accurate.
  const drawable = new Set<string>();
  const missed = new Set<string>();

  // The implicit ground: pack every clear-tileset variant so the map payload's
  // clear substitution (serialize.ts) always finds its (tileNum, subTile) in
  // the atlas. Without this the map's default floor renders as nothing.
  const clear = clearInfo(src, th);
  if (clear) {
    for (let v = 0; v < clear.variants; v++) {
      const key = `${clear.tileNum}:${v}`;
      const resolved = resolveTile(src, slots, clear.tileNum, v);
      if (resolved && !seen.has(key)) {
        seen.add(key);
        drawable.add(key);
        inputs.push(resolved);
      }
    }
  }

  for (const t of mapFile.tiles) {
    stats.totalCells++;
    if (t.tileNum === CLEAR_TILE_NUM) {
      stats.clearCells++;
      if (clear) stats.resolvedCells++;
      else stats.missCells++;
      continue;
    }
    const key = `${t.tileNum}:${t.subTile}`;
    if (drawable.has(key)) {
      stats.resolvedCells++;
      continue;
    }
    if (missed.has(key)) {
      stats.missCells++;
      continue;
    }
    const resolved = resolveTile(src, slots, t.tileNum, t.subTile);
    if (!resolved) {
      missed.add(key);
      stats.missCells++;
      continue;
    }
    drawable.add(key);
    stats.resolvedCells++;
    if (!seen.has(key)) {
      seen.add(key);
      inputs.push(resolved);
    }
  }
  stats.distinctTiles = drawable.size + missed.size;
  stats.packedTiles = inputs.length;

  if (inputs.length === 0) return fail(res, 404, `no drawable tiles resolved for map '${mapName}' in theater '${th}'`);

  const converted = convertTilesToAtlas(inputs, pal);

  // ASSET PURITY: the retail terrain route serves the install's tiles VERBATIM — no
  // committed-ground overwrite of any kind. (The old `?freeground=1` opt-in mixed the
  // committed HD ground into a retail atlas; that mixing is gone. Free-mode terrain is
  // served whole from committed art by sendTerrainFree/buildFreeTerrainAtlas.)
  sendTerrainAtlas(res, th, converted, params.get('format'), stats);
}

/**
 * GET /assets/terrainobj/<type>?theater=<name> — a neutral map decoration's art.
 *
 * Resolves the TerrainType's `Image=` (rulesmd/artmd, else the id) and loads
 * `<image>.<theaterext>` (RA2 stores `Theater=yes` terrain SHPs with the theater
 * extension, not `.shp`), then packs it into a sprite atlas with the ISO (theater)
 * palette — the same palette the terrain tiles use, so tree colours match the
 * ground. Terrain objects are neutral (no house remap). 404s cleanly when the art
 * is absent from the install (some theaters ship a subset), so the client can skip
 * that decoration rather than fail the whole map.
 *
 * COMMITTED HD PROP (FREE MODE ONLY, needs no install): a free request serves the
 * committed PNG under public/hd/props (see genProps.mjs + hdProps.ts) when one exists
 * for this type. The source is opened LAZILY, so free props serve even without
 * RA2_DIR. A CLASSIC (retail) request always serves the install's decoration SHP.
 */
function sendTerrainObject(
  res: ServerResponse,
  getSource: () => AssetSource,
  typeName: string,
  params: URLSearchParams,
  free: boolean,
): void {
  if (!typeName) return fail(res, 400, 'terrain object type required: /assets/terrainobj/<type>');
  const theater = (params.get('theater') ?? 'temperate').toLowerCase();
  const upper = typeName.toUpperCase();

  // 0 (FREE MODE ONLY). Committed HD prop art (portable — no AssetSource/RA2_DIR
  // needed). A classic (retail) request never consults committed art: its decorations
  // are always the install's SHPs below.
  if (free) {
    const prop = loadHdProp(CLIENT_DIR, upper);
    if (prop) return sendSpriteAtlas(res, prop, params.get('format'));
    // No retail decoration SHPs in free mode: a prop without committed HD art is a
    // tolerant 404 (the client skips that decoration rather than failing the map load).
    return fail(res, 404, `no free prop art for '${upper}'`);
  }

  // 1. Retail terrain-object SHP (needs the mounted install).
  const src = getSource();
  const image = (src.imageStemFor(upper) || upper).toLowerCase();

  // Resolve the art with a cross-theater fallback. Terrain-object SHPs are neutral
  // decorations (trees/rocks/signs) stored with the theater extension (tree01.tem,
  // tree01.urb, ...). Some installs ship a theater's TILES but not that theater's
  // decoration SHPs (e.g. YR-centric installs carry temperate ground but not
  // temperate trees). Rather than leave the map barren, fall back to the SAME
  // object in a theater whose art IS present, pairing each candidate with its OWN
  // iso palette so the colours stay correct. The requested theater is always tried
  // first, so a complete install is byte-identical to the no-fallback behaviour.
  const order = [theater, ...TERRAINOBJ_FALLBACK_THEATERS.filter((t) => t !== theater)];
  for (const th of order) {
    const fileName = `${image}.${theaterArtExt(th)}`;
    if (!src.has(fileName)) continue;
    const shp = src.shp(fileName);
    const pal = src.palette(isoPaletteFor(th));
    const converted = convertShpToAtlas(fileName, shp, pal);
    return sendSpriteAtlas(res, converted, params.get('format'));
  }
  return fail(res, 404, `terrain object art not found for '${upper}' in any theater (tried ${order.join(', ')})`);
}

/**
 * Theater order for terrain-object art fallback. Decorations are theater-neutral
 * enough (trees, signs, poles) that borrowing another theater's SHP reads far
 * better than an empty cell. Urban ships the fullest set in the probed installs,
 * so it leads; snow/newurban/desert/lunar round it out.
 */
const TERRAINOBJ_FALLBACK_THEATERS: readonly string[] = [
  'temperate', 'urban', 'newurban', 'snow', 'desert', 'lunar',
];

// ---------------------------------------------------------------------------
// Transport helpers
// ---------------------------------------------------------------------------

/** Serialize a converted sprite into the binary (or PNG) transport. */
function sendSpriteAtlas(res: ServerResponse, s: ConvertedSprite, format: string | null): void {
  // format=img: raw PNG bytes with image/png content type, so a plain <img src>
  // (the sidebar cameo buttons) can load it directly. Single-frame atlases only
  // (cameos); the color plane IS the whole image.
  if (format === 'img') {
    const png = encodePng(s.colorRgba, s.atlasWidth, s.atlasHeight);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    return void res.end(Buffer.from(png.buffer, png.byteOffset, png.byteLength));
  }

  const frames = s.frames.map((f) => ({
    x: f.x, y: f.y, w: f.w, h: f.h, offsetX: f.offsetX, offsetY: f.offsetY,
  }));

  // Stage 3 metadata carried across the wire so the render layer can draw shadows
  // and animate infantry without re-reading the SHP/artmd.
  const anim = {
    ...(s.shadowFrameBase !== undefined ? { shadowFrameBase: s.shadowFrameBase } : {}),
    ...(s.sequence ? { sequence: s.sequence } : {}),
    ...(s.renderScale !== undefined && s.renderScale !== 1 ? { renderScale: s.renderScale } : {}),
  };

  // TURRET part (voxel vehicles with a separate turret): its atlas geometry + pivot
  // ride in the header exactly like the remap-mask convention; its color/mask planes
  // trail the body planes in the binary body (order: body color, body mask?, turret
  // color, turret mask?). Frames carry the same rect shape as the body frames.
  const t = s.turret;
  const turretFrames = t
    ? t.frames.map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h, offsetX: f.offsetX, offsetY: f.offsetY }))
    : undefined;

  if (format === 'png') {
    const color = encodePngDataUrl(s.colorRgba, s.atlasWidth, s.atlasHeight);
    const remap = s.maskRgba ? encodePngDataUrl(s.maskRgba, s.atlasWidth, s.atlasHeight) : undefined;
    const turretJson = t
      ? {
          turret: {
            frameCount: t.frameCount,
            spriteWidth: t.spriteWidth,
            spriteHeight: t.spriteHeight,
            atlasWidth: t.atlasWidth,
            atlasHeight: t.atlasHeight,
            pivot: t.pivot,
            frames: turretFrames,
            color: encodePngDataUrl(t.colorRgba, t.atlasWidth, t.atlasHeight),
            ...(t.maskRgba ? { remap: encodePngDataUrl(t.maskRgba, t.atlasWidth, t.atlasHeight) } : {}),
          },
        }
      : {};
    return sendJson(res, {
      kind: 'sprite',
      name: s.name,
      frameCount: s.frameCount,
      spriteWidth: s.spriteWidth,
      spriteHeight: s.spriteHeight,
      atlasWidth: s.atlasWidth,
      atlasHeight: s.atlasHeight,
      format: 'png',
      color,
      ...(remap ? { remap } : {}),
      ...(s.placeholder ? { placeholder: true } : {}),
      ...anim,
      ...turretJson,
      frames,
    });
  }

  const colorBytes = s.colorRgba.length;
  const maskBytes = s.maskRgba ? s.maskRgba.length : 0;
  const turretHeader = t
    ? {
        turret: {
          frameCount: t.frameCount,
          spriteWidth: t.spriteWidth,
          spriteHeight: t.spriteHeight,
          atlasWidth: t.atlasWidth,
          atlasHeight: t.atlasHeight,
          pivot: t.pivot,
          colorBytes: t.colorRgba.length,
          maskBytes: t.maskRgba ? t.maskRgba.length : 0,
          frames: turretFrames,
        },
      }
    : {};
  const header = {
    kind: 'sprite',
    name: s.name,
    frameCount: s.frameCount,
    spriteWidth: s.spriteWidth,
    spriteHeight: s.spriteHeight,
    atlasWidth: s.atlasWidth,
    atlasHeight: s.atlasHeight,
    format: 'rgba',
    colorBytes,
    maskBytes,
    ...(s.placeholder ? { placeholder: true } : {}),
    ...anim,
    ...turretHeader,
    frames,
  };
  const buffers: Uint8Array[] = [s.colorRgba];
  if (s.maskRgba) buffers.push(s.maskRgba);
  if (t) {
    buffers.push(t.colorRgba);
    if (t.maskRgba) buffers.push(t.maskRgba);
  }
  sendBinary(res, header, buffers);
}

/** Per-map terrain resolution coverage, surfaced so silent gaps are visible. */
export interface TerrainStats {
  readonly totalCells: number;
  readonly clearCells: number;
  readonly resolvedCells: number;
  readonly missCells: number;
  readonly distinctTiles: number;
  readonly packedTiles: number;
}

/** Serialize a converted terrain atlas into the binary (or PNG) transport. */
function sendTerrainAtlas(
  res: ServerResponse,
  theater: string,
  t: ReturnType<typeof convertTilesToAtlas>,
  format: string | null,
  stats: TerrainStats,
): void {
  const tiles = t.tiles.map((x) => ({
    tileIndex: x.tileIndex, subTile: x.subTile, x: x.x, y: x.y, w: x.w, h: x.h,
    anchorX: x.anchorX, anchorY: x.anchorY, height: x.height, rampType: x.rampType,
  }));

  if (format === 'png') {
    const atlas = encodePngDataUrl(t.atlasRgba, t.atlasWidth, t.atlasHeight);
    return sendJson(res, {
      kind: 'terrain', theater, tileWidth: t.tileWidth, tileHeight: t.tileHeight,
      atlasWidth: t.atlasWidth, atlasHeight: t.atlasHeight, format: 'png', atlas, tiles, stats,
    });
  }

  const header = {
    kind: 'terrain', theater, tileWidth: t.tileWidth, tileHeight: t.tileHeight,
    atlasWidth: t.atlasWidth, atlasHeight: t.atlasHeight, format: 'rgba',
    atlasBytes: t.atlasRgba.length, tiles, stats,
  };
  sendBinary(res, header, [t.atlasRgba]);
}

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

/**
 * Resolve a map (tileNum, subTile) to a decoded, packable terrain tile, or
 * `undefined` when it cannot be drawn (tileNum out of range, missing TMP file,
 * or an empty/out-of-range sub-tile). Shared so the resolution loop and its
 * coverage stats agree on exactly what "drawable" means.
 */
function resolveTile(
  src: AssetSource,
  slots: readonly { readonly file: string }[],
  tileNum: number,
  subTile: number,
): TerrainTileInput | undefined {
  if (tileNum < 0 || tileNum >= slots.length) return undefined;
  const slot = slots[tileNum]!;
  if (!src.has(slot.file)) return undefined;
  const tmp: TmpFile = src.tmp(slot.file);
  if (subTile < 0 || subTile >= tmp.tileCount) return undefined;
  const tile = tmp.getTile(subTile);
  if (!tile) return undefined;
  return tileInputFromTmp(tileNum, subTile, tile, tmp.tileWidth, tmp.tileHeight);
}

/** Open a map package from RA2_DIR by stem, returning the MapFile + theater. */
function openMap(src: AssetSource, name: string): { mapFile: MapFile; theater: string } {
  const stem = name.replace(/\.(mmx|yrm|map|mpr)$/i, '');
  const fileName = findMapFile(src.ra2Dir, stem);
  if (!fileName) throw new AssetError(`map not found in RA2_DIR: ${name}`, 404);
  const bytes = src.readTopLevel(fileName);
  const mapFile = MapFile.fromPackage(bytes, stem.toLowerCase());
  return { mapFile, theater: mapFile.theater };
}

/** Find a map package file in RA2_DIR whose stem matches (case-insensitive). */
function findMapFile(ra2Dir: string, stem: string): string | undefined {
  const wanted = stem.toLowerCase();
  let entries: string[];
  try {
    entries = readdirSync(ra2Dir);
  } catch {
    return undefined;
  }
  return entries.find((e) => {
    const m = /^(.*)\.(mmx|yrm|map|mpr)$/i.exec(e);
    return m ? m[1]!.toLowerCase() === wanted : false;
  });
}

/** Send a JSON response with the correct headers and 200 status. */
function sendJson(res: ServerResponse, body: unknown): void {
  const text = JSON.stringify(body);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(text);
}

/**
 * Send the binary transport: a single-line JSON header, a '\n', then the
 * concatenated binary buffers. Content-Type is application/octet-stream.
 */
function sendBinary(res: ServerResponse, header: unknown, buffers: readonly Uint8Array[]): void {
  const headerLine = JSON.stringify(header) + '\n';
  const headerBytes = new TextEncoder().encode(headerLine);
  let total = headerBytes.length;
  for (const b of buffers) total += b.length;
  const out = new Uint8Array(total);
  let p = 0;
  out.set(headerBytes, p); p += headerBytes.length;
  for (const b of buffers) { out.set(b, p); p += b.length; }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.end(Buffer.from(out.buffer, out.byteOffset, out.byteLength));
}

/** Send an error response as plain text with the given status. */
function fail(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(message);
}
