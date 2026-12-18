import { describe, it, expect } from 'vitest';
import { createWorld, EntityState, Terrain, type SimMapData } from './world.js';
import { advance } from './advance.js';
import {
  PHASE_B_SYSTEMS,
  SLOT_CONSTRUCTION,
  SLOT_PRODUCTION,
  SLOT_ECONOMY,
  movementSystem,
  combatSystem,
  fogSystem,
  matchEndSystem,
  runPhaseB,
} from './systems.js';
import { OrderKind, withOrderIndices } from '../orders/orders.js';
import { FACING_E } from './coords.js';

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

describe('Phase B system pipeline', () => {
  it('has the fixed documented ordering: construction, production, economy, movement, combat, fog, matchEnd', () => {
    expect(PHASE_B_SYSTEMS).toEqual([
      SLOT_CONSTRUCTION,
      SLOT_PRODUCTION,
      SLOT_ECONOMY,
      movementSystem,
      combatSystem,
      fogSystem,
      matchEndSystem,
    ]);
  });

  it('SLOT_CONSTRUCTION is a (documented-deferral) no-op; production/economy are inert with no work', () => {
    // With EMPTY rules there are no factories, queues, harvesters, refineries, or ore, so
    // the real SLOT_PRODUCTION/SLOT_ECONOMY systems have nothing to do and leave a lone
    // unit entity untouched — while SLOT_CONSTRUCTION is empty by design (construction is
    // order-driven in Phase A; see systems.ts SLOT_CONSTRUCTION deferral rationale).
    const w = createWorld({ map: flatMap(8, 8), seed: 3, playerCount: 1 });
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 2, cellY: 2, facing: 0, hp: 300 },
      ]),
    );
    const e = [...w.entities.valuesInOrder()][0]!;
    const snapshot = { ...e };
    SLOT_CONSTRUCTION(w);
    SLOT_PRODUCTION(w);
    SLOT_ECONOMY(w);
    expect({ ...e }).toEqual(snapshot);
  });

  it('movementSystem integrates path-following movement at the def-derived default speed', () => {
    const w = createWorld({ map: flatMap(16, 16), seed: 5, playerCount: 1 });
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 2, cellY: 2, facing: 0, hp: 300 },
      ]),
    );
    const e = [...w.entities.valuesInOrder()][0]!;
    const startX = e.posX;
    // Pre-orient the hull east (travel direction) so the per-tick hull rotation (turn-in-place)
    // adds no pivot ticks before forward motion — this test pins the straight-line +15/tick
    // stepping cadence, not the turn behaviour (path/movement.test.ts covers turning).
    e.facing = FACING_E;
    // Move ~8 cells east (well within bounds). EMPTY rules -> HTNK has no Speed, so the unit
    // moves at DEFAULT_LEPTONS_PER_TICK (15) leptons/tick along the planned grid path.
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: e.id, targetX: e.posX + 8 * 256, targetY: e.posY },
      ]),
    );
    // One integration step of 15 leptons toward +X occurred during advance's Phase B.
    expect(e.posX).toBe(startX + 15);
    expect(e.state).toBe(EntityState.Moving);
    // Running the pipeline again advances another step.
    runPhaseB(w);
    expect(e.posX).toBe(startX + 30);
  });
});
