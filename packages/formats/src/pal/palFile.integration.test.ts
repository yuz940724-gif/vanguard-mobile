import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MixFile } from '../mix/mixFile.js';
import { PAL_FILE_SIZE, Palette } from './palFile.js';

const RA2_DIR = process.env.RA2_DIR;

/** Load a top-level MIX from the real install (never copied into the repo). */
function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe.skipIf(!RA2_DIR)('PAL integration (real RA2/YR install)', () => {
  it('loads unittem.pal from the nested cache mix and decodes plausible colors', () => {
    // cache.mix lives inside ra2.mix; unittem.pal is a 768-byte 6-bit palette.
    const ra2 = MixFile.parse(loadMix('ra2.mix'));
    const cacheBytes = ra2.read('cache.mix');
    expect(cacheBytes).toBeDefined();
    const cache = MixFile.parse(cacheBytes!);

    const palBytes = cache.read('unittem.pal');
    expect(palBytes).toBeDefined();
    expect(palBytes!.length).toBe(PAL_FILE_SIZE);

    const pal = Palette.parse(palBytes!);
    expect(pal.length).toBe(256);

    // Every decoded channel must be one of the 64 values XCC's
    // convert_palet_18_to_24 can produce from a 6-bit source: (c*255/63)
    // integer-truncated for c in 0..63 (0, 4, 8, ... 255).
    const validChannels = new Set<number>();
    for (let c = 0; c < 64; c++) validChannels.add(Math.trunc((c * 255) / 63));
    for (let i = 0; i < 256; i++) {
      const c = pal.color(i);
      for (const ch of [c.r, c.g, c.b]) {
        expect(validChannels.has(ch)).toBe(true);
      }
    }

    // A real unit palette must not be uniformly black: assert some spread.
    let maxChannel = 0;
    const distinct = new Set<number>();
    for (let i = 0; i < 256; i++) {
      const c = pal.color(i);
      maxChannel = Math.max(maxChannel, c.r, c.g, c.b);
      distinct.add((c.r << 16) | (c.g << 8) | c.b);
    }
    expect(maxChannel).toBeGreaterThan(200); // has near-white/bright entries
    expect(distinct.size).toBeGreaterThan(32); // many distinct colors

    // rgba() must round-trip the color plus an opaque alpha.
    const [r, g, b, a] = pal.rgba(255);
    expect([r, g, b]).toEqual([pal.color(255).r, pal.color(255).g, pal.color(255).b]);
    expect(a).toBe(255);
  });
});
