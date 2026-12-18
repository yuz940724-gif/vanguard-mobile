// SYNTHETIC-slice SimGameRules FIXTURE BUILDER — plain-data constants providing
// self-consistent skirmish values for offline determinism tests, WITHOUT a game install.
//
// IMPORTANT: these numbers are deliberately NOT the retail rulesmd.ini values. They are
// SYNTHETIC, chosen to preserve the gameplay ORDERINGS the behavioral tests rely on
// (con yard is the most expensive structure; the tank beats infantry; the refinery's
// payback is achievable; the power balance is workable) while being distinct from any
// shipped balance table. Projection of the REAL install is verified separately by the
// RA2_DIR-gated integration tests (packages/game/src/toSimRules.integration.test.ts);
// that is the sanctioned verification path — this fixture is test infrastructure only.
//
// Synthetic slice summary:
//   [General] BuildSpeed=.75 -> 49152 (Q16.16), RefundPercent=40, GrowthRate=4 (min),
//             TiberiumGrows=yes, ore Value=30 (oreValuePerBail).
//   NACNST (Con Yard):   cost 3600, 4x4, Factory=BuildingType (isConYard).
//   NAPOWR (Reactor):    cost 750, 3x2, Power=+180.
//   NAREFN (Refinery):   cost 2600, 4x3, Power=-60, Storage=240, isRefinery,
//                        FreeUnit=HARV.
//   NAWEAP (War Factory):cost 2400, 3x5, Factory=UnitType (vehicle).
//   SMCV:                deploysInto NACNST.
//   HARV (Ore Miner):    Storage=30 (harvesterCapacity), Speed=5.
//   HTNK (Rhino Tank):   cost 1150, strength 450, Speed=7, prereq NAWEAP.
//
// Foundations keep the compatibility geometry (4x4 con yard etc.) so placement and
// occupancy tests remain meaningful.
//
// Prerequisites use the DNF shape the sim consumes (rules.ts Prerequisites): an array
// of AND-terms, each an array of OR-alternatives.

import type {
  SimGameRules,
  SimBuildingDef,
  SimUnitDef,
  SimGeneralRules,
  SimWeaponDef,
  SimWarheadDef,
  SimProjectileDef,
  Foundation,
  FactoryKind,
} from '@vanguard/sim';

/** Synthetic [General] BuildSpeed=.75 as Q16.16 (0.75 * 65536). */
export const BUILD_SPEED_FX = 49152;
/** Synthetic [General] GrowthRate=4 minutes as Q16.16. */
export const GROWTH_RATE_FX = 4 * 65536;
/** Synthetic ore Value=30 credits per ore bail. */
export const ORE_VALUE_PER_BAIL = 30;
/** Synthetic HARV Storage=30 bails. */
export const HARV_CAPACITY = 30;
/** Synthetic NAREFN Storage=240. */
export const NAREFN_STORAGE = 240;
/** Synthetic [General] VeteranRatio=2.5 as Q16.16. */
export const VETERAN_RATIO_FX = 163840;
/** Synthetic [General] VeteranCombat=1.25 as Q16.16. */
export const VETERAN_COMBAT_FX = 81920;
/** Synthetic [General] VeteranSpeed=1.3 as Q16.16 (1.3 * 65536 rounded). */
export const VETERAN_SPEED_FX = 85197;
/** Synthetic [General] VeteranArmor=1.4 as Q16.16 (1.4 * 65536 rounded). */
export const VETERAN_ARMOR_FX = 91750;
/** Synthetic [General] VeteranROF=0.65 as Q16.16 (0.65 * 65536 rounded). */
export const VETERAN_ROF_FX = 42598;
/** Synthetic [General] LowPowerPenaltyModifier=0.95 as Q16.16 (0.95 * 65536 rounded). */
export const LOW_POWER_MODIFIER_FX = 62259;
/** Synthetic [General] MinLowPowerProductionSpeed=.4 as Q16.16 (0.4 * 65536 rounded). */
export const MIN_LOW_POWER_SPEED_FX = 26214;
/** Synthetic [General] MaxLowPowerProductionSpeed=.85 as Q16.16 (0.85 * 65536 rounded). */
export const MAX_LOW_POWER_SPEED_FX = 55706;
/** Synthetic [General] MultipleFactory=0.9 as Q16.16 (0.9 * 65536 rounded). */
export const MULTIPLE_FACTORY_FX = 58982;

function fnd(w: number, h: number): Foundation {
  return { w, h };
}

interface BuildingSpec {
  readonly typeName: string;
  readonly cost: number;
  readonly strength: number;
  readonly power: number;
  readonly storage: number;
  readonly foundation: Foundation;
  readonly buildCat: string;
  readonly factoryKind: FactoryKind;
  readonly isConYard: boolean;
  readonly isRefinery: boolean;
  readonly freeUnit: string;
  readonly prerequisites: readonly (readonly string[])[];
  readonly adjacentRange?: number;
  readonly armor?: number;
  readonly primaryWeapon?: string;
  /** Sight radius in cells (fog reveal). Defaults to 5 (typical building). */
  readonly sight?: number;
  /** Vanilla `Powered=`; a powered armed defense holds fire at low power. Defaults false. */
  readonly powered?: boolean;
  /** Per-type BuildTimeMultiplier as Q16.16. Defaults to 65536 (1.0 — no scaling). */
  readonly buildTimeMultiplierFx?: number;
}

function buildingDef(s: BuildingSpec): SimBuildingDef {
  return {
    typeName: s.typeName,
    cost: s.cost,
    strength: s.strength,
    power: s.power,
    powered: s.powered ?? false,
    storage: s.storage,
    foundation: s.foundation,
    buildCat: s.buildCat,
    adjacentRange: s.adjacentRange ?? 3, // small default; fixture specs pass their own
    factoryKind: s.factoryKind,
    sight: s.sight ?? 5,
    isBaseNormal: true,
    isConYard: s.isConYard,
    isRefinery: s.isRefinery,
    freeUnit: s.freeUnit,
    techLevel: 1,
    buildTimeMultiplierFx: s.buildTimeMultiplierFx ?? 65536,
    prerequisites: s.prerequisites,
    armor: s.armor ?? 0,
    primaryWeapon: s.primaryWeapon ?? '',
    secondaryWeapon: '',
  };
}

interface UnitSpec {
  readonly typeName: string;
  readonly cost: number;
  readonly strength: number;
  readonly speed: number;
  readonly isInfantry: boolean;
  readonly isHarvester: boolean;
  readonly hasTurret?: boolean;
  readonly prerequisites: readonly (readonly string[])[];
  readonly deploysInto?: string;
  readonly harvesterCapacity?: number;
  readonly armor?: number;
  readonly primaryWeapon?: string;
  readonly guardRangeLeptons?: number;
  /** Per-type BuildTimeMultiplier as Q16.16. Defaults to 65536 (1.0 — no scaling). */
  readonly buildTimeMultiplierFx?: number;
  /** Sight radius in cells (fog reveal). Defaults to 6 (typical unit). */
  readonly sight?: number;
  /**
   * Raw veteran-tier ability CSV (uppercased keywords), vanilla `VeteranAbilities=` shape.
   * Defaults to []. The elite TIER is the UNION of this and {@link eliteAbilities}.
   */
  readonly veteranAbilities?: readonly string[];
  /** Raw elite-tier ability CSV (uppercased keywords), vanilla `EliteAbilities=` shape. Defaults to []. */
  readonly eliteAbilities?: readonly string[];
}

function unitDef(s: UnitSpec): SimUnitDef {
  const vet = new Set((s.veteranAbilities ?? []).map((a) => a.toUpperCase()));
  const elite = new Set((s.eliteAbilities ?? []).map((a) => a.toUpperCase()));
  const base: SimUnitDef = {
    typeName: s.typeName,
    cost: s.cost,
    strength: s.strength,
    speed: s.speed,
    sight: s.sight ?? 6,
    techLevel: 1,
    buildTimeMultiplierFx: s.buildTimeMultiplierFx ?? 65536,
    prerequisites: s.prerequisites,
    isInfantry: s.isInfantry,
    hasTurret: s.hasTurret ?? false,
    isHarvester: s.isHarvester,
    armor: s.armor ?? 0,
    primaryWeapon: s.primaryWeapon ?? '',
    secondaryWeapon: '',
    guardRangeLeptons: s.guardRangeLeptons ?? 0,
    vetHasRof: vet.has('ROF'),
    eliteHasRof: elite.has('ROF'),
    vetHasStronger: vet.has('STRONGER'),
    eliteHasStronger: elite.has('STRONGER'),
    vetHasFirepower: vet.has('FIREPOWER'),
    eliteHasFirepower: elite.has('FIREPOWER'),
    vetHasFaster: vet.has('FASTER'),
    eliteHasFaster: elite.has('FASTER'),
  };
  return {
    ...base,
    ...(s.deploysInto !== undefined ? { deploysInto: s.deploysInto } : {}),
    ...(s.harvesterCapacity !== undefined ? { harvesterCapacity: s.harvesterCapacity } : {}),
  };
}

/** General economy constants — SYNTHETIC self-consistent [General] + ore values. */
export function fixtureGeneral(over: Partial<SimGeneralRules> = {}): SimGeneralRules {
  return {
    buildSpeedFx: BUILD_SPEED_FX,
    refundPercent: 40,
    growthRateFx: GROWTH_RATE_FX,
    tiberiumGrows: true,
    oreValuePerBail: ORE_VALUE_PER_BAIL,
    baseUnit: 'SMCV',
    harvesterUnit: 'HARV',
    veteranRatioFx: VETERAN_RATIO_FX,
    veteranCombatFx: VETERAN_COMBAT_FX,
    veteranSpeedFx: VETERAN_SPEED_FX,
    veteranArmorFx: VETERAN_ARMOR_FX,
    veteranRofFx: VETERAN_ROF_FX,
    lowPowerPenaltyModifierFx: LOW_POWER_MODIFIER_FX,
    minLowPowerProductionSpeedFx: MIN_LOW_POWER_SPEED_FX,
    maxLowPowerProductionSpeedFx: MAX_LOW_POWER_SPEED_FX,
    multipleFactoryFx: MULTIPLE_FACTORY_FX,
    ...over,
  };
}

// Armor class indices (see @vanguard/sim ARMOR_CLASS_COUNT / armor enum).
const ARMOR_FLAK = 1;
const ARMOR_HEAVY = 5;
const ARMOR_STEEL = 7;

/**
 * SYNTHETIC weapon/warhead/projectile fixtures. Damage/rof/range and the Verses rows are
 * self-consistent test values (armor-piercing cannon strong vs heavy armor, small-arms
 * strong vs unarmored/flak) — they are NOT the retail tables. The real projection is
 * verified by the RA2_DIR-gated integration tests.
 *   * 120mm (HTNK): Damage=78, ROF=50, Range=6.25 cells=1600 leptons, warhead AP,
 *     projectile Cannon (arcing, non-inviso). AP Verses vs heavy(5)=95%.
 *   * M1Carbine (E2): Damage=20, ROF=30, Range=4.5 cells=1152 leptons, warhead SA,
 *     projectile InvisibleLow (inviso). SA Verses vs none(0)=95%.
 *   * Vulcan (NALASR sentry): Damage=40, ROF=20, Range=5 cells=1280, warhead SA, inviso.
 */
function weaponFixtures(): {
  weapons: Map<string, SimWeaponDef>;
  warheads: Map<string, SimWarheadDef>;
  projectiles: Map<string, SimProjectileDef>;
} {
  const weapons = new Map<string, SimWeaponDef>();
  const warheads = new Map<string, SimWarheadDef>();
  const projectiles = new Map<string, SimProjectileDef>();

  warheads.set('AP', {
    name: 'AP',
    versesByArmor: [30, 28, 20, 80, 90, 95, 70, 50, 65, 55, 90],
    spreadLeptons: 0,
    cellSpreadLeptons: Math.trunc((16384 * 256) / 65536), // CellSpread 0.25 cell
  });
  warheads.set('SA', {
    name: 'SA',
    versesByArmor: [95, 70, 75, 45, 30, 30, 70, 45, 30, 90, 85],
    spreadLeptons: 0,
    cellSpreadLeptons: 0,
  });
  projectiles.set('CANNON', { name: 'CANNON', inviso: false, arcing: true, rot: 0 });
  projectiles.set('INVISIBLELOW', { name: 'INVISIBLELOW', inviso: true, arcing: false, rot: 0 });

  weapons.set('120MM', {
    name: '120MM', damage: 78, rof: 50, rangeLeptons: 1600, minRangeLeptons: 0,
    burst: 1, warhead: 'AP', projectile: 'CANNON',
  });
  weapons.set('M1CARBINE', {
    name: 'M1CARBINE', damage: 20, rof: 30, rangeLeptons: 1152, minRangeLeptons: 0,
    burst: 1, warhead: 'SA', projectile: 'INVISIBLELOW',
  });
  weapons.set('VULCAN', {
    name: 'VULCAN', damage: 40, rof: 20, rangeLeptons: 1280, minRangeLeptons: 0,
    burst: 1, warhead: 'SA', projectile: 'INVISIBLELOW',
  });

  return { weapons, warheads, projectiles };
}

/**
 * Build the SYNTHETIC-slice SimGameRules fixture. `over` lets a test tweak the general
 * economy (e.g. buildSpeedFx or growth) without rebuilding the registries. Foundations
 * keep the compatibility grid dimensions; adjacentRange is set generously so
 * placement-adjacency does not obstruct the economy causal-chain test.
 */
export function buildFixtureRules(over: Partial<SimGeneralRules> = {}): SimGameRules {
  const buildings = new Map<string, SimBuildingDef>();
  buildings.set('NACNST', buildingDef({
    typeName: 'NACNST', cost: 3600, strength: 1150, power: 0, storage: 0,
    foundation: fnd(4, 4), buildCat: '', factoryKind: 'building', isConYard: true,
    isRefinery: false, freeUnit: '', prerequisites: [], adjacentRange: 10,
  }));
  buildings.set('NAPOWR', buildingDef({
    typeName: 'NAPOWR', cost: 750, strength: 850, power: 180, storage: 0,
    foundation: fnd(3, 2), buildCat: 'Power', factoryKind: 'none', isConYard: false,
    isRefinery: false, freeUnit: '', prerequisites: [['NACNST']], adjacentRange: 10,
  }));
  buildings.set('NAREFN', buildingDef({
    typeName: 'NAREFN', cost: 2600, strength: 1200, power: -60, storage: NAREFN_STORAGE,
    foundation: fnd(4, 3), buildCat: 'Resource', factoryKind: 'none', isConYard: false,
    isRefinery: true, freeUnit: 'HARV',
    // Shape kept: Prerequisite=POWER,NACNST -> (any power plant) AND (con yard).
    prerequisites: [['NAPOWR'], ['NACNST']], adjacentRange: 10,
  }));
  buildings.set('NAWEAP', buildingDef({
    typeName: 'NAWEAP', cost: 2400, strength: 1100, power: -30, storage: 0,
    foundation: fnd(3, 5), buildCat: 'Combat', factoryKind: 'vehicle', isConYard: false,
    isRefinery: false, freeUnit: '',
    prerequisites: [['NAPOWR'], ['NACNST']], adjacentRange: 10,
  }));
  // NALASR — Sentry Gun analog (base defense). Armed with Vulcan; steel armor. Powered=yes
  // here so it goes offline (holds fire) when its owner is low-power — combat.ts tryFire.
  buildings.set('NALASR', buildingDef({
    typeName: 'NALASR', cost: 650, strength: 520, power: 0, storage: 0,
    foundation: fnd(1, 1), buildCat: 'Combat', factoryKind: 'none', isConYard: false,
    isRefinery: false, freeUnit: '', prerequisites: [['NACNST']], adjacentRange: 10,
    armor: ARMOR_STEEL, primaryWeapon: 'VULCAN', powered: true,
  }));
  // NAPILL — SYNTHETIC unpowered armed defense (Pill Box analog, Powered=no) used only by
  // the combat low-power test to prove a NON-powered defense keeps firing during a shortage.
  // toSimRules never emits it (it is not in SOVIET_SLICE).
  buildings.set('NAPILL', buildingDef({
    typeName: 'NAPILL', cost: 650, strength: 520, power: 0, storage: 0,
    foundation: fnd(1, 1), buildCat: 'Combat', factoryKind: 'none', isConYard: false,
    isRefinery: false, freeUnit: '', prerequisites: [['NACNST']], adjacentRange: 10,
    armor: ARMOR_STEEL, primaryWeapon: 'VULCAN', powered: false,
  }));

  const units = new Map<string, SimUnitDef>();
  // SMCV: lists NO VeteranAbilities/EliteAbilities, so it NEVER gains any veterancy bonus.
  units.set('SMCV', unitDef({
    typeName: 'SMCV', cost: 3600, strength: 1150, speed: 5, isInfantry: false,
    isHarvester: false, prerequisites: [], deploysInto: 'NACNST', armor: ARMOR_HEAVY,
  }));
  // HARV: tough economy unit. Vet STRONGER/FIREPOWER/SIGHT/FASTER; Elite adds SELF_HEAL,ROF.
  units.set('HARV', unitDef({
    typeName: 'HARV', cost: 1750, strength: 1300, speed: 5, isInfantry: false,
    isHarvester: true, prerequisites: [['NAREFN']], harvesterCapacity: HARV_CAPACITY,
    armor: ARMOR_HEAVY,
    veteranAbilities: ['STRONGER', 'FIREPOWER', 'SIGHT', 'FASTER'],
    eliteAbilities: ['SELF_HEAL', 'STRONGER', 'FIREPOWER', 'ROF'],
  }));
  // HTNK: Vet STRONGER/FIREPOWER/SIGHT/FASTER (no ROF); Elite adds SELF_HEAL,ROF (elite gets ROF).
  // [HTNK] BuildTimeMultiplier=1.25 -> the tank builds 1.25x slower (81920 Q16.16); it is the
  // only slice techno carrying the key, keeping per-type build-time scaling exercised.
  units.set('HTNK', unitDef({
    typeName: 'HTNK', cost: 1150, strength: 450, speed: 7, isInfantry: false,
    isHarvester: false, prerequisites: [['NAWEAP']],
    armor: ARMOR_HEAVY, primaryWeapon: '120MM', buildTimeMultiplierFx: 81920,
    veteranAbilities: ['STRONGER', 'FIREPOWER', 'SIGHT', 'FASTER'],
    eliteAbilities: ['SELF_HEAL', 'STRONGER', 'FIREPOWER', 'ROF'],
  }));
  // E2 — cheap infantry (flak armor, M1Carbine). Vet has ROF (so veteran fires faster);
  // Elite adds SELF_HEAL. Present for combat tests.
  units.set('E2', unitDef({
    typeName: 'E2', cost: 140, strength: 160, speed: 5, isInfantry: true,
    isHarvester: false, prerequisites: [['NAHAND']],
    armor: ARMOR_FLAK, primaryWeapon: 'M1CARBINE',
    veteranAbilities: ['STRONGER', 'FIREPOWER', 'ROF', 'SIGHT', 'FASTER'],
    eliteAbilities: ['SELF_HEAL', 'STRONGER', 'FIREPOWER', 'ROF'],
  }));

  const { weapons, warheads, projectiles } = weaponFixtures();
  return { general: fixtureGeneral(over), buildings, units, weapons, warheads, projectiles };
}
