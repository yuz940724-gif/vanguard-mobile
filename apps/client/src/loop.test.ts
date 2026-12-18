import { describe, expect, it, vi } from 'vitest';
import { MAX_TICKS_PER_STEP, MS_PER_TICK, planStep, clampSpeed, startLoop, beatIntervalMs } from './loop.js';
import { createWorld } from '@vanguard/sim';

describe('planStep (heartbeat accumulator policy — cycle-26 background slow-motion regression)', () => {
  it('drains one tick per foreground heartbeat and carries the remainder', () => {
    const plan = planStep(MS_PER_TICK + 5);
    expect(plan.ticks).toBe(1);
    expect(plan.accAfter).toBeCloseTo(5, 6);
  });

  it('fully drains a CLAMPED background beat (Chrome clamps the worker timer to >=1000ms)', () => {
    // The old policy capped at 8 ticks and zeroed the backlog: a 1000ms beat drained
    // 8/15 ticks => permanent ~53% slow-motion in a hidden tab. A clamped beat must
    // drain its whole backlog so game-time keeps tracking wall-time.
    const plan = planStep(1005);
    expect(plan.ticks).toBe(15);
    expect(plan.accAfter).toBeLessThan(MS_PER_TICK);
  });

  it('keeps full rate over a sustained 1000ms-clamped hour', () => {
    let acc = 0;
    let total = 0;
    for (let beat = 0; beat < 3600; beat++) {
      acc += 1000;
      const plan = planStep(acc);
      total += plan.ticks;
      acc = plan.accAfter;
    }
    // 3600s of wall time = 54000 ticks at 15tps; allow one beat of rounding slack.
    expect(total).toBeGreaterThanOrEqual(54000 - MAX_TICKS_PER_STEP);
    expect(total).toBeLessThanOrEqual(54000);
  });

  it('bounds the catch-up after a genuine suspend (no multi-minute fast-forward)', () => {
    // A 5-minute suspend arrives as one huge gap: drain one budget, carry at most
    // one more, drop the rest — the match resumes within two beats, ~4s of game
    // time replayed, not 4500 ticks of fast-forward.
    const first = planStep(300_000);
    expect(first.ticks).toBe(MAX_TICKS_PER_STEP);
    expect(first.accAfter).toBe(MS_PER_TICK * MAX_TICKS_PER_STEP);
    const second = planStep(first.accAfter + 66);
    expect(second.ticks).toBe(MAX_TICKS_PER_STEP);
    const third = planStep(second.accAfter + 66);
    expect(third.ticks).toBeLessThanOrEqual(1);
  });

  it('runs nothing when less than one tick has accumulated', () => {
    const plan = planStep(MS_PER_TICK / 2);
    expect(plan.ticks).toBe(0);
    expect(plan.accAfter).toBeCloseTo(MS_PER_TICK / 2, 6);
  });
});

// ---------------------------------------------------------------------------
// Game speed: the loop converts wall-time to GAME-time via a multiplier before
// the accumulator, so a tick stays a tick (sim semantics/goldens untouched) but
// more of them run per wall second. The hidden-tab drain budget must scale with
// the speed or a clamped background beat couldn't drain a 2x backlog (the
// cycle-26 slow-motion class at speed >1).
// ---------------------------------------------------------------------------

describe('planStep with a scaled drain budget (game speed > 1)', () => {
  it('a clamped 2000ms background beat drains FULLY at 2x with the scaled budget', () => {
    // 2000ms of wall time at 2x = 4000 game-ms = 60 ticks. The unscaled budget (30)
    // would drop half the backlog every beat -> permanent background slow-motion.
    const gameMs = 2000 * 2;
    const scaled = planStep(gameMs, MAX_TICKS_PER_STEP * 2);
    // 4000 game-ms = 60 ticks exactly in rational math; FP puts it at 59.999…, so the
    // guarantee is: the WHOLE backlog drains to under one tick of remainder (vs stalling at 30).
    expect(scaled.ticks).toBeGreaterThanOrEqual(59);
    expect(scaled.accAfter).toBeLessThan(2 * MS_PER_TICK);
    // Sanity: the same backlog with the UNSCALED budget stalls at 30 (why scaling matters).
    expect(planStep(gameMs).ticks).toBe(MAX_TICKS_PER_STEP);
  });

  it('the carried-debt cap scales with the budget too', () => {
    const huge = MS_PER_TICK * 1000;
    expect(planStep(huge, 60).accAfter).toBeCloseTo(MS_PER_TICK * 60, 6);
  });
});

describe('clampSpeed (deep-link guard)', () => {
  it('passes the menu ladder through and clamps garbage', () => {
    expect(clampSpeed(1)).toBe(1);
    expect(clampSpeed(1.5)).toBe(1.5);
    expect(clampSpeed(2)).toBe(2);
    expect(clampSpeed(0)).toBe(1); // a 0x speed would freeze the game
    expect(clampSpeed(-3)).toBe(1);
    expect(clampSpeed(Number.NaN)).toBe(1);
    expect(clampSpeed(99)).toBe(4); // bounded fast-forward
  });
});

describe('startLoop game-speed integration (faked clock: 2x really is twice the ticks)', () => {
  it('runs ~2x the ticks per wall second at speed 2 vs speed 1', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'performance'] });
    // Force the main-thread setInterval fallback (no Worker in the node test env) and
    // stub rAF so the render side of the loop parks without erroring.
    const g = globalThis as Record<string, unknown>;
    const savedWorker = g['Worker'];
    const savedRaf = g['requestAnimationFrame'];
    const savedCaf = g['cancelAnimationFrame'];
    g['Worker'] = undefined; // `new Worker(...)` throws -> catch -> setInterval fallback
    g['requestAnimationFrame'] = () => 0;
    g['cancelAnimationFrame'] = () => {};
    try {
      const countTicks = (speed: number): number => {
        let ticks = 0;
        // A minimal REAL empty world: advance(world, []) is a cheap genuine tick.
        const world = createWorld({
          map: { width: 8, height: 8, cells: new Uint8Array(64) },
          seed: 1,
          playerCount: 1,
        });
        const dbg = globalThis as Record<string, unknown>;
        dbg['__loopSteps'] = 0; // beat counter (incremented once per heartbeat in step())
        const loop = startLoop(
          world,
          { takePendingOrders: () => [], render: () => {}, onTick: () => { ticks++; } },
          false, // devAssert off — render is a no-op and rAF is stubbed anyway
          speed,
        );
        vi.advanceTimersByTime(1000); // one faked wall-clock second of heartbeats
        loop.stop();
        // Round-4 c8 P2 (judder wiring pin): the fix beats at MS_PER_TICK/speed so EACH BEAT
        // drains ~1 tick — the c4 bug beat at a fixed 15/sec and drained `speed` ticks per beat.
        // Total ticks/second is IDENTICAL either way (the old proxy), so pin the BEAT RATE:
        // at speed N there must be ~15*N beats/sec, not ~15.
        const beats = dbg['__loopSteps'] as number;
        expect(beats).toBeGreaterThanOrEqual(Math.floor(15 * speed * 0.9));
        return ticks;
      };
      const at1 = countTicks(1);
      const at2 = countTicks(2);
      expect(at1).toBeGreaterThanOrEqual(14); // ~15 ticks/wall-second at normal
      expect(at1).toBeLessThanOrEqual(16);
      expect(at2).toBeGreaterThanOrEqual(28); // ~30 — the multiplier is live end-to-end
      expect(at2).toBeLessThanOrEqual(32);
      // And the world genuinely advanced that many ticks (onTick fires post-advance).
      expect(at2).toBeGreaterThan(at1);
    } finally {
      g['Worker'] = savedWorker;
      g['requestAnimationFrame'] = savedRaf;
      g['cancelAnimationFrame'] = savedCaf;
      vi.useRealTimers();
    }
  });
});

describe('beatIntervalMs (round-4 c4: ticks spread evenly across wall time)', () => {
  it('divides the tick interval by the clamped speed so each beat drains ~1 tick', () => {
    expect(beatIntervalMs(1)).toBeCloseTo(MS_PER_TICK, 9);
    expect(beatIntervalMs(3)).toBeCloseTo(MS_PER_TICK / 3, 9); // default fastest: 45 beats/sec
    expect(beatIntervalMs(0)).toBeCloseTo(MS_PER_TICK, 9); // clamp guards garbage
    expect(beatIntervalMs(99)).toBeCloseTo(MS_PER_TICK / 4, 9); // cap 4
  });
});
