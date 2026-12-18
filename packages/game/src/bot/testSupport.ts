// Shared TEST support for the bot module unit tests.
//
// Builds a synthetic World (fixture rules) and a synthetic AiDb (from an inline
// aimd.ini string) so every module test runs offline and deterministically. This
// file is imported ONLY by *.test.ts files; it is not part of the shipped bot.

import {
  createWorld,
  advance,
  Terrain,
  OrderKind,
  withOrderIndices,
  type World,
  type Order,
  type OrderDraft,
  type SimMapData,
  type SimGameRules,
} from '@vanguard/sim';
import { parseIni, AiDb } from '@vanguard/formats';

import { buildFixtureRules } from '../fixture.js';
import { createBot, type Bot, type BotConfig } from './bot.js';

/** A square all-clear map of `size` cells per side. */
export function clearMap(size: number): SimMapData {
  const cells = new Uint8Array(size * size).fill(Terrain.Clear);
  return { width: size, height: size, cells };
}

/** Standard test world: `size`x`size` clear map, `players` players, given credits. */
export function makeTestWorld(opts?: {
  size?: number;
  players?: number;
  credits?: number;
  seed?: number;
  rules?: SimGameRules;
}): World {
  const size = opts?.size ?? 48;
  return createWorld({
    map: clearMap(size),
    seed: opts?.seed ?? 12345,
    playerCount: opts?.players ?? 2,
    startingCredits: opts?.credits ?? 20000,
    rules: opts?.rules ?? buildFixtureRules(),
  });
}

/**
 * A synthetic aimd.ini covering the fixture's combat units (HTNK). It registers
 * two TaskForces (a small and a large Rhino group), a script, and two TeamTypes
 * with distinct Priorities, so composition selection + weighting can be exercised
 * without a game install.
 */
export const TEST_AIMD = `
[TaskForces]
0=TF_SMALL
1=TF_BIG

[ScriptTypes]
0=SC_ATTACK

[TeamTypes]
0=TEAM_SMALL
1=TEAM_BIG

[TF_SMALL]
Name=2 Rhino
Group=-1
0=2,HTNK

[TF_BIG]
Name=4 Rhino
Group=-1
0=4,HTNK

[SC_ATTACK]
Name=Attack Buildings
0=3,0
1=0,1

[TEAM_SMALL]
Name=Soviet Armor Small
TaskForce=TF_SMALL
Script=SC_ATTACK
Priority=3
Max=2
TechLevel=1

[TEAM_BIG]
Name=Soviet Armor Big
TaskForce=TF_BIG
Script=SC_ATTACK
Priority=7
Max=1
TechLevel=1
`;

/** Build the synthetic AiDb from {@link TEST_AIMD}. */
export function makeTestAiDb(aimd: string = TEST_AIMD): AiDb {
  return AiDb.build(parseIni(aimd));
}

/** Build a bot over the test world's rules + a synthetic AiDb. */
export function makeTestBot(over?: Partial<BotConfig>): Bot {
  return createBot({
    playerIndex: over?.playerIndex ?? 0,
    seed: over?.seed ?? 777,
    rules: over?.rules ?? buildFixtureRules(),
    aiDb: over?.aiDb ?? makeTestAiDb(),
    ...(over?.aiProfile !== undefined ? { aiProfile: over.aiProfile } : {}),
  });
}

/** Apply a batch of raw order drafts to the world (stamping order indices). */
export function step(world: World, drafts: OrderDraft[] = []): void {
  advance(world, withOrderIndices(drafts));
}

/**
 * Drive the world for `ticks` ticks, feeding one bot's orders each tick. Optional
 * `extra(world, tick)` returns additional caller orders (e.g. SetCredits cheats or
 * an opponent's actions) merged into the same batch. Returns the per-tick order
 * batches the bot emitted (for determinism serialization).
 */
export function runBot(
  world: World,
  bot: Bot,
  ticks: number,
  extra?: (world: World, tick: number) => OrderDraft[],
): Order[][] {
  const emitted: Order[][] = [];
  for (let t = 0; t < ticks; t++) {
    const botOrders = bot.onTick(world);
    emitted.push(botOrders);
    const extraOrders = extra ? withOrderIndices(extra(world, t)) : [];
    advance(world, [...botOrders, ...extraOrders]);
  }
  return emitted;
}

/** Convenience: a SetCredits cheat order draft for a player. */
export function setCredits(playerIndex: number, credits: number): OrderDraft {
  return { kind: OrderKind.SetCredits, playerIndex, credits };
}

/** Convenience: spawn an entity draft. */
export function spawn(
  playerIndex: number,
  typeName: string,
  cellX: number,
  cellY: number,
  hp: number,
): OrderDraft {
  return { kind: OrderKind.SpawnEntity, playerIndex, typeName, cellX, cellY, facing: 0, hp };
}

/** Serialize a bot's emitted order stream to a stable string for comparison. */
export function serializeOrders(batches: Order[][]): string {
  return JSON.stringify(batches);
}
