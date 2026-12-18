import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MixFile } from '../mix/mixFile.js';
import { ShpFile } from './shpFile.js';

const RA2_DIR = process.env.RA2_DIR;

/** Load a top-level MIX from the real install (never copied into the repo). */
function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Open conquer.mix (nested inside ra2.mix), which holds the base infantry and
 * unit sprites. MIX archives store only hashed ids, so we probe well-known
 * sprite names through the CRC hasher (MixFile.read) rather than listing names.
 */
function openConquer(): MixFile {
  const ra2 = MixFile.parse(loadMix('ra2.mix'));
  const bytes = ra2.read('conquer.mix');
  if (!bytes) throw new Error('conquer.mix not found in ra2.mix');
  return MixFile.parse(bytes);
}

describe.skipIf(!RA2_DIR)('SHP integration (real RA2/YR install)', () => {
  it('decodes every frame of gi.shp without error', () => {
    const conquer = openConquer();
    const shpBytes = conquer.read('gi.shp');
    expect(shpBytes).toBeDefined();

    const shp = ShpFile.parse(shpBytes!);
    // GI is a large multi-facing infantry sprite: hundreds of frames.
    expect(shp.count).toBeGreaterThan(100);
    expect(shp.cx).toBeGreaterThan(0);
    expect(shp.cy).toBeGreaterThan(0);

    let framesWithPixels = 0;
    let framesWithNonZero = 0;
    const modesSeen = new Set<number>();

    for (let i = 0; i < shp.count; i++) {
      const f = shp.frame(i); // must not throw for any frame
      modesSeen.add(f.compression);
      // Every frame's pixel span matches its declared dims (0 for placeholders).
      expect(f.pixels.length).toBe(f.cx * f.cy);
      // Declared frame dims must fit inside the sprite bounding box.
      expect(f.cx).toBeLessThanOrEqual(shp.cx);
      expect(f.cy).toBeLessThanOrEqual(shp.cy);
      if (f.pixels.length > 0) {
        framesWithPixels++;
        if (f.pixels.some((p) => p !== 0)) framesWithNonZero++;
      }
    }

    // A real sprite must have decoded actual image data.
    expect(framesWithPixels).toBeGreaterThan(0);
    expect(framesWithNonZero).toBeGreaterThan(0);
    // RA2 infantry SHPs use the per-row RLE mode (3) for their image frames.
    expect(modesSeen.has(3)).toBe(true);
  });

  it('decodes dog.shp and engineer.shp fully as well', () => {
    const conquer = openConquer();
    for (const name of ['dog.shp', 'engineer.shp']) {
      const bytes = conquer.read(name);
      expect(bytes, `${name} present`).toBeDefined();
      const shp = ShpFile.parse(bytes!);
      expect(shp.count).toBeGreaterThan(0);

      const all = shp.decodeAll(); // decode every frame; must not throw
      expect(all).toHaveLength(shp.count);

      const nonZero = all.filter(
        (f) => f.pixels.length > 0 && f.pixels.some((p) => p !== 0),
      );
      expect(nonZero.length, `${name} has non-empty frames`).toBeGreaterThan(0);

      // First non-empty frame: sanity-check its dimensions are positive.
      const first = nonZero[0]!;
      expect(first.cx).toBeGreaterThan(0);
      expect(first.cy).toBeGreaterThan(0);
    }
  });
});
