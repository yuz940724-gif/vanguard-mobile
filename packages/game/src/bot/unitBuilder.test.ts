import { describe, it, expect } from 'vitest';
import { EntityState, createRng } from '@vanguard/sim';
import { buildFixtureRules } from '../fixture.js';
import { createBot } from './bot.js';
import { harvesterUpkeepOrder, armyProductionOrder } from './unitBuilder.js';
import { createSquadManager } from './squadManager.js';
import { NORMAL, HARD, EASY } from './difficulty.js';
import {
  makeTestWorld,
  makeTestAiDb,
  runBot,
  step,
  spawn,
  setCredits,
} from './testSupport.js';

function fastRules() {
  return buildFixtureRules({ buildSpeedFx: Math.round(0.05 * 65536) });
}

function countType(world: ReturnType<typeof makeTestWorld>, owner: number, type: string): number {
  const want = type.toUpperCase();
  let n = 0;
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== owner || e.state === EntityState.Dead) continue;
    if ((world.types.nameOf(e.typeId) ?? '').toUpperCase() === want) n++;
  }
  return n;
}

describe('unitBuilder — harvester upkeep', () => {
  it('keeps harvestersPerRefinery harvesters per refinery', () => {
    const rules = fastRules();
    const world = makeTestWorld({ rules, credits: 80000 });
    // NORMAL wants 2 harvesters per refinery.
    const bot = createBot({ playerIndex: 0, seed: 1, rules, aiDb: makeTestAiDb(), aiProfile: NORMAL });
    step(world, [spawn(0, 'SMCV', 10, 10, 1000)]);
    // Budget bumped 600 -> 900 for cycle-14 (shared vehicle queue: army Rhinos crowd out
    // harvester upkeep), then 900 -> 1200 for the OSS de-retail: the synthetic fixture raised
    // HARV cost 1400 -> 1750 and building costs ~20-30%, so every queue item takes proportionally
    // longer at the same buildSpeedFx and the fleet needs a longer window to reach the
    // harvestersPerRefinery steady state. The upkeep LOGIC is unchanged — the semantic point
    // (the bot tops the fleet up to refineries * harvestersPerRefinery) is intact; only the
    // cadence moved. Verified: at 1200 ticks the fleet reaches >= refineries*2.
    runBot(world, bot, 1200, (w) =>
      (w.players[0]?.credits ?? 0) < 10000 ? [setCredits(0, 80000)] : [],
    );
    const refineries = countType(world, 0, 'NAREFN');
    const harvesters = countType(world, 0, 'HARV');
    expect(refineries).toBeGreaterThanOrEqual(1);
    // At least the per-refinery target (free harvester + queued upkeep).
    expect(harvesters).toBeGreaterThanOrEqual(refineries * NORMAL.harvestersPerRefinery);
  });

  it('returns no harvester order when there is no refinery', () => {
    const rules = fastRules();
    const world = makeTestWorld({ rules });
    step(world, [spawn(0, 'SMCV', 10, 10, 1000)]);
    step(world, []); // deploy happens via bot below; here just build ctx
    const ctx = {
      world,
      playerIndex: 0,
      rng: createRng(0),
      rules,
      aiDb: makeTestAiDb(),
      difficulty: NORMAL,
    };
    expect(harvesterUpkeepOrder(ctx)).toBeUndefined();
  });

  it('hard difficulty targets MORE harvesters than easy', () => {
    expect(HARD.harvestersPerRefinery).toBeGreaterThan(EASY.harvestersPerRefinery);
  });
});

describe('unitBuilder — army composition', () => {
  it('produces army units toward the squad composition target', () => {
    const rules = fastRules();
    const world = makeTestWorld({ rules, credits: 80000 });
    const bot = createBot({ playerIndex: 0, seed: 2, rules, aiDb: makeTestAiDb(), aiProfile: HARD });
    step(world, [spawn(0, 'SMCV', 10, 10, 1000)]);
    step(world, [spawn(1, 'SMCV', 38, 38, 1000)]);
    // Window 500 -> 700 for the OSS de-retail: the synthetic fixture's higher building/unit
    // costs (NAREFN 2600, NAWEAP 2400, HTNK 1150) stretch the build-out cadence at the same
    // buildSpeedFx; the semantic point (the bot fields at least one army tank once the war
    // factory exists) is unchanged — only the tick budget moved.
    runBot(world, bot, 700, (w) =>
      (w.players[0]?.credits ?? 0) < 10000 ? [setCredits(0, 80000)] : [],
    );
    // The synthetic aimd task forces are Rhino (HTNK) groups; the bot must build at
    // least one HTNK once the war factory exists.
    expect(countType(world, 0, 'HTNK')).toBeGreaterThanOrEqual(1);
  });

  it('respects the credit reserve: no army order when credits <= reserve', () => {
    const rules = fastRules();
    const world = makeTestWorld({ rules, credits: 80000 });
    const squad = createSquadManager();
    const bot = createBot({ playerIndex: 0, seed: 3, rules, aiDb: makeTestAiDb(), aiProfile: NORMAL });
    step(world, [spawn(0, 'SMCV', 10, 10, 1000)]);
    step(world, [spawn(1, 'SMCV', 38, 38, 1000)]);
    // Build up a war factory first.
    runBot(world, bot, 300, (w) =>
      (w.players[0]?.credits ?? 0) < 10000 ? [setCredits(0, 80000)] : [],
    );
    // Now force credits BELOW the reserve and check armyProductionOrder abstains.
    step(world, [setCredits(0, NORMAL.creditReserve - 1)]);
    // Prime the squad plan by ticking its onTick once.
    const ctx = {
      world,
      playerIndex: 0,
      rng: createRng(0),
      rules,
      aiDb: makeTestAiDb(),
      difficulty: NORMAL,
    };
    squad.onTick(ctx); // choose a composition
    expect(armyProductionOrder(ctx, squad)).toBeUndefined();
  });
});
