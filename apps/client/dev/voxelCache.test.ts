import { describe, it, expect } from 'vitest';
import { voxelCacheKey, serializeSprite, deserializeSprite } from './voxelCache.js';
import { Palette } from '@vanguard/formats';
import type { ConvertedSprite, TurretPart } from './sprite.js';

function palette(): Palette {
  return Palette.parse(new Uint8Array(768).fill(10));
}

function sampleSprite(withMask: boolean): ConvertedSprite {
  const w = 4;
  const h = 4;
  const color = new Uint8Array(w * h * 4);
  for (let i = 0; i < color.length; i++) color[i] = (i * 7) & 0xff;
  const mask = new Uint8Array(w * h * 4);
  for (let i = 0; i < mask.length; i++) mask[i] = (i * 3) & 0xff;
  return {
    name: 'HTNK',
    frameCount: 2,
    spriteWidth: 2,
    spriteHeight: 2,
    atlasWidth: w,
    atlasHeight: h,
    colorRgba: color,
    frames: [
      { x: 0, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 },
      { x: 2, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 },
    ],
    ...(withMask ? { maskRgba: mask } : {}),
  };
}

describe('voxelCacheKey', () => {
  it('is deterministic and depends on inputs', () => {
    const vxl = new Uint8Array([1, 2, 3]);
    const hva = new Uint8Array([4, 5, 6]);
    const p = palette();
    const k1 = voxelCacheKey('HTNK', vxl, hva, p);
    const k2 = voxelCacheKey('HTNK', vxl, hva, p);
    expect(k1).toBe(k2);
    expect(k1).toMatch(/^[0-9a-f]{64}$/);

    // A different model/name/palette changes the key.
    expect(voxelCacheKey('HARV', vxl, hva, p)).not.toBe(k1);
    expect(voxelCacheKey('HTNK', new Uint8Array([9]), hva, p)).not.toBe(k1);
    expect(voxelCacheKey('HTNK', vxl, new Uint8Array([9]), p)).not.toBe(k1);
    expect(voxelCacheKey('HTNK', vxl, hva, Palette.parse(new Uint8Array(768).fill(20)))).not.toBe(k1);
  });
});

describe('serializeSprite / deserializeSprite', () => {
  it('round-trips a sprite with a mask byte-for-byte', () => {
    const s = sampleSprite(true);
    const round = deserializeSprite(serializeSprite(s), 'HTNK');
    expect(round.frameCount).toBe(s.frameCount);
    expect(round.spriteWidth).toBe(s.spriteWidth);
    expect(round.atlasWidth).toBe(s.atlasWidth);
    expect(round.atlasHeight).toBe(s.atlasHeight);
    expect(round.frames).toEqual(s.frames);
    expect(Buffer.from(round.colorRgba)).toEqual(Buffer.from(s.colorRgba));
    expect(round.maskRgba).toBeDefined();
    expect(Buffer.from(round.maskRgba!)).toEqual(Buffer.from(s.maskRgba!));
  });

  it('round-trips a sprite without a mask', () => {
    const s = sampleSprite(false);
    const round = deserializeSprite(serializeSprite(s), 'HTNK');
    expect(round.maskRgba).toBeUndefined();
    expect(Buffer.from(round.colorRgba)).toEqual(Buffer.from(s.colorRgba));
  });

  it('throws on a truncated color plane', () => {
    const s = sampleSprite(false);
    const bytes = serializeSprite(s);
    expect(() => deserializeSprite(bytes.subarray(0, bytes.length - 4), 'HTNK')).toThrow(/truncated/);
  });

  it('round-trips a sprite WITH a turret part byte-for-byte', () => {
    const tw = 4, th = 4;
    const tColor = new Uint8Array(tw * th * 4);
    for (let i = 0; i < tColor.length; i++) tColor[i] = (i * 11) & 0xff;
    const tMask = new Uint8Array(tw * th * 4);
    for (let i = 0; i < tMask.length; i++) tMask[i] = (i * 5) & 0xff;
    const turret: TurretPart = {
      colorRgba: tColor,
      maskRgba: tMask,
      frameCount: 2,
      spriteWidth: 2,
      spriteHeight: 2,
      atlasWidth: tw,
      atlasHeight: th,
      frames: [
        { x: 0, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 },
        { x: 2, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 },
      ],
      pivot: [1.5, -2.25, 3.0],
    };
    const s: ConvertedSprite = { ...sampleSprite(true), turret };
    const round = deserializeSprite(serializeSprite(s), 'HTNK');
    expect(round.turret).toBeDefined();
    expect(round.turret!.atlasWidth).toBe(tw);
    expect(round.turret!.frameCount).toBe(2);
    expect(round.turret!.frames).toEqual(turret.frames);
    expect(round.turret!.pivot).toEqual([1.5, -2.25, 3.0]);
    expect(Buffer.from(round.turret!.colorRgba)).toEqual(Buffer.from(tColor));
    expect(Buffer.from(round.turret!.maskRgba!)).toEqual(Buffer.from(tMask));
    // The BODY planes must still round-trip unchanged alongside the turret.
    expect(Buffer.from(round.colorRgba)).toEqual(Buffer.from(s.colorRgba));
    expect(Buffer.from(round.maskRgba!)).toEqual(Buffer.from(s.maskRgba!));
  });

  it('turret bytes participate in the cache key', () => {
    const vxl = new Uint8Array([1, 2, 3]);
    const hva = new Uint8Array([4, 5, 6]);
    const p = palette();
    const base = voxelCacheKey('HTNK', vxl, hva, p);
    const tSource = {
      turretVxlBytes: new Uint8Array([7, 8]),
      turretHvaBytes: new Uint8Array([9]),
      turretVxl: {} as never,
      turretHva: {} as never,
    };
    const withTurret = voxelCacheKey('HTNK', vxl, hva, p, tSource);
    expect(withTurret).not.toBe(base);
    // Deterministic with the same turret bytes.
    expect(voxelCacheKey('HTNK', vxl, hva, p, tSource)).toBe(withTurret);
  });
});
