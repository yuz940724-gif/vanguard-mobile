// SHP facing -> frame mapping, isolated in ONE place.
//
// WHY A SEPARATE MODULE
// ---------------------
// The sim stores an entity's facing as a uint16 binary angle (BAM): 0 = north,
// increasing CLOCKWISE (16384 = E, 32768 = S, 49152 = W) — see @vanguard/sim
// coords.ts. RA2 SHP sprites store a fixed number of directional frames per
// animation sequence, and the ORDER those frames are laid out has to be verified
// against a real decoded SHP (stage 3). Keeping the quantization here means that
// verification is a one-function change, not a hunt across the entity layer.
//
// THE SHP FACING CONVENTION (to VERIFY visually in stage 3)
// ---------------------------------------------------------
// RA2 directional SHPs lay their facings out starting at SOUTH and going
// CLOCKWISE for vehicles in some art, while others start north — the exact start
// index and winding differ enough between infantry and vehicles that we do NOT
// hard-code an assumption into scattered code. The documented v1 assumption,
// captured in {@link facingToFrameSector} and overridable via {@link FacingLayout},
// is: frame 0 is the sprite's NORTH-facing view and frames advance CLOCKWISE
// (matching the sim's own BAM winding), so sector s = the sprite's view when the
// unit faces s*(65536/facings) BAM. If stage-3 visual decode shows the SHP starts
// at south or winds counter-clockwise, adjust `startSector`/`clockwise` HERE only.
//
// FRAMES-PER-FACING
// -----------------
// An infantry SHP packs several sequences (idle/stand, walk, fire, die...), each a
// run of `facings` frames. v1 draws the STAND view: frame = standStart +
// sector. For a plain N-facing-frames sprite (buildings, simple vehicles) the
// stand sequence starts at 0, so frame === sector. The mapping returns the FINAL
// atlas frame index so callers stay trivial.

/**
 * How a directional SHP's frames are ordered, so the quantizer can be corrected in
 * one spot after the stage-3 visual check without touching call sites.
 */
export interface FacingLayout {
  /** Number of distinct facings the sprite provides (RA2 infantry: 8, vehicles: 8 or 32). */
  readonly facings: number;
  /**
   * Atlas frame index where the drawn animation sequence's facing-0 view begins.
   * The STAND/idle sequence for infantry; 0 for a bare directional sprite.
   */
  readonly sequenceStart: number;
  /**
   * Which BAM facing sector corresponds to the sprite's frame at `sequenceStart`.
   * v1 assumes 0 (the first frame is the NORTH view). Set nonzero if a real SHP
   * decodes to a south-first layout.
   */
  readonly startSector: number;
  /**
   * True if successive frames wind CLOCKWISE with increasing BAM (matches the sim's
   * facing winding). Set false if the SHP winds counter-clockwise.
   */
  readonly clockwise: boolean;
}

/** The v1 default layout: 8 facings, stand at frame 0, north-first, clockwise. */
export const DEFAULT_FACING_LAYOUT: FacingLayout = {
  facings: 8,
  sequenceStart: 0,
  startSector: 0,
  clockwise: true,
};

/**
 * The 32-facing body layout used by prerendered VXL vehicles. The dev server's
 * voxel prerenderer (apps/client/dev/voxelRender.ts) lays out 32 frames where
 * frame `i` is the model rotated by `i*(360/32)` degrees CLOCKWISE from the sim's
 * facing 0 (north), so a straight sector-to-frame mapping applies: north-first,
 * clockwise, sequence at frame 0.
 */
export const VEHICLE_32_FACING_LAYOUT: FacingLayout = {
  facings: 32,
  sequenceStart: 0,
  startSector: 0,
  clockwise: true,
};

const BAM_FULL_TURN = 65536;

/**
 * Quantize a uint16 BAM facing to one of `facings` equal sectors, rounding to the
 * NEAREST sector (so a facing exactly on a boundary snaps to the higher sector and
 * a facing just below the next boundary snaps up — symmetric half-open behaviour).
 * Returns a sector in [0, facings). Pure integer-ish math; input is normalized so
 * out-of-range / negative facings wrap correctly.
 *
 * Rounding: sector = round(facing / sectorSize) mod facings. The +sectorSize/2
 * bias centers each sector on its cardinal so, e.g., 8 sectors put N at facings
 * [-22.5deg, +22.5deg) around 0.
 */
export function quantizeFacing(facing: number, facings: number): number {
  if (facings <= 0) return 0;
  const norm = ((Math.trunc(facing) % BAM_FULL_TURN) + BAM_FULL_TURN) % BAM_FULL_TURN;
  const sectorSize = BAM_FULL_TURN / facings;
  const sector = Math.round(norm / sectorSize) % facings;
  return sector;
}

/**
 * Map a sim BAM facing to the SHP facing SECTOR for a given layout, applying the
 * start-sector offset and winding direction. Returns a sector in [0, facings).
 * This is the ONE function to adjust after the stage-3 visual verification.
 */
export function facingToFrameSector(facing: number, layout: FacingLayout = DEFAULT_FACING_LAYOUT): number {
  const raw = quantizeFacing(facing, layout.facings);
  // The sprite's frame at sequenceStart shows `startSector`. A unit facing sector
  // `raw` therefore wants the frame `raw - startSector` steps along the winding.
  let rel = raw - layout.startSector;
  if (!layout.clockwise) rel = -rel;
  return ((rel % layout.facings) + layout.facings) % layout.facings;
}

/**
 * The FINAL atlas frame index to draw for a unit at `facing`, given its layout and
 * frame count. Falls back to frame 0 when the computed frame is out of range (a
 * placeholder sprite, or a sprite with fewer frames than the layout claims), so a
 * missing directional view never indexes past the atlas.
 */
export function facingToFrame(
  facing: number,
  layout: FacingLayout = DEFAULT_FACING_LAYOUT,
  frameCount = Infinity,
): number {
  const sector = facingToFrameSector(facing, layout);
  const frame = layout.sequenceStart + sector;
  return frame >= 0 && frame < frameCount ? frame : 0;
}
