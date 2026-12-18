import { describe, it, expect } from 'vitest';
import { createRng } from '@vanguard/sim';
import { buildFixtureRules } from '../fixture.js';
import { createScout } from './scout.js';
import { NORMAL } from './difficulty.js';
import { makeTestWorld, makeTestAiDb, step, spawn } from './testSupport.js';

describe('scout — v1 no-op placeholder', () => {
  it('is a BotModule named "scout" that emits no orders', () => {
    const s = createScout();
    expect(s.name).toBe('scout');
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules });
    step(world, [spawn(0, 'HTNK', 5, 5, 400)]);
    const ctx = {
      world,
      playerIndex: 0,
      rng: createRng(0),
      rules,
      aiDb: makeTestAiDb(),
      difficulty: NORMAL,
    };
    expect(s.onTick(ctx)).toEqual([]);
  });

  it('consumes no rng (fog not modelled -> inert)', () => {
    const s = createScout();
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules });
    const rng = createRng(42);
    const before = rng.serialize();
    const ctx = { world, playerIndex: 0, rng, rules, aiDb: makeTestAiDb(), difficulty: NORMAL };
    s.onTick(ctx);
    // rng state is unchanged because scout never draws.
    expect(rng.serialize()).toEqual(before);
  });
});
