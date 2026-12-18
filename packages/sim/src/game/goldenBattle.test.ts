import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, EntityState, type SimMapData } from '../world/world.js';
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
  type SimWeaponDef,
  type SimWarheadDef,
  type SimProjectileDef,
} from './rules.js';
import { QueueKind, ProductionItemState } from './state.js';
import { COMBAT_EVENTS, VETERANCY_VETERAN } from './combat.js';
import { validateOccupancy } from './construction.js';
import { MATCH_END_EVENTS } from './matchEnd.js';

// GOLDEN BATTLE — Stage 3 milestone scenario. THE combat keystone integration test.
// ============================================================================
// A single ~3000-tick scripted two-player Soviet skirmish that layers a real FIGHT on top
// of the golden-skirmish economy beats and drives it entirely through the ONE public entry
// point (advance + typed orders), then pins the result with frozen per-250-tick + final
// hashes and high-level gameplay invariants. It is the combat analogue of
// goldenSkirmish.test.ts (economy-only): here units also PATH, SHOOT, PROMOTE, and DIE, so
// the movement + combat systems participate in every hash.
//
// WHAT THE SCENARIO EXERCISES (every item is asserted in the invariants block)
// ----------------------------------------------------------------------------
//   * BOTH players deploy an MCV -> Construction Yard, then build power -> refinery ->
//     barracks -> war factory, PLACED with real occupancy/adjacency validation (the
//     faithful vanilla StartProduction -> wait-Ready -> PlaceBuilding path, so the whole
//     run is pure order data and survives the replay round-trip below).
//   * Each player builds a NALASR base-defense sentry (an ARMED building) covering the WEST
//     approach to its base — the sentry deliberately OUT-RANGES the Rhino's cannon.
//   * The refinery's FreeUnit=HARV harvester auto-runs its cycle (seek -> harvest -> return
//     -> dock -> unload -> credits) — the dock state machine is live during the fight.
//   * PROBE: a three-HTNK P0 rhino column ATTACK-MOVES into P1's sentry line; the DEFENSE
//     FIRES BACK as the column closes and at least one attacking tank DIES to it (asserted).
//     The survivors are then STOPPED so the board is deterministic.
//   * HUNT / VETERAN PROMOTION (engineered deterministically): a dedicated P0 hunter HTNK is
//     ordered to attack two P1 harvesters in turn, in the open SW quadrant far from any
//     defense. Their combined cost (2 * 1750 = 3500) exceeds the hunter's promotion threshold
//     (own cost 1150 * VeteranRatio 2.5 = 2875), so it reaches VETERAN — and this is ALSO the
//     "harvester hunted down mid-cycle" beat (the dock/harvester teardown hook fires on the
//     kill, and the steady-state economy reap keeps the dock maps free of ghosts).
//   * ASSAULT / ONE BUILDING DESTROYED: a fresh two-HTNK P0 group is ordered to AttackEntity
//     P1's ISOLATED barracks (placed well out of the sentry's range so the beats are cleanly
//     decoupled); they demolish it, and the occupancy invariant checker (validateOccupancy)
//     confirms the footprint was freed with no dangling references (asserted == []).
//   * COMBAT ORDERS are staged via SpawnEntity at scripted positions (a first-class order —
//     goldenSkirmish spawns its MCVs the same way), keeping the fight geometry deterministic
//     and independent of the economy's exact production timing.
//   * BATTLE END CENSUS: an asserted per-player, per-type surviving-entity count (P0 keeps 3
//     of its 6 HTNKs and all structures; P1 loses its barracks + both prey harvesters) so the
//     frozen hashes are anchored to a known board state.
//
// DETERMINISM CONTRACT (identical to the two prior golden masters)
// ----------------------------------------------------------------
//   1. Two independent runs of the scripted batches yield identical per-tick hashes.
//   2. The per-250-tick checkpoint hashes + final hash match HARD-CODED goldens frozen
//      below (regression guard on the whole movement+combat+economy surface).
//   3. Serialize -> binary codec -> deserialize -> playback reproduces the same hashes.
//   4. A single mutated serialized order byte diverges the playback (corruption detector).
//
// REGENERATION PROCEDURE (do this ONLY when a sim/game change is intentional):
//   - Run: REGEN_GOLDEN=1 npx vitest run packages/sim/src/game/goldenBattle.test.ts
//   - Copy the printed GOLDEN_* values into the constants below.
//   - Unset REGEN_GOLDEN and re-run; the test must pass.
//   - Review the diff: the goldens should move ONLY for fields your change touches; the
//     gameplay invariants below must still pass (they assert the fight actually happened).
//   - Commit the new goldens WITH the change and explain in the commit why they moved.
//
// SCENARIO-TUNING NOTES (not fidelity claims)
// -------------------------------------------
//   * buildSpeedFx is set FASTER than retail (same tuning as goldenSkirmish) so the full
//     build-out completes inside the harness window. Covered by production.test.ts.
//   * The hunter/column tanks and P1 harvesters are placed via SpawnEntity at scripted
//     positions so the fight's geometry (and thus the kills/promotion) is deterministic and
//     independent of the economy's exact production timing. SpawnEntity is a first-class
//     order (used the same way by goldenSkirmish for the MCVs). Every other number mirrors
//     the verified real Soviet slice.

// ---------------------------------------------------------------------------
// Fixture — plain-data rules mirroring the verified real Soviet v1 slice, PLUS the
// weapons/warheads/NALASR base defense the combat layer needs. (Same construction as the
// economy golden + the combat.test.ts fixture; self-contained so the sim package needs no
// game install and no cross-package import.)
// ---------------------------------------------------------------------------

/** BuildSpeed as Q16.16 (scenario-tuning — faster than retail; see header note). Chosen so
 * the full two-player build-out completes well inside the 3000-tick battle window, leaving
 * room for the scripted fight. ~0.045 * 65536. */
const SCENARIO_BUILD_SPEED_FX = 2949;
/** GrowthRate=4 minutes as Q16.16 (synthetic — fixture de-retailed for OSS). */
const GROWTH_RATE_FX = 4 * 65536;
/** Ore value 30 credits/bail (synthetic). */
const ORE_VALUE_PER_BAIL = 30;
/** HARV Storage=30 bails (synthetic). */
const HARV_CAPACITY = 30;
/** NAREFN Storage=240 (synthetic). */
const NAREFN_STORAGE = 240;

// Armor class indices (RA2 enum): 0=none, 1=flak, 3=light, 5=heavy, 7=steel.
const ARMOR_NONE = 0;
const ARMOR_FLAK = 1;
const ARMOR_HEAVY = 5;
const ARMOR_STEEL = 7;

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
    // Generous adjacency so the compact base cluster is never obstructed by the radius rule
    // (adjacency itself is exhaustively tested in construction.test.ts).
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
    armor: ARMOR_STEEL,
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
    armor: ARMOR_NONE,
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
    veteranRatioFx: 163840, // VeteranRatio=2.5 (synthetic)
    veteranCombatFx: 81920, // VeteranCombat=1.25 (synthetic)
    veteranSpeedFx: 85197, // VeteranSpeed=1.3 (synthetic)
    veteranArmorFx: 91750, // VeteranArmor=1.4 (synthetic)
    veteranRofFx: 42598, // VeteranROF=0.65 (synthetic)
    lowPowerPenaltyModifierFx: 0,
    minLowPowerProductionSpeedFx: 65536,
    maxLowPowerProductionSpeedFx: 65536,
    multipleFactoryFx: 65536,
    ...over,
  };
}

function scenarioRules(): SimGameRules {
  const weapons = new Map<string, SimWeaponDef>();
  const warheads = new Map<string, SimWarheadDef>();
  const projectiles = new Map<string, SimProjectileDef>();

  // AP warhead: SYNTHETIC armor-piercing verses row (strong vs heavy=95). SA: synthetic
  // small-arms row. Deliberately NOT the retail tables (fixture de-retailed for OSS).
  warheads.set('AP', {
    name: 'AP',
    versesByArmor: [30, 28, 20, 80, 90, 95, 70, 50, 65, 55, 90],
    spreadLeptons: 0,
    cellSpreadLeptons: 0,
  });
  warheads.set('SA', {
    name: 'SA',
    versesByArmor: [95, 70, 75, 45, 30, 30, 70, 45, 30, 90, 85],
    spreadLeptons: 0,
    cellSpreadLeptons: 0,
  });
  projectiles.set('CANNON', { name: 'CANNON', inviso: false, arcing: true, rot: 0 });
  projectiles.set('INVISIBLELOW', { name: 'INVISIBLELOW', inviso: true, arcing: false, rot: 0 });

  // 120mm: the tank's cannon (synthetic values). SENTRY: the NALASR's gun — deliberately
  // strong (meaty damage) so the base defense reliably kills an attacker.
  weapons.set('120MM', {
    name: '120MM', damage: 70, rof: 50, rangeLeptons: 1600, minRangeLeptons: 0,
    burst: 1, warhead: 'AP', projectile: 'CANNON',
  });
  // The sentry deliberately OUT-RANGES the Rhino's 120mm (range 7 cells vs 6.25) so an
  // attack-moving column takes fire while it is still closing — the defense reliably lands
  // hits (and kills a tank) instead of being sniped from beyond its reach. Damage/ROF tuned
  // so it kills a 520hp Rhino in a few shots.
  weapons.set('SENTRY', {
    name: 'SENTRY', damage: 200, rof: 15, rangeLeptons: 7 * 256, minRangeLeptons: 0,
    burst: 1, warhead: 'AP', projectile: 'INVISIBLELOW',
  });

  const buildings = new Map<string, SimBuildingDef>();
  buildings.set(
    'NACNST',
    buildingDef({
      typeName: 'NACNST', cost: 3600, foundation: { w: 4, h: 4 },
      factoryKind: 'building', isConYard: true, strength: 1150,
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
      // The barracks P0's column destroys — modest strength so the column finishes it.
      typeName: 'NAHAND', cost: 550, power: -20, foundation: { w: 2, h: 2 }, strength: 450,
      buildCat: 'Infantry', factoryKind: 'infantry', prerequisites: [['NAPOWR']],
    }),
  );
  buildings.set(
    'NAWEAP',
    buildingDef({
      typeName: 'NAWEAP', cost: 2400, power: -100, foundation: { w: 3, h: 5 },
      buildCat: 'Combat', factoryKind: 'vehicle', prerequisites: [['NAPOWR'], ['NACNST']],
    }),
  );
  buildings.set(
    'NALASR',
    buildingDef({
      // The base-defense sentry gun (armed building). Cheap, tough, and it FIRES BACK.
      typeName: 'NALASR', cost: 1000, power: -25, foundation: { w: 1, h: 1 }, strength: 900,
      buildCat: 'Combat', primaryWeapon: 'SENTRY', armor: ARMOR_STEEL,
      prerequisites: [['NAPOWR']],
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
      harvesterCapacity: HARV_CAPACITY, armor: ARMOR_HEAVY, prerequisites: [['NAREFN']],
    }),
  );
  units.set(
    'E1',
    unitDef({ typeName: 'E1', cost: 130, strength: 110, speed: 5, isInfantry: true, armor: ARMOR_FLAK, prerequisites: [['NAHAND']] }),
  );
  units.set(
    'HTNK',
    unitDef({ typeName: 'HTNK', cost: 1150, strength: 520, speed: 7, armor: ARMOR_HEAVY, primaryWeapon: '120MM', prerequisites: [['NAWEAP']] }),
  );

  return { general: general(), buildings, units, weapons, warheads, projectiles };
}

// ---------------------------------------------------------------------------
// Scenario geometry + world construction.
// ---------------------------------------------------------------------------

const MAP_W = 48;
const MAP_H = 48;
const SEED = 0xba771e;
const TICKS = 3000;
const CHECKPOINT_STRIDE = 250;

/** Two starting positions; each player's base clusters around its MCV. */
const P0_MCV = { x: 12, y: 12 };
const P1_MCV = { x: 36, y: 36 };

const HEADER: ReplayHeader = {
  formatVersion: REPLAY_FORMAT_VERSION,
  engineVersion: 'vanguard-golden-battle-1',
  rulesetHash: 0xba771e00, // identifying only; the sim reconstructs rules via makeWorld
  seed: SEED,
  mapHash: 0xba7710001,
};

function scenarioMap(): SimMapData {
  // Fully clear so battle + building placement geometry is entirely scenario-controlled.
  return { width: MAP_W, height: MAP_H, cells: new Uint8Array(MAP_W * MAP_H).fill(Terrain.Clear) };
}

/** Two ore patches, one near each base, so both harvesters have a field to work. */
function scenarioOre(): Uint16Array {
  const g = new Uint16Array(MAP_W * MAP_H);
  // P0's field sits NW of its base; P1's field sits on P1's EAST flank so its harvester's
  // traffic stays east, away from the western lane the P0 column advances up (keeping the
  // attack-move engagement geometry deterministic).
  for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) g[y * MAP_W + x] = 200;
  for (let y = 40; y < 47; y++) for (let x = 40; x < 47; x++) g[y * MAP_W + x] = 200;
  return g;
}

function makeWorld(): World {
  return createWorld({
    map: scenarioMap(),
    seed: SEED,
    playerCount: 2,
    startingCredits: 12000,
    rules: scenarioRules(),
    oreByCell: scenarioOre(),
  });
}

// ---------------------------------------------------------------------------
// Scripted batch generation.
// ---------------------------------------------------------------------------
//
// The driver advances a SCRATCH world to observe state (entity ids, queue readiness) and
// records the exact per-tick order batches it issues. `run()` then replays those pure-data
// batches on an INDEPENDENT fresh world, so the batches are the only coupling — exactly the
// golden-master pattern. Every tick emits a batch (often empty) so batches.length === TICKS.

interface Driver {
  readonly world: World;
  readonly batches: Order[][];
  step(raw: OrderDraft[]): void;
  runUntil(cond: () => boolean, max: number): number;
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

/**
 * True iff the player has a Ready (awaiting-placement) structure item on EITHER structure queue —
 * the Building queue (economy/tech) or the concurrent Defense queue (static defenses like NALASR,
 * which route to QueueKind.Defense). The scenario builds one structure at a time and places it as
 * soon as it is Ready, so checking both queues correctly observes a completed NALASR too.
 */
function hasReadyBuilding(world: World, player: number): boolean {
  const prod = world.game.players[player]!.production;
  return (
    prod[QueueKind.Building]!.items.some((i) => i.state === ProductionItemState.Ready) ||
    prod[QueueKind.Defense]!.items.some((i) => i.state === ProductionItemState.Ready)
  );
}

/**
 * The single scripted scenario. Returns the recorded per-tick batches (length TICKS).
 * All observation reads the scratch world; all mutation goes through emitted orders, so the
 * batches fully determine the run.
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
    d.runUntil(() => hasReadyBuilding(w, player), 2500);
    d.step([{ kind: OrderKind.PlaceBuilding, playerIndex: player, typeName: type, cellX: ax, cellY: ay }]);
  };

  // Base build-out for BOTH players: reactor, refinery (spawns free HARV), barracks, war
  // factory, and a NALASR base-defense sentry — placed in a compact cluster around each con
  // yard. P1's barracks + sentry sit where P0's column will reach them.
  for (const [player, cy] of [
    [0, cy0],
    [1, cy1],
  ] as const) {
    // Base layout (con yard is a 4x4 at cy.cell): reactor + war factory on the EAST side,
    // refinery below, and the barracks on the WEST flank (toward the incoming column) with
    // the NALASR sentry two cells NORTH of it, so a column approaching the barracks from the
    // west/southwest comes inside the sentry's 5-cell range (the defense fires back, killing
    // a tank) while it works the barracks down. A second reactor keeps power positive.
    buildAndPlace(player, 'NAPOWR', cy.cellX + 5, cy.cellY);
    buildAndPlace(player, 'NAREFN', cy.cellX, cy.cellY + 5);
    buildAndPlace(player, 'NAWEAP', cy.cellX + 5, cy.cellY + 3);
    // The NALASR sentry guards the WEST flank (the probe's approach lane). The barracks sits
    // isolated to the SOUTH-WEST, well OUT of the sentry's 7-cell range, so the two combat
    // beats are cleanly decoupled: the sentry kills a probing tank on the approach, and the
    // (undefended) barracks is destroyed by a separate group without the sentry saving it.
    buildAndPlace(player, 'NALASR', cy.cellX - 5, cy.cellY + 2);

    // FOG GATE (cycle-25 P1): retail forbids building on shrouded ground, and checkPlacement now
    // enforces it. The old (-11,+9) offset sat ~9 cells beyond every friendly Sight disc — un-retail,
    // outlawed by the gate. (-3,+10) is the nearest EXPLORED placeable cell (refinery sight disc)
    // that keeps the decoupling: barracks-to-sentry distance 8.2 > sentry range 7, still southwest.
    buildAndPlace(player, 'NAHAND', cy.cellX - 3, cy.cellY + 10);
    buildAndPlace(player, 'NAPOWR', cy.cellX - 4, cy.cellY);
  }

  // Let the economy breathe: harvesters complete a cycle or two, banking income.
  d.idle(200);

  // === HUNT: a P0 HTNK hunts two P1 harvesters -> VETERAN promotion + dock cleanup. ========
  // The hunter and its harvester prey are staged in the OPEN SOUTH-WEST quadrant, far from
  // P1's base defenses, so the hunt is clean (the hunter is never in the NALASR's range). The
  // two prey are P1 HARVESTERS; killing them (cost 1750 each -> 3500 points) carries the
  // hunter past its promotion threshold (own cost 1150 * VeteranRatio 2.5 = 2875 -> VETERAN).
  // SpawnEntity is a first-class order (used the same way by goldenSkirmish for the MCVs).
  // FOG (Stage 3): the two prey are staged INSIDE the hunter's Sight radius (HTNK Sight=6) so
  // the hunter can SEE them when the AttackEntity order is issued — a fogged (out-of-sight)
  // enemy target is now deterministically rejected (game/fog.ts). (6,40)/(9,40) sat ~7 cells
  // from the old (10,34) hunter and would reject; the trio is pulled together into the same
  // open SW quadrant so both prey are ~4-5 cells away (well within sight) while still far from
  // P1's NALASR — the clean hunt beat is preserved, just with line-of-sight respected.
  d.step([
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 10, cellY: 36, facing: 0, hp: 520 },
    { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'HARV', cellX: 7, cellY: 39, facing: 0, hp: 600 },
    { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'HARV', cellX: 12, cellY: 39, facing: 0, hp: 600 },
  ]);
  const hunter = ofType(w, 'HTNK', 0)[0]!;
  // The two SPAWNED prey harvesters are the last two P1 HARVs in insertion order (after the
  // refinery's free HARV).
  const prey = ofType(w, 'HARV', 1).slice(-2);

  // First attack: chase + kill prey[0] (a harvester mid auto-cycle -> dock teardown hook).
  d.step([{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: hunter, targetId: prey[0]! }]);
  d.runUntil(() => w.entities.get(prey[0]!) === undefined, 800);
  // Second attack: chase + kill prey[1] -> the hunter crosses the veteran threshold.
  d.step([{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: hunter, targetId: prey[1]! }]);
  d.runUntil(() => w.entities.get(prey[1]!) === undefined, 800);

  // === PROBE: a rhino column ATTACK-MOVES into P1's sentry line and loses a tank. ===========
  // Spawned NOW (after the hunt), a short hop west of the sentry so its attack-move is a
  // brief, deterministic approach into range — never left idle-guarding next to the base
  // (which would let it snipe the base down before the order). The sentry OUT-RANGES the
  // column, so as the column advances the SENTRY FIRES BACK and kills the lead tank. Once a
  // tank falls, the survivors are STOPPED (they hold, out of the fight) — the "attack-move
  // column engages defenses, some tanks die" beat.
  d.step([
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 25, cellY: 36, facing: 0, hp: 520 },
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 25, cellY: 38, facing: 0, hp: 520 },
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 25, cellY: 40, facing: 0, hp: 520 },
  ]);
  // The three newest P0 HTNKs are the probe column (the hunter is the oldest, spawned earlier).
  const column = ofType(w, 'HTNK', 0).filter((id) => id !== hunter).slice(-3);
  // Attack-move toward the sentry's cell region (a clear cell just west of the sentry). The
  // sentry (range 7) engages while the column (range ~5.75) is still closing.
  const stageX = cy1.cellX - 7;
  const stageY = cy1.cellY + 2;
  d.step(
    column.map((id) => ({
      kind: OrderKind.AttackMove as const,
      playerIndex: 0,
      entityId: id,
      targetX: stageX,
      targetY: stageY,
    })),
  );
  // Advance under fire until a tank falls to the sentry (bounded).
  d.runUntil(
    () => column.filter((id) => w.entities.get(id) !== undefined).length < column.length,
    600,
  );
  // Pull the survivors OUT of the fight so the frozen board is deterministic and no further
  // attrition muddies the census (Stop clears their attack-move task where they stand).
  const survivors = column.filter((id) => w.entities.get(id) !== undefined);
  if (survivors.length > 0) {
    d.step(survivors.map((id) => ({ kind: OrderKind.Stop as const, playerIndex: 0, entityId: id })));
  }

  // === ASSAULT: a fresh two-HTNK group destroys P1's ISOLATED barracks. ====================
  // Spawned near the (undefended) barracks and ordered to attack it directly; they chase it
  // into 120mm range and demolish it. The sentry is far out of range, so this is a clean,
  // deterministic kill — the "one building destroyed (occupancy freed)" beat.
  // FOG (Stage 3): the assault tanks are spawned a few cells WEST of the barracks so it falls
  // inside their Sight (=6) — the AttackEntity on a specific enemy BUILDING now requires it to
  // be visible (a fogged target is rejected). Spawning relative to the barracks cell keeps the
  // tanks close enough to see it (the old fixed (20,44)/(20,46) sat ~15 cells away, fogged).
  const barracks1 = w.entities.get(ofType(w, 'NAHAND', 1)[0]!)!;
  d.step([
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: barracks1.cellX - 4, cellY: barracks1.cellY, facing: 0, hp: 520 },
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: barracks1.cellX - 4, cellY: barracks1.cellY + 2, facing: 0, hp: 520 },
  ]);
  const assault = ofType(w, 'HTNK', 0).slice(-2);
  d.step(
    assault.map((id) => ({
      kind: OrderKind.AttackEntity as const,
      playerIndex: 0,
      entityId: id,
      targetId: barracks1.id,
    })),
  );
  d.runUntil(() => w.entities.get(barracks1.id) === undefined, 900);

  // Fill the remainder of the fixed window with idle ticks so harvesters complete more cycles
  // and the world reaches exactly TICKS ticks.
  if (d.batches.length < TICKS) d.idle(TICKS - d.batches.length);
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
// Frozen 2026-07 (Stage 3): first freeze of the golden BATTLE scenario. These pin the
// complete movement+combat+economy state stream over a scripted 3000-tick two-player fight
// (base build-out, NALASR defenses, a rhino column attack-move that loses tanks to the
// defense and destroys a building, a hunter that promotes to veteran off two harvester
// kills). If a sim/game change moves them, regenerate per the header procedure and confirm
// the gameplay invariants below still pass before re-freezing.
//
// Re-frozen 2026-07 (usability / EXIT-CELL ORDER changed to FRONT-FIRST): a BEHAVIORAL change,
// same root as goldenSkirmish. Factory exits and refinery free-unit spawns now use
// construction.frontFreeRingCell instead of firstFreeRingCell — each ring's cells are visited
// (x+y) DESCENDING (front / screen-south first) so produced units and free harvesters exit at
// the building's FRONT, not behind its sprite. That relocates each spawned unit's/free
// harvester's initial cell, moving every hash that observes one (a companion economy fix —
// nearestOreCell now skips ore buried under a building — rides along; see economy.ts). All
// gameplay invariants below still pass: both players build the full base + NALASR, the sentry
// fires back and kills attacking tanks, the hunter promotes to veteran off two harvester kills
// (dock teardown exercised), exactly one building is destroyed with its occupancy freed, and
// the battle-end census holds. Only the frozen constants move; the fight is unchanged.
//
// Re-frozen 2026-07 (Stage 1 fidelity / unit collision + turret facing): BOTH a state-shape and
// a behavioral shift, and the most substantive of the three goldens because this scenario is a
// real fight with moving columns. hashWorld now folds the `unitOccupancy` COUNT grid
// (game/state.ts) and each Entity's `turretFacing` (world.ts). UNIT COLLISION changes movement
// outcomes directly: a rhino column attack-moving into the sentry line no longer stacks — units
// arriving at an occupied cell divert to the nearest free ring cell, so the column spreads out;
// transit through friendly cells stays allowed (soft collision); harvesters are exempt from
// diversion (rest on ore / dock). TURRET FACING adds a firing-cone gate for TURRETED units — but
// the NALASR sentry is a building (non-turreted) and this scenario's tanks use HTNK (hasTurret=
// false in the test rules), so no unit here is gated by the cone; the turret-facing contribution
// is the newly-hashed turretFacing field (kept equal to facing for these non-turreted units).
// The net effect relocates unit cells throughout the fight, moving every checkpoint. ALL gameplay
// invariants below still pass (verified): both players build the base + NALASR, the sentry fires
// back and KILLS attacking tanks, the hunter HTNK promotes to veteran off two harvester kills
// (dock-teardown hook exercised), EXACTLY ONE building is destroyed with its footprint occupancy
// freed (occupancy invariant re-checked), and the surviving-entity census holds — so the diff is
// "the same scripted battle, now with non-stacking units and turret-facing state," nothing more.
//
// Re-frozen 2026-07 (Stage 3 / fog of war): a STATE-SHAPE shift plus a POSSIBLE behavioral gate
// that this scenario is verified to clear. hashWorld now folds each player's two fog bit-grids
// (explored + visible) recomputed by the new SLOT_FOG slot (game/fog.ts). Additionally,
// AttackEntity now REJECTS a target the issuing player cannot currently SEE ('fogged'). Because
// the prior script attacked out-of-sight targets (the hunter's prey ~7 cells away; the assault's
// barracks ~15 cells away — both beyond HTNK Sight=6), TWO scripted spawns were REPOSITIONED so
// their targets fall inside friendly sight when ordered: the hunt trio was pulled together in the
// open SW quadrant (prey ~4-5 cells from the hunter) and the assault tanks now spawn a few cells
// west of the barracks (barracks-relative). AttackMove onto (possibly unexplored) ground is always
// allowed (vanilla) and is unchanged, so the sentry-probe column beat is byte-identical
// (checkpoints 249/499/749, all PRE-hunt, are unchanged). Everything from the hunt onward shifts
// because the repositioned spawns relocate those units. ALL gameplay invariants below still pass
// (verified): both bases + NALASR built, the sentry kills attacking tanks, the hunter promotes to
// veteran off two harvester kills (dock-teardown hook), exactly one building is destroyed with
// occupancy freed, and the census holds — the fight is intact, now with line-of-sight respected.
//
// Re-frozen 2026-07 (match end): a pure STATE-SHAPE shift, verified NON-behavioral for this
// scenario. hashWorld now folds the match-end latches — each player's `established` + `defeated`
// (game/state.ts) and the global `matchOver` + `winner` — set by the new SLOT_MATCH_END pipeline
// slot (game/matchEnd.ts, runs LAST). BOTH players deploy an MCV and build a full base, so both
// latch `established=1` early. The scripted assault destroys P1's BARRACKS, but P1 KEEPS its
// Construction Yard + reactors + refinery + war factory + NALASR, so P1 is NEVER eliminated and
// NEITHER player is `defeated`; `matchOver` never latches (winner stays -1) — asserted by the new
// "NO accidental early match-over" invariant below (and by the zero-rejects invariant, which a
// spurious defeat would have broken via a rejected order). The diff is therefore ONLY the added
// latch ints appended to the hash each tick (established flips 0→1 on each player's deploy tick;
// defeated=0, matchOver=0, winner=-1 throughout). The match-end pass consumes no rng, so per-tick
// determinism, replay round-trip, and byte-mutation divergence all still hold; only the constants
// move — every combat/economy invariant is byte-for-byte intact.
// REGEN 2026-07 (SIM movement/combat feel lane): a bundle of movement + combat changes shifted
// every checkpoint. (1) Diagonal ground speed now consumes the true octile (14/10) segment length
// instead of Chebyshev, so diagonal-moving tanks are slightly slower — engagement geometry and
// arrival timing differ. (2) Hull facing rotates GRADUALLY toward the travel direction (turn-in-
// place) instead of snapping, so `facing` differs while units manoeuvre. (3) Combat gained
// RETALIATION: an idle unit pursues (within a leash) and a moving unit returns fire on whoever
// shot it; this adds three hashed per-entity fields (lastAttackerId/leashX/leashY) and changes who
// shoots whom, so kill order/timing move. (4) Passive guard scans are throttled/staggered. The
// scenario's BEHAVIORAL invariants below (P0 loses ≥1 tank to the sentry line, the hunter promotes
// to veteran off two harvester kills, one P1 building is destroyed, no accidental match-over, zero
// rejects) all still hold; only the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM economy lane — harvester-wedge fix): HarvesterState gained one hashed integer
// field `lastFailedOreCell` (the blacklisted unreachable-ore cell, -1 when none; folded by
// hashWorld.writeHarvester after directedCellY). This scenario has harvesters registered from the
// start (P0/P1 both harvest), so the field — even at its -1 default — extends the digest on EVERY
// checkpoint, including 249. All BEHAVIORAL invariants below (P0 loses ≥1 tank to the sentry line,
// the hunter promotes to veteran off two harvester kills, one P1 building destroyed, no accidental
// match-over, zero rejects) still hold: ore stays reachable so no harvester wedges and the field
// remains -1 throughout — only the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM group-move livelock breaker lane): hashWorld now folds one new per-entity i32,
// `arrivalDiversions` (the consecutive arrival-diversion counter terminating the 1-wide choke
// ping-pong livelock, world.ts/movement.ts). No unit exhausts its diversion budget in this
// scenario, so the field stays 0 throughout — a pure HASH-LAYOUT shift (one extra zeroed i32 per
// entity's hash stream), no state change. Every checkpoint moves by the constant field add. All
// BEHAVIORAL invariants below still hold (verified: the assertions pass unchanged). Regenerated via
// REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM economy lane — multi-pocket harvester-wedge fix): HarvesterState gained one
// hashed integer field `seekFailures` (the consecutive failed-seek ordinal that lets a harvester
// skip past SEVERAL unreachable ore pockets instead of ping-ponging between two of them; folded by
// hashWorld.writeHarvester after lastFailedOreCell). This scenario's ore stays reachable, so the
// field remains 0 for every harvester throughout — a pure HASH-LAYOUT shift (one extra zeroed i32
// per harvester record each tick), no behavior change. All BEHAVIORAL invariants below still hold
// (verified: assertions pass unchanged); only the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (SIM retail-parity lane — veterancy/low-power/multiple-factory): three parity fixes
// touch the hash. (1) ABILITY-GATED VETERANCY: VeteranROF (0.6) shortens a promoted attacker's
// cooldown, VeteranArmor (1.5) reduces a promoted target's incoming damage, and VeteranCombat/Speed
// apply ONCE (not squared at elite), gated per-unit by VeteranAbilities/EliteAbilities. This
// scenario PROMOTES a hunter to veteran (asserted below), so its post-promotion firepower/speed and
// the resulting kill order/timing shift. (2) PROPORTIONAL LOW-POWER: new hashed per-player
// `power.powerShortFx` + per-queue `progressAccFx` (both 0 at full power) replace the flat
// every-other-tick low-power skip; they extend the digest each tick. (3) MULTIPLEFACTORY (0.8):
// build time scales by 0.8^(n-1) (each player runs a single war factory here so build times are
// unchanged; the field only re-derives T). Every BEHAVIORAL invariant below still holds (P0 loses
// >=1 tank to the sentry line, hunter promotes off two harvester kills, one P1 building destroyed,
// no accidental match-over, zero rejects) — only the frozen hashes move. Regenerated via
// REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-2: charged field hashed + Defense queue hashed + bot recall): hashWorld folds
// a new per-item `charged` field (pay-as-you-build tick counter) and the per-player production array
// grew from 3 to 4 queues (appended QueueKind.Defense). This scenario builds a full base INCLUDING a
// NALASR base defense, which now routes to the concurrent Defense queue (it is a non-factory Combat
// building), so the NALASR item lives on production[Defense] rather than production[Building] — a
// state RELOCATION that the digest observes on top of the always-present zeroed-field additions and
// the charged bytes exercised during every structure/unit build. The scripted build-out timing is
// unchanged (still one structure built + placed at a time; the Defense queue's cap-of-1 mirrors the
// Building queue). Every BEHAVIORAL invariant below still holds (P0 loses >=1 tank to the sentry
// line, hunter promotes off two harvester kills, one P1 building destroyed, no accidental match-over,
// zero rejects) — only the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-3: pinned-refinery harvester field hashed): HarvesterState gained one hashed
// integer field `pinnedRefinery` (0/1 — set when a dock-at-a-specific-refinery HarvestOrder pins a
// harvester to a named refinery; folded by hashWorld.writeHarvester after seekFailures). This
// scenario issues no dock-at orders, so the flag stays 0 for every harvester on every tick — a pure
// HASH-LAYOUT shift (one extra zeroed i32 per harvester record each tick), no behavior change. All
// BEHAVIORAL invariants below still hold (verified: assertions pass unchanged; the failure was the
// frozen-hash check alone); only the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-7 FIX 2: pathDockGoal folded): hashWorld now folds one new per-entity boolean
// `pathDockGoal` (world.ts) as a 0/1 u32 — the current move's dock-goal intent. It is 0 for every
// plain move and set to 1 only while a unit is on a deliberate allow-occupied (dock/deploy) move; the
// mid-path repath reads it to divert a plain move off a building placed on its goal rather than park
// on the footprint. This scenario runs harvesters that RETURN to refinery docks, so the flag is 1 on
// the ticks a harvester is en route to its dock tile and 0 otherwise — a correct, deterministic value,
// not a behavioral change to any movement path (no building is ever placed onto an in-flight plain
// move's goal here, so the new repath-diversion branch is not taken). Every BEHAVIORAL invariant below
// still holds (assertions pass unchanged; only the frozen-hash check failed). Two-run determinism,
// replay round-trip, and byte-mutation divergence all still hold. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-30: diagonal sub-lepton movement carry): hashWorld now folds one new hashed
// per-entity i32 `moveBudgetCarry` (world.ts) after arrivalDiversions — the unspent movement budget
// banked from one tick to the next so slow units keep their octile-correct diagonal speed instead of
// truncating the sub-lepton fraction away each tick. Two effects on this scenario's hashes: (a) a
// hash-layout shift (one extra i32 per entity each tick — 0 for orthogonal/idle movers), and (b) a
// real BEHAVIORAL correction — units moving on diagonals now advance slightly faster (octile 1.4x,
// was ~1.5-2.0x too slow), so they reach cells a few ticks earlier. Every BEHAVIORAL invariant below
// still holds (assertions pass unchanged); two-run determinism, replay round-trip, and byte-mutation
// divergence all still hold — only the frozen hashes move. Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (round-4 QA c2 — Entity.spawnTick): every entity gained one hashed immutable
// i32, `spawnTick` (creation tick), so the render keys buildup timing off SIM truth instead of
// first-render-sight (which replayed whole buildups for buildings first seen late under render
// starvation / scroll-away / scouting). Pure state-shape change: no behavior moved (verified —
// selftest scenario milestones identical, only hashes shift by the extra folded field).
// Regenerated via REGEN_GOLDEN=1.
// HISTORY (cycle-25 P1, re-frozen via REGEN_GOLDEN=1): checkPlacement gained the retail fog gate
// (no building on shrouded ground), which outlawed this scenario's old NAHAND placement at
// (cy-11, cy+9) — ~9 cells beyond every friendly Sight disc. The barracks moved to the nearest
// EXPLORED placeable cell keeping the sentry decoupling, (cy-3, cy+10); the assault tanks spawn
// relative to the barracks so the combat beats replay identically (all 12 semantic assertions
// passed before re-freezing). Checkpoint 249 is unchanged (pre-barracks); later ticks shift.
// Previous: FINAL 0x64d0fe2e; { 499: 0xa42e79e7, 749: 0x5b735f5f, 999: 0xc44c4622, 1249: 0x4dd027f,
// 1499: 0xcbedc92f, 1749: 0x76dc0696, 1999: 0xfe23473f, 2249: 0xb606875d, 2499: 0x8f022ec8,
// 2749: 0xcea8dd20, 2999: 0x64d0fe2e }.
// HISTORY (OSS de-retail, re-frozen via REGEN_GOLDEN=1): the scenario's inline rules were
// de-retailed for the open-source release — every retail-mirrored balance value is now
// SYNTHETIC (NACNST 3600/1150, NAPOWR 750/+180, NAREFN 2600/-60/Storage 240, NAWEAP 2400,
// NAHAND 550/450, SMCV 3600/1150/5, HARV 1750 cap 30 speed 5, HTNK 1150/520/7, E1 130/110,
// 120mm 70/50/1600, synthetic AP/SA verses rows, ore 30/bail, GrowthRate 4, Refund 40%,
// Veteran* 2.5/1.25/1.3/1.4/0.65). A BEHAVIORAL regen: build times, kill timings and the
// promotion tick all move. Every gameplay invariant below was verified GREEN under the new
// numbers BEFORE re-freezing (both bases + NALASR built, sentry kills attacking tanks —
// census still exactly 3 of 6 P0 HTNKs survive, hunter promotes to veteran off two harvester
// kills at 2*1750=3500 > 1150*2.5=2875, exactly one building destroyed with occupancy freed,
// no accidental match-over, zero rejects). Previous: FINAL 0x58c336ce; { 249: 0x38bbb4cc,
// 499: 0xd3892ed1, 749: 0xc5a76f0f, 999: 0xebc6003c, 1249: 0x9892528a, 1499: 0xdd71ea0c,
// 1749: 0x9d634a77, 1999: 0x7a81fa9b, 2249: 0xce388919, 2499: 0x81a8315c, 2749: 0xbf230e31,
// 2999: 0x58c336ce }.
const GOLDEN_FINAL_HASH = 0x8b634bf7;
const GOLDEN_CHECKPOINTS: Record<number, number> = { 249: 0x79bfb22b, 499: 0x57f78ab6, 749: 0x2b15e315, 999: 0xe22dd0f7, 1249: 0x109ded87, 1499: 0xc49f6565, 1749: 0xc3ec67d6, 1999: 0xbbccd2dc, 2249: 0x162dce3f, 2499: 0xba9b1015, 2749: 0xed3b3f3f, 2999: 0x8b634bf7 };
// -----------------------------------------------------------------------------

describe('golden battle: 3000-tick movement+combat+economy scenario', () => {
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
  // High-level gameplay INVARIANTS — assert the scenario really fought (not just that
  // hashes are stable). These read the final scratch-world state and the event log built
  // during generateBatches.
  // -------------------------------------------------------------------------
  describe('gameplay invariants', () => {
    // Re-run the scripted scenario once on a scratch world we can inspect.
    function playedWorld(): World {
      const w = makeWorld();
      for (const batch of generateBatches()) advance(w, batch);
      return w;
    }

    it('both players built the full base including a NALASR base defense', () => {
      const w = playedWorld();
      for (const p of [0, 1]) {
        expect(ofType(w, 'NACNST', p).length, `p${p} con yard`).toBe(1);
        expect(ofType(w, 'NAPOWR', p).length, `p${p} reactors`).toBeGreaterThanOrEqual(2);
        expect(ofType(w, 'NAREFN', p).length, `p${p} refinery`).toBe(1);
        expect(ofType(w, 'NAWEAP', p).length, `p${p} war factory`).toBe(1);
        expect(ofType(w, 'NALASR', p).length, `p${p} base defense`).toBe(1);
      }
    });

    it('the base defense fired back and killed at least one attacking tank', () => {
      const w = playedWorld();
      // P0 spawned SIX HTNKs across the fight (1 hunter + 3-tank probe column + 2-tank
      // assault). P1 fields NO combat units in this scenario — its only weapon is the NALASR
      // sentry — so ANY P0 HTNK loss is attributable to that base defense. Fewer than six
      // survivors therefore proves the defense fired back and killed at least one attacker.
      const P0_HTNKS_SPAWNED = 6;
      const survivors = ofType(w, 'HTNK', 0).length;
      expect(survivors, 'P0 lost at least one tank to the base defense').toBeLessThan(P0_HTNKS_SPAWNED);
      // And the loss is recorded as a UnitKilled event.
      const kills = w.events.filter((e) => e.kind === COMBAT_EVENTS.UnitKilled);
      expect(kills.length, 'at least one unit was killed in the fight').toBeGreaterThan(0);
    });

    it('the hunter reached VETERAN by killing two enemy harvesters (dock teardown exercised)', () => {
      const w = playedWorld();
      // Some surviving P0 HTNK must be at least veteran (the hunter, if it survived). Because
      // the hunter is out of the defense's reach (it hunts harvesters far from the base), it
      // survives and carries the rank.
      const p0Tanks = ofType(w, 'HTNK', 0).map((id) => w.entities.get(id)!);
      const maxRank = p0Tanks.reduce((m, e) => (e.veterancy > m ? e.veterancy : m), 0);
      expect(maxRank, 'a P0 tank reached at least veteran rank').toBeGreaterThanOrEqual(VETERANCY_VETERAN);
      // A promotion event fired.
      expect(
        w.events.some((e) => e.kind === COMBAT_EVENTS.UnitPromoted),
        'UnitPromoted event fired',
      ).toBe(true);
    });

    it('exactly two P1 prey harvesters were hunted down (their dock state cleaned up)', () => {
      const w = playedWorld();
      // P1 got one free HARV from its refinery + two spawned prey; the two prey were killed,
      // so P1 should retain roughly its free harvester(s) but have lost the two prey. Assert
      // that some UnitKilled events reference harvesters by checking P1's HARV census dropped
      // below the three that ever existed, and no dead harvester lingers in the dock maps.
      const alive = ofType(w, 'HARV', 1);
      expect(alive.length, 'P1 lost its two prey harvesters').toBeLessThanOrEqual(1);
      // Dock/harvester containers hold no dead references (teardown hook + reap).
      for (const [id, hs] of w.game.global.harvesters) {
        expect(w.entities.get(id), `harvester ${id} state without a live entity`).toBeDefined();
        void hs;
      }
      for (const [, dock] of w.game.global.docks) {
        if (dock.occupantId >= 0) {
          expect(w.entities.get(dock.occupantId), 'dock occupant is live').toBeDefined();
        }
        for (const q of dock.queue) {
          expect(w.entities.get(q), 'queued docker is live').toBeDefined();
        }
      }
    });

    it('exactly one building was destroyed and its footprint occupancy was freed (invariant holds)', () => {
      const w = playedWorld();
      // P1's barracks was destroyed by the column; P1 should own no NAHAND at the end.
      expect(ofType(w, 'NAHAND', 1).length, 'P1 barracks destroyed').toBe(0);
      const destroyed = w.events.filter((e) => e.kind === COMBAT_EVENTS.BuildingDestroyed);
      expect(destroyed.length, 'exactly one building destroyed').toBe(1);
      expect(destroyed[0]!.detail).toContain('NAHAND');
      // The occupancy invariant checker confirms the freed footprint left no dangling refs.
      expect(validateOccupancy(w), 'occupancy consistent after the building died').toEqual([]);
    });

    it('battle-end census: asserted surviving entity counts per player', () => {
      const w = playedWorld();
      // Per-player, per-type surviving census — anchors the frozen hashes to a known board.
      const census = (p: number): Record<string, number> => {
        const out: Record<string, number> = {};
        for (const e of w.entities.valuesInOrder()) {
          if (e.owner !== p || e.state === EntityState.Dead) continue;
          const name = w.types.nameOf(e.typeId) ?? '?';
          out[name] = (out[name] ?? 0) + 1;
        }
        return out;
      };
      const c0 = census(0);
      const c1 = census(1);
      // P0 structures all intact (P1 fielded no offense): con yard, both reactors, refinery,
      // war factory, base defense.
      expect(c0['NACNST']).toBe(1);
      expect(c0['NAPOWR']).toBe(2);
      expect(c0['NAREFN']).toBe(1);
      expect(c0['NAWEAP']).toBe(1);
      expect(c0['NALASR']).toBe(1);
      // P0 fielded 6 HTNKs and lost 3 to P1's sentry -> exactly 3 survive (frozen board).
      expect(c0['HTNK'], 'P0 surviving tanks').toBe(3);
      expect(c0['HARV'], 'P0 free harvester').toBe(1);
      // P1: barracks GONE (destroyed by the assault); base defense + con yard + war factory
      // intact; the two prey harvesters hunted down, leaving only the refinery's free HARV.
      expect(c1['NACNST']).toBe(1);
      expect(c1['NALASR']).toBe(1);
      expect(c1['NAWEAP']).toBe(1);
      expect(c1['NAHAND'], 'P1 barracks destroyed').toBeUndefined();
      expect(c1['HARV'], 'P1 lost both prey, keeps its free HARV').toBe(1);
    });

    it('all rejected orders are accounted for (no accidental invalid orders in the script)', () => {
      const w = playedWorld();
      const rejects = w.events.filter((e) => e.kind.startsWith('reject:'));
      // The script is authored to issue only valid orders; any reject is a scenario bug.
      // (Also guards match-end: a `reject:defeated` here would mean a player was wrongly
      // eliminated yet kept issuing orders — this asserts that never happened.)
      expect(rejects, `unexpected rejects: ${JSON.stringify(rejects)}`).toEqual([]);
    });

    it('NO accidental early match-over: both bases stand, nobody defeated, match not over', () => {
      // Match end (regression guard). This scenario destroys P1's BARRACKS but leaves BOTH
      // players' Construction Yards (+ the rest of each base) standing, so neither loses all
      // its structures. Assert the match-end system correctly kept BOTH players alive and did
      // NOT latch matchOver — a false early win would silently reject the loser's later orders
      // (caught above) and shift every downstream hash.
      const w = playedWorld();
      expect(w.game.players[0]!.defeated, 'P0 not defeated').toBe(false);
      expect(w.game.players[1]!.defeated, 'P1 not defeated').toBe(false);
      // Both established (each deployed an MCV + built a base).
      expect(w.game.players[0]!.established && w.game.players[1]!.established).toBe(true);
      expect(w.game.global.matchOver, 'match NOT over — both bases stand').toBe(false);
      expect(w.game.global.winner).toBe(-1);
      expect(w.events.some((e) => e.kind === MATCH_END_EVENTS.MatchOver), 'no MatchOver event').toBe(false);
      expect(w.events.some((e) => e.kind === MATCH_END_EVENTS.PlayerDefeated), 'no PlayerDefeated event').toBe(false);
    });
  });
});
