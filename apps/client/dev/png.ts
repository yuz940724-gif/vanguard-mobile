// Minimal, dependency-free PNG encoder for the dev asset server.
//
// The dev server converts SHP/TMP art to RGBA atlases and can serve them either
// as raw RGBA bytes (with a JSON geometry sidecar) or as PNG files. This encoder
// produces a standard, spec-valid PNG using only node:zlib for the IDAT
// DEFLATE stream — NO native image deps.
//
// Output: 8-bit RGBA, non-interlaced, color type 6. Scanlines use filter type 0
// (None) so the encoder is trivial and the test can assert that inflating the
// IDAT reproduces exactly the `\x00`-prefixed scanlines it fed in. That makes
// the encoder's correctness checkable without a reference PNG decoder.
//
// PNG structure emitted:
//   8-byte signature
//   IHDR chunk (width, height, bit depth 8, color type 6, no interlace)
//   IDAT chunk (zlib stream of filtered scanlines)
//   IEND chunk
// Each chunk is length(4) + type(4) + data + CRC32(4), all big-endian.

import { deflateSync } from 'node:zlib';

/** PNG 8-byte file signature. */
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Precomputed CRC-32 table (IEEE 802.3 polynomial 0xEDB88320). */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 of a byte range, per the PNG spec (used for every chunk). */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Write a big-endian uint32 into `buf` at `off`. */
function writeU32(buf: Uint8Array, off: number, value: number): void {
  buf[off] = (value >>> 24) & 0xff;
  buf[off + 1] = (value >>> 16) & 0xff;
  buf[off + 2] = (value >>> 8) & 0xff;
  buf[off + 3] = value & 0xff;
}

/** Build one PNG chunk: length + type + data + CRC(type+data). */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) typeBytes[i] = type.charCodeAt(i);
  const out = new Uint8Array(12 + data.length);
  writeU32(out, 0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  // CRC covers the type bytes followed by the data.
  const crcInput = new Uint8Array(4 + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, 4);
  writeU32(out, 8 + data.length, crc32(crcInput));
  return out;
}

/**
 * Prefix each scanline with a filter-type byte (0 = None) and concatenate. This
 * is the exact byte stream that gets DEFLATE-compressed into IDAT; inflating
 * IDAT must reproduce it, which is what the unit test asserts.
 */
export function buildRawScanlines(
  rgba: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const stride = width * 4;
  if (rgba.length < stride * height) {
    throw new Error(
      `RGBA buffer too small: need ${stride * height}, have ${rgba.length}`,
    );
  }
  // One extra byte per row for the filter type.
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const src = y * stride;
    const dst = y * (stride + 1);
    raw[dst] = 0; // filter type: None
    raw.set(rgba.subarray(src, src + stride), dst + 1);
  }
  return raw;
}

/**
 * Encode a straight 8-bit RGBA buffer (`width*height*4`, row-major) as a PNG.
 * Returns the complete PNG file bytes.
 */
export function encodePng(rgba: Uint8Array, width: number, height: number): Uint8Array {
  if (width <= 0 || height <= 0) {
    throw new Error(`invalid PNG dimensions ${width}x${height}`);
  }
  // IHDR: width, height, bit depth 8, color type 6 (RGBA), compression 0,
  // filter 0, interlace 0.
  const ihdr = new Uint8Array(13);
  writeU32(ihdr, 0, width);
  writeU32(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: truecolor with alpha
  ihdr[10] = 0; // compression method
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace method

  const raw = buildRawScanlines(rgba, width, height);
  const idatData = deflateSync(raw);

  const ihdrChunk = chunk('IHDR', ihdr);
  const idatChunk = chunk('IDAT', new Uint8Array(idatData.buffer, idatData.byteOffset, idatData.byteLength));
  const iendChunk = chunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let p = 0;
  out.set(PNG_SIGNATURE, p); p += PNG_SIGNATURE.length;
  out.set(ihdrChunk, p); p += ihdrChunk.length;
  out.set(idatChunk, p); p += idatChunk.length;
  out.set(iendChunk, p);
  return out;
}

/** Encode RGBA as a `data:image/png;base64,...` URL. */
export function encodePngDataUrl(rgba: Uint8Array, width: number, height: number): string {
  const png = encodePng(rgba, width, height);
  const base64 = Buffer.from(png.buffer, png.byteOffset, png.byteLength).toString('base64');
  return `data:image/png;base64,${base64}`;
}
