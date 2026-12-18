// Browser-side loaders for the dev asset server's transport formats.
//
// These parse the /assets endpoints into the runtime asset shapes in types.ts.
// The binary sprite/terrain transport is: one line of JSON header, a '\n', then
// the concatenated RGBA planes (documented in apps/client/dev/assetPlugin.ts).
// The loaders here mirror that exactly so client and server stay in lockstep.
//
// This module is browser code (uses fetch); it has no Node dependencies and is
// safe to import from the client bundle.

import type {
  ImagePixels,
  PaletteData,
  SpriteAtlas,
  TurretAtlas,
  TerrainTile,
  TerrainResolutionStats,
  TerrainTileSet,
} from './types.js';

/** Split a binary asset response into its JSON header and the trailing bytes. */
function splitBinary(buf: ArrayBuffer): { header: Record<string, unknown>; body: Uint8Array } {
  const bytes = new Uint8Array(buf);
  const nl = bytes.indexOf(0x0a); // first newline ends the header line
  if (nl < 0) throw new Error('malformed asset response: no header terminator');
  const headerText = new TextDecoder().decode(bytes.subarray(0, nl));
  const header = JSON.parse(headerText) as Record<string, unknown>;
  const body = bytes.subarray(nl + 1);
  return { header, body };
}

/** Throw with the server's text message on a non-OK response. */
async function ensureOk(res: Response, what: string): Promise<Response> {
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new Error(`${what} failed (${res.status}): ${msg}`);
  }
  return res;
}

/**
 * Fetch and decode a sprite atlas from `/assets/sprite/...`. Requests the raw
 * RGBA transport (the default). Returns a {@link SpriteAtlas} whose color/remap
 * planes carry the RGBA bytes directly.
 */
export async function fetchSpriteAtlas(url: string): Promise<SpriteAtlas> {
  const res = await ensureOk(await fetch(url), `sprite ${url}`);
  const { header, body } = splitBinary(await res.arrayBuffer());

  const atlasWidth = header['atlasWidth'] as number;
  const atlasHeight = header['atlasHeight'] as number;
  const colorBytes = header['colorBytes'] as number;
  const maskBytes = (header['maskBytes'] as number) ?? 0;

  // Walk the trailing planes in emit order: body color, body mask?, then (when the
  // header carries a turret) turret color, turret mask? (see assetPlugin sendSpriteAtlas).
  let cursor = 0;
  const color: ImagePixels = {
    format: 'rgba',
    width: atlasWidth,
    height: atlasHeight,
    bytes: body.subarray(cursor, cursor + colorBytes),
  };
  cursor += colorBytes;
  const remap: ImagePixels | undefined = maskBytes > 0
    ? {
        format: 'rgba',
        width: atlasWidth,
        height: atlasHeight,
        bytes: body.subarray(cursor, cursor + maskBytes),
      }
    : undefined;
  cursor += maskBytes;

  const shadowFrameBase = header['shadowFrameBase'];
  const sequence = header['sequence'] as SpriteAtlas['sequence'] | undefined;
  const renderScale = header['renderScale'];

  // Optional turret part (voxel vehicles): its geometry + pivot in the header, its
  // planes trailing the body planes in the same buffer.
  let turret: TurretAtlas | undefined;
  const th = header['turret'] as
    | {
        frameCount: number;
        spriteWidth: number;
        spriteHeight: number;
        atlasWidth: number;
        atlasHeight: number;
        pivot: [number, number, number];
        colorBytes: number;
        maskBytes: number;
        frames: TurretAtlas['frames'];
      }
    | undefined;
  if (th) {
    const tColor: ImagePixels = {
      format: 'rgba',
      width: th.atlasWidth,
      height: th.atlasHeight,
      bytes: body.subarray(cursor, cursor + th.colorBytes),
    };
    cursor += th.colorBytes;
    const tRemap: ImagePixels | undefined = th.maskBytes > 0
      ? {
          format: 'rgba',
          width: th.atlasWidth,
          height: th.atlasHeight,
          bytes: body.subarray(cursor, cursor + th.maskBytes),
        }
      : undefined;
    cursor += th.maskBytes;
    turret = {
      frameCount: th.frameCount,
      spriteWidth: th.spriteWidth,
      spriteHeight: th.spriteHeight,
      color: tColor,
      frames: th.frames,
      pivot: th.pivot,
      ...(tRemap ? { remap: tRemap } : {}),
    };
  }

  const atlas: SpriteAtlas = {
    name: header['name'] as string,
    frameCount: header['frameCount'] as number,
    spriteWidth: header['spriteWidth'] as number,
    spriteHeight: header['spriteHeight'] as number,
    color,
    frames: header['frames'] as SpriteAtlas['frames'],
    ...(remap ? { remap } : {}),
    ...(header['placeholder'] ? { placeholder: true } : {}),
    ...(typeof shadowFrameBase === 'number' ? { shadowFrameBase } : {}),
    ...(sequence ? { sequence } : {}),
    ...(typeof renderScale === 'number' ? { renderScale } : {}),
    ...(turret ? { turret } : {}),
  };
  return atlas;
}

/** Fetch and decode a terrain tile set from `/assets/terrain/...`. */
export async function fetchTerrainTileSet(url: string): Promise<TerrainTileSet> {
  const res = await ensureOk(await fetch(url), `terrain ${url}`);
  const { header, body } = splitBinary(await res.arrayBuffer());
  const atlasWidth = header['atlasWidth'] as number;
  const atlasHeight = header['atlasHeight'] as number;
  const atlasBytes = header['atlasBytes'] as number;

  const atlas: ImagePixels = {
    format: 'rgba',
    width: atlasWidth,
    height: atlasHeight,
    bytes: body.subarray(0, atlasBytes),
  };
  const stats = header['stats'] as TerrainResolutionStats | undefined;
  return {
    theater: header['theater'] as string,
    tileWidth: header['tileWidth'] as number,
    tileHeight: header['tileHeight'] as number,
    atlas,
    tiles: header['tiles'] as readonly TerrainTile[],
    ...(stats ? { stats } : {}),
  };
}

/** Fetch a palette from `/assets/palette/<name>`. */
export async function fetchPalette(url: string): Promise<PaletteData> {
  const res = await ensureOk(await fetch(url), `palette ${url}`);
  const json = (await res.json()) as { name: string; rgb: number[] };
  return { name: json.name, rgb: Uint8Array.from(json.rgb) };
}

/**
 * Paint a sprite atlas' color plane onto a fresh canvas and return it. Optional
 * `tint` recolors remap pixels: wherever the remap mask has alpha>0, the pixel
 * is replaced by lerping the house dark/light endpoints by the mask value. This
 * is the browser-side realization of the team-color contract documented on
 * {@link SpriteAtlas}. `frame` selects which frame to draw (default 0).
 */
export function drawSpriteFrame(
  atlas: SpriteAtlas,
  frame = 0,
  tint?: { dark: readonly [number, number, number]; light: readonly [number, number, number] },
): HTMLCanvasElement {
  const f = atlas.frames[frame];
  const canvas = document.createElement('canvas');
  if (!f || f.w === 0 || f.h === 0) {
    canvas.width = 1;
    canvas.height = 1;
    return canvas;
  }
  canvas.width = f.w;
  canvas.height = f.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas context unavailable');

  const colorBytes = atlas.color.bytes;
  const maskBytes = atlas.remap?.bytes;
  if (!colorBytes) throw new Error('sprite color plane has no bytes (use rgba transport)');
  const aw = atlas.color.width;

  const img = ctx.createImageData(f.w, f.h);
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) {
      const srcIdx = ((f.y + y) * aw + (f.x + x)) * 4;
      const dstIdx = (y * f.w + x) * 4;
      let r = colorBytes[srcIdx]!;
      let g = colorBytes[srcIdx + 1]!;
      let b = colorBytes[srcIdx + 2]!;
      const a = colorBytes[srcIdx + 3]!;
      if (tint && maskBytes && maskBytes[srcIdx + 3]! > 0) {
        const t = maskBytes[srcIdx]! / 255;
        r = Math.round(tint.dark[0] + (tint.light[0] - tint.dark[0]) * t);
        g = Math.round(tint.dark[1] + (tint.light[1] - tint.dark[1]) * t);
        b = Math.round(tint.dark[2] + (tint.light[2] - tint.dark[2]) * t);
      }
      img.data[dstIdx] = r;
      img.data[dstIdx + 1] = g;
      img.data[dstIdx + 2] = b;
      img.data[dstIdx + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
