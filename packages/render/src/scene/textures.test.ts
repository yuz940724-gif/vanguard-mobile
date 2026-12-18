import { describe, it, expect } from 'vitest';
import { bakeTintedRgba } from './textures.js';
import type { HouseColor, SpriteAtlas } from '../assets/types.js';

/** Build a 2x1 RGBA atlas: pixel 0 is a plain color, pixel 1 is a remap pixel. */
function makeAtlas(maskValue: number, maskAlpha: number): SpriteAtlas {
  const color = new Uint8Array([
    10, 20, 30, 255, // pixel 0: verbatim color
    99, 99, 99, 255, // pixel 1: neutral-ramp gray, to be replaced by tint
  ]);
  const remap = new Uint8Array([
    0, 0, 0, 0, // pixel 0: no remap (alpha 0)
    maskValue, 0, 0, maskAlpha, // pixel 1: ramp position maskValue
  ]);
  return {
    name: 'test.shp',
    frameCount: 1,
    spriteWidth: 2,
    spriteHeight: 1,
    color: { format: 'rgba', width: 2, height: 1, bytes: color },
    remap: { format: 'rgba', width: 2, height: 1, bytes: remap },
    frames: [{ x: 0, y: 0, w: 2, h: 1, offsetX: 0, offsetY: 0 }],
  };
}

const house: HouseColor = { dark: [0, 0, 0], light: [200, 100, 50] };

describe('bakeTintedRgba', () => {
  it('leaves non-remap pixels verbatim', () => {
    const out = bakeTintedRgba(makeAtlas(255, 255), house);
    expect([out[0], out[1], out[2], out[3]]).toEqual([10, 20, 30, 255]);
  });

  it('replaces a full-ramp remap pixel with the light endpoint', () => {
    const out = bakeTintedRgba(makeAtlas(255, 255), house);
    expect([out[4], out[5], out[6]]).toEqual([200, 100, 50]);
    expect(out[7]).toBe(255); // alpha preserved from color plane
  });

  it('replaces a zero-ramp remap pixel with the dark endpoint', () => {
    const out = bakeTintedRgba(makeAtlas(0, 255), house);
    expect([out[4], out[5], out[6]]).toEqual([0, 0, 0]);
  });

  it('lerps a mid-ramp remap pixel', () => {
    // maskValue 128/255 ~ 0.502 -> ~ [100, 50, 25].
    const out = bakeTintedRgba(makeAtlas(128, 255), house);
    expect(out[4]).toBeCloseTo(Math.round(200 * (128 / 255)), 0);
    expect(out[5]).toBeCloseTo(Math.round(100 * (128 / 255)), 0);
    expect(out[6]).toBeCloseTo(Math.round(50 * (128 / 255)), 0);
  });

  it('does not tint where the mask alpha is 0', () => {
    // Pixel 1 has ramp value but alpha 0 -> treated as non-remap, kept verbatim.
    const out = bakeTintedRgba(makeAtlas(255, 0), house);
    expect([out[4], out[5], out[6]]).toEqual([99, 99, 99]);
  });

  it('returns a verbatim copy when the atlas has no remap mask', () => {
    const atlas = makeAtlas(255, 255);
    const noRemap: SpriteAtlas = {
      name: atlas.name,
      frameCount: atlas.frameCount,
      spriteWidth: atlas.spriteWidth,
      spriteHeight: atlas.spriteHeight,
      color: atlas.color,
      frames: atlas.frames,
    };
    const out = bakeTintedRgba(noRemap, house);
    expect(Array.from(out)).toEqual(Array.from(atlas.color.bytes!));
  });
});
