// Turn the runtime asset shapes (SpriteAtlas / TerrainTileSet) into three.js
// textures the scene layers sample from.
//
// TEAM COLOR STRATEGY (documented choice: CANVAS PRE-TINT, not a shader)
// ---------------------------------------------------------------------
// The asset format carries team color as a SEPARATE grayscale remap MASK aligned
// to the color atlas (see assets/types.ts SpriteAtlas). We realize per-player tint
// by baking one PRE-TINTED texture per (atlas, houseColor) the first time it's
// needed, using the same lerp the loader's drawSpriteFrame documents:
//   finalRGB = lerp(houseDark, houseLight, mask/255) where maskAlpha>0.
// Rationale over a shader: (a) there are only a handful of players, so a small
// tinted-texture cache is cheap and avoids a custom ShaderMaterial per sprite;
// (b) it keeps the draw path plain textured quads (MeshBasicMaterial) which the
// orthographic scene batches trivially; (c) the untinted color atlas already looks
// correct-ish (neutral gray ramp) so unowned/neutral art needs no bake at all.
// The bake is pure CPU canvas work done once and memoized in TextureCache.

import * as THREE from 'three';
import type { HouseColor, ImagePixels, TerrainTileSet } from '../assets/types.js';

/** RGB triple, 0..255. */
export type Rgb = readonly [number, number, number];

/**
 * The minimal shape the tint/texture cache needs: a unique name plus a color plane
 * and an optional remap mask. Both a full {@link SpriteAtlas} and a voxel vehicle's
 * separate turret atlas (wrapped with a derived name) satisfy this, so both share
 * one texture-cache + tint path.
 */
export interface TintableAtlas {
  readonly name: string;
  readonly color: ImagePixels;
  readonly remap?: ImagePixels;
}

/**
 * Build a THREE.DataTexture straight from an RGBA {@link ImagePixels} plane. The
 * bytes are used as-is (straight, un-premultiplied RGBA). Nearest filtering keeps
 * the pixel art crisp; flipY is disabled so atlas frame rects match the source
 * top-left origin the format documents.
 */
export function textureFromRgba(img: ImagePixels): THREE.DataTexture {
  if (img.format !== 'rgba' || !img.bytes) {
    throw new Error('textureFromRgba: expected an rgba ImagePixels with bytes');
  }
  // Copy into a fresh ArrayBuffer-backed Uint8Array (DataTexture wants an owned,
  // non-shared buffer; the source may be a subarray view of a larger transport buffer).
  const data: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(img.bytes.length));
  data.set(img.bytes);
  const tex = new THREE.DataTexture(data, img.width, img.height, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Interpolate a house-color ramp position (0..255) between dark and light. */
function rampLerp(house: HouseColor, mask: number): Rgb {
  const t = mask / 255;
  return [
    Math.round(house.dark[0] + (house.light[0] - house.dark[0]) * t),
    Math.round(house.dark[1] + (house.light[1] - house.dark[1]) * t),
    Math.round(house.dark[2] + (house.light[2] - house.dark[2]) * t),
  ];
}

/**
 * Produce the RGBA bytes for a sprite atlas' COLOR plane with its remap pixels
 * recolored to a house color. Non-remap pixels (mask alpha 0, or no mask at all)
 * are copied verbatim. Pure function over bytes — no canvas/DOM — so it is unit
 * testable and reused by {@link tintedSpriteTexture}.
 */
export function bakeTintedRgba(atlas: TintableAtlas, house: HouseColor): Uint8Array<ArrayBuffer> {
  const color = atlas.color;
  if (color.format !== 'rgba' || !color.bytes) {
    throw new Error('bakeTintedRgba: color plane must be rgba with bytes');
  }
  const src = color.bytes;
  const out = new Uint8Array(new ArrayBuffer(src.length));
  out.set(src);
  const mask = atlas.remap?.bytes;
  if (!mask) return out; // no remap pixels: identical to the color plane
  for (let i = 0; i < out.length; i += 4) {
    if (mask[i + 3]! > 0) {
      const [r, g, b] = rampLerp(house, mask[i]!);
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      // alpha preserved from the color plane
    }
  }
  return out;
}

/** Build a tinted DataTexture for a sprite atlas + house color. */
export function tintedSpriteTexture(atlas: TintableAtlas, house: HouseColor): THREE.DataTexture {
  const bytes = bakeTintedRgba(atlas, house);
  const tex = new THREE.DataTexture(bytes, atlas.color.width, atlas.color.height, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Memoizes GPU textures so each atlas is uploaded once and each (atlas, player)
 * tint is baked once. Keyed by atlas NAME + player index — the caller guarantees a
 * name uniquely identifies an atlas for the session. Dispose releases every
 * texture. FLOATS/OBJECTS fine here: pure draw-time cache, no sim state.
 */
export class TextureCache {
  private readonly untinted = new Map<string, THREE.Texture>();
  private readonly tinted = new Map<string, THREE.Texture>();
  private readonly terrain = new Map<string, THREE.Texture>();

  /** The plain (neutral-ramp) color texture for a sprite atlas. */
  spriteColor(atlas: TintableAtlas): THREE.Texture {
    let t = this.untinted.get(atlas.name);
    if (!t) {
      t = textureFromRgba(atlas.color);
      this.untinted.set(atlas.name, t);
    }
    return t;
  }

  /**
   * The house-tinted texture for a sprite atlas + player. When the atlas has no
   * remap mask the untinted color texture is returned (tinting is a no-op), so
   * neutral/unremappable art shares one upload across all players.
   */
  spriteTinted(atlas: TintableAtlas, player: number, house: HouseColor): THREE.Texture {
    if (!atlas.remap?.bytes) return this.spriteColor(atlas);
    const key = `${atlas.name}#${player}`;
    let t = this.tinted.get(key);
    if (!t) {
      t = tintedSpriteTexture(atlas, house);
      this.tinted.set(key, t);
    }
    return t;
  }

  /** The terrain atlas texture (one per tile set, keyed by theater). */
  terrainAtlas(set: TerrainTileSet): THREE.Texture {
    let t = this.terrain.get(set.theater);
    if (!t) {
      t = textureFromRgba(set.atlas);
      this.terrain.set(set.theater, t);
    }
    return t;
  }

  /** Release every cached GPU texture. */
  dispose(): void {
    for (const t of this.untinted.values()) t.dispose();
    for (const t of this.tinted.values()) t.dispose();
    for (const t of this.terrain.values()) t.dispose();
    this.untinted.clear();
    this.tinted.clear();
    this.terrain.clear();
  }
}
