// The fixed-timestep sim loop, decoupled from render.
//
// The sim advances at EXACTLY TICKS_PER_SECOND using an accumulator over
// performance.now: each frame we add elapsed wall-time and step the sim once per
// whole tick interval, draining pending orders into each step. Rendering runs at
// rAF rate and reads the (post-step) world — there is no sub-tick interpolation in
// v1 (renderer.ts documents this fidelity choice).
//
// SIM ISOLATION GUARDRAIL: in dev mode we hashWorld() immediately before and after
// each render() and assert they match. render() is a pure draw over world state;
// if a hash changes across it, the render layer illegally mutated the sim and we
// throw loudly rather than let a desync hide.

import { advance, hashWorld, TICKS_PER_SECOND, type World, type Order } from '@vanguard/sim';

/**
 * Max sim ticks to drain in one heartbeat step. Sized for a HIDDEN tab: Chrome
 * clamps even the worker's nested setTimeout to >=1000ms (15 ticks/beat at 15tps),
 * so the budget must cover a clamped beat with headroom or the backlog drop below
 * turns background play into permanent ~53% slow-motion. 30 covers a 2s clamp;
 * a gap beyond that is a genuine suspend and is dropped bounded (see planStep).
 */
export const MAX_TICKS_PER_STEP = 30;
/** Milliseconds per sim tick. */
export const MS_PER_TICK = 1000 / TICKS_PER_SECOND;

/** One heartbeat's drain plan: whole ticks to run + wall-time debt to carry. */
export interface StepPlan {
  ticks: number;
  accAfter: number;
}

/**
 * Pure accumulator policy for one heartbeat: drain up to MAX_TICKS_PER_STEP whole
 * ticks, carry at most one further full budget of debt, and drop the rest. The cap
 * bounds a catch-up burst after a real suspend (no multi-second fast-forward, no
 * stall spiral) while a merely CLAMPED heartbeat (hidden tab, 1-2s beats) drains
 * its full backlog every beat so game-time keeps tracking wall-time.
 */
export function planStep(accMs: number, maxTicks: number = MAX_TICKS_PER_STEP): StepPlan {
  const ticks = Math.min(Math.floor(accMs / MS_PER_TICK), maxTicks);
  let accAfter = accMs - ticks * MS_PER_TICK;
  const debtCap = MS_PER_TICK * maxTicks;
  if (accAfter > debtCap) accAfter = debtCap;
  return { ticks, accAfter };
}

/**
 * Clamp a game-speed multiplier to a sane range. Guards a hand-written deep link from wedging
 * the loop: non-finite/<=0 falls back to 1 (the pre-speed-setting rate); the cap of 4 bounds the
 * per-beat drain budget. The menu only ever produces {@link import('./menuParams.js').SPEED_MULTIPLIER}
 * values (1 / 1.5 / 2); this is the single enforcement point for anything else.
 */
export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 1;
  return speed > 4 ? 4 : speed;
}

/**
 * Wall-clock milliseconds between heartbeat beats for a given game speed. Round-4 c4 P2:
 * beating at a FIXED MS_PER_TICK while the accumulator scales wall-time by `spd` drained
 * `spd` ticks per 66.7ms beat — entity positions updated only 15x/sec in spd-tick JUMPS
 * (no render interpolation), so the default 3x speed read as juddery instead of fast.
 * Beating every MS_PER_TICK/spd spreads the ticks evenly (45 single-tick beats/sec at 3x);
 * sim per-tick semantics, goldens, and replays are tick-indexed and unaffected.
 */
export function beatIntervalMs(speed: number): number {
  return MS_PER_TICK / clampSpeed(speed);
}

/** Callbacks the loop drives. */
export interface LoopHooks {
  /** Drain and return the orders queued since the last tick (cleared by the caller). */
  isPaused?(): boolean;
  liveSpeed?(): number;
  takePendingOrders(): Order[];
  /** Draw one frame at the current world state. MUST NOT mutate the world. */
  render(world: World): void;
  /** Called once per SIM tick after advance(), for HUD/logic that runs on tick cadence. */
  onTick?(world: World): void;
}

/** A running loop handle. */
export interface Loop {
  /** Stop the loop (cancels the pending rAF). */
  stop(): void;
  /** True while running. */
  readonly running: boolean;
}

/**
 * Start the fixed-timestep loop over `world`. `devAssert` enables the pre/post
 * render hash guardrail (dev only; skip in a perf build). Returns a handle to stop.
 */
export function startLoop(world: World, hooks: LoopHooks, devAssert = true, speed = 1): Loop {
  let raf = 0;
  let running = true;
  let last = performance.now();
  let acc = 0;
  // GAME SPEED: wall-time is scaled into game-time as it enters the accumulator, so `acc` is
  // in GAME milliseconds and everything downstream (planStep, MS_PER_TICK) is unchanged. The
  // sim's per-tick semantics are untouched — a tick is a tick; there are just more of them per
  // wall second (RA2's own speed slider works the same way). The hidden-tab drain budget must
  // scale with the speed or a clamped 1-2s background beat could not drain a full backlog at
  // 2x and the game would slow-motion in background tabs (the cycle-26 regression class).
  const spd = clampSpeed(speed);
  const maxTicks = Math.ceil(MAX_TICKS_PER_STEP * spd);

  // SIM STEPPING is driven by a WEB WORKER heartbeat, not rAF and not a
  // main-thread setInterval:
  //   - rAF is suspended entirely for hidden/occluded tabs (game froze on tab-away).
  //   - main-thread timers in background tabs are clamped to 1/s immediately and,
  //     after ~5 minutes, Chrome's INTENSIVE THROTTLING clamps them to 1/MINUTE —
  //     the sim silently crawled to a halt in any backgrounded window.
  //   - dedicated-worker timers are exempt from intensive throttling, so a worker
  //     posting a heartbeat keeps the sim ticking at (or near) full rate even in
  //     background tabs — the standard web-game approach.
  // The accumulator still guards cadence: each heartbeat advances however many
  // whole ticks of wall time elapsed (up to MAX_TICKS_PER_STEP — sized so a
  // clamped 1-2s background beat still drains fully; see planStep).
  const step = (): void => {
    if (!running) return;
    const dbg = (globalThis as Record<string, unknown>);
    dbg['__loopSteps'] = ((dbg['__loopSteps'] as number) ?? 0) + 1;
    const now = performance.now();
    if(hooks.isPaused?.()){last=now;return}
    acc += Math.min(now-last,300) * (hooks.liveSpeed?.()??spd);
    last = now;

    const plan = planStep(acc, maxTicks);
    for (let i = 0; i < plan.ticks; i++) {
      const orders = hooks.takePendingOrders();
      advance(world, orders);
      hooks.onTick?.(world);
    }
    // Debt beyond the plan's carry cap was dropped by planStep (anti-spiral after a
    // genuine suspend) — determinism across peers is a networking concern this
    // single-player sandbox does not have.
    acc = plan.accAfter;
  };
  // Inline worker: self-schedules with setTimeout and posts a heartbeat message.
  // Falls back to a main-thread interval when Worker/Blob is unavailable (tests).
  let interval: ReturnType<typeof setInterval> | undefined;
  let worker: Worker | undefined;
  try {
    const src = `let t=${beatIntervalMs(spd)};(function loop(){ postMessage(0); setTimeout(loop, t); })();`;
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'application/javascript' })));
    worker.onmessage = step;
    // A blocked worker SCRIPT (deployed CSP without blob: in worker-src) constructs
    // the Worker fine and fails ASYNCHRONOUSLY — the catch below never fires and the
    // sim would never tick. onerror tears down the dead worker and falls back.
    worker.onerror = () => {
      worker?.terminate();
      worker = undefined;
      if (interval === undefined && running) interval = setInterval(step, beatIntervalMs(spd));
    };
  } catch {
    interval = setInterval(step, beatIntervalMs(spd));
  }

  // RENDERING stays on rAF (no point drawing an invisible tab).
  let drawn=-1000;
  const frame = (): void => {
    if (!running) return;
    if(hooks.isPaused && (hooks.isPaused()||performance.now()-drawn<24)){
      raf=requestAnimationFrame(frame);return;
    }
    drawn=performance.now();
    if (devAssert) {
      const before = hashWorld(world);
      hooks.render(world);
      const after = hashWorld(world);
      if (before !== after) {
        running = false;
        if (interval !== undefined) clearInterval(interval);
        worker?.terminate();
        throw new Error(
          `SIM ISOLATION VIOLATION: render() mutated the world (hash ${hex(before)} -> ${hex(after)}). ` +
            'The render layer must be read-only over the sim.',
        );
      }
    } else {
      hooks.render(world);
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    stop(): void {
      running = false;
      if (interval !== undefined) clearInterval(interval);
      worker?.terminate();
      cancelAnimationFrame(raf);
    },
    get running(): boolean {
      return running;
    },
  };
}

/** Format a 32-bit hash as 0x-prefixed hex. */
export function hex(h: number): string {
  return '0x' + (h >>> 0).toString(16).padStart(8, '0');
}
