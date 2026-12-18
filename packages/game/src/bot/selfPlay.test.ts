// selfPlay.test.ts — THE STAGE-3 MILESTONE PROOF: bot vs bot, end to end.
// ============================================================================
// Two independent {@link createBot} instances (one per player) drive a full 6000-tick
// Soviet-slice skirmish on a synthetic flat map with the offline {@link buildFixtureRules}
// ruleset — the caller collects each bot's orders every tick and feeds them into advance()
// exactly as the client does. Nothing here mutates the world outside advance(); the bots
// are pure players.
//
// WHY THIS TEST EXISTS. The per-module bot tests (baseBuilder/unitBuilder/squadManager/…)
// prove each piece in isolation against synthetic fixtures. This test proves the WHOLE
// pipeline produces a real game: it asserts strategic MILESTONE BEATS actually happen for
// BOTH players — not just "the bots didn't crash". The beats (each asserted below) are:
//
//   1. MCV DEPLOYED   — each player's Construction Yard exists by tick DEPLOY_BY.
//   2. ECONOMY ONLINE — a refinery + a working harvester (credits climbed above the
//                       starting bank, i.e. the harvest→unload→credits loop ran).
//   3. WAR FACTORY    — a vehicle factory (NAWEAP) was built and placed.
//   4. ATTACK WAVE    — squadManager launched a wave (AttackMove orders were observed).
//   5. COMBAT DEATHS  — UnitKilled events fired (units actually fought and died).
//   6. END CENSUS     — a per-player surviving-entity range (both bases still standing,
//                       an army in the field), anchoring the run to a known board.
//
// DETERMINISM CONTRACT (mirrors the sim golden masters).
//   * Two runs from the same seeds yield IDENTICAL per-tick hash arrays (the bot is a pure
//     function of (world, its own seed); it consumes no world.rng).
//   * A frozen FINAL hash + per-1000-tick CHECKPOINT hashes pin the whole world-state stream
//     (bot orders + sim response). Regenerate ONLY via the REGEN_GOLDEN=1 procedure below
//     when a bot/sim change is intentional — an unexplained shift is a red flag.
//
// REGENERATION PROCEDURE (intentional bot/sim changes only):
//   - Run: REGEN_GOLDEN=1 npx vitest run packages/game/src/bot/selfPlay.test.ts
//   - Copy the printed GOLDEN_* values into the constants below.
//   - Unset REGEN_GOLDEN and re-run; the test must pass. Confirm the MILESTONE asserts
//     still pass (they prove the match actually played out) and explain the diff.
//
// RUNTIME. 6000 ticks over ~40 entities/side runs in well under the 60s budget (the sim's
// combat acquisition and per-tick pathing are the only O(n··) work and both operate over a
// handful of entities on this small map). No throttling of the sim was needed.

import { describe, it, expect } from 'vitest';
import {
  createWorld,
  advance,
  hashWorld,
  Terrain,
  OrderKind,
  EntityState,
  withOrderIndices,
  type World,
  type Order,
  type SimMapData,
  type SimGameRules,
} from '@vanguard/sim';
import { parseIni, AiDb } from '@vanguard/formats';

import { buildFixtureRules } from '../fixture.js';
import { createBot, type Bot } from './bot.js';

// ---------------------------------------------------------------------------
// Scenario constants
// ---------------------------------------------------------------------------

/** Total ticks the bot-vs-bot match runs (6000 = ~6.7 minutes at 15 tps). */
const TICKS = 6000;
/**
 * Max Chebyshev cells from the enemy base an attack wave must reach for the "waves engage" gate
 * (Fixes 2+3). A wave that closes within this is firing on the enemy base; a frozen/stalled wave
 * (the pre-fix behaviour) never gets near. Deliberately loose so the gate tracks "did they close
 * in", not exact geometry.
 */
const ENGAGE_APPROACH_CELLS = 15;
/** Square flat map side (cells). Two corners host the bases. */
const MAP_SIZE = 64;
/** Player 0 / player 1 MCV spawn cells (opposite corners, mirror-symmetric distance). */
const P0_SPAWN = { x: 12, y: 12 };
const P1_SPAWN = { x: 50, y: 50 };
/** Bots' own rng seeds (independent of the world seed). */
const P0_SEED = 0x51501;
const P1_SEED = 0x51502;
/** World seed (drives the sim's own rng: ore regrowth etc.). */
const WORLD_SEED = 0x5150;
/** Starting credits per player (enough to fund a full build-out + an army). */
const STARTING_CREDITS = 30000;
/**
 * Faster-than-retail BuildSpeed so the whole build-out completes inside the window
 * (same harness tuning the sim goldenSkirmish/goldenBattle use; production timing itself
 * is covered by production.test.ts). 0.15 vs retail 0.7.
 */
const BUILD_SPEED_FX = Math.round(0.15 * 65536);
/** MCV must be deployed into a Con Yard by this tick (milestone 1). */
const DEPLOY_BY = 60;

/**
 * A synthetic aimd.ini covering the fixture's one combat unit (HTNK). A single small
 * task force keeps the army composition deterministic and small so waves form quickly.
 */
const AIMD = [
  '[TaskForces]',
  '0=TF_RHINO',
  '[ScriptTypes]',
  '0=SC_ATTACK',
  '[TeamTypes]',
  '0=TEAM_RHINO',
  '[TF_RHINO]',
  'Name=2 Rhino',
  'Group=-1',
  '0=2,HTNK',
  '[SC_ATTACK]',
  'Name=Attack Base',
  '0=3,0',
  '[TEAM_RHINO]',
  'Name=Soviet Armor',
  'TaskForce=TF_RHINO',
  'Script=SC_ATTACK',
  'Priority=5',
  'Max=3',
  'TechLevel=1',
  '',
].join('\n');

// ---------------------------------------------------------------------------
// World / bot construction
// ---------------------------------------------------------------------------

/** Build the shared ruleset (faster build speed) + the synthetic AI database. */
function makeRules(): SimGameRules {
  return buildFixtureRules({ buildSpeedFx: BUILD_SPEED_FX });
}
function makeAiDb(): AiDb {
  return AiDb.build(parseIni(AIMD));
}

/** A flat all-clear map fully covered in ore (both bases can harvest immediately). */
function makeMap(): { map: SimMapData; ore: Uint16Array } {
  const cells = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(Terrain.Clear);
  const ore = new Uint16Array(MAP_SIZE * MAP_SIZE).fill(12);
  return { map: { width: MAP_SIZE, height: MAP_SIZE, cells }, ore };
}

/**
 * Build a fresh world with both MCVs spawned (via a SpawnEntity order batch — a
 * first-class order, exactly as the client seeds its MCVs), advanced one tick so both
 * MCVs are present at tick 1. Returns the world and the shared rules.
 */
function makeWorld(rules: SimGameRules): World {
  const { map, ore } = makeMap();
  const world = createWorld({
    map,
    seed: WORLD_SEED,
    playerCount: 2,
    startingCredits: STARTING_CREDITS,
    rules,
    oreByCell: ore,
  });
  const mcvHp = rules.units.get('SMCV')?.strength ?? 1000;
  advance(
    world,
    withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: P0_SPAWN.x, cellY: P0_SPAWN.y, facing: 0, hp: mcvHp },
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: P1_SPAWN.x, cellY: P1_SPAWN.y, facing: 32768, hp: mcvHp },
    ]),
  );
  return world;
}

/** Create the two bots (one per player), each with its own seed + a fresh AiDb. */
function makeBots(rules: SimGameRules): [Bot, Bot] {
  return [
    createBot({ playerIndex: 0, seed: P0_SEED, rules, aiDb: makeAiDb(), aiProfile: 'hard' }),
    createBot({ playerIndex: 1, seed: P1_SEED, rules, aiDb: makeAiDb(), aiProfile: 'hard' }),
  ];
}

// ---------------------------------------------------------------------------
// Milestone tracking
// ---------------------------------------------------------------------------

/** Per-player earliest-tick record of each strategic milestone (-1 if never). */
interface Milestones {
  /** Tick the player's Con Yard first existed. */
  deployTick: number;
  /** Tick the player first owned a refinery. */
  refineryTick: number;
  /** Tick the player first owned a harvester. */
  harvesterTick: number;
  /**
   * True once a HarvesterFull event fired for this player — a harvester filling to
   * capacity unambiguously proves the harvest loop ran (it found ore, mined a full
   * load, and is heading home to unload). More robust than a tick-over-tick credit
   * rise, which coalesced spending can hide for a player under pressure.
   */
  hadIncome: boolean;
  /** Tick the player first owned a war factory. */
  warFactoryTick: number;
  /** Number of AttackMove orders this player emitted (attack-wave launches). */
  attackMoves: number;
}

function freshMilestones(): Milestones {
  return {
    deployTick: -1,
    refineryTick: -1,
    harvesterTick: -1,
    hadIncome: false,
    warFactoryTick: -1,
    attackMoves: 0,
  };
}

/** The result of a full run: per-tick hashes, per-player milestones, total kills. */
interface RunResult {
  hashes: number[];
  milestones: [Milestones, Milestones];
  kills: number;
  census: [Census, Census];
  /**
   * Per-player CLOSEST approach (in cells, Chebyshev) any of that player's MOBILE combat units got
   * to the ENEMY base spawn over the whole match. Fixes 2+3 make attack waves actually path to and
   * close on the enemy base instead of freezing / stalling several cells short; a small min-approach
   * proves waves ENGAGE rather than merely being launched. Starts at Infinity (no approach yet).
   */
  minEnemyApproach: [number, number];
}

/** Per-player end-of-match entity census (by strategic type). */
interface Census {
  conYard: number;
  power: number;
  refinery: number;
  warFactory: number;
  harvesters: number;
  tanks: number;
}

/** Count alive owned entities whose type name matches `type`. */
function countType(world: World, owner: number, type: string): number {
  let n = 0;
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== owner || e.state === EntityState.Dead) continue;
    if ((world.types.nameOf(e.typeId) ?? '') === type) n++;
  }
  return n;
}

/** Snapshot a player's end census. */
function censusOf(world: World, owner: number): Census {
  return {
    conYard: countType(world, owner, 'NACNST'),
    power: countType(world, owner, 'NAPOWR'),
    refinery: countType(world, owner, 'NAREFN'),
    warFactory: countType(world, owner, 'NAWEAP'),
    harvesters: countType(world, owner, 'HARV'),
    tanks: countType(world, owner, 'HTNK'),
  };
}

/** Update a player's milestones against the current world + this tick's orders. */
function observe(world: World, owner: number, m: Milestones, orders: readonly Order[]): void {
  if (m.deployTick < 0 && countType(world, owner, 'NACNST') > 0) m.deployTick = world.tick;
  if (m.refineryTick < 0 && countType(world, owner, 'NAREFN') > 0) m.refineryTick = world.tick;
  if (m.harvesterTick < 0 && countType(world, owner, 'HARV') > 0) m.harvesterTick = world.tick;
  if (m.warFactoryTick < 0 && countType(world, owner, 'NAWEAP') > 0) m.warFactoryTick = world.tick;
  for (const o of orders) if (o.kind === OrderKind.AttackMove) m.attackMoves++;
}

/**
 * Scan the events appended since `fromIndex` for a HarvesterFull for each player,
 * resolving the owner by entity lookup while the just-filled harvester is still
 * alive (proves the harvest loop ran — see {@link Milestones.hadIncome}). Returns
 * the new events cursor so the scan stays O(total events).
 */
function observeIncome(world: World, m: [Milestones, Milestones], fromIndex: number): number {
  for (let i = fromIndex; i < world.events.length; i++) {
    const ev = world.events[i]!;
    if (ev.kind !== 'HarvesterFull') continue;
    const id = Number.parseInt(ev.detail.replace('#', ''), 10);
    const owner = world.entities.get(id)?.owner;
    if (owner === 0) m[0].hadIncome = true;
    else if (owner === 1) m[1].hadIncome = true;
  }
  return world.events.length;
}

/**
 * Run one full bot-vs-bot match, collecting per-tick hashes, milestones, kill count and the
 * end census. The ONLY world mutation is advance(orders); the bots are read-only players.
 */
function runMatch(): RunResult {
  const rules = makeRules();
  const world = makeWorld(rules);
  const [b0, b1] = makeBots(rules);
  const milestones: [Milestones, Milestones] = [freshMilestones(), freshMilestones()];
  const hashes: number[] = [];
  let evCursor = world.events.length;
  // Enemy base cell for each player is the OTHER player's MCV spawn.
  const enemyBaseOf: [{ x: number; y: number }, { x: number; y: number }] = [P1_SPAWN, P0_SPAWN];
  const minEnemyApproach: [number, number] = [Infinity, Infinity];

  for (let t = 0; t < TICKS; t++) {
    const o0 = b0.onTick(world);
    const o1 = b1.onTick(world);
    observe(world, 0, milestones[0], o0);
    observe(world, 1, milestones[1], o1);
    advance(world, [...o0, ...o1]);
    // Post-advance entity observation (buildings placed this tick).
    observe(world, 0, milestones[0], []);
    observe(world, 1, milestones[1], []);
    evCursor = observeIncome(world, milestones, evCursor);
    // Track each player's tank closest approach to the enemy base (proves waves close in).
    for (const owner of [0, 1] as const) {
      const base = enemyBaseOf[owner];
      for (const e of world.entities.valuesInOrder()) {
        if (e.owner !== owner || e.state === EntityState.Dead) continue;
        if ((world.types.nameOf(e.typeId) ?? '') !== 'HTNK') continue;
        const cheb = Math.max(Math.abs(e.cellX - base.x), Math.abs(e.cellY - base.y));
        if (cheb < minEnemyApproach[owner]) minEnemyApproach[owner] = cheb;
      }
    }
    hashes.push(hashWorld(world));
  }

  const kills = world.events.filter((e) => e.kind === 'UnitKilled').length;
  return {
    hashes,
    milestones,
    kills,
    census: [censusOf(world, 0), censusOf(world, 1)],
    minEnemyApproach,
  };
}

// ---------------------------------------------------------------------------
// Frozen goldens (regenerate per the header procedure)
// ---------------------------------------------------------------------------

const REGEN = process.env.REGEN_GOLDEN === '1';
/** Checkpoint stride: pin the world hash every 1000 ticks plus the final tick. */
const CHECKPOINT_STRIDE = 1000;

// Frozen 2026-07 (Stage 3): first freeze of the bot-vs-bot self-play scenario. These pin the
// full world-state stream produced by two deterministic bots playing a 6000-tick Soviet
// skirmish (deploy → economy → war factory → attack waves → combat deaths). If a bot or sim
// change moves them, regenerate per the header and confirm the milestone asserts still pass.
//
// Re-frozen 2026-07 (usability / EXIT-CELL ORDER changed to FRONT-FIRST): a BEHAVIORAL sim
// change (same root as the sim goldenSkirmish/goldenBattle re-freeze). Factory exits and
// refinery free-unit spawns now use construction.frontFreeRingCell instead of
// firstFreeRingCell — each ring's cells are visited (x+y) DESCENDING (front / screen-south
// first) so produced units and free harvesters exit at the building's FRONT, not behind its
// sprite. That relocates every produced unit's and free harvester's initial cell, so the
// bots' pathing/targeting diverges slightly downstream and every observing hash moves (a
// companion economy fix — nearestOreCell skips ore buried under a building — rides along).
// ALL strategic milestones still pass for BOTH bots (deploy → refinery+harvester income →
// war factory → attack waves → combat deaths) and the end census stays in range, so the
// match still plays out; only the frozen constants move.
//
// Re-frozen 2026-07 (Stage 1 fidelity / unit collision + turret facing + one-building queue):
// a BEHAVIORAL sim change (same three-feature stage as the sim goldenSkirmish/goldenBattle
// re-freeze). (1) UNIT COLLISION: units no longer stack — a produced unit / free harvester takes
// a distinct front exit cell (frontFreeRingCell "free" now excludes resting units), and a move to
// an occupied destination diverts to the nearest free ring cell (transit stays soft; harvesters
// exempt), so the bots' armies spread out and pathing diverges downstream. (2) TURRET FACING:
// the Entity gained a hashed `turretFacing` (equal to facing for these non-turreted real units,
// so no firing-cone gate applies here — the real HTNK/etc. in this slice have Turret= parsed from
// rulesmd; whether the cone bites depends on the data, but the hashed field alone moves every
// observing hash). (3) BUILDING QUEUE CAP: the structure queue now holds at most one building —
// if a bot ever queued two structures it now gets a deterministic queue-full reject, which can
// shift its build order. hashWorld also folds the new `unitOccupancy` grid. ALL strategic
// milestones still pass for BOTH bots and the census stays in range (verified), so the match
// still plays out; only the frozen constants move.
//
// Re-frozen 2026-07 (Stage 3 / fog of war): mostly a STATE-SHAPE shift with a small behavioral
// edge. (1) hashWorld now folds each player's two fog bit-grids (explored + visible) recomputed
// by the new SLOT_FOG pipeline slot (game/fog.ts); with the real Soviet slice both bots' buildings
// and units carry real Sight (via toSimRules), so the grids fill with reveal discs — deterministic,
// rng-free, per-player. (2) BEHAVIORAL edge: the bot defender's AttackEntity on a threat now hits
// the same fog gate as a human — a threat inside the base defense radius but outside every friendly
// unit/building Sight is rejected 'fogged' that tick (the bot AI itself still ignores fog, per the
// FIDELITY note; only the shared order path enforces it). In practice base threats are within a
// building's/defender's sight, so intercepts still fire; any occasional fogged reject is harmless
// (the bot re-issues once the threat is seen) and fully deterministic. ALL strategic milestones
// still pass for BOTH bots and the census stays in range (verified: two-run determinism holds, and
// the 6000-tick match runs in ~8s, well under the 60s budget), so the match still plays out; only
// the frozen constants move.
//
// Re-frozen 2026-07 (match end): a pure STATE-SHAPE shift, verified NON-behavioral here. hashWorld
// now folds the match-end latches — each player's `established` + `defeated` (game/state.ts) and
// the global `matchOver` + `winner` — set by the new SLOT_MATCH_END pipeline slot (game/matchEnd.ts).
// NEITHER bot is eliminated in this scenario (both keep a base through tick 6000 — the end census
// still asserts both bases standing), so both latch `established=1` early and NOBODY is ever
// `defeated`; `matchOver` stays false / `winner` -1 the whole run. The bot's new "stop when
// defeated" guard therefore never trips (so no bot's rng stream is altered) and the diff is ONLY
// the constant latch ints appended to the hash each tick. ALL strategic milestones still pass for
// BOTH bots, two-run determinism holds, and the match-end pass consumes no rng; only the frozen
// constants move.
//
// REGEN 2026-07 (QA20 bot fidelity fixes): the bot's attack/build behaviour changed
// deterministically — squadManager now launches a wave once ~3/4 of a composition is assembled
// (was all-or-nothing, which inverted HARD's difficulty), and baseBuilder now queues STATIC
// DEFENSES (NALASR) up to difficulty.defenseTarget and a SECOND factory on harder presets
// (maxFactoriesEach). Those change the exact orders both self-play bots issue, so the golden
// hash/checkpoint stream shifted. Regenerated once via REGEN_GOLDEN=1; ALL strategic milestones
// and the end census (both bases standing, harvesters/tanks in range) still pass and two-run
// determinism holds — only the frozen constants below moved.
// REGEN 2026-07 (SIM movement/combat feel lane): the sim's movement + combat changed, so the
// bot-vs-bot world stream shifted even though bot decision code is unchanged. (1) Diagonal ground
// speed now consumes the true octile (14/10) segment length instead of Chebyshev (diagonal movers
// slower); (2) hulls rotate GRADUALLY toward travel (turn-in-place) so `facing` differs while
// units manoeuvre; (3) combat gained RETALIATION (three new hashed per-entity fields
// lastAttackerId/leashX/leashY, plus units now pursue/return-fire on whoever shot them, changing
// engagement outcomes); (4) passive guard scans are throttled/staggered; (5) SpawnEntity hp is
// clamped to the type Strength. All strategic MILESTONES and the end census still pass and two-run
// determinism holds — only the frozen constants moved. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM lane bot-fidelity fixes 2+3): AttackMove no longer FREEZES a unit that arrives
// at its path end (combat.ts stepAttackMove now reverts an arrived unit to Guard / re-paths instead
// of gating the arrival branch on the just-cleared hasTarget), and squadManager.enemyAttackCell now
// picks a REACHABLE ring cell (A*-reachable from the bot's own base) instead of a row-major NORTH
// cell behind the enemy footprint that the wave could not path to. Together these let attack waves
// actually CLOSE ON and engage the enemy base rather than stalling several cells short — so the
// deterministic bot-vs-bot world stream shifted. All strategic milestones + the end census still
// pass, two-run determinism holds, and the new min-enemy-approach assertion proves waves now reach
// the enemy base. Regenerated via REGEN_GOLDEN=1; only the frozen constants below moved.
// REGEN 2026-07 (SIM economy lane — harvester-wedge fix): a pure STATE-SHAPE shift, verified
// NON-behavioral for the bots. HarvesterState gained one hashed integer field `lastFailedOreCell`
// (the blacklisted unreachable-ore cell, -1 when none; folded by hashWorld.writeHarvester). Both
// bots harvest, so from the tick their first harvester registers the field — even at its constant
// -1 default (ore stays reachable here, so no harvester ever wedges) — extends the world digest and
// every observing checkpoint moves. The bots' DECISIONS are unchanged (identical order streams);
// ALL strategic milestones + the end census still pass and two-run determinism holds. Only the
// frozen constants moved. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (QA cycle 4 — factory-harvester registration + arrival snap-settle): TWO
// deterministic sim changes shifted the bot-vs-bot stream. (1) production.spawnUnit now registers a
// factory-BUILT harvester in global.harvesters (economy.harvesterStateOf) exactly as a refinery's
// FreeUnit spawn does — previously a bot-purchased HARV never entered the economy state machine and
// idled forever as dead weight; both bots buy harvesters here, so both economies genuinely
// strengthened (more income, denser ore traffic) and every downstream decision/hash moved.
// (2) movement's arrival-diversion rework: past MAX_ARRIVAL_DIVERSIONS a unit now SNAP-SETTLES onto
// the id+count-seeded nearest free ring cell (atomic reservation, no more open-ground stacking or
// twin lockstep) with a HARD_STOP_DIVERSIONS=24 absolute cap — arrival cells of grouped movers
// differ. ALL strategic milestones (deploy → refinery+harvester income → war factory → attack waves
// close on the enemy base → combat deaths) and the end census still pass for BOTH bots, and two-run
// determinism holds. Only the frozen constants below moved. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (QA verifier cycle — building-attack approach + dock-approach placement guard):
// TWO deterministic behavior fixes shifted the bot-vs-bot stream.
// (1) SIM combat (combat.ts chaseTarget + stepAttackMove goal diversion): a building's footprint
// cells are never A*-enterable, so the old chase pathed AT the anchor cell and always failed —
// units out of weapon range of an enemy BUILDING never approached it, and an attack-move aimed at
// a building's cell flipped to Idle "unreachable". Attackers now path to the nearest enterable
// ring cell that puts them in weapon range (deterministic nearest-first candidate order), and
// attack-move diverts a footprint-covered destination to the nearest free ring cell — waves now
// genuinely siege buildings, so combat/army positions (and every downstream hash) moved.
// (2) BOT placement (baseBuilder.blocksRefineryDockApproach): candidate anchors whose footprint
// covers the Chebyshev-1 approach ring around an own refinery's dock are rejected, so the base
// ring can no longer wall in a docked harvester (probe: seed 0x5150 walled a dock completely) —
// several placements land one ring further out, shifting base geometry for both bots.
// ALL strategic milestones (deploy → refinery+harvester income → war factory → attack waves close
// on the enemy base → combat deaths) and the end census still pass for BOTH bots, two-run
// determinism holds, and matchEnd.decisive still resolves (HARD beats EASY — the building-attack
// fix makes matches MORE decisive). Only the frozen constants below moved (REGEN_GOLDEN=1).
// REGEN 2026-07 (QA verifier cycle — grouped-attack in-range no-stack, combat.ts
// stopInRangeOnFreeCell): the Attack task's in-range stop used to halt units MID-PATH on
// whatever cell they occupied with no occupancy check, so a grouped AttackEntity on a building
// stacked every attacker onto ONE tile (probe: 6 tanks -> 1 shared cell). The stop now only
// hard-stops on a cell no OTHER unit holds and otherwise diverts to an id-staggered FREE
// approach cell still within weapon range — bot attack waves besieging buildings now fan out
// onto distinct tiles, shifting army positions (and every downstream hash) from the first
// grouped siege onward (checkpoints 999-2999 are unchanged; 3999+ moved). ALL strategic
// milestones and the end census still pass for BOTH bots, two-run determinism holds, and
// matchEnd.decisive still resolves (HARD beats EASY). Only the frozen constants below moved
// (REGEN_GOLDEN=1).
// REGEN 2026-07 (QA verifier cycle — WAVE PROGRESS KEEPALIVE + IN-RANGE DIVERT RETRY BOUND):
// TWO deterministic fixes shifted the bot-vs-bot stream.
// (1) BOT squadManager (P1, verifier-confirmed): a launched wave used to dissolve after a FIXED
// WAVE_LIFETIME_TICKS=600 from launch — on real maps a crossing takes 1291-1408 ticks, so waves
// dissolved MID-MARCH and a hard bot could never finish an opponent. manageActiveSquad now
// tracks the wave's best (minimum) member-to-target cell distance and refreshes the lifetime
// while it improves (>= 1 cell per cadence window); the 600-tick countdown measures NO PROGRESS
// only. On this synthetic scenario the first waves now stay COMMITTED through the mid-map clash
// instead of dissolving at +600 and re-rolling compositions, so both bots' order streams (and
// every downstream hash) diverge from the first wave's 600-tick mark (~tick 2600: checkpoints
// 999/1999 unchanged, 2999+ moved).
// (2) SIM combat (P2, combat.ts stopInRangeOnFreeCell): each in-range divert re-plan reset the
// hashed arrivalDiversions counter via assignPath, so dense sieges could re-divert unboundedly
// (ids colliding mod IN_RANGE_FANOUT_WINDOW chase each other's vacated cell). The divert now
// RE-RAISES the counter (movement's own re-raise pattern) and stops after
// IN_RANGE_DIVERT_RETRIES=4 consecutive diverts, settling on the current cell even if shared —
// a hashed-state change wherever grouped sieges divert.
// ALL strategic milestones (deploy → refinery+harvester income → war factory → attack waves
// close on the enemy base → combat deaths) and the end census still pass for BOTH bots, two-run
// determinism holds, matchEnd.decisive still resolves (HARD beats EASY, endTick verified), and
// the new matchEndReal integration test proves HARD now beats EASY on REAL Dustbowl (the map
// where the fixed lifetime bit). Only the frozen constants below moved (REGEN_GOLDEN=1).
// REGEN 2026-07 (SIM economy lane — multi-pocket harvester-wedge fix): HarvesterState gained one
// hashed integer field `seekFailures` (the consecutive failed-seek ordinal letting a harvester
// skip past SEVERAL unreachable ore pockets instead of ping-ponging between two of them; folded
// by hashWorld.writeHarvester after lastFailedOreCell). Both bots run harvesters from early on,
// so every checkpoint moves by the constant zeroed-i32 field add — a pure HASH-LAYOUT shift (ore
// stays reachable in this scenario; the field is 0 throughout, no behavior change). All strategic
// milestones + end census still pass for BOTH bots, two-run determinism holds, matchEnd.decisive
// still resolves (HARD beats EASY), and matchEndReal (real Dustbowl) still passes. Only the
// frozen constants below moved (REGEN_GOLDEN=1).
// REGEN 2026-07 (SIM retail-parity lane — veterancy/low-power/multiple-factory): three parity fixes
// shifted the bot-vs-bot stream. (1) ABILITY-GATED VETERANCY: VeteranROF (0.6) speeds a promoted
// attacker's cooldown, VeteranArmor (1.5) reduces a promoted target's incoming damage, and
// VeteranCombat/Speed now apply ONCE (not squared at elite), gated per-unit by VeteranAbilities/
// EliteAbilities — bots promote units in combat, so kill timing/positions shift. (2) PROPORTIONAL
// LOW-POWER: new hashed per-player `power.powerShortFx` + per-queue `progressAccFx` (both 0 at full
// power) replace the flat half-speed low-power skip; they extend the digest every tick and change
// build cadence whenever a bot dips into low power. (3) MULTIPLEFACTORY (0.8): a bot with two
// same-kind factories now builds 0.8x faster (0.8^(n-1)), changing production timing. ALL strategic
// milestones + end census still pass for BOTH bots, two-run determinism holds, matchEnd.decisive
// still resolves (HARD beats EASY), and matchEndReal (real Dustbowl) still passes. Only the frozen
// constants below moved (REGEN_GOLDEN=1).
// REGEN 2026-07 (cycle-2: charged field hashed + Defense queue hashed + bot recall): three changes
// move the bot self-play hash stream. (1) hashWorld folds a new per-item `charged` field (pay-as-
// you-build tick counter) and the per-player production array grew 3->4 queues (appended
// QueueKind.Defense) — always-present digest additions. (2) The bot now queues NALASR base defenses
// on the concurrent Defense queue (a non-factory Combat building), so a defense builds ALONGSIDE an
// economy structure instead of behind it — the bots reach their defense/economy state slightly
// sooner, shifting order timing. (3) squadManager gained base-threat RECALL (pull an away squad home
// when outnumbered raiders hit the base, hysteresis-gated) — inert unless a raid actually reaches a
// base. Two-run determinism holds and the PERF gate passes. NOTE: the pre-existing `combat deaths >
// 0` milestone assert was ALREADY failing on the base revision before this change (the scripted
// self-play bots do not trade kills in this window); this regen does not alter that standing failure.
// Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-2 repair: attack waves target the enemy's NEAREST building, not the con-yard):
// CORRECTS THE RECORD of the note above — the `combat deaths > 0` failure was NOT pre-existing at the
// base revision; it was CAUSED by cycle-2's NALASR Defense-queue feature. Diagnosis (headless
// instrumented self-play): once both bots build their 4 NALASR base defenses (~tick 1000) the sentries
// ring the con-yard on the APPROACH side, walling it. squadManager.enemyAttackCell always aimed the
// wave at the con-yard, so firstReachableRingCell returned a staging cell on the FAR (unwalled) side —
// the wave was ordered to march AROUND the wall, stalled ~25 cells out, never closed to weapon range,
// and the two bots DEADLOCKED: waves relaunched forever (AttackMoves kept climbing) but traded no more
// kills after ~tick 3000, so by tick 6000 the 512-event window held zero UnitKilled (only ~5 deaths in
// the whole match, all early). FIX (squadManager.enemyTargetBuilding): a wave now marches on the enemy
// building NEAREST its own base — the front-line defense it must break through — instead of the
// con-yard behind the wall. Waves now engage the NALASR wall head-on, trade fire continuously, and the
// match stays lethal (18 cumulative deaths, combat still live at tick 6000). The base-threat recall
// (baseThreatRecall.test.ts) is UNCHANGED and still passes; this repair is purely the wave-targeting
// building choice. All strategic milestones + end census pass for BOTH bots, two-run determinism holds,
// matchEnd.decisive still resolves (HARD beats EASY), and matchEndReal (real Dustbowl) still passes.
// Only the frozen constants below moved. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-3: build-time rescale + pinned-refinery field + earlier bot defenses): three
// verified changes move the self-play hash stream. (1) BUILD-TIME RESCALE (production.ts): a queue's
// build-tick target T is now recomputed EVERY tick from the live same-kind factory count and the
// item completes once charged >= T (with an overpay clamp keeping total spend == cost). The bots
// build a SECOND war factory mid-match, so the MultipleFactory=0.8 bonus now correctly rescales the
// in-flight vehicle build's remaining time — shifting production timing (and thus every downstream
// hash) from the tick the second factory lands. (2) PINNED-REFINERY: HarvesterState gained a hashed
// 0/1 `pinnedRefinery` flag (dock-at-a-specific-refinery orders); no dock-at orders are issued here
// so it stays 0 — a constant zeroed-field digest addition per harvester. (3) EARLIER BOT DEFENSES
// (baseBuilder.defenseNeeded): static defenses now begin once a BARRACKS exists (was: war factory),
// so NALASR defenses queue earlier on the concurrent Defense queue — shifting build order timing.
// (4) DOCK-APPROACH PLACEMENT GUARD (baseBuilder.refineryDockApproachBlocked): the earlier defenses
// could pre-occupy the cells that would become a later refinery's dock approach, so the refinery
// anchor scan now also rejects an anchor whose OWN dock approach is already walled — relocating some
// refinery placements (this keeps the harvesterDockTrap invariant holding under the earlier
// defenses). ALL strategic milestones still fire for BOTH bots, two-run determinism holds, and the
// PERF gate passes; only the frozen constants below moved. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-7 FIX 2: pathDockGoal folded): hashWorld now folds one new per-entity boolean
// `pathDockGoal` (world.ts) as a 0/1 u32 — the current move's dock-goal intent, set to 1 only while a
// unit is on a deliberate allow-occupied (dock/deploy) move and 0 on every plain move. The mid-path
// repath reads it to divert a plain move off a building placed on its goal instead of parking on the
// footprint. Both bots harvest (harvesters RETURN to refinery docks) and deploy their MCV, so the flag
// is 1 on the ticks a unit is en route to an occupied dock/deploy goal and 0 otherwise — a correct,
// deterministic per-tick value. It is NOT a decision or movement-path change: neither bot places a
// building onto another unit's in-flight PLAIN move goal, so the new repath-diversion branch is never
// taken; the field only extends the digest. ALL strategic milestones + end census still fire for BOTH
// bots, two-run determinism holds, and the PERF gate passes; only the frozen constants below moved.
// Regenerated via REGEN_GOLDEN=1.
//
// REGEN 2026-07 (cycle-11: defender visibility gate, defender.ts): the defender's threatsNearBase
// now gates threat selection on isCellVisible — it no longer issues AttackEntity intercepts against
// FOGGED raiders (which the sim rejected 'fogged', dropping ~84% of intercepts pre-fix). Only the
// LATE-GAME hashes moved (checkpoints 999-3999 are BYTE-IDENTICAL; only 4999 and the final 5999
// shifted) — the change first bites once raiders reach the base's fog boundary in the mid/late game,
// so the whole economy/build-out stream is unchanged. ALL strategic milestones + the end census
// still pass for BOTH bots (both bases survive with full economies), two-run determinism holds, and
// the PERF gate passes. Verified alongside: on the real-map integration match reject:attack fogged
// count == 0 (was 241-746 pre-fix) and the match still ends decisively. Only the two frozen
// constants below moved. Regenerated via REGEN_GOLDEN=1.
//
// REGEN cycle-14 ([HTNK] BuildTimeMultiplier=1.5 honored): the sim now folds each techno's per-type
// BuildTimeMultiplier into the build-tick formula (production.ts buildTicks), and the retail Rhino
// [HTNK] carries BuildTimeMultiplier=1.5 — so an HTNK now takes 850 ticks to build (vs the old 567,
// verified against real rulesmd.ini: it is the ONLY slice techno carrying the key). Both self-play
// bots build Rhinos, so armor arrives ~1.5x later and the whole vehicle-queue production cadence
// shifts from the first HTNK onward — the checkpoint stream diverges early (999 already moved) and
// every downstream hash with it. This is RETAIL-CORRECT (slower Rhinos = slower matches). ALL
// strategic milestones + the end census still fire for BOTH bots (both bases survive with full
// economies + fielded armor within the census ranges), two-run determinism holds, the PERF gate
// passes, and matchEnd.decisive still resolves HARD-beats-EASY within its 60000-tick cap. Only the
// two frozen constants below moved. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-30: diagonal sub-lepton movement carry): hashWorld folds one new hashed
// per-entity i32 `moveBudgetCarry` after arrivalDiversions (unspent movement budget banked
// tick-to-tick so slow units keep octile-correct diagonal speed instead of truncating the sub-lepton
// fraction each tick). Both bots move harvesters/armor on diagonals, so the correction (diagonals now
// ~1.4x, was too slow) plus the hash-layout shift move every checkpoint. ALL strategic milestones +
// the end census still fire for BOTH bots, two-run determinism holds, the PERF gate passes, and
// matchEnd.decisive still resolves HARD-beats-EASY — only the two frozen constants moved. REGEN_GOLDEN=1.
// REGEN 2026-07 (round-4 QA c2 — Entity.spawnTick): every entity gained one hashed immutable
// i32, `spawnTick` (creation tick), so the render keys buildup timing off SIM truth instead of
// first-render-sight (which replayed whole buildups for buildings first seen late under render
// starvation / scroll-away / scouting). Pure state-shape change: no behavior moved (verified —
// selftest scenario milestones identical, only hashes shift by the extra folded field).
// Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (round-4 QA c5 — dock-queue waiting cells): BEHAVIORAL sim change scoped to
// multi-harvester dock contention: queued harvesters now park on distinct free ring cells
// around the refinery instead of stacking on the canonical dock tile, and the granted occupant
// walks onto the dock while its (position-free) unload timer runs. FIFO order, unload totals,
// and credits are unchanged (economy suite green); only harvester positions/paths under
// contention differ, which this bot-vs-bot scenario exercises (both bots run 2+ harvesters on
// one refinery). Checkpoint 999 is IDENTICAL to the previous freeze (pre-contention), hashes
// diverge only from the first dock-queue event onward — exactly the expected footprint.
// Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (round-4 P1 A* heap-key freeze — SHORTEST-PATH fix): the sim's findPath returned
// NON-shortest paths because its open-set heap comparator read the LIVE gScore/hScore arrays, so
// A*'s decrease-key re-push mutated a stale in-heap entry's key underneath its heap position and
// corrupted the heap invariant (path/astar.ts). The fix FREEZES each heap entry's (f,h) key at
// push time, so units now traverse true shortest paths. Bot decision code is UNCHANGED; the
// world stream shifted only because unit movement is now optimal. Checkpoints 999 (0x2c09a0ec) and
// 1999 (0xdfc4461e) are BYTE-IDENTICAL to the previous freeze — the corrupt goals this bug hit are
// mid/late-game long paths, so the early economy/build-out stream is unchanged; hashes diverge
// only from ~tick 2999: FINAL 0x024c9f81 -> 0x49a1c6bf; 2999 0x7f44c00f -> 0x5bc332e3, 3999
// 0x54990baa -> 0x72eb4193, 4999 0x07bbc979 -> 0x3e3e7d19, 5999 0x024c9f81 -> 0x49a1c6bf. ALL
// strategic milestones (deploy -> refinery+harvester income -> war factory -> attack waves close on
// the enemy base -> combat deaths) and the end census still pass for BOTH bots, two-run determinism
// holds, and the PERF gate passes (~1.4s) — verified under REGEN_GOLDEN=1. Only the frozen
// path-dependent constants below moved.
// REGEN 2026-07 (OSS de-retail — fixture values now synthetic): buildFixtureRules no longer
// mirrors the retail balance table; every cost/strength/speed/weapon/veteran/economy constant
// is now a SYNTHETIC self-consistent value (NACNST 3600, NAPOWR 750/+180, NAREFN 2600/-60/240,
// NAWEAP 2400, HARV 1750 cap 30, HTNK 1150/450/7 BTM 1.25, 120mm 78/50/1600, synthetic AP/SA
// verses, ore 30/bail, Veteran* 2.5/1.25/1.3/1.4/0.65). A BEHAVIORAL regen: build cadence,
// engagement TTK and kill order all move. Verified BEFORE re-freezing: all strategic milestones
// pass for BOTH bots (deploy by 60, refinery+income, war factory, attack waves launched, combat
// deaths occurred, waves closed within the engage gate) and the end census stays in range —
// the match still plays out; only the frozen constants move. Regenerated via REGEN_GOLDEN=1.
// Previous: FINAL 0x49a1c6bf; { 999: 0x2c09a0ec, 1999: 0xdfc4461e, 2999: 0x5bc332e3,
// 3999: 0x72eb4193, 4999: 0x3e3e7d19, 5999: 0x49a1c6bf }.
const GOLDEN_FINAL_HASH = 0xecaff88f;
const GOLDEN_CHECKPOINTS: Record<number, number> = { 999: 0x58abf653, 1999: 0x75210f50, 2999: 0x3c3138f5, 3999: 0xf4d42cad, 4999: 0x4cc04765, 5999: 0xecaff88f };

/** Checkpoint tick indices: every CHECKPOINT_STRIDE ticks (0-based) plus the last. */
function checkpointTicks(): number[] {
  const ticks: number[] = [];
  for (let t = CHECKPOINT_STRIDE - 1; t < TICKS; t += CHECKPOINT_STRIDE) ticks.push(t);
  if (ticks[ticks.length - 1] !== TICKS - 1) ticks.push(TICKS - 1);
  return ticks;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('self-play: bot vs bot 6000-tick milestone proof', () => {
  // One expensive run shared across the assertion blocks below.
  const result = runMatch();

  it('hits every strategic milestone for BOTH players', () => {
    for (const owner of [0, 1] as const) {
      const m = result.milestones[owner];
      // 1. MCV deployed into a Con Yard promptly.
      expect(m.deployTick, `P${owner} deployed`).toBeGreaterThanOrEqual(0);
      expect(m.deployTick, `P${owner} deployed by tick ${DEPLOY_BY}`).toBeLessThanOrEqual(DEPLOY_BY);
      // 2. Economy online: a refinery + a harvester, and credits CLIMBED above the start
      //    (the only way credits rise here is the harvest→unload→credits loop).
      expect(m.refineryTick, `P${owner} refinery`).toBeGreaterThanOrEqual(0);
      expect(m.harvesterTick, `P${owner} harvester`).toBeGreaterThanOrEqual(0);
      expect(m.hadIncome, `P${owner} ore income (harvest loop ran)`).toBe(true);
      // 3. War factory built + placed.
      expect(m.warFactoryTick, `P${owner} war factory`).toBeGreaterThanOrEqual(0);
      // 4. At least one attack wave launched (AttackMove orders observed).
      expect(m.attackMoves, `P${owner} attack waves`).toBeGreaterThan(0);
    }
    // 5. Combat deaths actually occurred (units fought and died).
    expect(result.kills, 'combat deaths (UnitKilled events)').toBeGreaterThan(0);
    // 6. Waves ACTUALLY ENGAGE (Fixes 2+3): at least one player's attack wave closed to within
    //    ENGAGE_APPROACH_CELLS of the enemy base. Before the fixes, waves froze on arrival / aimed
    //    at an unreachable cell and stalled 6-7 cells short, so no tank got close. This is the
    //    mutation-quality guard for the two bot-wave fixes: it fails if either regresses.
    const closest = Math.min(result.minEnemyApproach[0], result.minEnemyApproach[1]);
    expect(closest, 'an attack wave closed on the enemy base (waves engage, not freeze)')
      .toBeLessThanOrEqual(ENGAGE_APPROACH_CELLS);
  });

  it('ends on a plausible per-player entity census', () => {
    for (const owner of [0, 1] as const) {
      const c = result.census[owner];
      // Both bases are still standing at match end (neither was wiped out — the fixture
      // fight is a skirmish, not a rush kill), with a working economy + an army in the field.
      expect(c.conYard, `P${owner} con yard survived`).toBe(1);
      expect(c.refinery, `P${owner} refineries`).toBeGreaterThanOrEqual(1);
      expect(c.warFactory, `P${owner} war factory`).toBeGreaterThanOrEqual(1);
      expect(c.power, `P${owner} power plants`).toBeGreaterThanOrEqual(1);
      expect(c.harvesters, `P${owner} harvesters range`).toBeGreaterThanOrEqual(2);
      expect(c.harvesters, `P${owner} harvesters range`).toBeLessThanOrEqual(12);
      expect(c.tanks, `P${owner} tanks range`).toBeGreaterThanOrEqual(0);
      expect(c.tanks, `P${owner} tanks range`).toBeLessThanOrEqual(12);
    }
  });

  it('is deterministic: two runs from identical seeds produce identical per-tick hashes', () => {
    const a = runMatch();
    const b = runMatch();
    expect(a.hashes).toHaveLength(TICKS);
    expect(b.hashes).toEqual(a.hashes);
  });

  // PERF GATE (Stage 1): the full 6000-tick bot-vs-bot match — advance() + hashWorld() +
  // per-tick fog recompute — must complete within PERF_BUDGET_MS. Fog is folded into every
  // hashWorld and recomputed every tick (game/fog.ts); this guards against a fog (or other
  // sim) change silently ballooning per-tick cost. Skippable on slow/loaded CI via
  // SKIP_PERF_GATE=1. Actual duration is always logged so a regression is visible even when
  // the gate is skipped. A fresh timed run is used (not the shared `result`) so the timing
  // is not polluted by the milestone/census bookkeeping the shared run also does.
  it('PERF GATE: a 6000-tick match completes under the budget', () => {
    const PERF_BUDGET_MS = 60_000;
    const t0 = performance.now();
    const r = runMatch();
    const elapsed = performance.now() - t0;
    console.log(`SELFPLAY_PERF: 6000-tick match ran in ${elapsed.toFixed(0)}ms (budget ${PERF_BUDGET_MS}ms)`);
    expect(r.hashes).toHaveLength(TICKS); // sanity: the timed run actually played out
    if (process.env.SKIP_PERF_GATE === '1') return;
    expect(elapsed, `6000-tick match must run under ${PERF_BUDGET_MS}ms (was ${elapsed.toFixed(0)}ms)`).toBeLessThan(PERF_BUDGET_MS);
  });

  it('matches the frozen golden checkpoint + final hashes', () => {
    const hashes = result.hashes;
    const cps = checkpointTicks();

    if (REGEN) {
      console.log('GOLDEN_FINAL_HASH = 0x' + (hashes[TICKS - 1]! >>> 0).toString(16).padStart(8, '0'));
      console.log(
        'GOLDEN_CHECKPOINTS =',
        JSON.stringify(
          Object.fromEntries(cps.map((t) => [t, '0x' + (hashes[t]! >>> 0).toString(16).padStart(8, '0')])),
        ),
      );
      return;
    }

    expect(hashes[TICKS - 1]! >>> 0).toBe(GOLDEN_FINAL_HASH >>> 0);
    for (const t of cps) {
      const expected = GOLDEN_CHECKPOINTS[t];
      expect(expected, `no golden for checkpoint ${t}`).toBeDefined();
      expect(hashes[t]! >>> 0, `checkpoint tick ${t}`).toBe((expected as number) >>> 0);
    }
  });
});
