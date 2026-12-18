import { describe, expect, it } from 'vitest';
import type { SpriteAtlas } from '../assets/types.js';
import {
  EffectSystem,
  effectFrame,
  effectProgress,
  effectExpired,
  barrelOffset,
  tracerHead,
  MUZZLE_OFFSET_PX,
  type EffectArt,
} from './effects.js';
import { leptonToScreen } from '../iso/transform.js';

/** A minimal linear-anim atlas: `n` 1x1 frames, no shadow half. */
function fxAtlas(n: number): SpriteAtlas {
  return {
    name: 'fx',
    frameCount: n,
    spriteWidth: 8,
    spriteHeight: 8,
    color: { format: 'rgba', width: 8, height: 8, bytes: new Uint8Array(8 * 8 * 4) },
    frames: Array.from({ length: n }, (_, i) => ({ x: i, y: 0, w: 4, h: 4, offsetX: 0, offsetY: 0 })),
  };
}

function art(frameCount: number, msPerFrame: number): EffectArt {
  return { atlas: fxAtlas(frameCount), frameCount, msPerFrame };
}

// ---------------------------------------------------------------------------
// Frame / progress / expiry math
// ---------------------------------------------------------------------------

describe('effectFrame', () => {
  it('advances one frame every msPerFrame and reports -1 when finished', () => {
    const a = art(4, 50); // 4 frames, 50ms each -> 200ms life
    expect(effectFrame(a, 1000, 1000)).toBe(0); // t=0
    expect(effectFrame(a, 1000, 1049)).toBe(0); // still frame 0
    expect(effectFrame(a, 1000, 1050)).toBe(1); // frame 1 at 50ms
    expect(effectFrame(a, 1000, 1150)).toBe(3); // frame 3 at 150ms (last)
    expect(effectFrame(a, 1000, 1199)).toBe(3); // still last frame just under 200
    expect(effectFrame(a, 1000, 1200)).toBe(-1); // finished at 200ms
    expect(effectFrame(a, 1000, 5000)).toBe(-1); // long past
  });

  it('returns frame 0 before the start time (clock skew guard)', () => {
    const a = art(4, 50);
    expect(effectFrame(a, 1000, 900)).toBe(0);
  });

  it('clamps a non-positive msPerFrame to 1ms (no divide-by-zero, no freeze)', () => {
    const a = art(3, 0);
    expect(effectFrame(a, 0, 0)).toBe(0);
    expect(effectFrame(a, 0, 2)).toBe(2); // 3 frames at 1ms each -> last frame at 2ms
    expect(effectFrame(a, 0, 3)).toBe(-1); // done at 3ms
  });
});

describe('effectProgress', () => {
  it('is 0 at start, 0.5 at half life, 1 at/after end (clamped)', () => {
    expect(effectProgress(100, 200, 100)).toBe(0);
    expect(effectProgress(100, 200, 200)).toBeCloseTo(0.5);
    expect(effectProgress(100, 200, 300)).toBe(1);
    expect(effectProgress(100, 200, 500)).toBe(1); // clamped
    expect(effectProgress(100, 200, 50)).toBe(0); // pre-start clamped
  });

  it('reports done for a zero/negative lifetime', () => {
    expect(effectProgress(0, 0, 0)).toBe(1);
    expect(effectProgress(0, -5, 0)).toBe(1);
  });
});

describe('effectExpired', () => {
  it('is false during life and true at/after the lifetime', () => {
    expect(effectExpired(100, 50, 120)).toBe(false);
    expect(effectExpired(100, 50, 149)).toBe(false);
    expect(effectExpired(100, 50, 150)).toBe(true);
    expect(effectExpired(100, 50, 999)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Barrel offset + tracer interpolation (geometry helpers)
// ---------------------------------------------------------------------------

describe('barrelOffset', () => {
  it('pushes NORTH-facing (BAM 0) up-screen (negative dy)', () => {
    const o = barrelOffset(0, MUZZLE_OFFSET_PX);
    // North = world -Y = screen (+x, -y*0.5) ... world (0,-1) -> screen dx=(0-(-1))*.5=+.5, dy=(0+(-1))*.25=-.25
    expect(o.dy).toBeLessThan(0); // up-screen
    expect(o.dx).toBeGreaterThan(0);
  });

  it('pushes SOUTH-facing (BAM 32768) down-screen (positive dy)', () => {
    const o = barrelOffset(32768, MUZZLE_OFFSET_PX);
    expect(o.dy).toBeGreaterThan(0); // down-screen
  });

  it('opposite facings give opposite offsets', () => {
    const n = barrelOffset(0, MUZZLE_OFFSET_PX);
    const s = barrelOffset(32768, MUZZLE_OFFSET_PX);
    expect(n.dx).toBeCloseTo(-s.dx);
    expect(n.dy).toBeCloseTo(-s.dy);
  });

  it('east (BAM 16384) differs from north in screen dy (iso: both share dx=+5)', () => {
    // In the iso basis, world N=(0,-1) and E=(+1,0) both project to dx=+distance*0.5,
    // but their screen dy has opposite sign — north up, east down. So the direction is
    // distinguishable via dy even though dx coincides.
    const n = barrelOffset(0, MUZZLE_OFFSET_PX);
    const e = barrelOffset(16384, MUZZLE_OFFSET_PX);
    expect(e.dx).toBeCloseTo(n.dx); // iso projection: same dx
    expect(e.dy).not.toBeCloseTo(n.dy); // but opposite screen-Y
    expect(n.dy).toBeLessThan(0); // north up-screen
    expect(e.dy).toBeGreaterThan(0); // east down-screen
  });
});

describe('tracerHead', () => {
  it('interpolates the head from muzzle to target by progress', () => {
    expect(tracerHead(0, 0, 100, 200, 0)).toEqual({ hx: 0, hy: 0 });
    expect(tracerHead(0, 0, 100, 200, 0.5)).toEqual({ hx: 50, hy: 100 });
    expect(tracerHead(0, 0, 100, 200, 1)).toEqual({ hx: 100, hy: 200 });
  });
});

// ---------------------------------------------------------------------------
// The pooled EffectSystem
// ---------------------------------------------------------------------------

describe('EffectSystem', () => {
  it('spawns a flash at the projected barrel position and expires it after its life', () => {
    const sys = new EffectSystem();
    const flash = art(4, 50); // 200ms life
    sys.spawnFlash(flash, 256 * 5, 256 * 5, 0, 1000);
    expect(sys.count).toBe(1);

    // The flash anchor should be the unit's screen pos plus the barrel offset.
    const base = leptonToScreen(256 * 5, 256 * 5);
    const off = barrelOffset(0, MUZZLE_OFFSET_PX);
    const inst = sys.live()[0]!;
    expect(inst.kind).toBe('flash');
    expect(inst.sx).toBeCloseTo(base.sx + off.dx);
    expect(inst.sy).toBeCloseTo(base.sy + off.dy);

    // Still live mid-life, reaped after.
    sys.advance(1100);
    expect(sys.count).toBe(1);
    sys.advance(1200); // exactly at life -> expired
    expect(sys.count).toBe(0);
  });

  it('spawnFlash is a no-op when the art is missing (install lacks the SHP)', () => {
    const sys = new EffectSystem();
    sys.spawnFlash(undefined, 0, 0, 0, 0);
    expect(sys.count).toBe(0);
  });

  it('spawns an impact/death explosion with a warhead scale and reaps on expiry', () => {
    const sys = new EffectSystem();
    const boom = art(10, 40); // 400ms
    sys.spawnExplosion('impact', boom, 256 * 3, 256 * 4, 2, 0);
    sys.spawnExplosion('death', boom, 256 * 6, 256 * 6, 3, 0);
    expect(sys.count).toBe(2);
    const [imp, dth] = sys.live();
    expect(imp!.kind).toBe('impact');
    expect(imp!.scale).toBe(2);
    expect(dth!.kind).toBe('death');
    expect(dth!.scale).toBe(3);
    sys.advance(400);
    expect(sys.count).toBe(0);
  });

  it('clamps a non-positive explosion scale to 1', () => {
    const sys = new EffectSystem();
    sys.spawnExplosion('impact', art(3, 30), 0, 0, 0, 0);
    expect(sys.live()[0]!.scale).toBe(1);
  });

  it('spawns a tracer between muzzle and target, expiring after its lifeMs', () => {
    const sys = new EffectSystem();
    sys.spawnTracer(256 * 2, 256 * 2, 256 * 8, 256 * 5, 16384, 120, 0xffcc44, 500);
    expect(sys.count).toBe(1);
    const t = sys.live()[0]!;
    expect(t.kind).toBe('tracer');
    const to = leptonToScreen(256 * 8, 256 * 5);
    expect(t.sx2).toBeCloseTo(to.sx);
    expect(t.sy2).toBeCloseTo(to.sy);
    expect(t.color).toBe(0xffcc44);
    sys.advance(619);
    expect(sys.count).toBe(1);
    sys.advance(620); // 500 + 120
    expect(sys.count).toBe(0);
  });

  it('skips a DEGENERATE muzzle==target tracer (no zero-length streak occupies a pool slot)', () => {
    // The docstring promises degenerate tracers are skipped. A zero-travel tracer draws nothing
    // (head==tail) yet would burn a pool slot and could evict a real tracer under the cap.
    const sys = new EffectSystem();
    sys.spawnTracer(256 * 4, 256 * 4, 256 * 4, 256 * 4, 16384, 120, 0xffffff, 0);
    expect(sys.count).toBe(0); // no slot consumed

    // A non-degenerate tracer (any axis differs) IS spawned — the guard is exact, not over-broad.
    sys.spawnTracer(256 * 4, 256 * 4, 256 * 4, 256 * 5, 16384, 120, 0xffffff, 0);
    expect(sys.count).toBe(1);
    sys.spawnTracer(256 * 4, 256 * 4, 256 * 7, 256 * 4, 16384, 120, 0xffffff, 0);
    expect(sys.count).toBe(2);
  });

  it('a degenerate tracer never evicts a real effect under the live cap', () => {
    // Mutation guard: if the guard were removed, the degenerate push would shift out the oldest
    // real effect at the cap. With the guard the two real explosions survive untouched.
    const sys = new EffectSystem(2);
    const a = art(100, 100); // long life
    sys.spawnExplosion('impact', a, 0, 0, 1, 0);
    sys.spawnExplosion('impact', a, 256, 0, 1, 0);
    expect(sys.count).toBe(2);
    sys.spawnTracer(256 * 9, 256 * 9, 256 * 9, 256 * 9, 0, 120, 0xffffff, 0); // degenerate: no-op
    expect(sys.count).toBe(2);
    const xs = sys.live().map((e) => e.kind);
    expect(xs).toEqual(['impact', 'impact']); // both real effects retained, no tracer
  });

  it('advance reaps only expired effects, keeping the live ones', () => {
    const sys = new EffectSystem();
    sys.spawnExplosion('impact', art(2, 50), 0, 0, 1, 0); // life 100
    sys.spawnExplosion('impact', art(10, 50), 0, 0, 1, 0); // life 500
    expect(sys.count).toBe(2);
    sys.advance(100); // first expires, second lives
    expect(sys.count).toBe(1);
    expect(sys.live()[0]!.lifeMs).toBe(500);
  });

  it('enforces the live cap by dropping the oldest', () => {
    const sys = new EffectSystem(3);
    const a = art(100, 100); // very long life so none expire during the test
    for (let i = 0; i < 5; i++) sys.spawnExplosion('impact', a, i * 256, 0, 1, 0);
    expect(sys.count).toBe(3); // capped
    // The 3 kept are the NEWEST (x = 2,3,4 cells).
    const xs = sys.live().map((e) => Math.round(e.sx));
    const expectedNewest = [2, 3, 4].map((c) => Math.round(leptonToScreen(c * 256, 0).sx));
    expect(xs).toEqual(expectedNewest);
  });

  it('clear() drops all live effects', () => {
    const sys = new EffectSystem();
    sys.spawnExplosion('impact', art(10, 50), 0, 0, 1, 0);
    sys.clear();
    expect(sys.count).toBe(0);
  });
});
