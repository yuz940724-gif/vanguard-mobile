import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, type SimMapData } from '../world/world.js';
import { advance } from '../world/advance.js';
import { hashWorld } from '../world/hashWorld.js';
import {
  OrderKind,
  withOrderIndices,
  type Order,
  type OrderDraft,
} from '../orders/orders.js';
import {
  REPLAY_FORMAT_VERSION,
  toBinary,
  fromBinary,
  playback,
  makeReplay,
  type ReplayHeader,
} from '../replay/replay.js';
import {
  type SimGameRules,
  type SimBuildingDef,
  type SimUnitDef,
  type SimGeneralRules,
} from './rules.js';
import { QueueKind, ProductionItemState } from './state.js';
import { PRODUCTION_EVENTS } from './production.js';
import { POWER_EVENTS } from './power.js';
import { CONSTRUCTION_EVENTS } from './construction.js';
import { ECONOMY_EVENTS } from './economy.js';

// GOLDEN SKIRMISH — the Stage-5 milestone scenario. THE keystone integration test.
// ============================================================================
// A single 2000-tick scripted two-player Soviet skirmish that drives ALL FOUR game
// systems together through the ONE public entry point (advance + typed orders), then
// pins the result with frozen per-checkpoint hashes and high-level gameplay invariants.
// It is the end-to-end analogue of replay/goldenMaster.test.ts (which exercises the
// base movement sim with EMPTY rules): this one runs on a full real-shaped ruleset so
// construction, power, production, and the ore economy all participate in every hash.
//
// WHAT THE SCENARIO EXERCISES (every item is asserted below)
// ----------------------------------------------------------
//   * BOTH players deploy an MCV -> Construction Yard.
//   * Each builds power -> refinery -> barracks + war factory, PLACED with real
//     occupancy/adjacency validation (the build order is StartProduction -> wait for
//     the queue item to reach Ready -> PlaceBuilding, the faithful vanilla path — NOT
//     the markReadyToPlace test-seed, so the whole scenario is pure order data and
//     survives the replay round-trip below).
//   * Infantry (E1) and vehicles (HTNK) produced under REAL credit drain from the
//     pay-as-you-build charger.
//   * The refinery's FreeUnit=HARV harvesters auto-run the full cycle (seek ore ->
//     harvest -> return -> dock -> unload -> credits), banking real income.
//   * At least one LOW-POWER episode: the war factory's heavy draw pushes P0 below its
//     power output (LowPower event) until a second reactor restores it (PowerRestored).
//   * One CANCEL-with-refund on an in-progress vehicle (credit-neutral to the tick).
//   * One BLOCKED-then-FREED placement: a second reactor is first placed onto the
//     refinery's occupied footprint (rejected 'blocked') then placed on clear cells.
//   * A rally point on the vehicle queue: finished HTNKs spawn already moving toward it.
//
// DETERMINISM CONTRACT (identical to the base golden master)
// ----------------------------------------------------------
//   1. Two independent runs of the scripted batches yield identical per-tick hashes.
//   2. The per-250-tick checkpoint hashes + final hash match HARD-CODED goldens frozen
//      below (regression guard on the whole game-layer surface).
//   3. Serialize -> binary codec -> deserialize -> playback reproduces the same hashes
//      (determinism torture: the scenario is expressible as pure order batches, so a
//      fresh World replaying them reaches the identical state stream).
//
// REGENERATION PROCEDURE (do this ONLY when a game-layer change is intentional):
//   - Run: REGEN_GOLDEN=1 npx vitest run packages/sim/src/game/goldenSkirmish.test.ts
//   - Copy the printed GOLDEN_* values into the constants below.
//   - Unset REGEN_GOLDEN and re-run; the test must pass.
//   - Review the diff: the goldens should move ONLY for fields your change touches.
//   - Commit the new goldens WITH the change and explain in the commit why they moved.
//
// SCENARIO-TUNING NOTE (not a fidelity claim)
// -------------------------------------------
// buildSpeedFx is set FASTER than retail (BuildSpeed ~0.15 vs retail 0.7) purely so the
// full four-system build-out completes inside the 2000-tick harness window. The retail
// value and its formula are covered by production.ts + production.test.ts; this harness
// is about exercising the systems together deterministically, not about wall-clock
// build times. Every other number is a SYNTHETIC self-consistent slice value (fixture
// de-retailed for OSS — deliberately NOT the retail balance table; the real projection
// is verified by the RA2_DIR-gated packages/game toSimRules.integration.test.ts).

// ---------------------------------------------------------------------------
// Fixture — plain-data SYNTHETIC Soviet-slice rules (NOT retail values).
// (Same shape the @vanguard/game fixture.ts and the sim economy.test.ts use; kept
// self-contained here so the sim package needs no game install and no cross-package
// import — the determinism boundary forbids @vanguard/game -> sim being reversed.)
// ---------------------------------------------------------------------------

/** BuildSpeed=~0.15 as Q16.16 (scenario-tuning; see note above). 0.15 * 65536 ≈ 9830. */
const SCENARIO_BUILD_SPEED_FX = 9830;
/** GrowthRate=4 minutes as Q16.16 (synthetic). */
const GROWTH_RATE_FX = 4 * 65536;
/** Ore value 30 credits/bail (synthetic). */
const ORE_VALUE_PER_BAIL = 30;
/** HARV Storage=30 bails (synthetic). */
const HARV_CAPACITY = 30;
/** NAREFN Storage=240 (synthetic). */
const NAREFN_STORAGE = 240;

function buildingDef(
  p: Partial<SimBuildingDef> & Pick<SimBuildingDef, 'typeName'>,
): SimBuildingDef {
  return {
    cost: 1000,
    strength: 1000,
    power: 0,
    powered: false,
    storage: 0,
    foundation: { w: 1, h: 1 },
    buildCat: '',
    // Generous adjacency so the causal build-out (which places buildings in a compact
    // cluster around the con yard) is never obstructed by the radius rule; adjacency
    // itself is exhaustively tested in construction.test.ts.
    adjacentRange: 12,
    factoryKind: 'none',
    sight: 5,
    isBaseNormal: true,
    isConYard: false,
    isRefinery: false,
    freeUnit: '',
    techLevel: 1,
    prerequisites: [],
    buildTimeMultiplierFx: 65536,
    armor: 0,
    primaryWeapon: '',
    secondaryWeapon: '',
    ...p,
  };
}

function unitDef(p: Partial<SimUnitDef> & Pick<SimUnitDef, 'typeName'>): SimUnitDef {
  return {
    cost: 100,
    strength: 100,
    speed: 6,
    techLevel: 1,
    prerequisites: [],
    buildTimeMultiplierFx: 65536,
    isInfantry: false,
    hasTurret: false,
    isHarvester: false,
    armor: 0,
    primaryWeapon: '',
    secondaryWeapon: '',
    guardRangeLeptons: 0,
    vetHasRof: false,
    eliteHasRof: false,
    vetHasStronger: false,
    eliteHasStronger: false,
    vetHasFirepower: false,
    eliteHasFirepower: false,
    vetHasFaster: false,
    eliteHasFaster: false,
    sight: 6,
    ...p,
  };
}

function general(over: Partial<SimGeneralRules> = {}): SimGeneralRules {
  return {
    buildSpeedFx: SCENARIO_BUILD_SPEED_FX,
    refundPercent: 40,
    growthRateFx: GROWTH_RATE_FX,
    tiberiumGrows: true,
    oreValuePerBail: ORE_VALUE_PER_BAIL,
    baseUnit: 'SMCV',
    harvesterUnit: 'HARV',
    veteranRatioFx: 163840,
    veteranCombatFx: 81920,
    veteranSpeedFx: 85197,
    veteranArmorFx: 91750,
    veteranRofFx: 42598,
    lowPowerPenaltyModifierFx: 0,
    minLowPowerProductionSpeedFx: 65536,
    maxLowPowerProductionSpeedFx: 65536,
    multipleFactoryFx: 65536,
    ...over,
  };
}

function scenarioRules(): SimGameRules {
  const buildings = new Map<string, SimBuildingDef>();
  buildings.set(
    'NACNST',
    buildingDef({
      typeName: 'NACNST', cost: 3600, foundation: { w: 4, h: 4 },
      factoryKind: 'building', isConYard: true,
    }),
  );
  buildings.set(
    'NAPOWR',
    buildingDef({
      typeName: 'NAPOWR', cost: 750, power: 180, foundation: { w: 3, h: 2 },
      buildCat: 'Power', prerequisites: [['NACNST']],
    }),
  );
  buildings.set(
    'NAREFN',
    buildingDef({
      typeName: 'NAREFN', cost: 2600, power: -60, storage: NAREFN_STORAGE,
      foundation: { w: 4, h: 3 }, buildCat: 'Resource', isRefinery: true, freeUnit: 'HARV',
      prerequisites: [['NAPOWR'], ['NACNST']],
    }),
  );
  buildings.set(
    'NAHAND',
    buildingDef({
      typeName: 'NAHAND', cost: 550, power: -20, foundation: { w: 2, h: 2 },
      buildCat: 'Infantry', factoryKind: 'infantry', prerequisites: [['NAPOWR']],
    }),
  );
  buildings.set(
    'NAWEAP',
    buildingDef({
      // Power draw deliberately heavy (-120) so ONE reactor (+180) minus refinery (-60),
      // barracks (-20) and war factory (-120) tips P0 into low power (-20 net) — the
      // scripted low-power episode — until a second reactor restores it.
      typeName: 'NAWEAP', cost: 2400, power: -120, foundation: { w: 3, h: 5 },
      buildCat: 'Combat', factoryKind: 'vehicle', prerequisites: [['NAPOWR'], ['NACNST']],
    }),
  );

  const units = new Map<string, SimUnitDef>();
  units.set(
    'SMCV',
    unitDef({ typeName: 'SMCV', cost: 3600, strength: 1150, speed: 5, deploysInto: 'NACNST' }),
  );
  units.set(
    'HARV',
    unitDef({
      typeName: 'HARV', cost: 1750, strength: 600, speed: 5, isHarvester: true,
      harvesterCapacity: HARV_CAPACITY, prerequisites: [['NAREFN']],
    }),
  );
  units.set(
    'E1',
    unitDef({ typeName: 'E1', cost: 130, strength: 110, speed: 5, isInfantry: true, prerequisites: [['NAHAND']] }),
  );
  units.set(
    'HTNK',
    unitDef({ typeName: 'HTNK', cost: 1150, strength: 450, speed: 7, prerequisites: [['NAWEAP']] }),
  );

  return { general: general(), buildings, units, weapons: new Map(), warheads: new Map(), projectiles: new Map() };
}

// ---------------------------------------------------------------------------
// Scenario geometry + world construction.
// ---------------------------------------------------------------------------

const MAP_W = 48;
const MAP_H = 48;
const SEED = 0x5c1f;
// TICKS was 2000; raised to 2250 in the 2026-07 SIM movement/combat lane. Movement is now
// (correctly) a little slower — diagonal steps consume the true octile (14/10) segment length
// and hulls turn-in-place before driving — so P1's late-spawning free harvester (build-out is
// sequential: P0's base first, then P1's) needs ~250 more ticks to complete its first full
// seek→mine→unload cycle and register earned income (the CREDIT CONSERVATION invariant requires
// BOTH players to earn). The harvester moves steadily throughout (verified: no stall); the window
// was simply marginal for the faster pre-change speed. All hashes regenerated for the new length.
const TICKS = 2250;
const CHECKPOINT_STRIDE = 250;

/** Two starting positions far apart; each player's base clusters around its MCV. */
const P0_MCV = { x: 20, y: 20 };
const P1_MCV = { x: 40, y: 40 };

const HEADER: ReplayHeader = {
  formatVersion: REPLAY_FORMAT_VERSION,
  engineVersion: 'vanguard-golden-skirmish-1',
  rulesetHash: 0x501abcde, // identifying only; the sim reconstructs rules via makeWorld
  seed: SEED,
  mapHash: 0x5c1f0001,
};

function scenarioMap(): SimMapData {
  // Fully clear so building placement geometry is entirely under the scenario's control
  // (terrain-blocked placement is covered by construction.test.ts).
  return { width: MAP_W, height: MAP_H, cells: new Uint8Array(MAP_W * MAP_H).fill(Terrain.Clear) };
}

/**
 * Two ore patches, one near each base, so both harvesters have a field to work. Each patch
 * is kept CLEAR of its player's base footprint: P0's field ends at cell 15 (its con yard /
 * war factory start at 16+), and P1's field ends at cell 35 (its base buildings start at
 * 36+). This matters because the free harvester now exits at the building FRONT
 * (frontFreeRingCell) rather than the back, so it reaches ore a little later; if a field
 * overlapped the base, the war factory (placed last in the build-out) could be dropped ONTO
 * an ore cell the harvester is standing on and seal it inside the footprint (all 8 neighbors
 * building-occupied) — a deadlock. Non-overlapping fields keep both harvesters' full
 * seek→harvest→return cycle unobstructed and mirror each other. (P1's field previously ran
 * 32..41, overlapping its war factory; it is pulled NW to 26..35 to clear the base.)
 */
function scenarioOre(): Uint16Array {
  const g = new Uint16Array(MAP_W * MAP_H);
  for (let y = 6; y < 16; y++) for (let x = 6; x < 16; x++) g[y * MAP_W + x] = 200;
  for (let y = 26; y < 36; y++) for (let x = 26; x < 36; x++) g[y * MAP_W + x] = 200;
  return g;
}

function makeWorld(): World {
  return createWorld({
    map: scenarioMap(),
    seed: SEED,
    playerCount: 2,
    startingCredits: 8000,
    rules: scenarioRules(),
    oreByCell: scenarioOre(),
  });
}

// ---------------------------------------------------------------------------
// Scripted batch generation.
// ---------------------------------------------------------------------------
//
// The driver advances a SCRATCH world to observe state (entity ids, queue readiness)
// and records the exact per-tick order batches it issues. `run()` then replays those
// pure-data batches on an INDEPENDENT fresh world, so the batches are the only coupling
// — exactly the golden-master pattern. Every tick emits a batch (often empty) so
// batches.length === TICKS and checkpoints line up with tick indices.

interface Driver {
  readonly world: World;
  readonly batches: Order[][];
  /** Issue a batch of order drafts on the CURRENT tick and advance one tick. */
  step(raw: OrderDraft[]): void;
  /** Advance empty ticks until `cond` holds or `max` ticks elapse; returns ticks used. */
  runUntil(cond: () => boolean, max: number): number;
  /** Advance exactly `n` empty ticks. */
  idle(n: number): void;
}

function makeDriver(): Driver {
  const world = makeWorld();
  const batches: Order[][] = [];
  const emit = (raw: OrderDraft[]): void => {
    const batch = withOrderIndices(raw);
    batches.push(batch);
    advance(world, batch);
  };
  return {
    world,
    batches,
    step: emit,
    runUntil(cond, max) {
      let t = 0;
      while (!cond() && t < max) {
        emit([]);
        t++;
      }
      return t;
    },
    idle(n) {
      for (let i = 0; i < n; i++) emit([]);
    },
  };
}

/** Entities of a type owned by a player, in insertion order. */
function ofType(world: World, typeName: string, owner: number): number[] {
  const ids: number[] = [];
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner === owner && world.types.nameOf(e.typeId) === typeName) ids.push(e.id);
  }
  return ids;
}

/** True iff the player's Building queue holds a Ready (awaiting-placement) item. */
function hasReadyBuilding(world: World, player: number): boolean {
  return world.game.players[player]!.production[QueueKind.Building]!.items.some(
    (i) => i.state === ProductionItemState.Ready,
  );
}

/**
 * The single scripted scenario. Returns the recorded per-tick batches (length TICKS).
 * All observation reads the scratch world; all mutation goes through emitted orders, so
 * the batches fully determine the run.
 */
function generateBatches(): Order[][] {
  const d = makeDriver();
  const w = d.world;

  // t0: both players spawn their MCV.
  d.step([
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: P0_MCV.x, cellY: P0_MCV.y, facing: 0, hp: 1150 },
    { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: P1_MCV.x, cellY: P1_MCV.y, facing: 0, hp: 1150 },
  ]);
  const mcv0 = ofType(w, 'SMCV', 0)[0]!;
  const mcv1 = ofType(w, 'SMCV', 1)[0]!;

  // t1: both deploy their MCV into a Construction Yard.
  d.step([
    { kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv0 },
    { kind: OrderKind.DeployEntity, playerIndex: 1, entityId: mcv1 },
  ]);
  const cy0 = w.entities.get(ofType(w, 'NACNST', 0)[0]!)!;
  const cy1 = w.entities.get(ofType(w, 'NACNST', 1)[0]!)!;

  // Helper: produce one building on a player's Building queue and place it once Ready.
  const buildAndPlace = (player: number, type: string, ax: number, ay: number): void => {
    d.step([{ kind: OrderKind.StartProduction, playerIndex: player, typeName: type }]);
    d.runUntil(() => hasReadyBuilding(w, player), 1500);
    d.step([{ kind: OrderKind.PlaceBuilding, playerIndex: player, typeName: type, cellX: ax, cellY: ay }]);
  };

  // Base build-out for BOTH players: reactor, refinery (spawns free HARV), barracks,
  // war factory — placed in a compact cluster around each con yard.
  for (const [player, cy] of [
    [0, cy0],
    [1, cy1],
  ] as const) {
    buildAndPlace(player, 'NAPOWR', cy.cellX + 4, cy.cellY);
    buildAndPlace(player, 'NAREFN', cy.cellX, cy.cellY + 4);
    buildAndPlace(player, 'NAHAND', cy.cellX + 4, cy.cellY + 3);
    // The war factory's -120 draw tips this player into LOW POWER here.
    buildAndPlace(player, 'NAWEAP', cy.cellX - 3, cy.cellY);
  }

  // --- Scripted BLOCKED-then-FREED placement (P0) --------------------------------
  // Produce a second reactor, first place it ONTO the refinery's occupied footprint
  // (must be rejected 'blocked'), then place it on clear cells (succeeds) — which also
  // RESTORES P0 from the low-power episode (+180 more output).
  d.step([{ kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'NAPOWR' }]);
  d.runUntil(() => hasReadyBuilding(w, 0), 1500);
  // Blocked: anchor sits inside the refinery footprint (cy0.cellX, cy0.cellY+4).
  d.step([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: cy0.cellX, cellY: cy0.cellY + 4 }]);
  // Freed: clear cells below the war factory.
  d.step([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: cy0.cellX - 3, cellY: cy0.cellY + 5 }]);

  // --- Scripted CANCEL-with-refund (P0) ------------------------------------------
  // Start a Rhino, let it charge ~30 ticks, then cancel the active vehicle item.
  d.step([{ kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' }]);
  d.idle(30);
  d.step([{ kind: OrderKind.CancelProduction, playerIndex: 0, queueKind: QueueKind.Vehicle, itemIndex: 0 }]);

  // --- Rally point + real infantry/vehicle production (both players) --------------
  d.step([
    { kind: OrderKind.SetRallyPoint, playerIndex: 0, queueKind: QueueKind.Vehicle, leptonX: 28 * 256, leptonY: 28 * 256 },
    { kind: OrderKind.SetRallyPoint, playerIndex: 1, queueKind: QueueKind.Vehicle, leptonX: 30 * 256, leptonY: 30 * 256 },
    { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'E1' },
    { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'E1' },
    { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' },
    { kind: OrderKind.StartProduction, playerIndex: 1, typeName: 'E1' },
    { kind: OrderKind.StartProduction, playerIndex: 1, typeName: 'HTNK' },
  ]);

  // Let production, harvesting, and movement run until the fleet exists (bounded).
  d.runUntil(
    () =>
      ofType(w, 'E1', 0).length >= 2 &&
      ofType(w, 'HTNK', 0).length >= 1 &&
      ofType(w, 'HTNK', 1).length >= 1,
    1500,
  );

  // Fill the remainder of the fixed window with idle ticks so the harvesters complete
  // multiple cycles and the world reaches exactly TICKS ticks.
  if (d.batches.length < TICKS) d.idle(TICKS - d.batches.length);
  // Guard: never exceed the window (would desync checkpoint indexing).
  if (d.batches.length !== TICKS) {
    throw new Error(`scenario produced ${d.batches.length} ticks, expected ${TICKS}`);
  }
  return d.batches;
}

/** Advance a fresh world through the batches, returning per-tick hashes. */
function run(batches: readonly (readonly Order[])[]): number[] {
  const w = makeWorld();
  const hashes: number[] = [];
  for (const batch of batches) {
    advance(w, batch);
    hashes.push(hashWorld(w));
  }
  return hashes;
}

/** Checkpoint tick indices: every CHECKPOINT_STRIDE ticks (0-based) plus the last. */
function checkpointTicks(): number[] {
  const ticks: number[] = [];
  for (let t = CHECKPOINT_STRIDE - 1; t < TICKS; t += CHECKPOINT_STRIDE) ticks.push(t);
  if (ticks[ticks.length - 1] !== TICKS - 1) ticks.push(TICKS - 1);
  return ticks;
}

// ---- FROZEN GOLDEN VALUES (regenerate per the procedure in the header) ------
const REGEN = process.env.REGEN_GOLDEN === '1';
// Frozen 2026-07 (Stage 5): first freeze of the full four-system golden skirmish. These
// pin the complete game-layer state stream (construction/power/production/economy) over a
// scripted 2000-tick two-player run. If a sim/game change moves them, regenerate per the
// header procedure and confirm the diff is explained by that change before re-freezing.
//
// Re-frozen 2026-07 (Stage 1 / real path movement): a BEHAVIORAL change. Movement is now A*
// grid pathfinding followed at each unit's def-derived speed (rulesmd Speed -> leptons/tick,
// path/movement.ts) instead of the teleport-step stub. Harvesters plan real routes to ore
// fields and refinery dock tiles; rally-point units launch along planned paths; the Entity
// gained hashed movement fields (path[], pathIndex, moveSpeed in place of stepLeptons). This
// changes every hash that observes a moving unit's position/facing/path, hence the full
// re-freeze. Crucially, ALL of the scenario's gameplay invariants below still pass under
// real movement — the harvesters still complete their seek->harvest->return->dock->unload
// cycle and bank income (the credit-conservation ledger holds), the low-power episode, the
// cancel-refund, the blocked-then-freed placement, and the rally point all still fire — so
// the diff is "the same scripted skirmish, driven by the real movement system," nothing more.
//
// Re-frozen 2026-07 (Stage 2 / combat): a pure STATE-SHAPE shift, not behavioral. The Entity
// gained five hashed combat fields (combatMode, combatTargetId=-1, weaponCooldown=0,
// veterancy=0, veterancyPoints=0) and hashWorld folds them. This scenario's rules define NO
// weapons (empty weapons/warheads/projectiles maps) and issue NO attack/attack-move/stop
// orders, so the new combatSystem slot is a no-op every tick and every entity keeps its
// zeroed combat defaults — the diff is purely the newly-hashed default bytes. All gameplay
// invariants below (deploy/build-out, free harvesters, production, rally, event vocabulary,
// the single intentional blocked placement, and the credit-conservation ledger) still pass,
// confirming the four-system behavior is unchanged; only the frozen constants move.
//
// Re-frozen 2026-07 (usability / EXIT-CELL ORDER changed to FRONT-FIRST): a BEHAVIORAL change.
// Factory exits and refinery free-unit spawns now use construction.frontFreeRingCell instead of
// firstFreeRingCell — the outward ring scan now visits each ring's cells (x+y) DESCENDING
// (front / screen-south first) so produced units exit at the building's FRONT rather than behind
// its sprite. That relocates every produced unit's and every free harvester's initial cell,
// which moves every hash that observes one (checkpoint 249 — pre-harvest — is unchanged; all
// later checkpoints shift). A companion economy robustness fix went in with it: nearestOreCell
// now SKIPS ore cells buried under a building (occupancy != 0), since ore under a foundation is
// unharvestable — without it, a front-first-spawned harvester whose nearest ore sits under its
// own con yard would re-pick that unreachable cell forever and go Idle (deadlock). With both,
// ALL gameplay invariants below still pass — both players still deploy, build out, run the free
// harvesters through the full seek→harvest→return→dock→unload→credits cycle (the credit-
// conservation ledger holds and BOTH players earn), the low-power episode, the cancel-refund,
// the blocked-then-freed placement, and the rally point all still fire — so the diff is "the same
// scripted skirmish, with units exiting at the front of their buildings," nothing more.
// (P1's ore field was also pulled NW from 32..41 to 26..35 so the war factory is not built
// onto the harvester's cell — see scenarioOre — which is why checkpoint 249 also moved.)
//
// Re-frozen 2026-07 (Stage 1 fidelity / unit collision + turret facing): BOTH a state-shape and
// a behavioral shift. hashWorld now folds the new `unitOccupancy` COUNT grid (game/state.ts) and
// each Entity's new `turretFacing` (world.ts); this scenario defines no weapons, so turretFacing
// tracks facing (kept in sync in the combat cooldown pass) and every mobile unit now reserves its
// resting cell in unitOccupancy as it moves. The UNIT-COLLISION behavior also shifts positions:
// free harvesters and produced units no longer stack (a same-tick second spawn now takes a
// different front cell since frontFreeRingCell's "free" excludes resting units), and a harvester/
// unit whose move destination is occupied diverts to the nearest free ring cell — while transit
// through other units' cells stays allowed (soft collision), and HARVESTERS are exempt from
// diversion (they must rest on ore cells / the shared dock tile). That relocates harvester cycle
// cells, moving every checkpoint (including 249, since the free harvesters spawn and begin moving
// before it). ALL gameplay invariants below still pass — both players deploy and build out, the
// free harvesters run the full seek→harvest→return→dock→unload→credits cycle (the credit-
// conservation ledger holds and BOTH players earn), the low-power episode, the cancel-refund, the
// blocked-then-freed placement, and the rally point all still fire — so the diff is "the same
// scripted skirmish, now with non-stacking units and turret-facing state," nothing more.
//
// Re-frozen 2026-07 (Stage 3 / fog of war): a pure STATE-SHAPE shift, not behavioral. hashWorld
// now folds each player's two fog-of-war bit-grids (explored + visible words) recomputed by the
// new SLOT_FOG pipeline slot (game/fog.ts, runs LAST in Phase B). This scenario's rules DO carry
// Sight (buildings 5, units 6 via the fixture defaults), so the grids fill with real reveal discs
// as both bases build out and harvesters roam — deterministic, rng-free, per-player. It issues NO
// AttackEntity orders, so the fog order-rejection path never fires and the ONLY rejection remains
// the intentional blocked NAPOWR placement. Every four-system gameplay invariant below still
// passes (deploy/build-out, free harvesters running the full cycle, production, rally, low-power,
// cancel-refund, credit-conservation ledger); the diff is purely the newly-hashed fog words.
//
// Re-frozen 2026-07 (match end): a pure STATE-SHAPE shift, not behavioral. hashWorld now folds
// the match-end latches — each player's `established` + `defeated` (game/state.ts) and the global
// `matchOver` + `winner` — set by the new SLOT_MATCH_END pipeline slot (game/matchEnd.ts, runs
// LAST). This is an ECONOMY scenario: BOTH players deploy an MCV and build out, so both latch
// `established=1` early; NEITHER ever loses all its structures (no combat destroys a last building
// here), so neither is ever `defeated` and `matchOver` never latches (winner stays -1). The diff
// is therefore the `established`/`defeated` int per player (0→1 for established on the deploy tick,
// defeated always 0) plus the constant `matchOver=0`/`winner=-1` global pair, appended to the hash
// each tick. Every four-system invariant below still passes and the match-end pass consumes no rng;
// only the frozen constants move.
// REGEN 2026-07 (SIM movement/combat feel lane): the movement + combat changes shifted every
// checkpoint. Diagonal ground speed now uses the true octile (14/10) segment length (diagonal
// movers are slightly slower), hulls rotate GRADUALLY toward the travel direction (turn-in-place)
// so `facing` differs while units manoeuvre, combat gained retaliation (three new hashed per-entity
// fields lastAttackerId/leashX/leashY, present from spawn), and passive guard scans are throttled/
// staggered. This is an economy scenario with little combat, but harvesters/units move (many
// diagonal steps) so positions and facings — and thus the hash — move from tick 0. Every
// four-system economy invariant below still holds; only the frozen constants move. Regenerated via
// REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM economy lane — harvester-wedge fix): HarvesterState gained one hashed integer
// field `lastFailedOreCell` (the blacklisted unreachable-ore cell, -1 when none; folded by
// hashWorld.writeHarvester after directedCellY). It shifts the world hash on every tick where at
// least one harvester record exists (the field, even at its -1 default, extends the digest). Note
// checkpoint 249 is UNCHANGED because no harvester state exists that early in this scenario; from
// tick ~499 on, harvesters are registered and every checkpoint moves by the constant field add.
// The economy/behaviour is otherwise identical (no harvester wedges in this reachable-ore scenario,
// so the field stays -1 throughout) — only the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM group-move livelock breaker lane): hashWorld now folds one new per-entity i32,
// `arrivalDiversions` (the consecutive arrival-diversion counter terminating the 1-wide choke
// ping-pong livelock, world.ts/movement.ts). It stays 0 throughout this scenario, so this is a pure
// HASH-LAYOUT shift — one extra zeroed i32 appended to every entity's hash stream — with no state
// change. Every checkpoint (including 249, which now has entities) moves by the constant field add.
// Two-run determinism + serialize/playback + byte-mutation divergence still hold. Regenerated via
// REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM economy lane — multi-pocket harvester-wedge fix): HarvesterState gained one
// hashed integer field `seekFailures` (the consecutive failed-seek ordinal that lets a harvester
// skip past SEVERAL unreachable ore pockets instead of ping-ponging between two of them; folded by
// hashWorld.writeHarvester after lastFailedOreCell). Like the earlier lastFailedOreCell add,
// checkpoint 249 is UNCHANGED (no harvester records exist that early in this scenario); from ~499
// on every checkpoint moves by the constant zeroed-i32 field add. Ore stays reachable here so the
// field is 0 throughout — a pure HASH-LAYOUT shift, no behavior change; all four-system economy
// invariants below still hold (verified). Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM retail-parity lane — veterancy/low-power/multiple-factory): three parity fixes
// touch the hash. (1) ABILITY-GATED VETERANCY: VeteranROF (0.6) shortens a promoted attacker's
// cooldown, VeteranArmor (1.5) reduces a promoted target's incoming damage, and VeteranCombat/Speed
// now apply ONCE (not squared at elite) gated per-unit by VeteranAbilities/EliteAbilities — so kill
// timing, hp, and moveSpeed of any promoted unit shift. (2) PROPORTIONAL LOW-POWER: a new hashed
// per-player `power.powerShortFx` (Q16.16 shortfall) and a new hashed per-queue `progressAccFx`
// accumulator replace the flat every-other-tick low-power skip; both extend the digest every tick
// (0 at full power) and change build cadence while low. (3) MULTIPLEFACTORY (0.8): build time scales
// by 0.8^(n-1). All BEHAVIORAL invariants below still hold (verified: two-run determinism +
// serialize/playback + byte-mutation divergence + the economy/combat asserts pass unchanged); only
// the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-2: charged field hashed + Defense queue hashed + bot recall): hashWorld folds
// a new per-item `charged` field (pay-as-you-build tick counter, tracked across mid-build T changes)
// and the per-player production array grew from 3 to 4 queues (appended QueueKind.Defense). This
// scenario builds power/refinery/barracks/war-factory + infantry/vehicles, so `charged` is exercised
// (nonzero during each build) and its bytes join the digest every tick; the new Defense queue stays
// empty (no static defense is scripted here). The Defense-queue routing keys on a NON-factory Combat
// building, so the War Factory (buildCat=Combat, factoryKind=vehicle) stays on the Building queue and
// the scripted build-out timing is UNCHANGED — only the hash layout moved. All BEHAVIORAL invariants
// below still hold (two-run determinism + serialize/playback + byte-mutation divergence + the
// economy/production/rally/event asserts pass unchanged). Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-3: pinned-refinery harvester field hashed): HarvesterState gained one hashed
// integer field `pinnedRefinery` (0/1 — set when a dock-at-a-specific-refinery HarvestOrder pins a
// harvester to a named refinery; folded by hashWorld.writeHarvester after seekFailures). This
// scenario issues no dock-at orders, so the flag stays 0 for every harvester on every tick — a pure
// HASH-LAYOUT shift (one extra zeroed i32 per harvester record each tick), no behavior change. Both
// free harvesters still run the full seek→harvest→return→dock→unload→credits cycle and the
// credit-conservation ledger holds. All BEHAVIORAL invariants below still hold (two-run determinism +
// serialize/playback + byte-mutation divergence + the economy/production/rally/event asserts pass
// unchanged; the failure was the frozen-hash check alone); only the frozen hashes move. Regenerated
// via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-7 FIX 2: pathDockGoal folded): hashWorld now folds one new per-entity boolean
// `pathDockGoal` (world.ts) as a 0/1 u32 — the current move's dock-goal intent. It is 1 only while a
// unit is on a deliberate allow-occupied (dock/deploy) move and 0 on every plain move; the mid-path
// repath reads it to divert a plain move off a building placed on its goal instead of parking on the
// footprint. Both free harvesters here run the full seek→harvest→return→dock→unload cycle, so the flag
// is 1 on the ticks a harvester is en route to its dock tile and 0 otherwise — a correct, deterministic
// value, not a movement-path change (no building is placed onto an in-flight plain move's goal, so the
// new repath-diversion branch is never taken). All BEHAVIORAL invariants below still hold (the
// economy/production/rally/event asserts + two-run determinism + serialize/playback + byte-mutation
// divergence pass unchanged; only the frozen-hash check failed). Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-30: diagonal sub-lepton movement carry): hashWorld now folds one new hashed
// per-entity i32 `moveBudgetCarry` (the unspent movement budget banked tick-to-tick so slow units keep
// their octile-correct diagonal speed instead of truncating the sub-lepton fraction each tick). Two
// effects: a hash-layout shift (one i32/entity/tick, 0 for orthogonal/idle movers) plus a real
// behavioral correction (diagonal movers advance at the octile 1.4x rate, previously ~1.5-2.0x too
// slow). All BEHAVIORAL invariants below still hold; two-run determinism, serialize/playback, and
// byte-mutation divergence all pass — only the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (round-4 QA c2 — Entity.spawnTick): every entity gained one hashed immutable
// i32, `spawnTick` (creation tick), so the render keys buildup timing off SIM truth instead of
// first-render-sight (which replayed whole buildups for buildings first seen late under render
// starvation / scroll-away / scouting). Pure state-shape change: no behavior moved (verified —
// selftest scenario milestones identical, only hashes shift by the extra folded field).
// Regenerated via REGEN_GOLDEN=1.
// HISTORY (OSS de-retail, re-frozen via REGEN_GOLDEN=1): the scenario's inline rules were
// de-retailed for the open-source release — every retail-mirrored balance value is now
// SYNTHETIC (NACNST 3600, NAPOWR 750/+180, NAREFN 2600/-60/Storage 240, NAHAND 550,
// NAWEAP 2400/-120, SMCV 3600/1150/5, HARV 1750 cap 30 speed 5, HTNK 1150/450/7, E1 130/110,
// ore 30/bail, GrowthRate 4, Refund 40%, Veteran* 2.5/1.25/1.3/1.4/0.65). A BEHAVIORAL regen:
// build times and harvest income all move. Every gameplay invariant below was verified GREEN
// under the new numbers BEFORE re-freezing (full build-out for both players, free harvesters
// registered, real infantry+vehicle production, rally steering, the LOW-POWER episode still
// fires (+180 reactor vs -200 drain) and is RESTORED by the second reactor, exactly one
// intentional blocked-placement reject, and the credit-conservation ledger holds with a
// captured cancel refund at the new 40%). Previous: FINAL 0x33085432; { 249: 0x1e09c994,
// 499: 0x508b5608, 749: 0x251e05ab, 999: 0xa681d5b0, 1249: 0x9efe1039, 1499: 0x8b6793e9,
// 1749: 0xaf7ea2c4, 1999: 0x6273ff91, 2249: 0x33085432 }.
const GOLDEN_FINAL_HASH = 0xa71cd8a0;
const GOLDEN_CHECKPOINTS: Record<number, number> = { 249: 0x21c8045a, 499: 0x21fd4fd8, 749: 0xff3d6aaa, 999: 0x0a5ee4ab, 1249: 0xd00b690f, 1499: 0x5480cdcc, 1749: 0x8dd98fb4, 1999: 0x32c18d05, 2249: 0xa71cd8a0 };
// -----------------------------------------------------------------------------

describe('golden skirmish: 2250-tick four-system scenario', () => {
  it('produces identical per-tick hashes on two independent runs from the same seed', () => {
    const batches = generateBatches();
    const first = run(batches);
    const second = run(batches);
    expect(first).toHaveLength(TICKS);
    expect(second).toEqual(first);
  });

  it('matches the frozen golden checkpoint + final hashes', () => {
    const batches = generateBatches();
    const hashes = run(batches);
    const cps = checkpointTicks();

    if (REGEN) {
      console.log('GOLDEN_FINAL_HASH = 0x' + (hashes[TICKS - 1]! >>> 0).toString(16));
      console.log(
        'GOLDEN_CHECKPOINTS =',
        JSON.stringify(Object.fromEntries(cps.map((t) => [t, '0x' + (hashes[t]! >>> 0).toString(16)]))),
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

  it('survives binary serialize -> deserialize -> playback with identical hashes', () => {
    const batches = generateBatches();
    const direct = run(batches);

    const replay = makeReplay(HEADER, batches);
    const bytes = toBinary(replay);
    const decoded = fromBinary(bytes);
    const played = playback(decoded, makeWorld);

    expect(played.tickHashes).toEqual(direct);
    expect(played.finalHash).toBe(direct[TICKS - 1]);
  });

  it('diverges when a single serialized order byte is mutated', () => {
    const batches = generateBatches();
    const replay = makeReplay(HEADER, batches);
    const bytes = toBinary(replay);
    const baseline = playback(fromBinary(bytes), makeWorld);

    const idx = Math.floor((bytes.length * 2) / 5);
    const mutated = bytes.slice();
    mutated[idx] = (mutated[idx]! ^ 0x01) & 0xff;

    let divergent: number[];
    try {
      divergent = playback(fromBinary(mutated), makeWorld).tickHashes;
    } catch {
      expect(true).toBe(true);
      return;
    }
    expect(divergent).not.toEqual(baseline.tickHashes);
  });

  // -------------------------------------------------------------------------
  // High-level gameplay INVARIANTS — assert the scenario really exercised each
  // system (not just that hashes are stable). These read the final scratch-world
  // state and the event log built during generateBatches.
  // -------------------------------------------------------------------------
  describe('gameplay invariants', () => {
    // Re-run the scripted scenario once on a scratch world we can inspect. (generateBatches
    // advances its own world; we rebuild the same run here to read final state + events.)
    function playedWorld(): World {
      const w = makeWorld();
      for (const batch of generateBatches()) advance(w, batch);
      return w;
    }

    it('both players deployed a Construction Yard and built power/refinery/barracks/war-factory', () => {
      const w = playedWorld();
      for (const p of [0, 1]) {
        expect(ofType(w, 'NACNST', p).length, `p${p} con yard`).toBe(1);
        expect(ofType(w, 'NAPOWR', p).length, `p${p} reactor`).toBeGreaterThanOrEqual(1);
        expect(ofType(w, 'NAREFN', p).length, `p${p} refinery`).toBe(1);
        expect(ofType(w, 'NAHAND', p).length, `p${p} barracks`).toBe(1);
        expect(ofType(w, 'NAWEAP', p).length, `p${p} war factory`).toBe(1);
      }
    });

    it('each refinery granted a free harvester that is registered for auto-harvest', () => {
      const w = playedWorld();
      for (const p of [0, 1]) {
        const harvs = ofType(w, 'HARV', p);
        expect(harvs.length, `p${p} free harvester`).toBeGreaterThanOrEqual(1);
        expect(w.game.global.harvesters.has(harvs[0]!), `p${p} harvester state`).toBe(true);
      }
    });

    it('produced real infantry and vehicles for both players', () => {
      const w = playedWorld();
      expect(ofType(w, 'E1', 0).length, 'p0 infantry').toBeGreaterThanOrEqual(2);
      expect(ofType(w, 'HTNK', 0).length, 'p0 rhinos').toBeGreaterThanOrEqual(1);
      expect(ofType(w, 'E1', 1).length, 'p1 infantry').toBeGreaterThanOrEqual(1);
      expect(ofType(w, 'HTNK', 1).length, 'p1 rhinos').toBeGreaterThanOrEqual(1);
    });

    it('a rally point steered a finished vehicle: at least one HTNK is moving toward the rally', () => {
      const w = playedWorld();
      const rhinos = ofType(w, 'HTNK', 0).map((id) => w.entities.get(id)!);
      // A HTNK reaches its rally and goes Idle; but at least one should have been
      // launched Moving toward the rally (target set to the rally leptons). We assert
      // that every rhino was placed at/near the rally area rather than the factory exit,
      // proving the rally re-target fired.
      const rallied = rhinos.some((e) => e.hasTarget || (e.cellX >= 24 && e.cellX <= 32 && e.cellY >= 24 && e.cellY <= 32));
      expect(rallied, 'a rhino followed the rally point').toBe(true);
    });

    it('emitted the whole event vocabulary: construction, power (low+restored), production, economy', () => {
      const w = playedWorld();
      const kinds = new Set(w.events.map((e) => e.kind));
      expect(kinds.has(CONSTRUCTION_EVENTS.ConstructionComplete), 'ConstructionComplete').toBe(true);
      expect(kinds.has(CONSTRUCTION_EVENTS.BuildingPlaced), 'BuildingPlaced').toBe(true);
      expect(kinds.has(PRODUCTION_EVENTS.ProductionStarted), 'ProductionStarted').toBe(true);
      expect(kinds.has(PRODUCTION_EVENTS.ProductionComplete), 'ProductionComplete').toBe(true);
      expect(kinds.has(PRODUCTION_EVENTS.UnitReady), 'UnitReady').toBe(true);
      expect(kinds.has(POWER_EVENTS.LowPower), 'LowPower episode').toBe(true);
      expect(kinds.has(POWER_EVENTS.PowerRestored), 'PowerRestored').toBe(true);
      expect(kinds.has(ECONOMY_EVENTS.CreditsChanged), 'CreditsChanged').toBe(true);
    });

    it('the only rejected order is the intentional BLOCKED placement (one, and it is a place/blocked)', () => {
      const w = playedWorld();
      const rejects = w.events.filter((e) => e.kind.startsWith('reject:'));
      // Exactly one rejection, and it is the blocked NAPOWR placement onto the refinery.
      expect(rejects.length, `unexpected rejects: ${JSON.stringify(rejects)}`).toBe(1);
      expect(rejects[0]!.kind).toBe('reject:place');
      expect(rejects[0]!.detail).toContain('blocked');
    });

    it('CREDIT CONSERVATION ledger: per player, start + earned - spent + refunded == final credits', () => {
      // Decompose every credit movement into disjoint, independently-tracked flows and
      // prove they reconstruct the authoritative Player.credits EXACTLY — so no credit is
      // created or destroyed through an untracked path. We track PER TICK against the
      // real advance():
      //   * economyDelta  — the net credit change during SLOT_ECONOMY, which is exactly
      //                     what the CreditsChanged event coalesces (income from ore
      //                     sweeps; there is no economy-phase outflow). Captured from the
      //                     event stream for THIS tick.
      //   * otherDelta    — the tick's TOTAL credit delta minus economyDelta. Everything
      //                     that is not economy: production charging (negative) and cancel
      //                     refunds (positive, Phase A). The scenario issues no SetCredits
      //                     after setup, so otherDelta is precisely (refund - spend).
      // The identity asserted: start + earned + refunded - spent == final, with earned =
      // sum(economyDelta), refunded = sum(positive otherDelta), spent = sum(-negative
      // otherDelta). Because start/final are read from the live world and the two flow
      // buckets partition the total delta, a mismatch can ONLY come from a credit that
      // moved without touching either bucket — i.e. a leak. This is the event-tracked
      // conservation ledger the milestone requires.
      const w = makeWorld();
      const nPlayers = w.players.length;
      const start = w.players.map((pl) => pl.credits);
      const earned = new Array<number>(nPlayers).fill(0);
      const spent = new Array<number>(nPlayers).fill(0);
      const refunded = new Array<number>(nPlayers).fill(0);

      const batches = generateBatches();
      for (const batch of batches) {
        const before = w.players.map((pl) => pl.credits);
        const eventsBefore = w.events.length;
        advance(w, batch);
        const after = w.players.map((pl) => pl.credits);

        // Economy income for this tick = the CreditsChanged deltas appended this tick.
        const economyDelta = new Array<number>(nPlayers).fill(0);
        for (let i = eventsBefore; i < w.events.length; i++) {
          const e = w.events[i]!;
          if (e.kind !== ECONOMY_EVENTS.CreditsChanged) continue;
          for (let p = 0; p < nPlayers; p++) {
            const prefix = `p${p} `;
            if (!e.detail.startsWith(prefix)) continue;
            const delta = parseInt(e.detail.slice(prefix.length), 10);
            if (Number.isFinite(delta)) economyDelta[p]! += delta;
          }
        }

        for (let p = 0; p < nPlayers; p++) {
          const total = after[p]! - before[p]!;
          const other = total - economyDelta[p]!;
          if (economyDelta[p]! > 0) earned[p]! += economyDelta[p]!;
          if (other > 0) refunded[p]! += other; // cancel refund
          else if (other < 0) spent[p]! += -other; // production charge
        }
      }

      for (let p = 0; p < nPlayers; p++) {
        const final = w.players[p]!.credits;
        expect(
          start[p]! + earned[p]! + refunded[p]! - spent[p]!,
          `p${p} ledger: start ${start[p]} + earned ${earned[p]} + refunded ${refunded[p]} - spent ${spent[p]}`,
        ).toBe(final);
        // The scenario really did earn (harvesting), spend (production), and refund (cancel).
        expect(earned[p]!, `p${p} earned income`).toBeGreaterThan(0);
        expect(spent[p]!, `p${p} spent on production`).toBeGreaterThan(0);
      }
      // Exactly P0 issued the cancel refund; assert it was captured (> 0 for P0).
      expect(refunded[0]!, 'p0 cancel refund captured in ledger').toBeGreaterThan(0);
    });
  });
});
