// Render-clock animation math (PURE, no three.js, no sim writes).
//
// Stage 3 gives sprites LIFE without touching the deterministic sim: every clock
// here is driven by the world's RENDER tick (`world.tick`, read-only) and pure
// per-entity bookkeeping the render layer owns. None of this feeds a hash.
//
// Three animation clocks live here:
//   1. WALK CYCLE — a moving unit steps through its walk sequence; an idle unit
//      holds the ready pose. See {@link walkAnimStep}.
//   2. BUILDING BUILDUP — a freshly-placed building plays its buildup SHP once
//      (~15fps) then swaps to the idle frame. See {@link buildupFrame}.
//   3. IDLE STRUCTURE ANIM — a running structure loops its active-anim SHP (power
//      plant hum, radar dish). See {@link loopFrame}.
//
// The render layer converts a sim tick count into a frame index via these; because
// they are pure, the exact progression is unit-tested without a GPU or a sim.

/**
 * The animation step for a walking unit: how many walk-cycle frames have elapsed
 * since the render clock started, at `framesPerTick`-derived rate. We advance one
 * walk frame every `ticksPerFrame` render ticks so the cycle reads at a natural
 * cadence regardless of the 15 tps sim rate. `nowTick` is the world's current tick.
 *
 * Pure: `floor(nowTick / ticksPerFrame)`. The caller takes `% count` against the
 * sequence's frame count. A non-positive `ticksPerFrame` clamps to 1 (advance every
 * tick) so a misconfigured rate never divides by zero or freezes the cycle.
 */
export function walkAnimStep(nowTick: number, ticksPerFrame: number): number {
  const rate = ticksPerFrame > 0 ? ticksPerFrame : 1;
  return Math.floor(nowTick / rate);
}

/**
 * A generic forward-looping animation frame: `floor(elapsed / ticksPerFrame) %
 * count`. Used for looping structure idle anims (power plant, radar). `elapsed` is
 * ticks since an arbitrary epoch (the world tick works — the loop is phase-agnostic).
 * Returns 0 for an empty/one-frame animation. Pure + tested.
 */
export function loopFrame(elapsed: number, count: number, ticksPerFrame: number): number {
  if (count <= 1) return 0;
  const rate = ticksPerFrame > 0 ? ticksPerFrame : 1;
  const step = Math.floor(elapsed / rate);
  return ((step % count) + count) % count;
}

/** The state of a building's one-shot buildup animation at a given render tick. */
export interface BuildupState {
  /** True while the buildup animation is still playing (draw the buildup SHP). */
  readonly playing: boolean;
  /** The buildup SHP frame to draw while {@link playing}; -1 once finished. */
  readonly frame: number;
}

/**
 * Progress a building's ONE-SHOT buildup animation. From the tick the building was
 * placed (`placedTick`), the buildup SHP plays frame 0..`frameCount-1` forward, one
 * frame every `ticksPerFrame` render ticks, then STOPS (never loops) and reports
 * `playing:false` so the caller swaps to the idle building sprite.
 *
 * Retail plays buildup at ~15fps; at the sim's 15 tps that is `ticksPerFrame = 1`.
 * A buildup with `frameCount <= 0` reports finished immediately (no art). Pure +
 * unit tested; the render layer keeps only `placedTick` per building id.
 */
export function buildupFrame(
  nowTick: number,
  placedTick: number,
  frameCount: number,
  ticksPerFrame: number,
): BuildupState {
  if (frameCount <= 0) return { playing: false, frame: -1 };
  const rate = ticksPerFrame > 0 ? ticksPerFrame : 1;
  const elapsed = nowTick - placedTick;
  if (elapsed < 0) return { playing: false, frame: -1 };
  const step = Math.floor(elapsed / rate);
  if (step >= frameCount) return { playing: false, frame: -1 };
  return { playing: true, frame: step };
}

/** Progress of a bottom-up HD-body construction reveal. */
export interface BuildupReveal {
  /** True while the reveal is in progress (draw the HD body clipped to {@link fraction}). */
  readonly building: boolean;
  /** Bottom-anchored visible height fraction in (0, 1]; reaches 1 on the final buildup tick. */
  readonly fraction: number;
}

/**
 * The bottom-up REVEAL progress for a freshly-placed building rendered from a SINGLE-frame
 * HD body (which has no retail buildup art). Instead of playing the retail *MK SHP — which
 * would show the ORIGINAL RA2 building and then pop to the structurally-different HD body on
 * completion — the render layer reveals the HD body from its base upward over the SAME duration
 * the retail buildup would take (`frameCount * ticksPerFrame` render ticks), so construction
 * stays coherent HD art with no retail/HD pop.
 *
 * Timing mirrors {@link buildupFrame} exactly (same frameCount/ticksPerFrame), so a mode toggle
 * changes only WHAT is drawn, never HOW LONG. The visible fraction runs `(step+1)/frameCount`,
 * i.e. the base is already visible on the first frame (no one-frame invisible gap) and the body
 * is FULLY revealed on the final playing frame (`step === frameCount-1` → fraction 1), so the
 * hand-off to the static idle HD body is seamless. `building:false` once the reveal completes.
 * Pure + unit tested.
 */
export function buildupReveal(
  nowTick: number,
  placedTick: number,
  frameCount: number,
  ticksPerFrame: number,
): BuildupReveal {
  if (frameCount <= 0) return { building: false, fraction: 1 };
  const rate = ticksPerFrame > 0 ? ticksPerFrame : 1;
  const elapsed = nowTick - placedTick;
  if (elapsed < 0) return { building: true, fraction: 1 / frameCount };
  const step = Math.floor(elapsed / rate);
  if (step >= frameCount) return { building: false, fraction: 1 };
  return { building: true, fraction: (step + 1) / frameCount };
}
