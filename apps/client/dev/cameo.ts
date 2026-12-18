// Cameo (sidebar build-icon) generation for the dev asset server.
//
// RA2 ships a 60x48 cameo SHP/PCX per techno (artmd `Cameo=<name>`, e.g.
// `[NAPOWR] Cameo=NPWRICON`). When an install exposes that SHP in the mounted
// mixes the plugin serves it verbatim (convertShpToAtlas). But in the probed
// retail YR install the per-unit cameos live in PCX form inside expand/ecache
// archives that are NOT mounted (and this pipeline has no PCX decoder), so those
// cameos are ABSENT — see the probe notes in the plugin.
//
// Rather than ship a flat placeholder, we GENERATE a crisp 60x48 cameo from the
// techno's OWN art (its already-converted color atlas): pick a representative
// frame, trim its transparent margins, scale it to fit a framed panel, and
// composite it onto a dark Soviet-military cameo background with a bevelled
// border. This yields real per-unit pixel-art icons in the sidebar. The compose
// step is a PURE function over RGBA buffers (unit tested in cameo.test.ts); the
// plugin wires it to the live SHP/VXL atlases.

import type { ConvertedSprite } from './sprite.js';

/** Standard RA2 cameo dimensions. */
export const CAMEO_WIDTH = 60;
export const CAMEO_HEIGHT = 48;

/** An RGBA image plane with its dimensions (a view over a converted atlas). */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** `width*height*4` little-endian RGBA bytes. */
  readonly rgba: Uint8Array;
}

/** A rectangle inside an atlas (a packed frame). */
export interface FrameRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The tight bounding box of non-transparent pixels inside `rect`, or null if empty. */
export function opaqueBounds(img: RgbaImage, rect: FrameRect): FrameRect | null {
  let minX = rect.x + rect.w;
  let minY = rect.y + rect.h;
  let maxX = rect.x - 1;
  let maxY = rect.y - 1;
  const x1 = Math.min(rect.x + rect.w, img.width);
  const y1 = Math.min(rect.y + rect.h, img.height);
  for (let y = Math.max(0, rect.y); y < y1; y++) {
    for (let x = Math.max(0, rect.x); x < x1; x++) {
      const a = img.rgba[(y * img.width + x) * 4 + 3]!;
      if (a === 0) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Paint the dark cameo background into `out` (RGBA, CAMEO_WIDTH*CAMEO_HEIGHT): a
 * vertical steel-blue gradient with a 1px bevelled border (light top-left, dark
 * bottom-right) so the icon reads as a raised metal button. Fully opaque.
 */
export function paintCameoBackground(out: Uint8Array): void {
  const w = CAMEO_WIDTH;
  const h = CAMEO_HEIGHT;
  for (let y = 0; y < h; y++) {
    // Gradient: darker at the bottom (t: 0 top .. 1 bottom).
    const t = y / (h - 1);
    const base = [
      Math.round(30 - 14 * t),
      Math.round(42 - 20 * t),
      Math.round(54 - 26 * t),
    ];
    for (let x = 0; x < w; x++) {
      const dst = (y * w + x) * 4;
      let r = base[0]!;
      let g = base[1]!;
      let b = base[2]!;
      const top = y === 0 || x === 0;
      const bottom = y === h - 1 || x === w - 1;
      if (top) { r += 34; g += 40; b += 46; }
      else if (bottom) { r = Math.max(0, r - 16); g = Math.max(0, g - 18); b = Math.max(0, b - 20); }
      out[dst] = Math.min(255, r);
      out[dst + 1] = Math.min(255, g);
      out[dst + 2] = Math.min(255, b);
      out[dst + 3] = 0xff;
    }
  }
}

/**
 * Nearest-neighbour blit of a source sub-rect (`src`) onto `out` at destination
 * offset (dx,dy) scaled to (dw,dh). Alpha-composites over the existing (opaque)
 * background — pixels with src alpha 0 are skipped so the background shows
 * through. Integer nearest-neighbour keeps the pixel art crisp (no blur).
 */
function blitScaled(
  out: Uint8Array,
  src: RgbaImage,
  srect: FrameRect,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  for (let oy = 0; oy < dh; oy++) {
    const sy = srect.y + Math.min(srect.h - 1, Math.floor((oy * srect.h) / dh));
    const py = dy + oy;
    if (py < 0 || py >= CAMEO_HEIGHT) continue;
    for (let ox = 0; ox < dw; ox++) {
      const sx = srect.x + Math.min(srect.w - 1, Math.floor((ox * srect.w) / dw));
      const px = dx + ox;
      if (px < 0 || px >= CAMEO_WIDTH) continue;
      const s = (sy * src.width + sx) * 4;
      const a = src.rgba[s + 3]!;
      if (a === 0) continue;
      const d = (py * CAMEO_WIDTH + px) * 4;
      if (a === 0xff) {
        out[d] = src.rgba[s]!;
        out[d + 1] = src.rgba[s + 1]!;
        out[d + 2] = src.rgba[s + 2]!;
      } else {
        // Simple src-over onto the opaque background.
        const ia = 255 - a;
        out[d] = Math.round((src.rgba[s]! * a + out[d]! * ia) / 255);
        out[d + 1] = Math.round((src.rgba[s + 1]! * a + out[d + 1]! * ia) / 255);
        out[d + 2] = Math.round((src.rgba[s + 2]! * a + out[d + 2]! * ia) / 255);
      }
      out[d + 3] = 0xff;
    }
  }
}

/**
 * Compose a 60x48 cameo from a source atlas frame: trim the frame to its opaque
 * bounds, scale it (integer nearest-neighbour, aspect-preserved) to fit inside a
 * padded content box, and centre it over the bevelled dark background. Returns a
 * single-frame {@link ConvertedSprite} ready for the sprite transport. Pure over
 * the inputs.
 *
 * @param name   the display name for the sprite (the techno id).
 * @param src    the source color atlas (a converted SHP/VXL color plane).
 * @param rect   the frame rect within `src` to draw (e.g. a front-facing pose).
 * @param pad    transparent margin (px) reserved around the icon (default 5).
 */
export function composeCameo(
  name: string,
  src: RgbaImage,
  rect: FrameRect,
  pad = 5,
): ConvertedSprite {
  const out = new Uint8Array(CAMEO_WIDTH * CAMEO_HEIGHT * 4);
  paintCameoBackground(out);

  const bounds = opaqueBounds(src, rect);
  if (bounds) {
    const boxW = CAMEO_WIDTH - pad * 2;
    const boxH = CAMEO_HEIGHT - pad * 2;
    // Aspect-preserved scale to fit the content box. Allow upscaling small
    // sprites (infantry) so they fill the cameo, but cap so we never blow past
    // the box. Scale is a positive real; blit uses nearest-neighbour.
    const scale = Math.min(boxW / bounds.w, boxH / bounds.h);
    const dw = Math.max(1, Math.round(bounds.w * scale));
    const dh = Math.max(1, Math.round(bounds.h * scale));
    const dx = Math.round((CAMEO_WIDTH - dw) / 2);
    const dy = Math.round((CAMEO_HEIGHT - dh) / 2);
    blitScaled(out, src, bounds, dx, dy, dw, dh);
  }

  return {
    name,
    frameCount: 1,
    spriteWidth: CAMEO_WIDTH,
    spriteHeight: CAMEO_HEIGHT,
    atlasWidth: CAMEO_WIDTH,
    atlasHeight: CAMEO_HEIGHT,
    colorRgba: out,
    frames: [{ x: 0, y: 0, w: CAMEO_WIDTH, h: CAMEO_HEIGHT, offsetX: 0, offsetY: 0 }],
    generatedCameo: true,
  };
}

/**
 * Choose the source frame index to draw in a generated cameo, given a converted
 * sprite. Heuristics:
 *   * Buildings (single idle pose in the body half): frame 0.
 *   * 32-facing vehicle atlases: the SOUTH-EAST-ish 3/4 view (facing index 4 of
 *     32) reads best as an icon — front-right, like RA2 vehicle cameos.
 *   * Infantry / multi-frame sheets: frame 0 (the idle/ready stance).
 * The result is clamped to the available frame count.
 */
export function cameoFrameIndex(frameCount: number, is32Facing: boolean): number {
  if (frameCount <= 1) return 0;
  if (is32Facing) return Math.min(frameCount - 1, 4);
  return 0;
}
