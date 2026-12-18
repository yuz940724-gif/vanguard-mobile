// matchEnd.decisive.test.ts — a FULL headless bot match must DECIDE (produce a winner).
// ============================================================================
// The 6000-tick self-play scenario (selfPlay.test.ts) is a deliberately SHORT, mirror-symmetric
// hard-vs-hard skirmish that is not expected to be decided in its window (its census asserts both
// bases still standing at tick 6000). This test proves the complementary property the bot must
// have: an ASYMMETRIC match actually RESOLVES — a HARD bot beats an EASY bot and the sim latches
// MatchOver with the hard bot as the winner — within a bounded MAX_TICKS budget.
//
// WHY THIS EXISTS. Without a decisiveness proof, a regression that makes attack waves stall short
// of (or never finish) the enemy base would go unnoticed by the milestone tests (which only check
// that waves LAUNCH and CLOSE IN), and every match would drag on to a no-winner timeout. This test
// fails loudly if the bot ever loses the ability to finish an outmatched opponent.
//
// It runs entirely through the one public entry point (advance + createBot orders), on the same
// offline fixture ruleset the other bot tests use (no game install), and completes in a few
// seconds — well under the 60s budget the brief allows for a real test.

import { describe, it, expect } from 'vitest';
import {
  createWorld,
  advance,
  Terrain,
  OrderKind,
  withOrderIndices,
  type World,
  type SimMapData,
  type SimGameRules,
} from '@vanguard/sim';
import { parseIni, AiDb } from '@vanguard/formats';

import { buildFixtureRules } from '../fixture.js';
import { createBot, type Bot } from './bot.js';

/**
 * Upper bound on match length; a hard-vs-easy match must decide well within this.
 *
 * HISTORY: was 20000 until QA cycle 4. The cycle-4 production.ts fix (spawnUnit now registers
 * factory-BUILT harvesters in global.harvesters — previously they idled forever as dead weight)
 * legitimately strengthened BOTH bots' economies: the EASY bot's purchased harvesters now actually
 * harvest, so it rebuilds and defends longer. The same match still DECIDES (HARD wins, verified
 * endTick=21446 with the fix) — it just outgrew the old cap. 30000 kept ~40% headroom then.
 *
 * HISTORY (cycle-3, this pass): raised 30000 -> 60000. The bot's static defenses now begin once a
 * BARRACKS exists rather than a war factory (baseBuilder.defenseNeeded, P2 batch), so the EASY bot
 * rings its base with NALASR much earlier and holds out substantially longer (the companion
 * refineryDockApproachBlocked placement guard keeps both bots' harvesters un-trapped under the
 * earlier defenses). The match STILL DECIDES with the correct winner (HARD/P0 wins, re-verified
 * endTick=47682 with both changes) — the earlier-defense strengthening simply extends the
 * time-to-break past the old 30000 cap. 60000 keeps ~25% headroom over the observed decision tick
 * while still failing loudly if the bot ever loses the ability to finish an outmatched opponent.
 */
const MAX_TICKS = 60000;
/** Square flat map side (cells). Two opposite corners host the bases. */
const MAP_SIZE = 64;
const P0_SPAWN = { x: 12, y: 12 }; // the HARD bot (expected winner)
const P1_SPAWN = { x: 50, y: 50 }; // the EASY bot (expected loser)
const P0_SEED = 0x51501;
const P1_SEED = 0x51502;
const WORLD_SEED = 0x5150;
const STARTING_CREDITS = 30000;
/** Faster-than-retail BuildSpeed so a full build-out fits the window (matches the other harnesses). */
const BUILD_SPEED_FX = Math.round(0.15 * 65536);

/**
 * A synthetic aimd.ini with one small Rhino task force, identical in spirit to selfPlay.test.ts, so
 * both bots form small deterministic armor waves quickly.
 */
const AIMD = [
  '[TaskForces]', '0=TF_RHINO',
  '[ScriptTypes]', '0=SC_ATTACK',
  '[TeamTypes]', '0=TEAM_RHINO',
  '[TF_RHINO]', 'Name=2 Rhino', 'Group=-1', '0=2,HTNK',
  '[SC_ATTACK]', 'Name=Attack Base', '0=3,0',
  '[TEAM_RHINO]', 'Name=Soviet Armor', 'TaskForce=TF_RHINO', 'Script=SC_ATTACK', 'Priority=5', 'Max=3', 'TechLevel=1',
  '',
].join('\n');

function makeRules(): SimGameRules {
  return buildFixtureRules({ buildSpeedFx: BUILD_SPEED_FX });
}
function makeAiDb(): AiDb {
  return AiDb.build(parseIni(AIMD));
}

/** Flat all-clear map fully covered in ore (both bases harvest immediately). */
function makeMap(): { map: SimMapData; ore: Uint16Array } {
  const cells = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(Terrain.Clear);
  const ore = new Uint16Array(MAP_SIZE * MAP_SIZE).fill(12);
  return { map: { width: MAP_SIZE, height: MAP_SIZE, cells }, ore };
}

/** Fresh world with both MCVs spawned (via a first-class SpawnEntity batch), advanced one tick. */
function makeWorld(rules: SimGameRules): World {
  const { map, ore } = makeMap();
  const world = createWorld({
    map, seed: WORLD_SEED, playerCount: 2, startingCredits: STARTING_CREDITS, rules, oreByCell: ore,
  });
  const mcvHp = rules.units.get('SMCV')?.strength ?? 1000;
  advance(world, withOrderIndices([
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: P0_SPAWN.x, cellY: P0_SPAWN.y, facing: 0, hp: mcvHp },
    { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: P1_SPAWN.x, cellY: P1_SPAWN.y, facing: 32768, hp: mcvHp },
  ]));
  return world;
}

/** Run a full HARD (P0) vs EASY (P1) match, returning the decisive outcome. */
function runDecisiveMatch(): { matchOver: boolean; winner: number; endTick: number } {
  const rules = makeRules();
  const world = makeWorld(rules);
  const b0: Bot = createBot({ playerIndex: 0, seed: P0_SEED, rules, aiDb: makeAiDb(), aiProfile: 'hard' });
  const b1: Bot = createBot({ playerIndex: 1, seed: P1_SEED, rules, aiDb: makeAiDb(), aiProfile: 'easy' });
  for (let t = 0; t < MAX_TICKS; t++) {
    const o0 = b0.onTick(world);
    const o1 = b1.onTick(world);
    advance(world, [...o0, ...o1]);
    if (world.game.global.matchOver) {
      return { matchOver: true, winner: world.game.global.winner, endTick: t };
    }
  }
  return { matchOver: false, winner: world.game.global.winner, endTick: -1 };
}

describe('match end (selfplay): a HARD-vs-EASY match resolves with a winner', () => {
  it(`the HARD bot beats the EASY bot and MatchOver latches within ${MAX_TICKS} ticks`, () => {
    const r = runDecisiveMatch();
    // The match must actually be DECIDED (not a no-winner timeout): a regression that stalls attack
    // waves short of finishing the enemy base leaves matchOver false and fails here.
    expect(r.matchOver, `match decided within ${MAX_TICKS} ticks (endTick=${r.endTick})`).toBe(true);
    // The stronger (HARD) side wins.
    expect(r.winner, 'the HARD bot (P0) is the winner').toBe(0);
  });

  it('is deterministic: two runs decide identically', () => {
    const a = runDecisiveMatch();
    const b = runDecisiveMatch();
    expect(b.matchOver).toBe(a.matchOver);
    expect(b.winner).toBe(a.winner);
    expect(b.endTick).toBe(a.endTick);
  });
});
