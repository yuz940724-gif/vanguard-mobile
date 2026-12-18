// @vanguard/render — RUNTIME ASSET FORMAT.
//
// This module defines the browser-consumable shapes the render layer draws from.
// It is the single contract between *asset producers* and the *renderer*:
//
//   * BYO track (Stage 1): apps/client/dev/assetPlugin.ts reads the user's real
//     RA2/YR install (SHP/PAL/TMP/rules) and emits these shapes over HTTP.
//   * Future original-art track (M-later): a pipeline that ships GPLv3-clean
//     original sprites emits the SAME shapes. Nothing downstream changes.
//
// Design rules that make one format serve both tracks:
//   * No palette indices leak past this boundary. Producers resolve SHP/TMP
//     palette indices to straight RGBA here, so the renderer never needs a
//     palette to draw — a future original-art atlas is already RGBA and drops in.
//   * Team color is carried as a SEPARATE grayscale REMAP MASK, not baked in.
//     See {@link SpriteAtlas.remap}. This keeps per-player tinting a pure shader
//     / canvas-composite step independent of how the art was authored.
//   * Geometry (frame rects, tile diamonds, draw offsets) is plain numbers so
//     the format is JSON- and structured-clone-friendly and needs no engine
//     types to interpret.
//
// FLOATS ARE FINE here — this is outside the determinism wall. None of these
// shapes feed the sim; they are draw-time data only.

// ---------------------------------------------------------------------------
// Pixel payloads
// ---------------------------------------------------------------------------

/**
 * How an atlas' pixels are delivered. The BYO dev server can serve either; the
 * renderer branches on the discriminant.
 *
 *   * `'rgba'`  — raw, un-premultiplied 8-bit RGBA bytes, row-major, tightly
 *     packed at `width*height*4`. Fastest to blit into a canvas ImageData or a
 *     `THREE.DataTexture` with zero decode. This is what the dev server serves
 *     over the binary sprite endpoint (a JSON sidecar carries the geometry).
 *   * `'png'` — a PNG file (as a data URL or raw bytes) for cases where a
 *     browser-native image decode is preferable (e.g. dropping straight into an
 *     `<img>` or `ImageBitmap`). The dev server can PNG-encode server-side with
 *     the zero-native-dep encoder in {@link encodePng} (apps/client/dev).
 */
export type PixelFormat = 'rgba' | 'png';

/**
 * A block of image pixels plus its dimensions and format. Used for both the
 * color atlas and (optionally) the remap mask.
 */
export interface ImagePixels {
  readonly format: PixelFormat;
  /** Atlas width in pixels (power-of-two in the BYO track). */
  readonly width: number;
  /** Atlas height in pixels (power-of-two in the BYO track). */
  readonly height: number;
  /**
   * The pixel bytes. For `format:'rgba'` this is exactly `width*height*4` bytes
   * of straight RGBA. For `format:'png'` this is the encoded PNG file bytes.
   * When the payload is transported as a data URL instead of bytes, {@link url}
   * carries it and this is omitted.
   */
  readonly bytes?: Uint8Array;
  /**
   * A data URL (`data:image/png;base64,...`) or blob/object URL carrying the
   * pixels, as an alternative to {@link bytes}. Exactly one of {@link bytes} or
   * {@link url} is present.
   */
  readonly url?: string;
}

// ---------------------------------------------------------------------------
// Sprite atlases (SHP-derived, or future original art)
// ---------------------------------------------------------------------------

/**
 * One packed frame inside a {@link SpriteAtlas}. `(x,y,w,h)` is the frame's rect
 * in the atlas image; `(offsetX,offsetY)` is where the frame's top-left sits
 * relative to the sprite's shared bounding box, so multi-facing sprites whose
 * frames have differing sizes still align when drawn.
 *
 * A frame with `w===0 || h===0` is an empty/placeholder frame (SHP files carry
 * these); it occupies no atlas area and should be skipped when drawing.
 */
export interface AtlasFrame {
  /** Left of the frame rect within the atlas image, in pixels. */
  readonly x: number;
  /** Top of the frame rect within the atlas image, in pixels. */
  readonly y: number;
  /** Frame width in pixels. */
  readonly w: number;
  /** Frame height in pixels. */
  readonly h: number;
  /**
   * X offset of this frame's top-left relative to the sprite bounding box
   * (SHP per-frame `x`). Add to the draw anchor to place the frame.
   */
  readonly offsetX: number;
  /** Y offset relative to the sprite bounding box (SHP per-frame `y`). */
  readonly offsetY: number;
}

/**
 * One state's frame run inside a {@link SpriteSequence}. Mirrors an artmd.ini
 * `[Sequence]` entry `start,count,facingStride[,dir]` (see apps/client/dev/
 * sequence.ts for the grammar). The render layer selects a frame with
 * `start + facingSector*facingStride + (animStep % count)`.
 */
export interface SpriteSequenceState {
  /** First SHP frame index of this state's run. */
  readonly start: number;
  /** Animation frames per facing (walk-cycle length; 1 for a static pose). */
  readonly count: number;
  /** Frames advanced per facing; 0 for a non-directional state. */
  readonly facingStride: number;
}

/**
 * An infantry sprite's animation states (from its artmd `Sequence=`), so the
 * entity layer can pick the Ready pose vs. a Walk cycle by facing + render clock.
 * Present only on directional infantry atlases; omitted otherwise.
 */
export interface SpriteSequence {
  /** Number of facings the directional states index across (8 for RA2 infantry). */
  readonly facings: number;
  /** State runs keyed by lowercased state name (e.g. `ready`, `walk`, `fireup`). */
  readonly states: Readonly<Record<string, SpriteSequenceState>>;
}

/**
 * A packed sprite sheet: one atlas image holding every frame of a SHP (or an
 * original-art sprite), plus optional team-color data.
 *
 * TEAM COLOR / REMAP — how it works:
 *   RA2 SHP art reserves palette indices {@link REMAP_RANGE} (16..31) as the
 *   "remap ramp": at draw time the engine replaces those 16 shades with a ramp
 *   of the owning player's house color (a dark→light gradient). To keep the
 *   color atlas player-agnostic, producers must:
 *     1. In the COLOR atlas ({@link color}), render remap pixels using the
 *        NEUTRAL palette's own 16..31 entries (a gray ramp) — NOT baked to any
 *        player. Rendering with the neutral ramp means an un-tinted draw already
 *        looks correct-ish (gray), and the mask governs recoloring.
 *     2. Emit a SEPARATE grayscale {@link remap} mask atlas, pixel-aligned to
 *        the color atlas. Each remap pixel's mask value is its *ramp position*
 *        (index-16 scaled 0..255): index 16 -> ~0 (darkest), index 31 -> 255
 *        (lightest). Non-remap pixels are 0 in the mask AND the mask's alpha is
 *        0 there, so the renderer can test either channel.
 *   The renderer then tints: `finalRGB = lerp(houseDark, houseLight, mask/255)`
 *   wherever `maskAlpha>0`, else the color atlas pixel is used verbatim. This is
 *   a pure per-player composite the shader/canvas does at draw time.
 *
 * When a sprite has no remap pixels at all, {@link remap} is omitted.
 */
export interface SpriteAtlas {
  /** Source identifier (e.g. the SHP name `napowr.shp`), for debugging/caching. */
  readonly name: string;
  /** Number of frames (equals `frames.length`). */
  readonly frameCount: number;
  /** Sprite bounding-box width shared by all frames (SHP `cx`). */
  readonly spriteWidth: number;
  /** Sprite bounding-box height shared by all frames (SHP `cy`). */
  readonly spriteHeight: number;
  /** The color atlas image (RGBA, remap pixels drawn with the neutral ramp). */
  readonly color: ImagePixels;
  /**
   * The grayscale remap mask atlas, pixel-aligned to {@link color}. Present only
   * when the sprite has remap pixels. See the class doc for the encoding.
   */
  readonly remap?: ImagePixels;
  /** Per-frame rects + offsets, indexed by frame number. */
  readonly frames: readonly AtlasFrame[];
  /**
   * True when this atlas is a procedurally-generated PLACEHOLDER rather than real
   * art. Retail vehicles (HTNK, HARV, SMCV) are VXL voxel models: the BYO server
   * now PRERENDERS their real .vxl/.hva into a 32-facing atlas (this flag is unset
   * for those). The placeholder — a flat colored diamond with this flag set — is
   * only the FALLBACK when a vehicle's voxel art is missing from the install.
   */
  readonly placeholder?: boolean;
  /**
   * SHADOW HALF: RA2 SHPs store drop shadows as the second half of the frame list
   * (shadow of frame `i` is frame `i + frameCount/2`). When this atlas carries a
   * POPULATED shadow half, `shadowFrameBase` is `frameCount/2` — the render layer
   * draws frame `bodyFrame + shadowFrameBase` as a flat dark decal under the body.
   * Absent when the sprite has no frames in its shadow half (e.g. cons.shp, whose
   * shadow-half headers decode empty) — those fall back to a synthetic blob shadow.
   */
  readonly shadowFrameBase?: number;
  /**
   * Animation sequence table for directional infantry (from artmd `Sequence=`).
   * Lets the entity layer pick a Ready pose vs. a Walk cycle by facing + render
   * clock. Absent for buildings, vehicles, and non-sequenced sprites.
   */
  readonly sequence?: SpriteSequence;
  /**
   * On-screen SCALE multiplier applied to this atlas' frames when drawn (default 1
   * when absent). Lets a HIGH-RES source (e.g. AI-generated HD building art baked at
   * 2x the native footprint) declare frame rects in its own hi-dpi pixels while the
   * render layer shrinks the quad to the SHP-equivalent footprint — the GPU then
   * downsamples the 2x texture, giving a crisp retina result at the same iso size.
   * SHP/VXL atlases omit this (draw 1:1). See entities.ts drawSprite.
   */
  readonly renderScale?: number;
  /**
   * SEPARATE TURRET part for a turreted voxel vehicle. Its own 32-facing atlas
   * (turret + gun barrel composited), drawn by the entity's TURRET facing at a
   * pivot on the hull, over the body. Present only when the model ships a turret
   * VXL. The entity layer draws {@link TurretAtlas.frames} by turretFacing and
   * offsets the quad by the projected {@link TurretAtlas.pivot}.
   */
  readonly turret?: TurretAtlas;
}

/**
 * A voxel vehicle's independently-rotating TURRET atlas (see {@link SpriteAtlas.turret}).
 * Mirrors a SpriteAtlas' color/remap planes + frames, plus a 3D pivot on the hull.
 * The 32 frames are the turret rendered at each sim facing, centered on the pivot,
 * at the SAME scale as the body — so the render layer draws frame[turretSector] over
 * the body offset by the pivot.
 */
export interface TurretAtlas {
  /** Number of turret facing frames (32, matching the body). */
  readonly frameCount: number;
  /** Turret sprite bounding-box width shared by all frames. */
  readonly spriteWidth: number;
  /** Turret sprite bounding-box height shared by all frames. */
  readonly spriteHeight: number;
  /** The turret color atlas (RGBA, remap pixels drawn with the neutral ramp). */
  readonly color: ImagePixels;
  /** The turret remap mask, pixel-aligned to {@link color}; absent when no remap. */
  readonly remap?: ImagePixels;
  /** Per-frame rects + offsets, indexed by turret facing sector. */
  readonly frames: readonly AtlasFrame[];
  /**
   * The turret rotation pivot in the BODY render frame: `[x, y, z]` with x right,
   * y forward, z up, in the same units as the body atlas geometry. The renderer
   * rotates `(x, y)` by the BODY facing (the pivot is fixed on the hull) and
   * projects it (z lifts straight up on screen) to place the turret quad.
   */
  readonly pivot: readonly [number, number, number];
}

/**
 * Player-remap palette index range for RA2/YR SHP art (16..31 inclusive),
 * duplicated here so asset consumers need not import the formats layer. The
 * source of truth is `@vanguard/formats` REMAP_INDEX_START/END.
 */
export const REMAP_RANGE = { start: 16, end: 31 } as const;

// ---------------------------------------------------------------------------
// Terrain tile sets (TMP-derived)
// ---------------------------------------------------------------------------

/**
 * One isometric terrain tile packed into a {@link TerrainTileSet} atlas. The
 * rect `(x,y,w,h)` is the tile's diamond raster in the atlas; `height` and
 * `rampType` carry the sim-relevant slope metadata straight from the TMP header
 * so the renderer can offset/ramp the tile without re-parsing.
 */
export interface TerrainTile {
  /** Theater tile-template index (TMP file id), for lookup by map tileNum. */
  readonly tileIndex: number;
  /** Sub-tile index within the template (a template packs several cells). */
  readonly subTile: number;
  /** Left of the tile rect within the atlas image, in pixels. */
  readonly x: number;
  /** Top of the tile rect within the atlas image, in pixels. */
  readonly y: number;
  /**
   * Tile raster width in pixels. Base ground tiles are 60 wide; cliff/slope tiles
   * carry a composited cliff-face overlay and can be WIDER than 60.
   */
  readonly w: number;
  /**
   * Tile raster height in pixels. Base ground tiles are 30 tall; cliff/slope tiles
   * are TALLER because the composited cliff face rises above and/or drops below
   * the 30px diamond.
   */
  readonly h: number;
  /**
   * X of the tile's DIAMOND top-left within the `w`x`h` raster. The renderer
   * places the quad so this point lands at the cell's screen origin, so a cliff
   * face that juts left of the diamond draws in the right place. 0 for base tiles.
   */
  readonly anchorX?: number;
  /** Y of the tile's diamond top-left within the raster (>0 when art rises above). */
  readonly anchorY?: number;
  /** Cell height level (half-cell steps this tile is raised). TMP `height`. */
  readonly height: number;
  /** Ramp/slope type (0 = flat). TMP `rampType`. */
  readonly rampType: number;
}

/**
 * A packed theater tile atlas: one RGBA image holding every used terrain tile
 * for a theater, plus per-tile geometry/slope metadata. Tiles are keyed by
 * `(tileIndex, subTile)` matching a map's IsoMapPack tileNum/subTile.
 */
export interface TerrainTileSet {
  /** Theater name (e.g. `temperate`). */
  readonly theater: string;
  /** Tile raster width in pixels (60 in RA2). */
  readonly tileWidth: number;
  /** Tile raster height in pixels (30 in RA2). */
  readonly tileHeight: number;
  /** The tile atlas image (RGBA). */
  readonly atlas: ImagePixels;
  /** Per-tile rects + slope metadata. */
  readonly tiles: readonly TerrainTile[];
  /**
   * Per-map resolution coverage from the producer, when available. Lets the
   * client surface silently-dropped tiles (a regression that renders as black
   * terrain gaps). Absent when the producer does not report it.
   */
  readonly stats?: TerrainResolutionStats;
}

/**
 * How many of a map's terrain cells resolved to a drawable atlas tile. A high
 * `missCells` (or low `resolvedCells / (totalCells - clearCells)`) means the tile
 * pipeline is dropping ground the map defines — the classic "mostly black
 * terrain" bug. The client logs this once so gaps never fail silently.
 */
export interface TerrainResolutionStats {
  /** Total IsoMapPack cells the map carries. */
  readonly totalCells: number;
  /** Cells with the clear/empty sentinel (0xffff) — no tile expected. */
  readonly clearCells: number;
  /** Non-clear cells that resolved to a drawable atlas tile. */
  readonly resolvedCells: number;
  /** Non-clear cells that could NOT be resolved (silent-drop candidates). */
  readonly missCells: number;
  /** Distinct (tileNum,subTile) keys seen among non-clear cells. */
  readonly distinctTiles: number;
  /** Distinct tiles actually packed into the atlas. */
  readonly packedTiles: number;
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

/**
 * A 256-entry, 8-bit-per-channel palette exposed to the render layer. This is
 * chiefly diagnostic/tooling data — the sprite and terrain atlases are already
 * RGBA-resolved so the renderer does not need a palette to draw. It is still
 * useful for generating house-color ramps (indices 16..31) and for debugging.
 */
export interface PaletteData {
  /** Source name (e.g. `unittem.pal`). */
  readonly name: string;
  /**
   * Packed 8-bit RGB, 3 bytes per entry (768 bytes). Entry `i`'s red byte is at
   * `rgb[i*3]`.
   */
  readonly rgb: Uint8Array;
}

// ---------------------------------------------------------------------------
// House colors (for remap tinting)
// ---------------------------------------------------------------------------

/**
 * A player's house color as the two endpoints of the remap ramp. The renderer
 * lerps between {@link dark} and {@link light} by the mask value (0..255) to
 * reproduce the 16-shade in-game ramp. Values are straight 8-bit RGB.
 */
export interface HouseColor {
  readonly dark: readonly [number, number, number];
  readonly light: readonly [number, number, number];
}
