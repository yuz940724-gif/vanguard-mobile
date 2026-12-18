import { describe, it, expect } from 'vitest';
import { OrderKind, createRng, isCellVisible } from '@vanguard/sim';
import { buildFixtureRules } from '../fixture.js';
import { createDefender, defendOrders } from './defender.js';
import { NORMAL, EASY, HARD } from './difficulty.js';
import { makeTestWorld, makeTestAiDb, step, spawn } from './testSupport.js';

function ctxFor(world: ReturnType<typeof makeTestWorld>, difficulty = NORMAL) {
  return {
    world,
    playerIndex: 0,
    rng: createRng(0),
    rules: buildFixtureRules(),
    aiDb: makeTestAiDb(),
    difficulty,
  };
}

/**
 * Give player 0 a real base building (deploy an MCV -> ConYard) so the defender
 * has a perimeter to defend. Returns the world.
 */
function baseWorld(): ReturnType<typeof makeTestWorld> {
  const rules = buildFixtureRules();
  const world = makeTestWorld({ rules });
  step(world, [spawn(0, 'SMCV', 20, 20, 1000)]);
  const mcv = [...world.entities.valuesInOrder()].find((e) => e.owner === 0)!;
  step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id }]);
  return world;
}

describe('defender — interception', () => {
  it('sends the nearest idle unit to AttackEntity a hostile inside the base radius', () => {
    const world = baseWorld();
    // An idle defender near the base and an enemy raider inside the radius.
    step(world, [spawn(0, 'HTNK', 22, 22, 400)]);
    step(world, [spawn(1, 'HTNK', 24, 24, 400)]); // hostile close to ConYard @ (20..23,20..23)

    const orders = defendOrders(ctxFor(world, NORMAL));
    expect(orders.length).toBe(1);
    const o = orders[0]!;
    expect(o.kind).toBe(OrderKind.AttackEntity);
    // Attacker is our HTNK; target is the enemy HTNK.
    const enemy = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    expect((o as { targetId: number }).targetId).toBe(enemy.id);
  });

  it('emits nothing when there is no hostile near the base', () => {
    const world = baseWorld();
    step(world, [spawn(0, 'HTNK', 22, 22, 400)]);
    // Enemy far away, outside NORMAL radius (10 cells).
    step(world, [spawn(1, 'HTNK', 45, 45, 400)]);
    expect(defendOrders(ctxFor(world, NORMAL)).length).toBe(0);
  });

  it('does not react when there are no owned buildings to defend', () => {
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules });
    step(world, [spawn(0, 'HTNK', 22, 22, 400), spawn(1, 'HTNK', 23, 23, 400)]);
    expect(defendOrders(ctxFor(world)).length).toBe(0);
  });

  it('assigns each idle defender to at most one threat (deterministic pairing)', () => {
    const world = baseWorld();
    step(world, [spawn(0, 'HTNK', 21, 21, 400), spawn(0, 'HTNK', 22, 22, 400)]);
    step(world, [spawn(1, 'HTNK', 24, 24, 400), spawn(1, 'HTNK', 25, 25, 400)]);
    const orders = defendOrders(ctxFor(world, NORMAL));
    expect(orders.length).toBe(2);
    // Distinct attackers.
    const attackers = orders.map((o) => (o as { entityId: number }).entityId);
    expect(new Set(attackers).size).toBe(2);
  });

  it('wider perimeter (HARD) catches a threat that NORMAL/EASY radius would miss', () => {
    const world = baseWorld();
    step(world, [spawn(0, 'HTNK', 22, 22, 400)]);
    // A forward friendly at (33,20) whose sight disc reveals the raider's cell, so the raid is
    // VISIBLE and the fog gate (cycle-11) does not suppress it — this test isolates the RADIUS
    // band (EASY vs HARD), not fog. Without this the raider at ~12 cells sits outside the ConYard's
    // sight and would be fogged out regardless of radius.
    step(world, [spawn(0, 'HTNK', 33, 20, 400)]);
    // Place a hostile ~12 cells from the ConYard center: inside HARD (14) radius,
    // outside EASY (8) radius.
    step(world, [spawn(1, 'HTNK', 31, 20, 400)]);
    expect(defendOrders(ctxFor(world, EASY)).length).toBe(0);
    expect(defendOrders(ctxFor(world, HARD)).length).toBe(1);
  });
});

describe('defender — fog gate (cycle-11 FIX 3)', () => {
  it('a raider inside a building sight disc gets an intercept order the sim ACCEPTS', () => {
    const world = baseWorld();
    step(world, [spawn(0, 'HTNK', 22, 22, 400)]);
    // (24,24) is inside the deployed ConYard's sight disc (visible), so the intercept is valid.
    step(world, [spawn(1, 'HTNK', 24, 24, 400)]);
    const raider = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    expect(isCellVisible(world, 0, raider.cellX, raider.cellY)).toBe(true);

    const orders = defendOrders(ctxFor(world, NORMAL));
    expect(orders.length).toBe(1);
    expect(orders[0]!.kind).toBe(OrderKind.AttackEntity);

    // The order the sim receives is ACCEPTED — advancing it produces NO reject:attack event.
    const before = world.events.length;
    step(world, [orders[0]!]);
    const rejects = world.events
      .slice(before)
      .filter((e) => e.kind === 'reject:attack');
    expect(rejects.length).toBe(0);
  });

  it('a raider IN-RADIUS but FOGGED (outside all sight) gets NO order and NO reject', () => {
    const world = baseWorld();
    step(world, [spawn(0, 'HTNK', 22, 22, 400)]);
    // (28,20) is ~9 cells from the ConYard center: inside the NORMAL (10) defense radius but
    // OUTSIDE the ConYard's radius-5 sight disc, so it is fogged. Pre-fix the defender would emit
    // an AttackEntity the sim rejects 'fogged'; the gate now drops it at threat selection.
    step(world, [spawn(1, 'HTNK', 28, 20, 400)]);
    const raider = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    expect(isCellVisible(world, 0, raider.cellX, raider.cellY)).toBe(false);

    const orders = defendOrders(ctxFor(world, NORMAL));
    expect(orders.length).toBe(0);

    // And there is nothing to advance, so no reject:attack can appear from this raid.
    const before = world.events.length;
    for (const o of orders) step(world, [o]);
    const rejects = world.events.slice(before).filter((e) => e.kind === 'reject:attack');
    expect(rejects.length).toBe(0);
  });

  it('a fogged raider becomes intercepted once it enters vision (gate is state, not a permanent block)', () => {
    const world = baseWorld();
    step(world, [spawn(0, 'HTNK', 22, 22, 400)]);
    step(world, [spawn(1, 'HTNK', 28, 20, 400)]);
    // Fogged now -> no order.
    expect(defendOrders(ctxFor(world, NORMAL)).length).toBe(0);
    // Reveal (28,20) with a forward friendly whose sight disc covers it; now it is a valid threat.
    step(world, [spawn(0, 'HTNK', 26, 20, 400)]);
    const raider = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    expect(isCellVisible(world, 0, raider.cellX, raider.cellY)).toBe(true);
    expect(defendOrders(ctxFor(world, NORMAL)).length).toBeGreaterThanOrEqual(1);
  });
});

describe('defender — module wrapper', () => {
  it('is a BotModule named "defender"', () => {
    const d = createDefender();
    expect(d.name).toBe('defender');
    const world = baseWorld();
    expect(Array.isArray(d.onTick(ctxFor(world)))).toBe(true);
  });
});
