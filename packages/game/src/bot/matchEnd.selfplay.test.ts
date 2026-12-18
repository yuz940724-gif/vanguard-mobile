// matchEnd.selfplay.test.ts — FOCUSED match-end proof: cripple one side, assert the win.
// ============================================================================
// The companion to the 6000-tick selfPlay milestone proof (selfPlay.test.ts), scoped to the
// match-end feature: a short, fully-scripted two-player scenario where ONE side is deliberately
// crippled (its only structure is destroyed by the other's tanks) and we assert the sim latches
// the whole match-end chain end to end:
//
//   * PlayerDefeated fires for the crippled player exactly once;
//   * MatchOver fires exactly once with the correct winner;
//   * world.game.global.{matchOver,winner} + the loser's `defeated` latch are set;
//   * the winner keeps control (its orders still apply — mop-up) while the loser's are rejected;
//   * a bot driving the DEFEATED player stops issuing orders (bot.onTick returns []).
//
// It is driven entirely through the ONE public entry point (advance + typed orders) plus a real
// createBot for the defeated-bot-stops assertion, mirroring how the client loop collects orders.
// Uses the offline buildFixtureRules ruleset (HTNK carries the 120MM weapon; the target NAPOWR is
// spawned with a deliberately LOW hp so it falls fast), so no game install is needed and it runs in
// well under a second.

import { describe, it, expect } from 'vitest';
import {
  createWorld,
  advance,
  Terrain,
  OrderKind,
  withOrderIndices,
  isPlayerDefeated,
  MATCH_END_EVENTS,
  type World,
  type Order,
  type SimMapData,
  type SimGameRules,
} from '@vanguard/sim';
import { parseIni, AiDb } from '@vanguard/formats';

import { buildFixtureRules } from '../fixture.js';
import { createBot } from './bot.js';

const MAP = 32;
const WORLD_SEED = 0x1234;
/** A minimal AI db (unused by the scripted path, needed to construct a bot). */
const AIMD = ['[TaskForces]', '[ScriptTypes]', '[TeamTypes]', ''].join('\n');

function makeRules(): SimGameRules {
  return buildFixtureRules();
}

function flatMap(): SimMapData {
  return { width: MAP, height: MAP, cells: new Uint8Array(MAP * MAP).fill(Terrain.Clear) };
}

/** Cell -> lepton center (256 leptons/cell). */
function lept(cell: number): number {
  return cell * 256 + 128;
}

/**
 * Build the crippling scenario world:
 *   * P0 (the eventual WINNER) owns a NACNST base building at its corner and THREE HTNK tanks
 *     staged next to P1's lone structure.
 *   * P1 (the eventual LOSER) owns a single NAPOWR — its ONLY structure, no MCV. Once it is
 *     destroyed P1 has zero buildings and no base-seed, so the match-end system defeats it.
 * Both players are ESTABLISHED after the first advance (each holds a building), so the loser is
 * eligible for elimination the moment its structure falls.
 */
function makeCrippleWorld(rules: SimGameRules): { world: World; p0Tanks: number[]; p1Building: number } {
  const world = createWorld({
    map: flatMap(), seed: WORLD_SEED, playerCount: 2, startingCredits: 10000, rules,
  });
  const conYardHp = rules.buildings.get('NACNST')?.strength ?? 1000;
  // Give P1's lone structure a LOW starting hp so the three tanks demolish it in a handful of
  // volleys — this is a match-end proof, not a combat-timing test (120MM ROF is covered by the
  // sim combat tests), so we keep the scenario short and deterministic.
  const powrHp = 120;
  const htnkHp = rules.units.get('HTNK')?.strength ?? 400;
  // Stage the board in one order batch so both players are present before any match-end pass.
  advance(world, withOrderIndices([
    // P0 base (keeps P0 alive / established as the survivor).
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'NACNST', cellX: 2, cellY: 2, facing: 0, hp: conYardHp },
    // P1's lone structure — the target.
    { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'NAPOWR', cellX: 20, cellY: 20, facing: 0, hp: powrHp },
    // P0's three tanks, adjacent to P1's building so they are in weapon range immediately.
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 18, cellY: 20, facing: 0, hp: htnkHp },
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 18, cellY: 21, facing: 0, hp: htnkHp },
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 18, cellY: 19, facing: 0, hp: htnkHp },
  ]));
  // Newest entities are last in insertion order: [NACNST, NAPOWR, HTNK, HTNK, HTNK].
  const all = [...world.entities.valuesInOrder()];
  const p1Building = all.find((e) => e.owner === 1)!.id;
  const p0Tanks = all.filter((e) => e.owner === 0 && world.types.nameOf(e.typeId) === 'HTNK').map((e) => e.id);
  return { world, p0Tanks, p1Building };
}

describe('match end (selfplay): crippling one side decides the match', () => {
  it('destroying P1s only structure -> PlayerDefeated(p1) + MatchOver(winner=0)', () => {
    const rules = makeRules();
    const { world, p0Tanks, p1Building } = makeCrippleWorld(rules);
    expect(isPlayerDefeated(world, 1)).toBe(false);
    expect(world.game.players[1]!.established).toBe(true);

    // P0's tanks ATTACK P1's lone building. Issue the attack once; the combat system persists
    // the target and keeps firing each tick until it dies.
    advance(world, withOrderIndices(
      p0Tanks.map((id): Order => ({ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: id, targetId: p1Building, orderIndex: 0 })),
    ));

    // Advance until the building falls and the match-end chain latches (bounded loop).
    let ticks = 0;
    while (!world.game.global.matchOver && ticks < 600) {
      advance(world, []);
      ticks++;
    }

    // The match ended with P1 defeated and P0 the winner.
    expect(world.game.global.matchOver, 'match over').toBe(true);
    expect(world.game.global.winner, 'winner is P0').toBe(0);
    expect(isPlayerDefeated(world, 1), 'P1 defeated').toBe(true);
    expect(isPlayerDefeated(world, 0), 'P0 not defeated').toBe(false);

    // Exactly one PlayerDefeated(p1) and one MatchOver(winner=0) event.
    const defeated = world.events.filter((e) => e.kind === MATCH_END_EVENTS.PlayerDefeated);
    expect(defeated.map((e) => e.detail)).toEqual(['p1']);
    const over = world.events.filter((e) => e.kind === MATCH_END_EVENTS.MatchOver);
    expect(over.map((e) => e.detail)).toEqual(['winner=0']);
    // The building's destruction was the trigger.
    expect(world.entities.get(p1Building), 'P1 building destroyed').toBeUndefined();
  });

  it('after the match: the loser cannot issue orders but the winner still can (mop-up)', () => {
    const rules = makeRules();
    const { world, p0Tanks, p1Building } = makeCrippleWorld(rules);
    advance(world, withOrderIndices(
      p0Tanks.map((id): Order => ({ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: id, targetId: p1Building, orderIndex: 0 })),
    ));
    let ticks = 0;
    while (!world.game.global.matchOver && ticks < 600) { advance(world, []); ticks++; }
    expect(world.game.global.matchOver).toBe(true);

    // Give the LOSER (P1) a surviving unit and confirm it may not act; the WINNER (P0) may.
    // Spawn P1 a tank via a defeated-player order — it must be rejected (nothing spawned).
    const beforeCount = world.entities.size;
    advance(world, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'HTNK', cellX: 25, cellY: 25, facing: 0, hp: 400 },
    ]));
    expect(world.entities.size, 'defeated P1 spawn rejected').toBe(beforeCount);
    expect(world.events.some((e) => e.kind === 'reject:defeated')).toBe(true);

    // P0 (winner) can still move a surviving tank — mop-up is allowed after match over.
    const p0tank = p0Tanks.find((id) => world.entities.get(id) !== undefined)!;
    const before = world.events.length;
    advance(world, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: p0tank, targetX: lept(10), targetY: lept(10) },
    ]));
    const p0Rejects = world.events.slice(before).filter((e) => e.kind === 'reject:defeated');
    expect(p0Rejects.length, 'winner P0 orders NOT rejected').toBe(0);
  });

  it('a bot driving the DEFEATED player stops issuing orders', () => {
    const rules = makeRules();
    const { world, p0Tanks, p1Building } = makeCrippleWorld(rules);
    const bot = createBot({ playerIndex: 1, seed: 7, rules, aiDb: AiDb.build(parseIni(AIMD)), aiProfile: 'normal' });
    // Before defeat the bot may or may not emit orders (it has only a building) — but once P1 is
    // defeated it must emit NOTHING regardless of world state.
    advance(world, withOrderIndices(
      p0Tanks.map((id): Order => ({ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: id, targetId: p1Building, orderIndex: 0 })),
    ));
    let ticks = 0;
    while (!isPlayerDefeated(world, 1) && ticks < 600) { advance(world, []); ticks++; }
    expect(isPlayerDefeated(world, 1)).toBe(true);
    // The defeated bot issues no orders.
    expect(bot.onTick(world)).toEqual([]);
  });
});
