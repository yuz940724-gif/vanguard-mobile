import { describe, it, expect } from 'vitest';
import { createWorld, Terrain, type SimMapData } from '../world/world.js';
import {
  createGameState,
  createPlayerGameState,
  QueueKind,
  QUEUE_KIND_COUNT,
  ProductionItemState,
} from './state.js';

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

describe('game state containers', () => {
  it('createPlayerGameState zeroes economy/power and builds one queue per kind', () => {
    const p = createPlayerGameState(8, 8);
    expect(p.economy).toEqual({ oreStored: 0, storageCapacity: 0 });
    expect(p.power).toEqual({ produced: 0, drained: 0, isLowPower: false, powerShortFx: 0 });
    expect(p.production).toHaveLength(QUEUE_KIND_COUNT);
    // Fog grids start zeroed (nothing explored/visible) with one bit per cell.
    expect(p.fog.explored.every((w) => w === 0)).toBe(true);
    expect(p.fog.visible.every((w) => w === 0)).toBe(true);
    expect(p.production.map((q) => q.kind)).toEqual([
      QueueKind.Building,
      QueueKind.Infantry,
      QueueKind.Vehicle,
      QueueKind.Defense,
    ]);
    for (const q of p.production) {
      expect(q.items).toEqual([]);
      expect(q.primaryEntityId).toBe(-1);
    }
  });

  it('createGameState sizes grids to width*height and defaults them to zero', () => {
    const gs = createGameState(2, 4, 3);
    expect(gs.players).toHaveLength(2);
    expect(gs.global.width).toBe(4);
    expect(gs.global.height).toBe(3);
    expect(gs.global.occupancy).toHaveLength(12);
    expect(gs.global.oreByCell).toHaveLength(12);
    expect([...gs.global.occupancy].every((v) => v === 0)).toBe(true);
    expect([...gs.global.oreByCell].every((v) => v === 0)).toBe(true);
  });

  it('createGameState seeds and defensively copies oreByCell', () => {
    const seed = Uint16Array.from([1, 2, 3, 4]);
    const gs = createGameState(1, 2, 2, seed);
    expect([...gs.global.oreByCell]).toEqual([1, 2, 3, 4]);
    // Mutating the source must not affect the world copy.
    seed[0] = 999;
    expect(gs.global.oreByCell[0]).toBe(1);
  });

  it('createGameState rejects an oreByCell of the wrong length', () => {
    expect(() => createGameState(1, 2, 2, Uint16Array.from([1, 2, 3]))).toThrow(RangeError);
  });

  it('a World initializes world.game with the right shape and seeds ore', () => {
    const ore = Uint16Array.from(new Array(16).fill(0));
    ore[5] = 25;
    const w = createWorld({
      map: flatMap(4, 4),
      seed: 1,
      playerCount: 3,
      oreByCell: ore,
    });
    expect(w.game.players).toHaveLength(3);
    expect(w.game.global.width).toBe(4);
    expect(w.game.global.oreByCell[5]).toBe(25);
    // Default (no rules supplied) is the empty rules set.
    expect(w.rules.buildings.size).toBe(0);
    expect(w.rules.units.size).toBe(0);
  });

  it('ProductionItemState / QueueKind have the documented stable encodings', () => {
    expect(QueueKind.Building).toBe(0);
    expect(QueueKind.Infantry).toBe(1);
    expect(QueueKind.Vehicle).toBe(2);
    expect(QueueKind.Defense).toBe(3);
    expect(QUEUE_KIND_COUNT).toBe(4);
    expect(ProductionItemState.Queued).toBe(0);
    expect(ProductionItemState.Building).toBe(1);
    expect(ProductionItemState.Ready).toBe(2);
    expect(ProductionItemState.OnHold).toBe(3);
  });
});
