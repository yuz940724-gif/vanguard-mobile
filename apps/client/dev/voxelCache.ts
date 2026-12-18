// Prerender cache for VXL vehicle sprites (dev asset server).
//
// Voxel prerendering (32 facings, supersampled) costs real time, so results are
// cached at two levels:
//   1. In-memory (per dev-server lifetime), keyed by a content hash.
//   2. On disk in the OS tmpdir — NEVER inside the repo, and NEVER game data:
//      only the derived RGBA atlas + geometry are written, keyed by the hash of
//      the source .vxl + .hva + palette bytes so a changed install or palette
//      invalidates the entry automatically.
//
// The cache key is a SHA-256 over (vxl bytes || hva bytes || palette rgb), so it
// is stable across runs and unique per (model, animation, palette). The stage
// budget is < 2s/vehicle uncached; a warm disk cache serves in well under that.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Palette } from '@vanguard/formats';
import type { VxlFile, HvaFile } from '@vanguard/formats';
import { renderVoxelToSprite, renderTurretToSprite, type VoxelRenderOptions } from './voxelRender.js';
import type { ConvertedSprite, TurretPart } from './sprite.js';

/** Disk cache directory (in the OS tmpdir, OUTSIDE the repo). */
const CACHE_DIR = join(tmpdir(), 'vanguard-voxel-cache');

/**
 * Bump when the renderer's output format/algorithm changes (invalidates disk).
 * v3 adds the optional TURRET part (separate atlas + pivot) to the serialized blob.
 * v4 fixes the 180°-reflected prerender projection + adds the RA2 voxel-camera pitch
 * (voxelRender PX_PER_UNIT_Z), so every stale v3 atlas must regenerate.
 */
const CACHE_VERSION = 'v4';

/** The turret VXL/HVA (+ optional barrel) bytes for a turreted voxel vehicle. */
export interface TurretSource {
  readonly turretVxlBytes: Uint8Array;
  readonly turretHvaBytes: Uint8Array;
  readonly turretVxl: VxlFile;
  readonly turretHva: HvaFile;
  readonly barrelVxlBytes?: Uint8Array;
  readonly barrelHvaBytes?: Uint8Array;
  readonly barrelVxl?: VxlFile;
  readonly barrelHva?: HvaFile;
}

/** In-memory cache: hash -> converted sprite. */
const memory = new Map<string, ConvertedSprite>();

/**
 * Content hash for a prerender: SHA-256 over the source model, animation, and
 * palette bytes plus the renderer version + name. Deterministic and collision-safe
 * for cache purposes.
 */
export function voxelCacheKey(
  name: string,
  vxlBytes: Uint8Array,
  hvaBytes: Uint8Array,
  palette: Palette,
  turret?: TurretSource,
): string {
  const h = createHash('sha256');
  h.update(CACHE_VERSION);
  h.update(name);
  h.update(vxlBytes);
  h.update(hvaBytes);
  h.update(palette.rgb);
  if (turret) {
    // Mix the turret/barrel bytes in so a model gaining/losing its turret art or
    // a changed part invalidates the entry.
    h.update('T');
    h.update(turret.turretVxlBytes);
    h.update(turret.turretHvaBytes);
    if (turret.barrelVxlBytes) h.update(turret.barrelVxlBytes);
    if (turret.barrelHvaBytes) h.update(turret.barrelHvaBytes);
  }
  return h.digest('hex');
}

/**
 * Get a prerendered vehicle sprite, using the memory + disk cache. On a miss it
 * renders (once), then populates both caches. `vxlBytes`/`hvaBytes` are passed so
 * the key reflects the exact source bytes.
 */
export function getVoxelSprite(
  name: string,
  vxlBytes: Uint8Array,
  hvaBytes: Uint8Array,
  vxl: VxlFile,
  hva: HvaFile,
  palette: Palette,
  options?: VoxelRenderOptions,
  turret?: TurretSource,
): ConvertedSprite {
  const key = voxelCacheKey(name, vxlBytes, hvaBytes, palette, turret);

  const mem = memory.get(key);
  if (mem) return mem;

  const disk = readDisk(key, name);
  if (disk) {
    memory.set(key, disk);
    return disk;
  }

  const body = renderVoxelToSprite(name, vxl, hva, palette, options);
  let sprite = body;
  if (turret) {
    const t = renderTurretToSprite(
      `${name}TUR`,
      vxl,
      turret.turretVxl,
      turret.turretHva,
      palette,
      turret.barrelVxl,
      turret.barrelHva,
      options,
    );
    const turretPart: TurretPart = {
      colorRgba: t.sprite.colorRgba,
      frameCount: t.sprite.frameCount,
      spriteWidth: t.sprite.spriteWidth,
      spriteHeight: t.sprite.spriteHeight,
      atlasWidth: t.sprite.atlasWidth,
      atlasHeight: t.sprite.atlasHeight,
      frames: t.sprite.frames,
      pivot: t.pivot,
      ...(t.sprite.maskRgba ? { maskRgba: t.sprite.maskRgba } : {}),
    };
    sprite = { ...body, turret: turretPart };
  }
  memory.set(key, sprite);
  writeDisk(key, sprite);
  return sprite;
}

// ---------------------------------------------------------------------------
// Disk (de)serialization — a tiny self-describing binary blob.
// ---------------------------------------------------------------------------

/** Path for a cache key's disk file. */
function diskPath(key: string): string {
  return join(CACHE_DIR, `${key}.bin`);
}

/** Read a cached sprite from disk, or undefined on any miss/parse failure. */
function readDisk(key: string, name: string): ConvertedSprite | undefined {
  const path = diskPath(key);
  if (!existsSync(path)) return undefined;
  try {
    const buf = readFileSync(path);
    return deserializeSprite(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), name);
  } catch {
    return undefined;
  }
}

/** Write a cached sprite to disk (best-effort; ignores I/O errors). */
function writeDisk(key: string, sprite: ConvertedSprite): void {
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(diskPath(key), serializeSprite(sprite));
  } catch {
    // Cache write is best-effort; a full/read-only tmpdir just means no caching.
  }
}

/**
 * Serialize a ConvertedSprite to a compact binary: a JSON header line, a NUL,
 * then the color RGBA bytes, then the mask RGBA bytes (if present). Mirrors the
 * wire transport so it round-trips exactly.
 */
export function serializeSprite(s: ConvertedSprite): Uint8Array {
  const t = s.turret;
  const header = {
    frameCount: s.frameCount,
    spriteWidth: s.spriteWidth,
    spriteHeight: s.spriteHeight,
    atlasWidth: s.atlasWidth,
    atlasHeight: s.atlasHeight,
    hasMask: !!s.maskRgba,
    frames: s.frames,
    // Turret part (optional). Its planes trail the body planes in the blob, in the
    // order: body color, body mask?, turret color, turret mask?.
    ...(t
      ? {
          turret: {
            frameCount: t.frameCount,
            spriteWidth: t.spriteWidth,
            spriteHeight: t.spriteHeight,
            atlasWidth: t.atlasWidth,
            atlasHeight: t.atlasHeight,
            hasMask: !!t.maskRgba,
            frames: t.frames,
            pivot: t.pivot,
          },
        }
      : {}),
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header) + '\n');
  const parts: Uint8Array[] = [s.colorRgba];
  if (s.maskRgba) parts.push(s.maskRgba);
  if (t) {
    parts.push(t.colorRgba);
    if (t.maskRgba) parts.push(t.maskRgba);
  }
  let total = headerBytes.length;
  for (const b of parts) total += b.length;
  const out = new Uint8Array(total);
  let p = 0;
  out.set(headerBytes, p);
  p += headerBytes.length;
  for (const b of parts) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}

/** Deserialize a ConvertedSprite from {@link serializeSprite}'s format. */
export function deserializeSprite(bytes: Uint8Array, name: string): ConvertedSprite {
  const nl = bytes.indexOf(0x0a);
  if (nl < 0) throw new Error('voxel cache: missing header newline');
  interface PartHeader {
    frameCount: number;
    spriteWidth: number;
    spriteHeight: number;
    atlasWidth: number;
    atlasHeight: number;
    hasMask: boolean;
    frames: ConvertedSprite['frames'];
  }
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(0, nl))) as PartHeader & {
    turret?: PartHeader & { pivot: [number, number, number] };
  };
  const colorLen = header.atlasWidth * header.atlasHeight * 4;
  let cursor = nl + 1;
  const take = (len: number, what: string): Uint8Array => {
    const slice = bytes.slice(cursor, cursor + len);
    if (slice.length !== len) throw new Error(`voxel cache: truncated ${what}`);
    cursor += len;
    return slice;
  };

  const colorRgba = take(colorLen, 'color plane');
  let maskRgba: Uint8Array | undefined;
  if (header.hasMask) maskRgba = take(colorLen, 'mask plane');

  let turret: TurretPart | undefined;
  if (header.turret) {
    const th = header.turret;
    const tColorLen = th.atlasWidth * th.atlasHeight * 4;
    const tColor = take(tColorLen, 'turret color plane');
    const tMask = th.hasMask ? take(tColorLen, 'turret mask plane') : undefined;
    turret = {
      colorRgba: tColor,
      frameCount: th.frameCount,
      spriteWidth: th.spriteWidth,
      spriteHeight: th.spriteHeight,
      atlasWidth: th.atlasWidth,
      atlasHeight: th.atlasHeight,
      frames: th.frames,
      pivot: th.pivot,
      ...(tMask ? { maskRgba: tMask } : {}),
    };
  }

  return {
    name,
    frameCount: header.frameCount,
    spriteWidth: header.spriteWidth,
    spriteHeight: header.spriteHeight,
    atlasWidth: header.atlasWidth,
    atlasHeight: header.atlasHeight,
    colorRgba,
    frames: header.frames,
    ...(maskRgba ? { maskRgba } : {}),
    ...(turret ? { turret } : {}),
  };
}

/** Clear the in-memory cache (tests only). */
export function _clearMemoryCache(): void {
  memory.clear();
}
