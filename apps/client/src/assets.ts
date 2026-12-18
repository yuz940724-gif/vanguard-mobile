import {resource, packaged} from './pack.js';
// Build the @vanguard/render RendererAssets bundle from the dev asset server.
//
// Pulls: the theater terrain tile set, one sprite atlas per slice techno (so the
// entity layer can resolve a type NAME to its art), and a per-player house-color
// ramp. All fetched over the Stage-1 /assets endpoints; nothing is bundled.
//
// This module lives on the RENDER side of the determinism wall — floats/DOM fine.

import {
  fetchSpriteAtlas,
  fetchTerrainTileSet,
  type RendererAssets,
  VEHICLE_32_FACING_LAYOUT,
  type EntityTypeInfo,
  type PropInstance,
  type TerrainTileSet,
  type HouseColor,
  type SpriteAtlas,
  type TerrainMapView,
  type EffectArt,
  type EffectArtBundle,
  type DamageDecalArt,
} from '@vanguard/render';
import type { SimGameRules } from '@vanguard/sim';
import type { LoadedMap } from './net.js';
import { coerceMap } from './menuParams.js';

/**
 * Per-player house colors (remap ramp endpoints). Player 0 = Soviet red, player 1
 * = a blue foe, then a small ramp for extra slots. Straight 8-bit RGB dark->light.
 */
const HOUSE_COLORS: readonly HouseColor[] = [
  { dark: [90, 0, 0], light: [255, 64, 64] }, // red   (player 0)
  { dark: [0, 24, 96], light: [80, 140, 255] }, // blue  (player 1)
  { dark: [0, 72, 0], light: [72, 220, 72] }, // green (player 2)
  { dark: [96, 72, 0], light: [255, 216, 64] }, // yellow(player 3)
];

/** Resolve a player index to its house color (wraps for extra players). */
export function houseColorFor(player: number): HouseColor {
  const idx = ((player % HOUSE_COLORS.length) + HOUSE_COLORS.length) % HOUSE_COLORS.length;
  return HOUSE_COLORS[idx]!;
}

/**
 * True when the FREE (Original) asset mode is active: `?assets=free` in the page URL,
 * or a server that FORCES free mode (no install mounted — {@link registerFreeMaps} ran).
 * This is the ONE client-side switch deciding which art family is fetched: free fetches
 * committed/original art, classic (an install, no flag) fetches PURE retail install art.
 * No other URL param may mix committed art into a classic match.
 */
export function freeAssetsEnabled(): boolean {
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  return params.get('assets') === 'free' || freeMaps !== undefined;
}

/**
 * Fetch one techno's sprite atlas, tolerating a per-type failure (returns undefined).
 *
 * FREE mode ONLY: first try the committed (AI-generated) building art at
 * `/assets/sprite/hd/<type>`; a hit replaces the idle sprite (it carries a
 * `renderScale` so it draws at the same iso footprint). Buildings without committed art
 * — and all units — 404 that route and fall through to the techno route. In CLASSIC
 * mode the committed route is never requested, so every sprite is pure retail SHP art.
 */
async function tryFetchAtlas(typeName: string, theater: string): Promise<SpriteAtlas | undefined> {
  if (packaged()) return fetchSpriteAtlas(await resource('sprite/techno/'+typeName));
  if (freeAssetsEnabled()) {
    try {
      return await fetchSpriteAtlas(`/assets/sprite/hd/${typeName}`);
    } catch {
      // No committed art for this type (unit, or building not yet generated) -> techno route.
    }
  }
  try {
    return await fetchSpriteAtlas(`/assets/sprite/techno/${typeName}?theater=${encodeURIComponent(theater)}`);
  } catch (err) {
    console.warn(`sprite for ${typeName} unavailable: ${(err as Error).message}`);
    return undefined;
  }
}

/**
 * Fetch a building's one-shot BUILDUP atlas, tolerating a miss (returns undefined
 * so the building simply appears). The `*MK` buildup SHPs resolve via the server's
 * cross-theater fallback (the probed install lacks the temperate ones but ships the
 * urban nu*mk variants), so the slice buildings DO serve a real buildup atlas today.
 * A 404 is still tolerated silently for any building whose SHP no theater ships.
 */
async function tryFetchBuildup(typeName: string, theater: string): Promise<SpriteAtlas | undefined> {
  if(packaged()) return undefined;
  try {
    return await fetchSpriteAtlas(`/assets/sprite/buildup/${typeName}?theater=${encodeURIComponent(theater)}`);
  } catch {
    return undefined;
  }
}

/**
 * Fetch a building's looping active-anim atlas (`<image>_A`: power-plant hum,
 * radar-dish rotation, con-yard cranes), tolerating a miss (returns undefined so
 * the building renders its static body only — many structures have no anim art).
 */
async function tryFetchIdleAnim(typeName: string, theater: string): Promise<SpriteAtlas | undefined> {
  if(packaged()) return undefined;
  try {
    return await fetchSpriteAtlas(`/assets/sprite/anim/${typeName}?which=a&theater=${encodeURIComponent(theater)}`);
  } catch {
    return undefined;
  }
}

/**
 * Fetch one terrain-object type's atlas (tree/rock/prop), tolerating a per-type
 * miss (the art may be absent for a theater; returns undefined so the decoration
 * is simply skipped rather than failing the whole map load).
 */
async function tryFetchTerrainObj(type: string, theater: string): Promise<SpriteAtlas | undefined> {
  if(packaged()) return fetchSpriteAtlas(await resource('terrainobj/'+type));
  try {
    return await fetchSpriteAtlas(`/assets/terrainobj/${encodeURIComponent(type)}?theater=${encodeURIComponent(theater)}`);
  } catch {
    return undefined;
  }
}

/**
 * Build the static prop instances for a map's terrain objects: fetch one atlas per
 * DISTINCT type (in parallel), then place one {@link PropInstance} per object at
 * its cell, carrying the cell's height level so props sit on raised ground. Types
 * whose art is unavailable are dropped (logged once with a count).
 */
async function buildProps(map: LoadedMap): Promise<PropInstance[]> {
  const distinct = [...new Set(map.terrainObjects.map((o) => o.type.toUpperCase()))];
  const entries = await Promise.all(
    distinct.map(async (t) => [t, await tryFetchTerrainObj(t, map.theater)] as const),
  );
  const atlases = new Map<string, SpriteAtlas>();
  for (const [t, a] of entries) if (a) atlases.set(t, a);

  const missing = distinct.filter((t) => !atlases.has(t));
  if (missing.length > 0) {
    console.info(`[terrain] ${missing.length}/${distinct.length} terrain-object types have no art this theater: ${missing.join(', ')}`);
  }

  const props: PropInstance[] = [];
  for (const o of map.terrainObjects) {
    const atlas = atlases.get(o.type.toUpperCase());
    if (!atlas) continue;
    const idx = o.y * map.width + o.x;
    const heightLevel = map.heightLevel[idx] ?? 0;
    props.push({ atlas, cellX: o.x, cellY: o.y, heightLevel });
  }
  return props;
}

/**
 * Combat-VFX effect specs (Stage 2): the logical effect name -> its dev-server
 * endpoint + the wall-clock ms each frame is held. Explosions animate at ~50ms
 * (20fps), the muzzle flash faster (~35ms) so it reads as a quick pop. The frame
 * COUNT comes from the fetched atlas (its colour frames), not hard-coded here.
 */
const EFFECT_SPECS: readonly { key: keyof EffectArtBundle; name: string; msPerFrame: number }[] = [
  { key: 'flash', name: 'flash', msPerFrame: 35 },
  { key: 'impactSmall', name: 'impactSmall', msPerFrame: 45 },
  { key: 'impactLarge', name: 'impactLarge', msPerFrame: 50 },
  { key: 'explosionBig', name: 'explosionBig', msPerFrame: 55 },
];

/**
 * The number of COLOUR (drawable) frames in an effect atlas: its shadow-half base
 * when present (RA2 SHPs store shadows as the second half), else the full frame
 * count. Effects are linear anims whose colour frames are the first half.
 */
export function effectColorFrameCount(atlas: SpriteAtlas): number {
  return atlas.shadowFrameBase ?? atlas.frameCount;
}

/**
 * Fetch the combat-VFX effect atlases (muzzle flash, impacts, explosions) and wrap
 * each as an {@link EffectArt}. Every fetch is tolerant: a missing SHP (older/partial
 * install) yields an absent bundle entry, so that effect kind simply does not draw
 * rather than failing the whole load. Returns the assembled bundle (possibly empty).
 */
async function buildEffectBundle(): Promise<EffectArtBundle> {
  const entries = await Promise.all(
    EFFECT_SPECS.map(async (spec) => {
      try {
        const atlas = await fetchSpriteAtlas(packaged()?await resource('sprite/effect/'+spec.name):`/assets/sprite/effect/${spec.name}`);
        const art: EffectArt = {
          atlas,
          frameCount: effectColorFrameCount(atlas),
          msPerFrame: spec.msPerFrame,
        };
        return [spec.key, art] as const;
      } catch (err) {
        console.info(`[vfx] effect '${spec.name}' unavailable: ${(err as Error).message}`);
        return [spec.key, undefined] as const;
      }
    }),
  );
  const bundle: Record<string, EffectArt> = {};
  for (const [key, art] of entries) if (art) bundle[key] = art;
  const present = Object.keys(bundle);
  console.info(`[vfx] effect art present: ${present.length > 0 ? present.join(', ') : '(none)'}`);
  return bundle as EffectArtBundle;
}

/** How many distinct marks the committed damage-decal sheet packs (a 2x2 grid). */
const DAMAGE_DECAL_MARKS = 4;
/** The committed procedural damage-decal sheet (original AI art), served statically. */
const DAMAGE_DECAL_URL = '/chrome/damage.png';

/**
 * Load the committed damage-decal sheet (`public/chrome/damage.png`) into a
 * house-neutral {@link SpriteAtlas} the entity layer stamps over damaged HD buildings.
 * The sheet is one image; the render layer subdivides it into a uniform grid of
 * {@link DAMAGE_DECAL_MARKS} marks itself (a single full-image frame is enough here).
 * Tolerant: any failure (missing PNG, no canvas) yields undefined so damaged buildings
 * simply show no decals rather than breaking the whole load.
 */
async function buildDamageDecals(): Promise<DamageDecalArt | undefined> {
  try {
    const res = await fetch(packaged()?'./damage.png':DAMAGE_DECAL_URL);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(bmp, 0, 0);
    const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
    const atlas: SpriteAtlas = {
      name: 'decal:damage',
      frameCount: 1,
      spriteWidth: bmp.width,
      spriteHeight: bmp.height,
      color: { format: 'rgba', width: bmp.width, height: bmp.height, bytes: new Uint8Array(img.data.buffer.slice(0)) },
      frames: [{ x: 0, y: 0, w: bmp.width, h: bmp.height, offsetX: 0, offsetY: 0 }],
    };
    return { atlas, markCount: DAMAGE_DECAL_MARKS };
  } catch (err) {
    console.info(`[decal] damage decal sheet unavailable: ${(err as Error).message}`);
    return undefined;
  }
}

/** The render-assets bundle plus the raw tile set (kept for HUD/debug). */
export interface ClientAssets {
  readonly renderAssets: RendererAssets;
  readonly terrain: TerrainTileSet;
}

/**
 * Build the full renderer asset bundle. Fetches the terrain tile set for the map's
 * theater and a sprite atlas for every building + unit in the rules, then assembles
 * a `typeInfo` resolver keyed by canonical type name. Buildings carry their
 * foundation + maxHp from the rules; units carry maxHp (facing layout defaults).
 */
export async function buildClientAssets(
  rules: SimGameRules,
  map: LoadedMap,
): Promise<ClientAssets> {
  const terrain = await fetchTerrainTileSet(
    packaged()?await resource('terrain/'+map.theater):`/assets/terrain/${encodeURIComponent(map.theater)}?map=${encodeURIComponent(currentMapName())}`,
  );

  // Surface terrain coverage ONCE so a silent pipeline regression (tiles that
  // fail to resolve and render as black gaps) is visible in the console.
  const st = terrain.stats;
  if (st) {
    const nonClear = st.totalCells - st.clearCells;
    const pct = nonClear > 0 ? (100 * st.resolvedCells) / nonClear : 100;
    const line =
      `terrain '${currentMapName()}' (${terrain.theater}): ${st.resolvedCells}/${nonClear} ` +
      `ground cells resolved (${pct.toFixed(2)}%), ${st.missCells} missed, ` +
      `${st.packedTiles} tiles packed`;
    if (st.missCells > 0 || pct < 99) console.warn(`[terrain] ${line}`);
    else console.info(`[terrain] ${line}`);
  }

  // Fetch every slice techno's atlas in parallel.
  const buildingNames = [...rules.buildings.keys()];
  const unitNames = [...rules.units.keys()];
  const atlasEntries = await Promise.all(
    [...buildingNames, ...unitNames].map(async (name) => [name, await tryFetchAtlas(name, map.theater)] as const),
  );
  const atlases = new Map<string, SpriteAtlas>();
  for (const [name, atlas] of atlasEntries) if (atlas) atlases.set(name, atlas);

  // Fetch each building's one-shot buildup atlas in parallel (absent art -> skip,
  // building appears directly). Only buildings have buildups.
  const buildupEntries = await Promise.all(
    buildingNames.map(async (name) => [name, await tryFetchBuildup(name, map.theater)] as const),
  );
  const buildups = new Map<string, SpriteAtlas>();
  for (const [name, atlas] of buildupEntries) if (atlas) buildups.set(name, atlas);
  if (buildups.size > 0) {
    console.info(`[anim] buildup art present for ${buildups.size}/${buildingNames.length} building types`);
  }

  // Fetch each building's looping active-anim overlay in parallel (absent art ->
  // static body only). Frames share the body's canvas + offsets, so the overlay
  // composites in place with no extra positioning.
  const idleAnimEntries = await Promise.all(
    buildingNames.map(async (name) => [name, await tryFetchIdleAnim(name, map.theater)] as const),
  );
  const idleAnims = new Map<string, SpriteAtlas>();
  for (const [name, atlas] of idleAnimEntries) if (atlas) idleAnims.set(name, atlas);
  if (idleAnims.size > 0) {
    console.info(`[anim] idle anim art present for ${idleAnims.size}/${buildingNames.length} building types`);
  }

  const typeInfo = (typeName: string): EntityTypeInfo | undefined => {
    const key = typeName.toUpperCase();
    const atlas = atlases.get(key);
    if (!atlas) return undefined;
    const b = rules.buildings.get(key);
    if (b) {
      const buildupAtlas = buildups.get(key);
      const idleAnimAtlas = idleAnims.get(key);
      return {
        atlas,
        isBuilding: true,
        foundation: { w: b.foundation.w, h: b.foundation.h },
        maxHp: b.strength,
        // ~15fps buildup at the sim's 15 tps => 1 render tick per buildup frame.
        ...(buildupAtlas ? { buildup: { atlas: buildupAtlas, ticksPerFrame: 1 } } : {}),
        // Slow the looping active anim to ~4fps so the power-plant hum / radar
        // sweep reads as ambient motion rather than a strobe.
        ...(idleAnimAtlas ? { idleAnim: { atlas: idleAnimAtlas, ticksPerFrame: 4 } } : {}),
      };
    }
    const u = rules.units.get(key);
    if (u) {
      // Prerendered VXL vehicles ship 32 body facings; a straight 32-facing
      // layout maps the unit's facing to its frame. Non-32-frame unit art (or a
      // 1-frame placeholder fallback) keeps the default layout.
      const facingLayout =
        atlas.frameCount === VEHICLE_32_FACING_LAYOUT.facings ? VEHICLE_32_FACING_LAYOUT : undefined;
      return {
        atlas,
        isBuilding: false,
        maxHp: u.strength,
        ...(facingLayout ? { facingLayout } : {}),
        // A harvester carries cargo pips when selected (see render entities.ts drawCargoPips):
        // thread its harvester flag + carry capacity from the rules so the render layer can size
        // the pip row. Non-harvesters leave both off (falsey).
        ...(u.isHarvester ? { isHarvester: true, harvesterCapacity: u.harvesterCapacity ?? 0 } : {}),
      };
    }
    return undefined;
  };

  const view: TerrainMapView = {
    width: map.width,
    height: map.height,
    cells: map.sim.cells,
    tileNum: map.tileNum,
    subTile: map.subTile,
    heightLevel: map.heightLevel,
    oreByCell: map.oreByCell,
  };

  // Static neutral decorations (trees/rocks/signs). Fetched in parallel with a
  // graceful per-type skip so a theater missing some art still loads the map.
  const props = await buildProps(map);
  if (map.terrainObjects.length > 0) {
    console.info(`[terrain] placed ${props.length}/${map.terrainObjects.length} terrain objects`);
  }

  // Combat-VFX effect art (muzzle flash / impacts / explosions). Tolerant of a
  // missing SHP (skips that effect). Independent of the map, so it loads in parallel.
  // The damage-decal sheet loads alongside it (committed art, no RA2_DIR needed).
  const [effects, damageDecals] = await Promise.all([buildEffectBundle(), buildDamageDecals()]);

  const renderAssets: RendererAssets = {
    terrain,
    typeInfo,
    houseColor: houseColorFor,
    map: view,
    props,
    effects,
    ...(damageDecals ? { damageDecals } : {}),
  };
  return { renderAssets, terrain };
}

/**
 * FREE-mode map allow-list, registered by boot ({@link registerFreeMaps}) after it reads
 * `/assets/maps`. Undefined in a retail build, where {@link currentMapName} keeps clamping to
 * the static MENU_MAPS. When set, the committed original stems are the accepted set (and their
 * default is the fallback) so a selected free map is honoured by its exact stem.
 */
let freeMaps: { stems: readonly string[]; default: string } | undefined;

/**
 * Register the server's FREE map stems + default (called once at boot in free mode). Retail
 * never calls this, so {@link currentMapName} is byte-identical to before in an install build.
 */
export function registerFreeMaps(stems: readonly string[], defaultStem: string): void {
  freeMaps = { stems, default: defaultStem };
}

/**
 * The map stem currently selected (from ?map=), CLAMPED to a known map stem. An
 * unknown `?map=` (typo, stale link, or a map the server would 404) falls back to
 * Dustbowl — the same clamp the menu applies — with a one-time console.warn, so a
 * deep link like `?map=BadMap` boots the fallback map instead of dying on a fatal
 * "Failed to load assets". Sharing coerceMap keeps the two entry points identical.
 *
 * FREE MODE: once {@link registerFreeMaps} has run, the accepted set is the committed original
 * stems and the fallback is their default — so a free map (e.g. `provinggrounds`) is honoured
 * exactly rather than clamped to a retail stem.
 */
export function currentMapName(): string {
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  const raw = params.get('map');
  const coerced = freeMaps ? coerceMap(raw, freeMaps.stems, freeMaps.default) : coerceMap(raw);
  if (raw !== null && raw !== coerced) {
    console.warn(`[map] unknown map '${raw}' in ?map=; falling back to '${coerced}'`);
  }
  return coerced;
}
