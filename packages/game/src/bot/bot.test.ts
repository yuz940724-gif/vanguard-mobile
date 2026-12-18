import { describe, it, expect } from 'vitest';
import { OrderKind, advance, type Order } from '@vanguard/sim';
import { buildFixtureRules } from '../fixture.js';
import { createBot } from './bot.js';
import { NORMAL, HARD } from './difficulty.js';
import {
  makeTestWorld,
  makeTestAiDb,
  runBot,
  step,
  spawn,
  setCredits,
  serializeOrders,
  TEST_AIMD,
} from './testSupport.js';

function fastRules() {
  return buildFixtureRules({ buildSpeedFx: Math.round(0.05 * 65536) });
}

/**
 * Run a full skirmish for `ticks`, driving ONE bot (player 0) against a static
 * enemy base (player 1). Credits are topped up so the build-out completes and the
 * army/attack path is exercised (so the rng-driven composition choice actually
 * affects the emitted stream). Returns the bot's emitted per-tick order batches.
 */
function runScenario(seed: number, ticks: number, profile = HARD): string {
  const rules = fastRules();
  const world = makeTestWorld({ rules, credits: 80000, seed: 1 });
  const bot = createBot({
    playerIndex: 0,
    seed,
    rules,
    aiDb: makeTestAiDb(),
    aiProfile: profile,
  });
  // t-2: bot's MCV. t-1: enemy MCV, then deploy it into a ConYard (attack target).
  step(world, [spawn(0, 'SMCV', 10, 10, 1000)]);
  step(world, [spawn(1, 'SMCV', 40, 40, 1000)]);
  const mcv1 = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
  step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: mcv1.id }]);

  const batches = runBot(world, bot, ticks, (w) =>
    (w.players[0]?.credits ?? 0) < 12000 ? [setCredits(0, 80000)] : [],
  );
  return serializeOrders(batches);
}

describe('bot facade — determinism', () => {
  it('same seed + same world -> BYTE-IDENTICAL order stream over 500 ticks', () => {
    const a = runScenario(1234, 500);
    const b = runScenario(1234, 500);
    expect(a).toBe(b);
    // Sanity: the stream is non-trivial (the bot actually did things).
    expect(a.length).toBeGreaterThan(100);
  });

  it('different seeds -> different order streams (sanity)', () => {
    const a = runScenario(1234, 500);
    const b = runScenario(9876, 500);
    expect(a).not.toBe(b);
  });

  it('does NOT consume world.rng (world rng state unaffected by onTick alone)', () => {
    const rules = fastRules();
    const world = makeTestWorld({ rules });
    step(world, [spawn(0, 'SMCV', 10, 10, 1000)]);
    const bot = createBot({ playerIndex: 0, seed: 5, rules, aiDb: makeTestAiDb() });
    const before = world.rng.serialize();
    // Calling onTick must not touch world.rng (only advance() may).
    bot.onTick(world);
    expect(world.rng.serialize()).toEqual(before);
  });
});

describe('bot facade — pipeline', () => {
  it('runs a full soviet build-out and fields an army against the enemy', () => {
    const rules = fastRules();
    const world = makeTestWorld({ rules, credits: 80000, seed: 1 });
    const bot = createBot({ playerIndex: 0, seed: 7, rules, aiDb: makeTestAiDb(), aiProfile: HARD });
    step(world, [spawn(0, 'SMCV', 10, 10, 1000)]);
    step(world, [spawn(1, 'SMCV', 40, 40, 1000)]);
    const mcv1 = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: mcv1.id }]);

    runBot(world, bot, 700, (w) =>
      (w.players[0]?.credits ?? 0) < 12000 ? [setCredits(0, 80000)] : [],
    );

    const counts: Record<string, number> = {};
    for (const e of world.entities.valuesInOrder()) {
      if (e.owner !== 0 || e.state === 2) continue;
      const n = world.types.nameOf(e.typeId) ?? '?';
      counts[n] = (counts[n] ?? 0) + 1;
    }
    // Base essentials + economy + army all present.
    expect(counts.NACNST).toBe(1);
    expect(counts.NAPOWR).toBeGreaterThanOrEqual(1);
    expect(counts.NAREFN).toBeGreaterThanOrEqual(1);
    expect(counts.HARV).toBeGreaterThanOrEqual(1);
    // HARD scales army production to a second war factory (maxFactoriesEach=2), so it
    // fields 1..2 war factories rather than the old hard cap of exactly one.
    expect(counts.NAWEAP).toBeGreaterThanOrEqual(1);
    expect(counts.NAWEAP).toBeLessThanOrEqual(HARD.maxFactoriesEach);
    expect(counts.HTNK).toBeGreaterThanOrEqual(1);
    // The whole run issues only VALID orders (no rejections).
    expect(world.events.filter((e) => e.kind.startsWith('reject')).length).toBe(0);
  });

  it('emits a valid, order-indexed batch each tick (sortable submission)', () => {
    const rules = fastRules();
    const world = makeTestWorld({ rules });
    const bot = createBot({ playerIndex: 3, seed: 8, rules, aiDb: makeTestAiDb() });
    step(world, [spawn(3, 'SMCV', 10, 10, 1000)]);
    const orders = bot.onTick(world);
    // Every order carries the bot's playerIndex and a sequential orderIndex.
    orders.forEach((o, i) => {
      expect(o.playerIndex).toBe(3);
      expect(o.orderIndex).toBe(i);
    });
  });

  it('accepts a string aiProfile and a bundle equivalently', () => {
    const rules = fastRules();
    const mkStream = (profile: 'hard' | typeof HARD): string => {
      const world = makeTestWorld({ rules, credits: 80000, seed: 1 });
      const bot = createBot({ playerIndex: 0, seed: 55, rules, aiDb: makeTestAiDb(), aiProfile: profile });
      step(world, [spawn(0, 'SMCV', 10, 10, 1000)]);
      step(world, [spawn(1, 'SMCV', 40, 40, 1000)]);
      const mcv1 = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
      step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: mcv1.id }]);
      return serializeOrders(
        runBot(world, bot, 200, (w) => ((w.players[0]?.credits ?? 0) < 12000 ? [setCredits(0, 80000)] : [])),
      );
    };
    expect(mkStream('hard')).toBe(mkStream(HARD));
  });
});

describe('bot facade — two-bot skirmish', () => {
  it('two independent bots (own seeds) both build without corrupting each other', () => {
    const rules = fastRules();
    const world = makeTestWorld({ rules, credits: 80000, seed: 1 });
    const bot0 = createBot({ playerIndex: 0, seed: 11, rules, aiDb: makeTestAiDb(), aiProfile: NORMAL });
    const bot1 = createBot({ playerIndex: 1, seed: 22, rules, aiDb: makeTestAiDb(), aiProfile: NORMAL });
    step(world, [spawn(0, 'SMCV', 8, 8, 1000), spawn(1, 'SMCV', 40, 40, 1000)]);

    for (let t = 0; t < 500; t++) {
      const o0 = bot0.onTick(world);
      const o1 = bot1.onTick(world);
      // Cheats use a high orderIndex so they never collide with a bot's own
      // per-player indices (advance sorts by (playerIndex, orderIndex)).
      const cheats: Order[] = [];
      for (const pi of [0, 1]) {
        if ((world.players[pi]?.credits ?? 0) < 12000) {
          cheats.push({ ...setCredits(pi, 80000), orderIndex: 10_000 } as Order);
        }
      }
      advance(world, [...o0, ...o1, ...cheats]);
    }

    const owned = (pi: number): number => {
      let n = 0;
      for (const e of world.entities.valuesInOrder()) {
        if (e.owner === pi && e.state !== 2) n++;
      }
      return n;
    };
    expect(owned(0)).toBeGreaterThan(1);
    expect(owned(1)).toBeGreaterThan(1);
  });
});

// Reference the exported fixture constant so it is covered by at least one path.
void TEST_AIMD;
