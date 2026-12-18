import { describe, it, expect, afterEach } from 'vitest';
import { fetchSpriteAtlas } from './loader.js';

// The binary sprite transport is: one line of JSON header, a '\n', then the
// concatenated RGBA planes (body color, body mask?, turret color, turret mask?).
// This mirrors apps/client/dev/assetPlugin.ts sendBinary so the loader round-trips
// exactly what the dev server emits.
function encodeBinary(header: unknown, planes: Uint8Array[]): ArrayBuffer {
  const headerBytes = new TextEncoder().encode(JSON.stringify(header) + '\n');
  let total = headerBytes.length;
  for (const p of planes) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  out.set(headerBytes, o); o += headerBytes.length;
  for (const p of planes) { out.set(p, o); o += p.length; }
  return out.buffer;
}

/** Stub globalThis.fetch to return one binary response. */
function stubFetch(buf: ArrayBuffer): void {
  (globalThis as unknown as { fetch: unknown }).fetch = () =>
    Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(buf) } as Response);
}

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

describe('fetchSpriteAtlas — body only', () => {
  it('parses the color + mask planes', async () => {
    const aw = 2, ah = 2;
    const color = new Uint8Array(aw * ah * 4).map((_, i) => (i * 3) & 0xff);
    const mask = new Uint8Array(aw * ah * 4).map((_, i) => (i * 7) & 0xff);
    const header = {
      kind: 'sprite', name: 'X', frameCount: 1, spriteWidth: 2, spriteHeight: 2,
      atlasWidth: aw, atlasHeight: ah, format: 'rgba',
      colorBytes: color.length, maskBytes: mask.length,
      frames: [{ x: 0, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 }],
    };
    stubFetch(encodeBinary(header, [color, mask]));
    const atlas = await fetchSpriteAtlas('/assets/sprite/X');
    expect(atlas.color.bytes).toEqual(color);
    expect(atlas.remap?.bytes).toEqual(mask);
    expect(atlas.turret).toBeUndefined();
  });
});

describe('fetchSpriteAtlas — HD renderScale header', () => {
  it('parses a single-frame HD atlas carrying renderScale', async () => {
    const aw = 4, ah = 2;
    const color = new Uint8Array(aw * ah * 4).map((_, i) => (i * 5) & 0xff);
    const header = {
      kind: 'sprite', name: 'hd:napowr', frameCount: 1, spriteWidth: aw, spriteHeight: ah,
      atlasWidth: aw, atlasHeight: ah, format: 'rgba',
      colorBytes: color.length, maskBytes: 0, renderScale: 0.5,
      frames: [{ x: 0, y: 0, w: aw, h: ah, offsetX: 0, offsetY: 0 }],
    };
    stubFetch(encodeBinary(header, [color]));
    const atlas = await fetchSpriteAtlas('/assets/sprite/hd/NAPOWR');
    expect(atlas.renderScale).toBe(0.5);
    expect(atlas.remap).toBeUndefined();
    expect(atlas.frameCount).toBe(1);
  });

  it('omits renderScale when the header lacks it (SHP/VXL atlases)', async () => {
    const aw = 2, ah = 2;
    const color = new Uint8Array(aw * ah * 4).fill(7);
    const header = {
      kind: 'sprite', name: 'ngpowr.shp', frameCount: 1, spriteWidth: 2, spriteHeight: 2,
      atlasWidth: aw, atlasHeight: ah, format: 'rgba', colorBytes: color.length, maskBytes: 0,
      frames: [{ x: 0, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 }],
    };
    stubFetch(encodeBinary(header, [color]));
    const atlas = await fetchSpriteAtlas('/assets/sprite/techno/NAPOWR');
    expect(atlas.renderScale).toBeUndefined();
  });
});

describe('fetchSpriteAtlas — extended turret header', () => {
  it('round-trips the turret atlas geometry, pivot, and planes', async () => {
    const aw = 2, ah = 2;
    const bodyColor = new Uint8Array(aw * ah * 4).map((_, i) => (i + 1) & 0xff);
    const bodyMask = new Uint8Array(aw * ah * 4).map((_, i) => (i * 2) & 0xff);
    const taw = 4, tah = 2;
    const turColor = new Uint8Array(taw * tah * 4).map((_, i) => (i * 9 + 1) & 0xff);
    const turMask = new Uint8Array(taw * tah * 4).map((_, i) => (i * 4 + 3) & 0xff);
    const turretFrames = [
      { x: 0, y: 0, w: 2, h: 2, offsetX: 1, offsetY: -1 },
      { x: 2, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 },
    ];
    const header = {
      kind: 'sprite', name: 'HTNK', frameCount: 1, spriteWidth: 2, spriteHeight: 2,
      atlasWidth: aw, atlasHeight: ah, format: 'rgba',
      colorBytes: bodyColor.length, maskBytes: bodyMask.length,
      turret: {
        frameCount: 2, spriteWidth: 2, spriteHeight: 2, atlasWidth: taw, atlasHeight: tah,
        pivot: [1.25, -3.5, 7.0], colorBytes: turColor.length, maskBytes: turMask.length,
        frames: turretFrames,
      },
      frames: [{ x: 0, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 }],
    };
    // Emit order: body color, body mask, turret color, turret mask.
    stubFetch(encodeBinary(header, [bodyColor, bodyMask, turColor, turMask]));

    const atlas = await fetchSpriteAtlas('/assets/sprite/techno/HTNK');
    // Body planes unaffected by the trailing turret planes.
    expect(atlas.color.bytes).toEqual(bodyColor);
    expect(atlas.remap?.bytes).toEqual(bodyMask);
    // Turret parsed correctly.
    expect(atlas.turret).toBeDefined();
    const t = atlas.turret!;
    expect(t.frameCount).toBe(2);
    expect(t.spriteWidth).toBe(2);
    expect(t.color.width).toBe(taw);
    expect(t.color.height).toBe(tah);
    expect(t.pivot).toEqual([1.25, -3.5, 7.0]);
    expect(t.frames).toEqual(turretFrames);
    expect(t.color.bytes).toEqual(turColor);
    expect(t.remap?.bytes).toEqual(turMask);
  });

  it('handles a turret with no remap mask', async () => {
    const aw = 2, ah = 2;
    const bodyColor = new Uint8Array(aw * ah * 4).fill(5);
    const taw = 2, tah = 2;
    const turColor = new Uint8Array(taw * tah * 4).map((_, i) => (i * 3) & 0xff);
    const header = {
      kind: 'sprite', name: 'HTNK', frameCount: 1, spriteWidth: 2, spriteHeight: 2,
      atlasWidth: aw, atlasHeight: ah, format: 'rgba', colorBytes: bodyColor.length, maskBytes: 0,
      turret: {
        frameCount: 1, spriteWidth: 2, spriteHeight: 2, atlasWidth: taw, atlasHeight: tah,
        pivot: [0, 0, 1], colorBytes: turColor.length, maskBytes: 0,
        frames: [{ x: 0, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 }],
      },
      frames: [{ x: 0, y: 0, w: 2, h: 2, offsetX: 0, offsetY: 0 }],
    };
    stubFetch(encodeBinary(header, [bodyColor, turColor]));
    const atlas = await fetchSpriteAtlas('/assets/sprite/techno/HTNK');
    expect(atlas.remap).toBeUndefined();
    expect(atlas.turret?.remap).toBeUndefined();
    expect(atlas.turret?.color.bytes).toEqual(turColor);
  });
});
