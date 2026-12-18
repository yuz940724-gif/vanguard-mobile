import {packed, packaged} from './pack.js';
const getFile = (url:string)=>packaged()?packed(url):fetch(url);
// Client-side fetchers for the dev asset server's JSON endpoints (rules + map).
//
// The binary sprite/terrain transports have their own decoders in
// @vanguard/render (fetchSpriteAtlas / fetchTerrainTileSet). This module covers
// the plain-JSON routes and rebuilds the Maps/typed arrays the sim needs from the
// wire's plain objects (see apps/client/dev/serialize.ts for the producer side).

import type {
  SimGameRules,
  SimBuildingDef,
  SimUnitDef,
  SimGeneralRules,
  SimWeaponDef,
  SimWarheadDef,
  SimProjectileDef,
  SimMapData,
} from '@vanguard/sim';
import { parseIni, AiDb } from '@vanguard/formats';

/** The JSON shape the /assets/rules route serves (Maps flattened to records). */
interface WireRules {
  general: SimGeneralRules;
  buildings: Record<string, SimBuildingDef>;
  units: Record<string, SimUnitDef>;
  weapons: Record<string, SimWeaponDef>;
  warheads: Record<string, SimWarheadDef>;
  projectiles: Record<string, SimProjectileDef>;
}

/** A neutral map decoration from the map's [Terrain] section. */
export interface WireTerrainObject {
  type: string;
  x: number;
  y: number;
}

/** The JSON shape the /assets/map route serves. */
export interface WireMap {
  width: number;
  height: number;
  cells: number[];
  oreByCell: number[];
  theater: string;
  tileNum: number[];
  subTile: number[];
  heightLevel: number[];
  startWaypoints: { number: number; x: number; y: number }[];
  terrain: WireTerrainObject[];
}

/** The map data the client keeps: sim inputs + render grids + spawn points. */
export interface LoadedMap {
  /** Sim passability grid + dimensions (feeds createWorld). */
  readonly sim: SimMapData;
  /** Per-cell ore bails (feeds World oreByCell). */
  readonly oreByCell: Uint16Array;
  readonly width: number;
  readonly height: number;
  readonly theater: string;
  /** Per-cell terrain template id (render), row-major. */
  readonly tileNum: Uint16Array;
  readonly subTile: Uint8Array;
  readonly heightLevel: Uint8Array;
  /** Player start waypoints, decoded game-cell coords. */
  readonly waypoints: { readonly number: number; readonly x: number; readonly y: number }[];
  /** Neutral map decorations (trees/rocks/props) with their game cells. */
  readonly terrainObjects: readonly WireTerrainObject[];
}

/** Rebuild the sim's `SimGameRules` (Map-keyed) from the wire's record shapes. */
function rebuildRules(w: WireRules): SimGameRules {
  const toMap = <V>(rec: Record<string, V>): Map<string, V> => new Map(Object.entries(rec));
  return {
    general: w.general,
    buildings: toMap(w.buildings),
    units: toMap(w.units),
    weapons: toMap(w.weapons),
    warheads: toMap(w.warheads),
    projectiles: toMap(w.projectiles),
  };
}

/** Fetch + rebuild the Soviet-slice `SimGameRules` from `/assets/rules`. */
export async function fetchRules(): Promise<SimGameRules> {
  const res = await getFile('/assets/rules');
  if (!res.ok) {
    throw new Error(`rules fetch failed (${res.status}): ${await res.text().catch(() => res.statusText)}`);
  }
  return rebuildRules((await res.json()) as WireRules);
}

/**
 * The audio manifest the /assets/audio/manifest route serves: logical game events
 * mapped to resolvable sound NAMES the client feeds back to /assets/audio/<name>.
 */
export interface AudioManifest {
  /**
   * EVA logical event (ConstructionComplete, UnitReady, LowPower, UnitLost, BaseUnderAttack,
   * and the match-end Victory / Defeat lines) -> speech WAV stem. Only events whose speech
   * resolved in the mounted audio are present.
   */
  readonly eva: Record<string, string>;
  /** Techno id (E2/HTNK/SMCV/HARV) -> its select/move voice sound names. */
  readonly units: Record<string, { select?: string; move?: string }>;
  /** Weapon id -> its report sound name (for ShotFired report SFX). */
  readonly weapons: Record<string, string>;
  /** Effect key (impactSmall/impactLarge/explosionBig) -> sound name. */
  readonly effects: Record<string, string>;
  /** The looping music theme stem, or '' when the install ships none. */
  readonly music: string;
}

/** Fetch the audio manifest from `/assets/audio/manifest`. */
export async function fetchAudioManifest(): Promise<AudioManifest> {
  const res = await getFile('/assets/audio/manifest');
  if (!res.ok) {
    throw new Error(
      `audio manifest fetch failed (${res.status}): ${await res.text().catch(() => res.statusText)}`,
    );
  }
  return (await res.json()) as AudioManifest;
}

/** The map-picker source the `/assets/maps` route serves (see the plugin sendMapsList). */
export interface AssetMaps {
  /** True when the server is in FREE mode (no RA2 install); false for a retail install. */
  readonly free: boolean;
  /** In free mode, the committed original map stems (menu order); empty in retail. */
  readonly maps: string[];
  /** In free mode, the default/fallback stem; null in retail. */
  readonly default: string | null;
  /** Whether the dev server has an RA2 install mounted (Classic mode possible). */
  readonly installAvailable: boolean;
  /** The committed original map stems — ALWAYS present, so the menu's asset-mode selector can
   * swap the picker between MENU_MAPS and these without a second request. */
  readonly freeMaps: string[];
  /** The default free stem (first committed if unset); null only when nothing is committed. */
  readonly freeDefault: string | null;
}

/**
 * Fetch the menu's map list from `/assets/maps`. In free mode this is the committed original
 * stems + default so the start menu can offer them by name; in retail `free:false` (the client
 * keeps its static MENU_MAPS). Tolerant: any failure resolves to a retail-shaped default so the
 * menu always falls back to MENU_MAPS rather than breaking the start screen.
 */
export async function fetchAssetMaps(): Promise<AssetMaps> {
  try {
    const res = await getFile('/assets/maps');
    if (!res.ok) return { free: false, maps: [], default: null, installAvailable: true, freeMaps: [], freeDefault: null };
    const m = (await res.json()) as Partial<AssetMaps>;
    const strs = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
    return {
      free: m.free === true,
      maps: strs(m.maps),
      default: typeof m.default === 'string' ? m.default : null,
      // Older servers omit these; default to "install available, no free maps" so the menu
      // degrades to the retail-only picker instead of a dead Original mode.
      installAvailable: m.installAvailable !== false,
      freeMaps: strs(m.freeMaps),
      freeDefault: typeof m.freeDefault === 'string' ? m.freeDefault : null,
    };
  } catch {
    return { free: false, maps: [], default: null, installAvailable: true, freeMaps: [], freeDefault: null };
  }
}

/** Fetch the raw aimd.ini text from `/assets/ai` and rebuild the bot's AiDb. */
export async function fetchAiDb(): Promise<AiDb> {
  const res = await getFile('/assets/ai');
  if (!res.ok) {
    throw new Error(`ai fetch failed (${res.status}): ${await res.text().catch(() => res.statusText)}`);
  }
  const { aimd } = (await res.json()) as { aimd: string };
  return AiDb.build(parseIni(aimd));
}

/** Terrain passability code for a walkable cell (mirrors @vanguard/sim Terrain.Clear). */
const TERRAIN_CLEAR = 0;
/** Blocked passability code (mirrors @vanguard/sim Terrain.Blocked). */
const TERRAIN_BLOCKED = 1;

/**
 * Densify the approximate passability grid so multi-cell building footprints fit.
 *
 * WHY: toSimMap's Stage-1 passability marks a game cell Clear only where an
 * IsoMapPack ground tile is present. A handful of interior cells can still be
 * genuinely clear (the map's clear/empty sentinels) or fall in the seam between
 * two adjacent ground tiles, leaving a 1-cell hole that would block a footprint.
 * We fill those interior gaps: a Blocked cell becomes Clear when >=2 of its 4
 * orthogonal neighbors are Clear (an interior hole), while genuine off-map
 * exterior (0-1 clear neighbors) stays Blocked. This is a RENDER/CLIENT-SIDE
 * setup step over the map inputs — it never touches the sim's projection and
 * keeps the sandbox playable until the real tile-land-type passability pass lands
 * (documented FIDELITY in toSimMap).
 */
export function densifyPassability(cells: Uint8Array, width: number, height: number): Uint8Array {
  const out = Uint8Array.from(cells);
  const clear = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] === TERRAIN_CLEAR;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (cells[y * width + x] === TERRAIN_CLEAR) continue;
      let n = 0;
      if (clear(x - 1, y)) n++;
      if (clear(x + 1, y)) n++;
      if (clear(x, y - 1)) n++;
      if (clear(x, y + 1)) n++;
      if (n >= 2) out[y * width + x] = TERRAIN_CLEAR;
    }
  }
  return out;
}

/**
 * Re-block terrain-object cells in a passability grid (mutates + returns it).
 * Called AFTER {@link densifyPassability}: trees/rocks are solid obstacles and the
 * footprint-fitting hole-filler must not re-open them. Out-of-grid objects are
 * ignored. Pure over the grid — unit tested.
 */
export function blockTerrainObjectCells(
  cells: Uint8Array,
  width: number,
  height: number,
  objects: readonly WireTerrainObject[],
): Uint8Array {
  for (const o of objects) {
    if (o.x >= 0 && o.y >= 0 && o.x < width && o.y < height) {
      cells[o.y * width + o.x] = TERRAIN_BLOCKED;
    }
  }
  return cells;
}

/** Fetch + decode a map by stem name from `/assets/map/<name>`. */
export async function fetchMap(name: string): Promise<LoadedMap> {
  const res = await getFile(`/assets/map/${encodeURIComponent(name)}`);
  if (!res.ok) {
    throw new Error(`map '${name}' fetch failed (${res.status}): ${await res.text().catch(() => res.statusText)}`);
  }
  const w = (await res.json()) as WireMap;
  const terrainObjects = w.terrain ?? [];
  const cells = blockTerrainObjectCells(
    densifyPassability(Uint8Array.from(w.cells), w.width, w.height),
    w.width,
    w.height,
    terrainObjects,
  );
  return {
    sim: { width: w.width, height: w.height, cells },
    oreByCell: Uint16Array.from(w.oreByCell),
    width: w.width,
    height: w.height,
    theater: w.theater,
    tileNum: Uint16Array.from(w.tileNum),
    subTile: Uint8Array.from(w.subTile),
    heightLevel: Uint8Array.from(w.heightLevel),
    waypoints: w.startWaypoints,
    terrainObjects,
  };
}
