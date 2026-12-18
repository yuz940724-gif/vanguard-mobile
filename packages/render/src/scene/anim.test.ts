import { describe, expect, it } from 'vitest';
import { walkAnimStep, loopFrame, buildupFrame, buildupReveal } from './anim.js';

describe('walkAnimStep', () => {
  it('advances one step every ticksPerFrame render ticks', () => {
    expect(walkAnimStep(0, 2)).toBe(0);
    expect(walkAnimStep(1, 2)).toBe(0);
    expect(walkAnimStep(2, 2)).toBe(1);
    expect(walkAnimStep(3, 2)).toBe(1);
    expect(walkAnimStep(4, 2)).toBe(2);
  });

  it('clamps a non-positive rate to 1 (advance every tick, no divide-by-zero)', () => {
    expect(walkAnimStep(3, 0)).toBe(3);
    expect(walkAnimStep(5, -4)).toBe(5);
  });
});

describe('loopFrame', () => {
  it('loops forward through count frames', () => {
    expect(loopFrame(0, 4, 1)).toBe(0);
    expect(loopFrame(3, 4, 1)).toBe(3);
    expect(loopFrame(4, 4, 1)).toBe(0);
    expect(loopFrame(5, 4, 1)).toBe(1);
  });

  it('honors ticksPerFrame', () => {
    expect(loopFrame(0, 3, 5)).toBe(0);
    expect(loopFrame(4, 3, 5)).toBe(0);
    expect(loopFrame(5, 3, 5)).toBe(1);
    expect(loopFrame(15, 3, 5)).toBe(0); // step 3 % 3
  });

  it('returns 0 for a one-frame or empty animation', () => {
    expect(loopFrame(9, 1, 1)).toBe(0);
    expect(loopFrame(9, 0, 1)).toBe(0);
  });
});

describe('buildupFrame', () => {
  it('plays frame 0..count-1 once from the placement tick then finishes', () => {
    // placed at tick 100, 4 frames, 1 tick/frame.
    expect(buildupFrame(100, 100, 4, 1)).toEqual({ playing: true, frame: 0 });
    expect(buildupFrame(101, 100, 4, 1)).toEqual({ playing: true, frame: 1 });
    expect(buildupFrame(103, 100, 4, 1)).toEqual({ playing: true, frame: 3 });
    // step 4 >= count -> finished (swap to idle building).
    expect(buildupFrame(104, 100, 4, 1)).toEqual({ playing: false, frame: -1 });
    expect(buildupFrame(200, 100, 4, 1)).toEqual({ playing: false, frame: -1 });
  });

  it('holds each frame for ticksPerFrame render ticks', () => {
    expect(buildupFrame(100, 100, 3, 5)).toEqual({ playing: true, frame: 0 });
    expect(buildupFrame(104, 100, 3, 5)).toEqual({ playing: true, frame: 0 });
    expect(buildupFrame(105, 100, 3, 5)).toEqual({ playing: true, frame: 1 });
    expect(buildupFrame(115, 100, 3, 5)).toEqual({ playing: false, frame: -1 });
  });

  it('reports finished immediately when there is no buildup art (count<=0)', () => {
    expect(buildupFrame(100, 100, 0, 1)).toEqual({ playing: false, frame: -1 });
  });

  it('reports finished for a tick before placement (never plays backwards)', () => {
    expect(buildupFrame(99, 100, 4, 1)).toEqual({ playing: false, frame: -1 });
  });
});

describe('buildupReveal (HD-body bottom-up construction reveal)', () => {
  it('reveals from a nonzero base fraction on frame 0 up to a full body on the LAST frame', () => {
    // placed at 100, 4 frames, 1 tick/frame. Base visible immediately (no invisible gap),
    // full body on the final playing frame so the hand-off to the idle body is seamless.
    expect(buildupReveal(100, 100, 4, 1)).toEqual({ building: true, fraction: 1 / 4 });
    expect(buildupReveal(101, 100, 4, 1)).toEqual({ building: true, fraction: 2 / 4 });
    expect(buildupReveal(102, 100, 4, 1)).toEqual({ building: true, fraction: 3 / 4 });
    expect(buildupReveal(103, 100, 4, 1)).toEqual({ building: true, fraction: 1 }); // last frame = full body
    expect(buildupReveal(104, 100, 4, 1)).toEqual({ building: false, fraction: 1 }); // done -> idle
  });

  it('shares timing with buildupFrame exactly (same duration, mode changes only WHAT is drawn)', () => {
    // For every tick, buildupReveal.building === buildupFrame.playing (identical duration).
    for (let t = 100; t <= 120; t++) {
      expect(buildupReveal(t, 100, 5, 3).building).toBe(buildupFrame(t, 100, 5, 3).playing);
    }
  });

  it('holds each fraction step for ticksPerFrame render ticks', () => {
    expect(buildupReveal(100, 100, 3, 5)).toEqual({ building: true, fraction: 1 / 3 });
    expect(buildupReveal(104, 100, 3, 5)).toEqual({ building: true, fraction: 1 / 3 });
    expect(buildupReveal(105, 100, 3, 5)).toEqual({ building: true, fraction: 2 / 3 });
    expect(buildupReveal(114, 100, 3, 5)).toEqual({ building: true, fraction: 1 });
    expect(buildupReveal(115, 100, 3, 5)).toEqual({ building: false, fraction: 1 });
  });

  it('no buildup art (count<=0) reveals nothing (full idle body immediately)', () => {
    expect(buildupReveal(100, 100, 0, 1)).toEqual({ building: false, fraction: 1 });
  });
});
