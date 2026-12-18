import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildRawScanlines, crc32, encodePng } from './png.js';

/** Read a big-endian uint32 from a byte array. */
function readU32(b: Uint8Array, off: number): number {
  return ((b[off]! << 24) | (b[off + 1]! << 16) | (b[off + 2]! << 8) | b[off + 3]!) >>> 0;
}

/** Walk the chunk stream after the 8-byte signature. */
function readChunks(png: Uint8Array): { type: string; data: Uint8Array; crc: number }[] {
  const out: { type: string; data: Uint8Array; crc: number }[] = [];
  let p = 8;
  while (p < png.length) {
    const len = readU32(png, p);
    const type = String.fromCharCode(png[p + 4]!, png[p + 5]!, png[p + 6]!, png[p + 7]!);
    const data = png.subarray(p + 8, p + 8 + len);
    const crc = readU32(png, p + 8 + len);
    out.push({ type, data, crc });
    p += 12 + len;
  }
  return out;
}

describe('PNG encoder', () => {
  it('emits a valid signature, IHDR, IDAT, IEND in order', () => {
    const rgba = new Uint8Array(2 * 2 * 4).fill(0xff);
    const png = encodePng(rgba, 2, 2);
    // Signature.
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const chunks = readChunks(png);
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
  });

  it('IHDR carries width, height, 8-bit RGBA, non-interlaced', () => {
    const png = encodePng(new Uint8Array(4 * 3 * 4), 4, 3);
    const ihdr = readChunks(png).find((c) => c.type === 'IHDR')!;
    expect(readU32(ihdr.data, 0)).toBe(4); // width
    expect(readU32(ihdr.data, 4)).toBe(3); // height
    expect(ihdr.data[8]).toBe(8); // bit depth
    expect(ihdr.data[9]).toBe(6); // color type RGBA
    expect(ihdr.data[12]).toBe(0); // interlace none
  });

  it('IDAT inflates back to exactly the filtered scanlines (round-trip)', () => {
    // A 3x2 gradient so scanlines are distinct.
    const w = 3, h = 2;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = i * 10;
      rgba[i * 4 + 1] = 255 - i * 10;
      rgba[i * 4 + 2] = 128;
      rgba[i * 4 + 3] = 255;
    }
    const expectedRaw = buildRawScanlines(rgba, w, h);
    const png = encodePng(rgba, w, h);
    const idat = readChunks(png).find((c) => c.type === 'IDAT')!;
    const inflated = new Uint8Array(inflateSync(idat.data));
    expect([...inflated]).toEqual([...expectedRaw]);
    // Each row is prefixed by a 0 filter byte.
    expect(inflated[0]).toBe(0);
    expect(inflated[1 + w * 4]).toBe(0);
  });

  it('every chunk CRC matches a recomputed CRC over type+data', () => {
    const png = encodePng(new Uint8Array(2 * 2 * 4).fill(7), 2, 2);
    for (const c of readChunks(png)) {
      const typeBytes = Uint8Array.from(c.type, (ch) => ch.charCodeAt(0));
      const crcInput = new Uint8Array(4 + c.data.length);
      crcInput.set(typeBytes, 0);
      crcInput.set(c.data, 4);
      expect(crc32(crcInput)).toBe(c.crc);
    }
  });

  it('buildRawScanlines prefixes each row with a filter-0 byte', () => {
    const rgba = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]); // 2x1 RGBA
    const raw = buildRawScanlines(rgba, 2, 1);
    expect(raw.length).toBe(1 + 8);
    expect(raw[0]).toBe(0);
    expect([...raw.subarray(1)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('rejects invalid dimensions', () => {
    expect(() => encodePng(new Uint8Array(0), 0, 1)).toThrow();
    expect(() => encodePng(new Uint8Array(4), 2, 2)).toThrow(/too small/);
  });
});
