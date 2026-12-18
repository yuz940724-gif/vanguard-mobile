import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, TypeRegistry, MAX_EVENTS, type SimMapData } from './world.js';

function flatMap(width: number, height: number, code = Terrain.Clear): SimMapData {
  return { width, height, cells: new Uint8Array(width * height).fill(code) };
}

describe('World construction', () => {
  it('rejects non-positive dimensions and mismatched cell length', () => {
    expect(() => new World({ map: flatMap(0, 4), seed: 1, playerCount: 1 })).toThrow();
    expect(
      () => new World({ map: { width: 2, height: 2, cells: new Uint8Array(3) }, seed: 1, playerCount: 1 }),
    ).toThrow();
  });

  it('creates players with starting credits and zero power', () => {
    const w = createWorld({ map: flatMap(4, 4), seed: 7, playerCount: 3, startingCredits: 5000 });
    expect(w.players).toHaveLength(3);
    for (let i = 0; i < 3; i++) {
      expect(w.player(i)).toEqual({ index: i, credits: 5000, powerProduced: 0, powerDrained: 0 });
    }
    expect(w.player(99)).toBeUndefined();
  });

  it('defensively copies terrain so external mutation cannot desync', () => {
    const map = flatMap(2, 2, Terrain.Clear);
    const w = new World({ map, seed: 1, playerCount: 1 });
    map.cells[0] = Terrain.Blocked;
    expect(w.terrainAt(0, 0)).toBe(Terrain.Clear);
  });

  it('terrainAt / isPassable respect bounds and codes', () => {
    const cells = new Uint8Array(4).fill(Terrain.Clear);
    cells[3] = Terrain.Blocked; // (1,1)
    const w = new World({ map: { width: 2, height: 2, cells }, seed: 1, playerCount: 1 });
    expect(w.inBounds(0, 0)).toBe(true);
    expect(w.inBounds(-1, 0)).toBe(false);
    expect(w.inBounds(2, 0)).toBe(false);
    expect(w.terrainAt(5, 5)).toBe(Terrain.Blocked); // OOB reads as blocked
    expect(w.isPassable(0, 0)).toBe(true);
    expect(w.isPassable(1, 1)).toBe(false);
    expect(w.isPassable(5, 5)).toBe(false);
  });
});

describe('World entity id allocation', () => {
  it('allocates monotonically increasing ids', () => {
    const w = createWorld({ map: flatMap(4, 4), seed: 1, playerCount: 1 });
    const ids = [w.allocEntityId(), w.allocEntityId(), w.allocEntityId()];
    expect(ids).toEqual([0, 1, 2]);
    expect(w.peekNextEntityId()).toBe(3);
  });

  it('is deterministic across two worlds built identically', () => {
    const a = createWorld({ map: flatMap(4, 4), seed: 1, playerCount: 1 });
    const b = createWorld({ map: flatMap(4, 4), seed: 1, playerCount: 1 });
    expect(a.allocEntityId()).toBe(b.allocEntityId());
    expect(a.allocEntityId()).toBe(b.allocEntityId());
  });

  it('restoreNextEntityId round-trips through peek', () => {
    const w = createWorld({ map: flatMap(4, 4), seed: 1, playerCount: 1 });
    w.allocEntityId();
    w.restoreNextEntityId(42);
    expect(w.peekNextEntityId()).toBe(42);
    expect(w.allocEntityId()).toBe(42);
  });
});

describe('TypeRegistry interning', () => {
  it('assigns ids in first-seen order and is stable', () => {
    const r = new TypeRegistry();
    expect(r.intern('GGI')).toBe(0);
    expect(r.intern('HTNK')).toBe(1);
    expect(r.intern('GGI')).toBe(0); // stable
    expect(r.intern('E1')).toBe(2);
    expect(r.size).toBe(3);
    expect(r.nameOf(1)).toBe('HTNK');
    expect(r.nameOf(99)).toBeUndefined();
    expect(r.entries()).toEqual(['GGI', 'HTNK', 'E1']);
  });
});

describe('World.pushEvent — bounded event log (P1: unbounded-growth fix)', () => {
  const evt = (i: number) => ({ tick: i, kind: 'k', detail: `${i}` });

  it('appends below the cap without dropping', () => {
    const w = createWorld({ map: flatMap(4, 4), seed: 1, playerCount: 1 });
    for (let i = 0; i < MAX_EVENTS; i++) w.pushEvent(evt(i));
    expect(w.events).toHaveLength(MAX_EVENTS);
    expect(w.eventsDropped).toBe(0);
    // Absolute index of events[i] == eventsDropped + i; still starts at 0.
    expect(w.events[0]!.detail).toBe('0');
    expect(w.events[MAX_EVENTS - 1]!.detail).toBe(`${MAX_EVENTS - 1}`);
  });

  it('caps at MAX_EVENTS, dropping oldest from the front and tracking eventsDropped', () => {
    const w = createWorld({ map: flatMap(4, 4), seed: 1, playerCount: 1 });
    const total = MAX_EVENTS + 200; // push well past the cap
    for (let i = 0; i < total; i++) w.pushEvent(evt(i));
    // MUTATION-QUALITY: without the cap (bare .push) length would be `total` (grows unbounded)
    // and eventsDropped would stay 0 — both assertions below would fail.
    expect(w.events).toHaveLength(MAX_EVENTS);
    expect(w.eventsDropped).toBe(total - MAX_EVENTS);
    // The window holds the MOST-RECENT MAX_EVENTS, oldest-first dropped.
    expect(w.events[0]!.detail).toBe(`${total - MAX_EVENTS}`);
    expect(w.events[MAX_EVENTS - 1]!.detail).toBe(`${total - 1}`);
    // Absolute-index invariant: events[i] is the (eventsDropped + i)-th event ever pushed, so
    // its detail (== its push index) equals eventsDropped + i. A consumer using absolute indices
    // stays correct across the drop. This fails if drops aren't counted or aren't front-dropped.
    for (let i = 0; i < w.events.length; i++) {
      expect(w.events[i]!.detail).toBe(`${w.eventsDropped + i}`);
    }
  });
});
