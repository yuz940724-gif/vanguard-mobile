import { describe, it, expect } from 'vitest';
import { OrderKind, createRng, createWorld, EntityState, Terrain, type World } from '@vanguard/sim';
import { buildFixtureRules } from '../fixture.js';
import {
  createSquadManager,
  chooseComposition,
  tryLaunch,
  enemyBaseCentroid,
  idleCombatUnits,
  WAVE_LIFETIME_TICKS,
} from './squadManager.js';
import { NORMAL, HARD } from './difficulty.js';
import {
  makeTestWorld,
  makeTestAiDb,
  step,
  spawn,
} from './testSupport.js';

function ctxFor(world: ReturnType<typeof makeTestWorld>, seed = 0, difficulty = NORMAL) {
  return {
    world,
    playerIndex: 0,
    rng: createRng(seed),
    rules: buildFixtureRules(),
    aiDb: makeTestAiDb(),
    difficulty,
  };
}

describe('squadManager — composition choice', () => {
  it('chooses a combat composition resolvable in the slice (HTNK)', () => {
    const world = makeTestWorld();
    const comp = chooseComposition(ctxFor(world, 1));
    expect(comp).not.toBeNull();
    expect(comp!.has('HTNK')).toBe(true);
    expect(comp!.get('HTNK')).toBeGreaterThanOrEqual(1);
  });

  it('scales the composition up on HARD (squad size multiplier > 1)', () => {
    const world = makeTestWorld();
    // Force the same taskforce pick by using a single-force aimd.
    const aimd = `[TaskForces]\n0=TF\n[ScriptTypes]\n0=SC\n[TeamTypes]\n0=T\n[TF]\n0=2,HTNK\n[SC]\n0=3,0\n[T]\nTaskForce=TF\nScript=SC\nPriority=3\n`;
    const aiDb = makeTestAiDb(aimd);
    const base = chooseComposition({ ...ctxFor(world, 1, NORMAL), aiDb });
    const hard = chooseComposition({ ...ctxFor(world, 1, HARD), aiDb });
    expect(hard!.get('HTNK')!).toBeGreaterThan(base!.get('HTNK')!);
  });
});

describe('squadManager — launch', () => {
  it('launches a wave when the composition is satisfied by idle units', () => {
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules });
    // Enemy base to attack.
    step(world, [spawn(1, 'SMCV', 40, 40, 1000)]);
    step(world, []); // let the MCV settle (still a unit; give it a con yard)
    // Deploy enemy MCV -> ConYard so enemyBaseCentroid resolves.
    const mcv1 = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: mcv1.id }]);

    // Spawn two idle HTNK for the bot (matches the 2-Rhino small force).
    const aimd = `[TaskForces]\n0=TF\n[ScriptTypes]\n0=SC\n[TeamTypes]\n0=T\n[TF]\n0=2,HTNK\n[SC]\n0=3,0\n[T]\nTaskForce=TF\nScript=SC\nPriority=3\n`;
    step(world, [spawn(0, 'HTNK', 5, 5, 400), spawn(0, 'HTNK', 6, 5, 400)]);
    const ctx = { ...ctxFor(world, 1), aiDb: makeTestAiDb(aimd) };

    const comp = chooseComposition(ctx)!;
    const launched = tryLaunch(ctx, comp);
    expect(launched).not.toBeNull();
    expect(launched!.orders.length).toBe(2);
    for (const o of launched!.orders) expect(o.kind).toBe(OrderKind.AttackMove);
    // Membership is deterministic (ascending id).
    expect(launched!.squad.memberIds).toEqual([...launched!.squad.memberIds].sort((a, b) => a - b));
  });

  it('does NOT launch when the army is incomplete', () => {
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules });
    step(world, [spawn(1, 'SMCV', 40, 40, 1000)]);
    const mcv1 = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: mcv1.id }]);
    // Only ONE HTNK, composition wants two.
    step(world, [spawn(0, 'HTNK', 5, 5, 400)]);
    const aimd = `[TaskForces]\n0=TF\n[ScriptTypes]\n0=SC\n[TeamTypes]\n0=T\n[TF]\n0=2,HTNK\n[SC]\n0=3,0\n[T]\nTaskForce=TF\nScript=SC\nPriority=3\n`;
    const ctx = { ...ctxFor(world, 1), aiDb: makeTestAiDb(aimd) };
    expect(tryLaunch(ctx, chooseComposition(ctx)!)).toBeNull();
  });

  it('returns null enemy centroid when no enemy base exists', () => {
    const world = makeTestWorld({ players: 2 });
    // No enemy buildings.
    expect(enemyBaseCentroid(ctxFor(world))).toBeNull();
  });
});

describe('squadManager — module launch through onTick', () => {
  it('emits AttackMove orders once idle units satisfy the composition', () => {
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules });
    step(world, [spawn(1, 'SMCV', 40, 40, 1000)]);
    const mcv1 = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: mcv1.id }]);
    step(world, [spawn(0, 'HTNK', 5, 5, 400), spawn(0, 'HTNK', 6, 5, 400)]);

    const aimd = `[TaskForces]\n0=TF\n[ScriptTypes]\n0=SC\n[TeamTypes]\n0=T\n[TF]\n0=2,HTNK\n[SC]\n0=3,0\n[T]\nTaskForce=TF\nScript=SC\nPriority=3\n`;
    const mgr = createSquadManager();
    // NORMAL keeps the 2-Rhino force at size 2 (matching the two idle HTNK).
    const ctx = { ...ctxFor(world, 1, NORMAL), aiDb: makeTestAiDb(aimd) };
    // Advance the world's tick past the cadence gate so a decision fires.
    let orders: ReturnType<typeof mgr.onTick> = [];
    for (let t = 0; t < NORMAL.attackCadenceTicks + 2 && orders.length === 0; t++) {
      orders = mgr.onTick(ctx);
      step(world, []);
    }
    expect(orders.length).toBeGreaterThan(0);
    expect(orders.every((o) => o.kind === OrderKind.AttackMove)).toBe(true);
    expect(mgr.plan().squad).not.toBeNull();
  });
});

describe('squadManager — retreat + dissolve', () => {
  // Single-force aimd so NORMAL keeps the composition at exactly two HTNK
  // (squadSizeMul 1/1), matching the two idle HTNK we spawn.
  const AIMD_2HTNK =
    `[TaskForces]\n0=TF\n[ScriptTypes]\n0=SC\n[TeamTypes]\n0=T\n` +
    `[TF]\n0=2,HTNK\n[SC]\n0=3,0\n[T]\nTaskForce=TF\nScript=SC\nPriority=3\n`;

  /**
   * Build a world where the bot (player 0) has a deployed Con Yard (so a HOME
   * centroid resolves), the enemy (player 1) has a deployed Con Yard far away
   * (so an ENEMY centroid resolves), and two idle 400hp HTNK; then drive the
   * squad manager past the cadence gate until it launches a wave. Returns the
   * manager, ctx, world and the launched member ids (launchStrength = 800).
   */
  function launchedSquad(difficulty = NORMAL) {
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules });

    // Enemy Con Yard, far to the SE, so enemyBaseCentroid resolves (cell ~40).
    step(world, [spawn(1, 'SMCV', 40, 40, 1000)]);
    const emcv = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: emcv.id }]);

    // Bot Con Yard, in the NW, so baseCentroid(home) resolves (cell ~6).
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
    expect(squad!.launchStrength).toBe(800);
    // Launch orders aim AT THE ENEMY (SE), not home.
    for (const o of launchOrders) {
      expect((o as { targetX: number }).targetX).toBeGreaterThan(20);
    }
    return { mgr, ctx, world, memberIds: squad!.memberIds };
  }

  it('retreats the survivors HOME once strength drops below retreatStrengthPct', () => {
    const { mgr, ctx, world, memberIds } = launchedSquad(NORMAL);
    // NORMAL retreatStrengthPct=45 -> threshold = trunc(800*45/100) = 360.
    // Kill one member and weaken the other to 100 -> surviving strength 100 < 360.
    const survivor = world.entities.get(memberIds[1]!)!;
    const dead = world.entities.get(memberIds[0]!)!;
    dead.hp = 0;
    dead.state = EntityState.Dead;
    survivor.hp = 100;
    expect(mgr.plan().squad!.retreating).toBe(false);

    let retreatOrders: ReturnType<typeof mgr.onTick> = [];
    for (let t = 0; t < NORMAL.attackCadenceTicks + 2 && retreatOrders.length === 0; t++) {
      retreatOrders = mgr.onTick(ctx);
      step(world, []);
    }

    // A retreat wave was issued for the lone survivor, and it aims HOME (NW,
    // cell < 20) — NOT at the enemy base (SE). This kills a comparison-flip
    // mutant (strength > threshold never fires) and a branch-disable mutant
    // (retreat removed -> no orders at all).
    expect(retreatOrders.length).toBe(1);
    const retreat = retreatOrders[0] as {
      kind: OrderKind;
      entityId: number;
      targetX: number;
      targetY: number;
    };
    expect(retreat.kind).toBe(OrderKind.AttackMove);
    expect(retreat.entityId).toBe(survivor.id);
    expect(retreat.targetX).toBeLessThan(20);
    expect(retreat.targetY).toBeLessThan(20);
    expect(mgr.plan().squad!.retreating).toBe(true);
  });

  it('does NOT retreat while surviving strength stays at/above the threshold', () => {
    const { mgr, ctx, world, memberIds } = launchedSquad(NORMAL);
    // threshold=360. Both members stay alive at full 400 hp each = 800 strength,
    // and 800 >= 360, so no retreat is expected.
    void memberIds;
    let orders: ReturnType<typeof mgr.onTick> = [];
    for (let t = 0; t < NORMAL.attackCadenceTicks + 2; t++) {
      const o = mgr.onTick(ctx);
      if (o.length > 0) orders = o;
      step(world, []);
    }
    expect(orders.length).toBe(0);
    expect(mgr.plan().squad!.retreating).toBe(false);
  });

  it('dissolves a retreating squad on the next cadence, freeing a new composition', () => {
    const { mgr, ctx, world, memberIds } = launchedSquad(NORMAL);
    const survivor = world.entities.get(memberIds[1]!)!;
    const dead = world.entities.get(memberIds[0]!)!;
    dead.hp = 0;
    dead.state = EntityState.Dead;
    survivor.hp = 100;

    // First cadence pass: issue the retreat.
    let retreatOrders: ReturnType<typeof mgr.onTick> = [];
    for (let t = 0; t < NORMAL.attackCadenceTicks + 2 && retreatOrders.length === 0; t++) {
      retreatOrders = mgr.onTick(ctx);
      step(world, []);
    }
    expect(retreatOrders.length).toBe(1);
    expect(mgr.plan().squad).not.toBeNull();

    // Next cadence pass: a retreating squad dissolves (squad -> null).
    for (let t = 0; t < NORMAL.attackCadenceTicks + 2 && mgr.plan().squad !== null; t++) {
      mgr.onTick(ctx);
      step(world, []);
    }
    expect(mgr.plan().squad).toBeNull();
  });
});

describe('squadManager — wave progress keepalive (no fixed lifetime)', () => {
  // MUTATION-QUALITY (P1 wave-dissolve fix, verifier-confirmed). The old manageActiveSquad
  // compared against launchTick — a FIXED WAVE_LIFETIME_TICKS=600 lifetime — so any march
  // longer than 600 ticks dissolved MID-WALK (real Dustbowl crossings take ~1291-1408 ticks)
  // and the bot's waves never reached the enemy base. The fix tracks the wave's best (minimum)
  // member-to-target cell distance and refreshes the lifetime while it IMPROVES (>= 1 cell per
  // cadence window); the 600-tick countdown now measures NO-PROGRESS only.
  //
  // Single-force aimd so NORMAL keeps the composition at exactly two HTNK.
  const AIMD_2HTNK =
    `[TaskForces]\n0=TF\n[ScriptTypes]\n0=SC\n[TeamTypes]\n0=T\n` +
    `[TF]\n0=2,HTNK\n[SC]\n0=3,0\n[T]\nTaskForce=TF\nScript=SC\nPriority=3\n`;

  /**
   * Drive mgr.onTick + advance until the manager reports a launched squad (or ticks run out),
   * APPLYING the manager's orders to the world (the AttackMove must actually reach the units).
   */
  function driveToLaunch(
    world: World,
    mgr: ReturnType<typeof createSquadManager>,
    ctx: Parameters<ReturnType<typeof createSquadManager>['onTick']>[0],
  ): void {
    for (let t = 0; t < NORMAL.attackCadenceTicks + 2 && mgr.plan().squad === null; t++) {
      step(world, mgr.onTick(ctx));
    }
    expect(mgr.plan().squad, 'squad launched').not.toBeNull();
  }

  it('a >600-tick march (100+ cells) is KEPT ALIVE by progress, arrives, and engages the enemy base', () => {
    // A 120x120 clear map with the bases ~104 cells apart on one row: at HTNK speed
    // (15 leptons/tick, 256/cell) the crossing takes ~1800 ticks — three times the old fixed
    // lifetime, so the pre-fix squad dissolves mid-march and this test's keepalive assert fails.
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules, size: 120 });

    // Enemy Con Yard far EAST; bot Con Yard (home) far WEST; two idle HTNK beside home.
    step(world, [spawn(1, 'SMCV', 112, 60, 1000)]);
    const emcv = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: emcv.id }]);
    step(world, [spawn(0, 'SMCV', 8, 60, 1000)]);
    const bmcv = [...world.entities.valuesInOrder()].find(
      (e) => e.owner === 0 && world.types.nameOf(e.typeId) === 'SMCV',
    )!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: bmcv.id }]);
    step(world, [spawn(0, 'HTNK', 14, 60, 400), spawn(0, 'HTNK', 15, 60, 400)]);

    const mgr = createSquadManager();
    const ctx = { ...ctxFor(world, 1, NORMAL), aiDb: makeTestAiDb(AIMD_2HTNK) };
    driveToLaunch(world, mgr, ctx);
    const squad = mgr.plan().squad!;
    const launchTick = squad.launchTick;
    const startDist = squad.bestDistanceCells;
    expect(startDist, 'the march is genuinely long (100+ cells)').toBeGreaterThanOrEqual(90);

    // KEEPALIVE: run to DOUBLE the old fixed lifetime past launch. The wave is still marching
    // (progress every cadence window), so THE SAME squad must still be out (same launchTick —
    // a dissolve+relaunch would carry a later one). Pre-fix (fixed launchTick lifetime) the
    // squad dissolved at +600 and this assertion fails.
    while (world.tick < launchTick + 2 * WAVE_LIFETIME_TICKS) {
      step(world, mgr.onTick(ctx));
    }
    const midMarch = mgr.plan().squad;
    expect(midMarch, 'progressing wave survives past the fixed 600-tick lifetime').not.toBeNull();
    expect(midMarch!.launchTick, 'it is the SAME wave, not a dissolved-and-relaunched one')
      .toBe(launchTick);
    expect(midMarch!.bestDistanceCells, 'the wave has actually closed on the target')
      .toBeLessThan(startDist - 20);

    // ARRIVAL + ENGAGEMENT: keep driving; the wave must reach the enemy base and open fire
    // (the enemy Con Yard takes damage). Budget: crossing (~1800 ticks) + settle slack.
    const enemyCy = [...world.entities.valuesInOrder()].find(
      (e) => e.owner === 1 && world.types.nameOf(e.typeId) === 'NACNST',
    )!;
    const cyFullHp = enemyCy.hp;
    let engagedTick = -1;
    for (let t = 0; t < 3500 && engagedTick < 0; t++) {
      step(world, mgr.onTick(ctx));
      const cy = world.entities.get(enemyCy.id);
      if (cy === undefined || cy.hp < cyFullHp) engagedTick = world.tick;
    }
    expect(engagedTick, 'the wave arrived and engaged the enemy base').toBeGreaterThan(0);
    expect(engagedTick - launchTick, 'engagement happened AFTER the old fixed lifetime')
      .toBeGreaterThan(WAVE_LIFETIME_TICKS);
    expect(mgr.plan().squad?.launchTick, 'still the same wave when it engaged').toBe(launchTick);

    // SPENT-WAVE TERMINATION still works: once the fight is over the distance stops improving,
    // so THIS squad dissolves within one no-progress window (+ cadence slack) — the keepalive
    // must not have turned into "never dissolve" (kills the refresh-unconditionally mutants).
    let dissolvedTick = -1;
    const horizon = world.tick + WAVE_LIFETIME_TICKS + 3 * NORMAL.attackCadenceTicks;
    while (world.tick < horizon && dissolvedTick < 0) {
      step(world, mgr.onTick(ctx));
      const s = mgr.plan().squad;
      if (s === null || s.launchTick !== launchTick) dissolvedTick = world.tick;
    }
    expect(dissolvedTick, 'the spent wave still dissolves after a no-progress window').toBeGreaterThan(0);
  });

  it('a wave that can make NO progress dissolves after exactly the no-progress window', () => {
    // A 64x64 map bisected by a full-height rock wall: the enemy base is on the far side, so
    // the launched wave cannot path and never closes a single cell. The squad must survive
    // up to (just under) WAVE_LIFETIME_TICKS and dissolve within one cadence after it.
    const rules = buildFixtureRules();
    const size = 64;
    const cells = new Uint8Array(size * size).fill(Terrain.Clear);
    for (let y = 0; y < size; y++) cells[y * size + 32] = Terrain.Blocked;
    const world = createWorld({
      map: { width: size, height: size, cells },
      seed: 12345,
      playerCount: 2,
      startingCredits: 20000,
      rules,
    });

    step(world, [spawn(1, 'SMCV', 50, 30, 1000)]);
    const emcv = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 1, entityId: emcv.id }]);
    step(world, [spawn(0, 'SMCV', 6, 30, 1000)]);
    const bmcv = [...world.entities.valuesInOrder()].find(
      (e) => e.owner === 0 && world.types.nameOf(e.typeId) === 'SMCV',
    )!;
    step(world, [{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: bmcv.id }]);
    step(world, [spawn(0, 'HTNK', 12, 30, 400), spawn(0, 'HTNK', 13, 30, 400)]);

    const mgr = createSquadManager();
    const ctx = { ...ctxFor(world, 1, NORMAL), aiDb: makeTestAiDb(AIMD_2HTNK) };
    for (let t = 0; t < NORMAL.attackCadenceTicks + 2 && mgr.plan().squad === null; t++) {
      step(world, mgr.onTick(ctx));
    }
    const squad = mgr.plan().squad;
    expect(squad, 'squad launched (fallback heading despite the wall)').not.toBeNull();
    const launchTick = squad!.launchTick;

    // Just under the window: STILL THE SAME squad (same launchTick) — kills window-shrinking
    // mutants and any dissolve-on-first-check mutant. (Identity matters: after a dissolve the
    // same idle units can relaunch instantly, so `squad !== null` alone would not detect it.)
    while (world.tick < launchTick + WAVE_LIFETIME_TICKS - NORMAL.attackCadenceTicks) {
      step(world, mgr.onTick(ctx));
    }
    const preWindow = mgr.plan().squad;
    expect(preWindow, 'stalled wave survives until the no-progress window elapses').not.toBeNull();
    expect(preWindow!.launchTick, 'and it is still the ORIGINAL wave').toBe(launchTick);

    // Past the window (+ cadence slack): the original wave is gone (dissolved outright, or
    // already replaced by a fresh launch). A mutant that refreshes on NON-improving distance
    // (dist <= best) keeps the original squad alive forever and fails here; so does a removed
    // timeout.
    while (world.tick < launchTick + WAVE_LIFETIME_TICKS + 2 * NORMAL.attackCadenceTicks) {
      step(world, mgr.onTick(ctx));
    }
    const postWindow = mgr.plan().squad;
    expect(
      postWindow === null || postWindow.launchTick !== launchTick,
      'the stalled wave dissolved after WAVE_LIFETIME_TICKS without progress',
    ).toBe(true);
  });
});

describe('squadManager — idle unit detection', () => {
  it('lists only armed, non-harvester, idle units', () => {
    const rules = buildFixtureRules();
    const world = makeTestWorld({ rules });
    step(world, [
      spawn(0, 'HTNK', 5, 5, 400), // armed vehicle -> idle combat
      spawn(0, 'HARV', 7, 7, 600), // harvester -> excluded
    ]);
    const idle = idleCombatUnits(ctxFor(world));
    expect(idle.length).toBe(1);
    expect(world.types.nameOf(idle[0]!.typeId)).toBe('HTNK');
  });
});
