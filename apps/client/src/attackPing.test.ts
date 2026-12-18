import { describe, expect, it } from 'vitest';
import { AttackPingQueue, PING_TTL_MS, pingIntensity } from './attackPing.js';

describe('AttackPingQueue', () => {
  it('a pushed ping is live until it expires, then purges', () => {
    const q = new AttackPingQueue();
    q.push({ x: 10, y: 20 }, 1000, 3000);
    // Live at spawn and mid-life.
    expect(q.live(1000)).toHaveLength(1);
    expect(q.live(1000)[0]!.cell).toEqual({ x: 10, y: 20 });
    expect(q.live(1000)[0]!.expiresAtMs).toBe(4000);
    expect(q.live(3999)).toHaveLength(1);
    // At/after expiry it is gone (purged).
    expect(q.live(4000)).toHaveLength(0);
    expect(q.live(5000)).toHaveLength(0);
  });

  it('purges expired pings while keeping still-live ones', () => {
    const q = new AttackPingQueue();
    q.push({ x: 1, y: 1 }, 0, 1000); // expires at 1000
    q.push({ x: 2, y: 2 }, 500, 1000); // expires at 1500
    expect(q.live(1100)).toHaveLength(1); // first expired, second alive
    expect(q.live(1100)[0]!.cell).toEqual({ x: 2, y: 2 });
  });

  it('caps the live set so a sustained siege cannot grow it unbounded', () => {
    const q = new AttackPingQueue();
    for (let i = 0; i < 30; i++) q.push({ x: i, y: i }, 0, 100000);
    const live = q.live(0);
    expect(live.length).toBeLessThanOrEqual(8);
    // The NEWEST pings survive (the cap drops the oldest).
    expect(live[live.length - 1]!.cell).toEqual({ x: 29, y: 29 });
  });

  it('reset drops everything', () => {
    const q = new AttackPingQueue();
    q.push({ x: 1, y: 1 }, 0, 5000);
    q.reset();
    expect(q.live(0)).toHaveLength(0);
  });

  it('defaults to the PING_TTL_MS lifetime when no ttl is given', () => {
    const q = new AttackPingQueue();
    q.push({ x: 0, y: 0 }, 0);
    expect(q.live(PING_TTL_MS - 1)).toHaveLength(1);
    expect(q.live(PING_TTL_MS)).toHaveLength(0);
  });
});

describe('pingIntensity', () => {
  it('is 1 at spawn, ~0.5 mid-life, 0 at expiry', () => {
    // ttl 1000, expiresAt 1000 -> spawn at 0.
    expect(pingIntensity(1000, 0, 1000)).toBe(1);
    expect(pingIntensity(1000, 500, 1000)).toBeCloseTo(0.5, 5);
    expect(pingIntensity(1000, 1000, 1000)).toBe(0);
    expect(pingIntensity(1000, 2000, 1000)).toBe(0);
  });

  it('clamps to [0,1] for a non-positive ttl or a future beyond-lifetime remain', () => {
    expect(pingIntensity(1000, 0, 0)).toBe(0);
    // remain > ttl shouldn't exceed 1.
    expect(pingIntensity(5000, 0, 1000)).toBe(1);
  });
});
