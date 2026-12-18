import { describe, expect, it } from 'vitest';
import {
  QueueKind,
  LEPTONS_PER_CELL,
  setRallyPoint,
  type World,
} from '@vanguard/sim';
import { resolveRallyMarker, selectedFactoryRallyKind } from './rallyOverlay.js';
import { LOCAL_PLAYER } from './controls.js';

/** A building def carrying just the fields getBuildingDef/resolveRallyMarker read. */
function bdef(factoryKind: string, w = 1, h = 1): Record<string, unknown> {
  return { factoryKind, foundation: { w, h } };
}

interface FakeEntity {
  id: number;
  owner: number;
  state: number;
  typeId: number;
  cellX: number;
  cellY: number;
}

/**
 * A minimal fake World supplying only what resolveRallyMarker + the real getBuildingDef /
 * setRallyPoint / rallyPointFor touch: entities.get, types.nameOf, rules.buildings (keyed
 * UPPERCASE like canonType), and player() (so setRallyPoint's validity check passes). The
 * rally map is a WeakMap keyed by THIS object, so setRallyPoint(world,...) then
 * rallyPointFor(world,...) round-trips against the same fixture.
 */
function fakeWorld(
  entities: FakeEntity[],
  typeNames: Record<number, string>,
  buildings: Record<string, Record<string, unknown>>,
): World {
  const map = new Map(entities.map((e) => [e.id, e]));
  const bmap = new Map(Object.entries(buildings).map(([k, v]) => [k.toUpperCase(), v]));
  return {
    entities: { get: (id: number) => map.get(id) },
    types: { nameOf: (id: number) => typeNames[id] },
    rules: { buildings: bmap },
    player: (i: number) => (i === LOCAL_PLAYER ? {} : undefined),
  } as unknown as World;
}

describe('selectedFactoryRallyKind', () => {
  it('returns Infantry for a local Barracks and Vehicle for a War Factory', () => {
    const w = fakeWorld(
      [
        { id: 1, owner: LOCAL_PLAYER, state: 0, typeId: 10, cellX: 5, cellY: 5 },
        { id: 2, owner: LOCAL_PLAYER, state: 0, typeId: 11, cellX: 8, cellY: 8 },
      ],
      { 10: 'NAHAND', 11: 'NAWEAP' },
      { NAHAND: bdef('infantry'), NAWEAP: bdef('vehicle') },
    );
    expect(selectedFactoryRallyKind(w, 1)).toBe(QueueKind.Infantry);
    expect(selectedFactoryRallyKind(w, 2)).toBe(QueueKind.Vehicle);
  });

  it('returns undefined for a Construction Yard (building kind), a unit, an enemy, or a corpse', () => {
    const w = fakeWorld(
      [
        { id: 1, owner: LOCAL_PLAYER, state: 0, typeId: 10, cellX: 5, cellY: 5 }, // ConYard
        { id: 2, owner: LOCAL_PLAYER, state: 0, typeId: 12, cellX: 6, cellY: 6 }, // a unit (no bdef)
        { id: 3, owner: 1, state: 0, typeId: 11, cellX: 8, cellY: 8 }, // enemy barracks
        { id: 4, owner: LOCAL_PLAYER, state: 2, typeId: 11, cellX: 9, cellY: 9 }, // dead barracks
      ],
      { 10: 'NACNST', 11: 'NAHAND', 12: 'E1' },
      { NACNST: bdef('building'), NAHAND: bdef('infantry') },
    );
    expect(selectedFactoryRallyKind(w, 1)).toBeUndefined();
    expect(selectedFactoryRallyKind(w, 2)).toBeUndefined();
    expect(selectedFactoryRallyKind(w, 3)).toBeUndefined();
    expect(selectedFactoryRallyKind(w, 4)).toBeUndefined();
  });
});

describe('resolveRallyMarker', () => {
  function barracksWorld(): World {
    return fakeWorld(
      [{ id: 1, owner: LOCAL_PLAYER, state: 0, typeId: 11, cellX: 4, cellY: 6 }],
      { 11: 'NAHAND' },
      { NAHAND: bdef('infantry', 2, 2) },
    );
  }

  it('marker rally cell = rally-cell center when set on the selected factory queue', () => {
    const w = barracksWorld();
    // Rally stored at the CENTER of cell (12,15): leptons = cell*256 + 128 (matches controls.ts).
    const lx = 12 * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
    const ly = 15 * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
    setRallyPoint(w, LOCAL_PLAYER, QueueKind.Infantry, lx, ly);
    const marker = resolveRallyMarker(w, [1]);
    expect(marker).not.toBeNull();
    expect(marker!.queueKind).toBe(QueueKind.Infantry);
    // 12 + 0.5, 15 + 0.5 (cell center).
    expect(marker!.rallyCell).toEqual({ x: 12.5, y: 15.5 });
    // Factory anchor is the 2x2 foundation center via the entity-layer convention (fw-1)/2:
    // (4 + 0.5, 6 + 0.5) — matches where the body is drawn, so the line touches the building.
    expect(marker!.factoryCell).toEqual({ x: 4.5, y: 6.5 });
  });

  it('is ABSENT when the selected factory queue has no rally point set', () => {
    const w = barracksWorld();
    // No setRallyPoint call for the Infantry queue.
    expect(resolveRallyMarker(w, [1])).toBeNull();
  });

  it('is ABSENT for an empty selection', () => {
    const w = barracksWorld();
    setRallyPoint(w, LOCAL_PLAYER, QueueKind.Infantry, 3000, 3000);
    expect(resolveRallyMarker(w, [])).toBeNull();
  });

  it('is ABSENT when a NON-factory is the primary selection even if a rally exists', () => {
    const w = fakeWorld(
      [{ id: 5, owner: LOCAL_PLAYER, state: 0, typeId: 12, cellX: 2, cellY: 2 }],
      { 12: 'E1' },
      {},
    );
    setRallyPoint(w, LOCAL_PLAYER, QueueKind.Infantry, 3000, 3000);
    expect(resolveRallyMarker(w, [5])).toBeNull();
  });

  it('keys on the PRIMARY (first) selected id only', () => {
    const w = fakeWorld(
      [
        { id: 5, owner: LOCAL_PLAYER, state: 0, typeId: 12, cellX: 2, cellY: 2 }, // unit primary
        { id: 1, owner: LOCAL_PLAYER, state: 0, typeId: 11, cellX: 4, cellY: 6 }, // barracks secondary
      ],
      { 11: 'NAHAND', 12: 'E1' },
      { NAHAND: bdef('infantry', 2, 2) },
    );
    setRallyPoint(w, LOCAL_PLAYER, QueueKind.Infantry, 3000, 3000);
    // Primary is the unit -> no marker even though a factory is also selected.
    expect(resolveRallyMarker(w, [5, 1])).toBeNull();
    // Factory first -> marker present.
    expect(resolveRallyMarker(w, [1, 5])).not.toBeNull();
  });

  it('uses the Vehicle queue rally for a selected War Factory', () => {
    const w = fakeWorld(
      [{ id: 7, owner: LOCAL_PLAYER, state: 0, typeId: 20, cellX: 10, cellY: 10 }],
      { 20: 'NAWEAP' },
      { NAWEAP: bdef('vehicle', 3, 2) },
    );
    // A rally on the INFANTRY queue must NOT show for a War Factory (wrong kind).
    setRallyPoint(w, LOCAL_PLAYER, QueueKind.Infantry, 3000, 3000);
    expect(resolveRallyMarker(w, [7])).toBeNull();
    // A Vehicle-queue rally shows.
    setRallyPoint(w, LOCAL_PLAYER, QueueKind.Vehicle, 22 * LEPTONS_PER_CELL, 18 * LEPTONS_PER_CELL);
    const marker = resolveRallyMarker(w, [7]);
    expect(marker!.queueKind).toBe(QueueKind.Vehicle);
    expect(marker!.rallyCell).toEqual({ x: 22, y: 18 });
  });
});
