// TASK 3 — bot BASE-THREAT RECALL (squadManager.manageActiveSquad).
//
// When an out-of-position attack squad is marching on the enemy while raiders hit the bot's own
// base AND the home garrison is outnumbered, the squad is pulled HOME (AttackMove to base centroid,
// squad dissolves) so the defender can re-acquire the raiders. HYSTERESIS: the threat must persist
// for a full attack cadence, so a lone transient scout never oscillates the squad home.

import { describe, it, expect } from 'vitest';
import { OrderKind, createRng, EntityState, type World } from '@vanguard/sim';
import { buildFixtureRules } from '../fixture.js';
import { createSquadManager } from './squadManager.js';
import { NORMAL } from './difficulty.js';
import { makeTestWorld, makeTestAiDb, step, spawn } from './testSupport.js';

// Single-force aimd so NORMAL keeps the composition at exactly two HTNK (squadSizeMul 1/1).
const AIMD_2HTNK =
  `[TaskForces]\n0=TF\n[ScriptTypes]\n0=SC\n[TeamTypes]\n0=T\n` +
  `[TF]\n0=2,HTNK\n[SC]\n0=3,0\n[T]\nTaskForce=TF\nScript=SC\nPriority=3\n`;

function ctxFor(world: World, seed = 1, difficulty = NORMAL) {
  return {
    world,
    playerIndex: 0,
    rng: createRng(seed),
    rules: buildFixtureRules(),
    aiDb: makeTestAiDb(AIMD_2HTNK),
    difficulty,
  };
}

/**
 * Build a world where the bot (player 0) has a deployed Con Yard in the NW, the enemy (player 1) has
 * a deployed Con Yard far SE, and the bot has two idle 400hp HTNK; drive the squad manager past the
 * cadence gate until it launches a wave. Returns the manager, ctx, world and member ids.
 */
function launchedSquad(difficulty = NORMAL) {
  const rules = buildFixtureRules();
  const world = makeTestWorld({ rules });

  // Enemy Con Yard far to the SE so enemyBaseCentroid resolves.
  step(world, [spawn(1, 'SMCV', 40, 40, 1000)]);
  const emcv = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
  step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: emcv.id }]);

  // Bot Con Yard in the NW so baseCentroid(home) resolves near cell 6.
  step(world, [spawn(0, 'SMCV', 6, 6, 1000)]);
  const bmcv = [...world.entities.valuesInOrder()].find(
    (e) => e.owner === 0 && world.types.nameOf(e.typeId) === 'SMCV',
  )!;
  step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: bmcv.id }]);

  // Two idle 400hp HTNK -> launchStrength 800.
  step(world, [spawn(0, 'HTNK', 10, 10, 400), spawn(0, 'HTNK', 11, 10, 400)]);

  const mgr = createSquadManager();
  const ctx = { ...ctxFor(world, 1, difficulty), aiDb: makeTestAiDb(AIMD_2HTNK) };

  let launchOrders: ReturnType<typeof mgr.onTick> = [];
  for (let t = 0; t < difficulty.attackCadenceTicks + 2 && launchOrders.length === 0; t++) {
    launchOrders = mgr.onTick(ctx);
    step(world, []);
  }
  const squad = mgr.plan().squad;
  expect(squad, 'squad launched').not.toBeNull();
  // Launch aimed AT THE ENEMY (SE), not home.
  for (const o of launchOrders) expect((o as { targetX: number }).targetX).toBeGreaterThan(20);
  return { mgr, ctx, world, memberIds: squad!.memberIds };
}

describe('squadManager — base-threat recall', () => {
  it('recalls the squad HOME (AttackMove) and dissolves when a committed raid outnumbers the home garrison', () => {
    const { mgr, ctx, world, memberIds } = launchedSquad(NORMAL);

    // Spawn TWO enemy raiders right on top of the bot's base (near the con yard at cell 6). The two
    // squad HTNK are away/committed, so idle home defenders = 0 < 2 threats -> outnumbered.
    step(world, [spawn(1, 'HTNK', 6, 8, 400), spawn(1, 'HTNK', 7, 8, 400)]);

    // Drive cadence passes with the raiders STANDING at the base until the hysteresis clock (one
    // full cadence) elapses and the recall fires.
    let recall: ReturnType<typeof mgr.onTick> = [];
    for (let t = 0; t < NORMAL.attackCadenceTicks * 3 + 4 && recall.length === 0; t++) {
      const o = mgr.onTick(ctx);
      if (o.length > 0) recall = o;
      step(world, []);
    }

    // A recall wave was issued: every surviving member AttackMoves HOME (NW, cell < 20), NOT toward
    // the enemy (SE). The squad dissolved (plan().squad is null) so a fresh composition can form.
    expect(recall.length).toBe(memberIds.length);
    for (const o of recall) {
      const r = o as { kind: OrderKind; targetX: number; targetY: number };
      expect(r.kind).toBe(OrderKind.AttackMove);
      expect(r.targetX).toBeLessThan(20);
      expect(r.targetY).toBeLessThan(20);
    }
    expect(mgr.plan().squad).toBeNull();
  });

  it('does NOT recall on a lone brief scout (hysteresis): threat must persist a full cadence', () => {
    const { mgr, ctx, world } = launchedSquad(NORMAL);

    // A single enemy scout flickers at the base for ONE cadence pass, then leaves — never
    // persisting a full cadence. Also it is a lone unit, easily met by the defender.
    const scout = spawn(1, 'HTNK', 6, 8, 400);
    step(world, [scout]);
    const scoutEntity = [...world.entities.valuesInOrder()].find(
      (e) => e.owner === 1 && e.cellX === 6 && e.cellY === 8,
    )!;

    // First cadence pass sees the scout (starts the clock) but must NOT recall yet.
    let firstPass: ReturnType<typeof mgr.onTick> = [];
    for (let t = 0; t < NORMAL.attackCadenceTicks && firstPass.length === 0; t++) {
      firstPass = mgr.onTick(ctx);
      step(world, []);
    }
    // Remove the scout (it left) BEFORE a full cadence of persistence elapsed.
    scoutEntity.state = EntityState.Dead;
    scoutEntity.hp = 0;

    // Continue driving cadence passes: with the scout gone, the hysteresis clock resets and NO
    // recall is ever issued. The squad stays out on its attack (still non-null, not retreating).
    let anyRecall = false;
    for (let t = 0; t < NORMAL.attackCadenceTicks * 2 + 4; t++) {
      const o = mgr.onTick(ctx);
      // A recall aims HOME (targetX < 20). Any home-aimed order would be a spurious recall.
      if (o.some((ord) => (ord as { targetX: number }).targetX < 20)) anyRecall = true;
      step(world, []);
    }
    expect(anyRecall).toBe(false);
    expect(mgr.plan().squad).not.toBeNull();
    expect(mgr.plan().squad!.retreating).toBe(false);
  });
});
