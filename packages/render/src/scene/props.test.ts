import { describe, it, expect, afterEach } from 'vitest';
import { buildProps, type PropInstance } from './props.js';
import { TextureCache } from './textures.js';
import type { SpriteAtlas } from '../assets/types.js';

/** A 1-frame neutral sprite atlas: a WxH opaque block at atlas (0,0). */
function makeAtlas(w: number, h: number): SpriteAtlas {
  const bytes = new Uint8Array(64 * 64 * 4).fill(255);
  return {
    name: `prop_${w}x${h}`,
    frameCount: 1,
    spriteWidth: w,
    spriteHeight: h,
    color: { format: 'rgba', width: 64, height: 64, bytes },
    frames: [{ x: 0, y: 0, w, h, offsetX: 0, offsetY: 0 }],
  };
}

const textures = new TextureCache();
afterEach(() => textures.dispose());

describe('buildProps — static terrain-object layer', () => {
  it('emits one mesh per drawable prop, sorted back-to-front by cell depth', () => {
    const atlas = makeAtlas(30, 40);
    const props: PropInstance[] = [
      { atlas, cellX: 5, cellY: 5 }, // depthKey 10 (front)
      { atlas, cellX: 1, cellY: 1 }, // depthKey 2 (back)
    ];
    const layer = buildProps(props, textures);
    expect(layer.group.children.length).toBe(2);
    // First child is the further-back cell (lower depthKey).
    const z0 = (layer.group.children[0] as { position: { z: number } }).position.z;
    const z1 = (layer.group.children[1] as { position: { z: number } }).position.z;
    expect(z0).toBeLessThan(z1);
    layer.dispose();
  });

  it('skips a prop whose frame 0 is empty', () => {
    const atlas: SpriteAtlas = {
      name: 'empty',
      frameCount: 1,
      spriteWidth: 10,
      spriteHeight: 10,
      color: { format: 'rgba', width: 8, height: 8, bytes: new Uint8Array(8 * 8 * 4) },
      frames: [{ x: 0, y: 0, w: 0, h: 0, offsetX: 0, offsetY: 0 }],
    };
    const layer = buildProps([{ atlas, cellX: 0, cellY: 0 }], textures);
    expect(layer.group.children.length).toBe(0);
    layer.dispose();
  });

  it('draws props between terrain (0/1) and entities (10+) via renderOrder', () => {
    const layer = buildProps([{ atlas: makeAtlas(20, 20), cellX: 0, cellY: 0 }], textures);
    expect(layer.group.renderOrder).toBe(5);
    expect(layer.group.renderOrder).toBeGreaterThan(1); // above ore
    expect(layer.group.renderOrder).toBeLessThan(10); // below entities
    layer.dispose();
  });

  it('raises a prop with its cell height level', () => {
    const atlas = makeAtlas(20, 30);
    const flat = buildProps([{ atlas, cellX: 3, cellY: 3, heightLevel: 0 }], textures);
    const raised = buildProps([{ atlas, cellX: 3, cellY: 3, heightLevel: 4 }], textures);
    const yFlat = (flat.group.children[0] as { position: { y: number } }).position.y;
    const yRaised = (raised.group.children[0] as { position: { y: number } }).position.y;
    // Height raises the anchor on screen (screen Y up), which in +Y-up world is a
    // LARGER world Y. 4 levels * 15px/level = 60px higher.
    expect(yRaised - yFlat).toBeCloseTo(60, 5);
    flat.dispose();
    raised.dispose();
  });
});
