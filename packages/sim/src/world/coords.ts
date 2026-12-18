// Coordinate systems for the RA2-style world grid.
//
// TWO SPATIAL RESOLUTIONS
// -----------------------
//   - CELL coordinates: integer (x, y) tile indices into the map grid.
//   - LEPTON coordinates: sub-cell integer position. Each cell is `LEPTONS_PER_CELL`
//     leptons on a side (RA2 uses 256), so a lepton position is `cell * 256 + offset`
//     with the offset in [0, 256). This mirrors Westwood's fixed sub-cell grid and
//     lets movement/targeting be exact integer math with no floating point.
//
// FACING
// ------
// Facing is a 16-bit binary angle (BAM): a uint16 in [0, 65535] where 0 is a
// documented reference direction and the value wraps modulo 65536. This matches
// the RA2 engine's angle representation (it stored facings as a byte or word of
// "binary angle measurement"), so rotation is a plain integer add with wraparound
// and there is never any float/radian conversion in sim state.
//
//   Reference: facing 0 points toward -Y (north / "up" on the map), and facing
//   increases CLOCKWISE (0 = N, 16384 = E, 32768 = S, 49152 = W). This convention
//   is fixed and documented so all direction math agrees across the codebase.
//
// All quantities here are plain JS integers (never floats). Distances are returned
// in integer leptons; the squared-euclidean variant avoids sqrt entirely, and the
// Manhattan/Chebyshev variants need no sqrt at all.

/** Leptons per cell edge (RA2's sub-cell resolution). */
export const LEPTONS_PER_CELL = 256;

/** Full turn in binary-angle units (facing wraps modulo this). */
export const FACING_FULL_TURN = 65536;

/** Cardinal/ordinal facings, clockwise from north. Handy named constants. */
export const FACING_N = 0;
export const FACING_NE = 8192;
export const FACING_E = 16384;
export const FACING_SE = 24576;
export const FACING_S = 32768;
export const FACING_SW = 40960;
export const FACING_W = 49152;
export const FACING_NW = 57344;

/** Integer cell coordinate (tile index). */
export interface CellCoord {
  readonly x: number;
  readonly y: number;
}

/** Integer lepton (sub-cell) coordinate. */
export interface LeptonCoord {
  readonly x: number;
  readonly y: number;
}

/** Truncate any JS number to a signed 32-bit integer. */
function i32(n: number): number {
  return n | 0;
}

/** Build a cell coordinate from two integers (coerced to int). */
export function cell(x: number, y: number): CellCoord {
  return { x: i32(x), y: i32(y) };
}

/** Build a lepton coordinate from two integers (coerced to int). */
export function lepton(x: number, y: number): LeptonCoord {
  return { x: i32(x), y: i32(y) };
}

/**
 * Convert a cell coordinate to the lepton coordinate at the cell's CENTER.
 * The center offset is `LEPTONS_PER_CELL / 2` (128) on each axis, matching how
 * RA2 places a unit at rest in the middle of its tile.
 */
export function cellToLeptonCenter(c: CellCoord): LeptonCoord {
  const half = LEPTONS_PER_CELL >> 1;
  return {
    x: i32(c.x * LEPTONS_PER_CELL + half),
    y: i32(c.y * LEPTONS_PER_CELL + half),
  };
}

/**
 * Convert a cell coordinate to the lepton coordinate at the cell's top-left
 * ORIGIN (offset 0,0 within the cell).
 */
export function cellToLeptonOrigin(c: CellCoord): LeptonCoord {
  return {
    x: i32(c.x * LEPTONS_PER_CELL),
    y: i32(c.y * LEPTONS_PER_CELL),
  };
}

/**
 * Convert a lepton coordinate to the cell that contains it. Uses arithmetic
 * floor division so negative lepton coordinates map to the correct (more
 * negative) cell rather than truncating toward zero.
 */
export function leptonToCell(l: LeptonCoord): CellCoord {
  return {
    x: floorDiv(l.x, LEPTONS_PER_CELL),
    y: floorDiv(l.y, LEPTONS_PER_CELL),
  };
}

/**
 * The sub-cell offset (0..LEPTONS_PER_CELL-1 on each axis) of a lepton position
 * within its containing cell. Always non-negative, even for negative inputs.
 */
export function leptonSubOffset(l: LeptonCoord): LeptonCoord {
  return {
    x: mod(l.x, LEPTONS_PER_CELL),
    y: mod(l.y, LEPTONS_PER_CELL),
  };
}

/** Floor division for integers (rounds toward -Infinity). */
function floorDiv(n: number, d: number): number {
  const q = Math.trunc(n / d);
  const r = n - q * d;
  // If remainder is nonzero and signs of remainder and divisor differ, adjust.
  return r !== 0 && ((r < 0) !== (d < 0)) ? q - 1 : q;
}

/** Non-negative modulo (result has the sign of the divisor's magnitude, i.e. >= 0 for positive d). */
function mod(n: number, d: number): number {
  const r = n % d;
  return r < 0 ? r + d : r;
}

/** Two cell coordinates are equal iff both axes match. */
export function cellEquals(a: CellCoord, b: CellCoord): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Two lepton coordinates are equal iff both axes match. */
export function leptonEquals(a: LeptonCoord, b: LeptonCoord): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * Normalize any integer angle into the canonical [0, 65535] binary-angle range
 * (modulo a full turn). Negative inputs wrap correctly.
 */
export function normalizeFacing(f: number): number {
  return mod(i32(f), FACING_FULL_TURN);
}

/**
 * Add a signed delta to a facing and wrap into [0, 65535]. Positive delta
 * rotates clockwise (toward E from N) per this module's convention.
 */
export function rotateFacing(f: number, delta: number): number {
  return normalizeFacing(f + delta);
}

/**
 * Shortest signed angular difference from `from` to `to`, in binary-angle units,
 * in the range [-32768, 32767]. Positive means `to` is clockwise of `from`.
 * Pure integer math — used by turn logic to pick the shorter rotation direction.
 */
export function facingDelta(from: number, to: number): number {
  let d = normalizeFacing(to) - normalizeFacing(from);
  if (d > FACING_FULL_TURN >> 1) d -= FACING_FULL_TURN;
  if (d < -(FACING_FULL_TURN >> 1)) d += FACING_FULL_TURN;
  return d;
}

/**
 * The binary-angle facing that points from the origin toward the vector (dx, dy), using
 * this module's convention (0 = -Y/north, clockwise, +X = E = 16384, +Y = S = 32768).
 *
 * NO Math.atan2 / floats. This is a documented integer octant approximation refined to
 * 32 sectors (each 65536/32 = 2048 binary-angle units wide, i.e. 11.25 degrees). The
 * error is at most half a sector (~5.6 degrees), which is imperceptible for unit facing;
 * exact per-degree turning is deferred (FIDELITY). The refinement inside an octant is a
 * linear interpolation on the ratio of the minor to major axis component — an integer
 * approximation of atan within +-45 degrees that is monotonic and, crucially, a pure
 * deterministic function of (dx, dy) so two peers always compute the identical facing.
 *
 * Derivation: within one 45-degree octant the true angle is atan(minor/major). We
 * approximate that fraction of the octant by minor*8/major rounded (an octant spans
 * 8192 binary-angle units = 4 sectors), giving a piecewise-linear 32-sector result. A
 * zero vector returns the reference facing 0 (documented: no direction implies "north").
 */
export function facingToward(dx: number, dy: number): number {
  const x = i32(dx);
  const y = i32(dy);
  if (x === 0 && y === 0) return FACING_N; // no direction -> reference facing
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  // Octant span in binary-angle units (65536 / 8 = 8192). We refine within an octant to
  // 4 sub-sectors (32 total) via `frac` in [0, OCTANT].
  const OCTANT = FACING_FULL_TURN >> 3; // 8192
  // frac approximates atan(minor/major) as a fraction of the octant. Round-to-nearest.
  const major = ax >= ay ? ax : ay;
  const minor = ax >= ay ? ay : ax;
  // minor/major in [0,1] mapped to [0, OCTANT]. Integer rounding: (minor*OCTANT + major/2)/major.
  const frac = ((minor * OCTANT + (major >> 1)) / major) | 0;
  // Assemble the angle by octant. Convention: 0=-Y(N), 90deg CW = +X(E)=16384.
  // We handle each of the 8 octants explicitly from the signs of x,y and which axis is major.
  let facing: number;
  if (ax >= ay) {
    // Nearer the horizontal (E/W) axis. Angle measured from E (+X) = 16384 or W (-X) = 49152.
    if (x >= 0) {
      // East half: between NE-ish and SE-ish around E(16384).
      facing = y < 0 ? FACING_E - frac : FACING_E + frac; // up(-y) rotates toward N, down toward S
    } else {
      // West half around W(49152).
      facing = y < 0 ? FACING_W + frac : FACING_W - frac;
    }
  } else {
    // Nearer the vertical (N/S) axis. Angle measured from N(0) or S(32768).
    if (y < 0) {
      // North half around N(0). frac rotates toward E(+x) or W(-x).
      facing = x >= 0 ? frac : FACING_FULL_TURN - frac;
    } else {
      // South half around S(32768).
      facing = x >= 0 ? FACING_S - frac : FACING_S + frac;
    }
  }
  return normalizeFacing(facing);
}

/**
 * Manhattan (L1) distance between two lepton positions, in leptons. No sqrt.
 * |dx| + |dy|.
 */
export function manhattanLeptons(a: LeptonCoord, b: LeptonCoord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * Chebyshev (L-infinity) distance between two lepton positions, in leptons.
 * max(|dx|, |dy|). No sqrt. This is the natural "king-move" distance on the
 * cell grid when applied to cell coordinates.
 */
export function chebyshevLeptons(a: LeptonCoord, b: LeptonCoord): number {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return dx >= dy ? dx : dy;
}

/**
 * Squared euclidean distance between two lepton positions, in leptons^2.
 * Avoids sqrt so callers can compare distances or thresholds exactly with
 * integer math. Computed as a JS number; for lepton coordinates within a
 * reasonable map (< ~46000 leptons apart per axis) the result stays within
 * exact double-integer range (2^53). Callers needing very large ranges should
 * use `squaredEuclideanLeptonsBig`.
 */
export function squaredEuclideanLeptons(a: LeptonCoord, b: LeptonCoord): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/**
 * Exact squared euclidean distance as a BigInt, safe for any 32-bit-range
 * coordinates. Use when the plain-number variant could exceed 2^53.
 */
export function squaredEuclideanLeptonsBig(a: LeptonCoord, b: LeptonCoord): bigint {
  const dx = BigInt(a.x - b.x);
  const dy = BigInt(a.y - b.y);
  return dx * dx + dy * dy;
}

/** Manhattan distance between two cells, in cells. |dx| + |dy|. */
export function manhattanCells(a: CellCoord, b: CellCoord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Chebyshev (king-move) distance between two cells, in cells. max(|dx|,|dy|). */
export function chebyshevCells(a: CellCoord, b: CellCoord): number {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return dx >= dy ? dx : dy;
}
