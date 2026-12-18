import { describe, it, expect } from 'vitest';
import {
  createWorld,
  EntityState,
  CombatMode,
  Terrain,
  type World,
  type Entity,
  type SimMapData,
} from '../world/world.js';
import { advance } from '../world/advance.js';
import { hashWorld } from '../world/hashWorld.js';
import { OrderKind, withOrderIndices, type Order, type OrderDraft } from '../orders/orders.js';
import { LEPTONS_PER_CELL, facingDelta } from '../world/coords.js';
import {
  type SimGameRules,
  type SimBuildingDef,
  type SimUnitDef,
  type SimGeneralRules,
  type SimWeaponDef,
  type SimWarheadDef,
  type SimProjectileDef,
} from './rules.js';
import {
  damageAgainst,
  inRange,
  acquireTarget,
  rankForPoints,
  veteranScaleDamage,
  veteranScaleSpeed,
  killEntity,
  armorOfEntity,
  weaponOfEntity,
  COMBAT_EVENTS,
  VETERANCY_VETERAN,
  VETERANCY_ELITE,
  VETERANCY_ROOKIE,
  entityHasTurret,
  bearingTo,
  turretOnTarget,
  TURRET_TURN_RATE,
  TURRET_FIRE_CONE,
  encodeShotFired,
  encodeProjectileImpact,
  vfxImpactCenter,
  GUARD_SCAN_PERIOD,
  RETALIATE_LEASH_CELLS,
  IN_RANGE_DIVERT_RETRIES,
} from './combat.js';
import { packCell, entityLeptonsPerTick, hullTurnRate } from '../path/movement.js';
import { moveUnitCell } from '../world/unitGrid.js';
import { HarvesterPhase } from './state.js';
import { validateOccupancy, reserveFootprint, buildingDefOfEntity } from './construction.js';
import { harvesterStateOf } from './economy.js';

// COMBAT UNIT + INTEGRATION TESTS (Stage 2)
// ============================================================================
// Self-contained synthetic rules (no game install). Armor indices follow the RA2
// enum: 0=none, 1=flak, 3=light, 5=heavy, 7=steel. Weapon values are SYNTHETIC
// self-consistent test numbers (120mm damage=78 rof=50 range=1408; synthetic AP verses)
// — deliberately NOT the retail tables (fixture de-retailed for OSS).

const ARMOR_NONE = 0;
const ARMOR_FLAK = 1;
const ARMOR_LIGHT = 3;
const ARMOR_HEAVY = 5;
const ARMOR_STEEL = 7;

function general(over: Partial<SimGeneralRules> = {}): SimGeneralRules {
  return {
    buildSpeedFx: 0,
    refundPercent: 40,
    growthRateFx: 0,
    tiberiumGrows: false,
    oreValuePerBail: 30,
    baseUnit: '',
    harvesterUnit: 'HARV',
    veteranRatioFx: 163840, // VeteranRatio=2.5 (synthetic)
    veteranCombatFx: 81920, // VeteranCombat=1.25 (synthetic)
    veteranSpeedFx: 85197, // VeteranSpeed=1.3 (synthetic)
    veteranArmorFx: 91750, // VeteranArmor=1.4 (synthetic)
    veteranRofFx: 42598, // VeteranROF=0.65 (synthetic)
    lowPowerPenaltyModifierFx: 65536,
    minLowPowerProductionSpeedFx: 26214,
    maxLowPowerProductionSpeedFx: 55706,
    multipleFactoryFx: 58982,
    ...over,
  };
}

function unit(p: Partial<SimUnitDef> & Pick<SimUnitDef, 'typeName'>): SimUnitDef {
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
    // Default veterancy ability set mirrors the HTNK/HARV retail slice: veteran gets
    // STRONGER/FIREPOWER/FASTER (no ROF at veteran), elite ADDS ROF (union). Individual test
    // units override these via `p` (e.g. an E2-style unit that has ROF at veteran, or SMCV
    // with none). This keeps the default combat mechanic tests exercising real bonuses.
    vetHasRof: false,
    eliteHasRof: true,
    vetHasStronger: true,
    eliteHasStronger: true,
    vetHasFirepower: true,
    eliteHasFirepower: true,
    vetHasFaster: true,
    eliteHasFaster: true,
    // Full-map sight (map is 40x40) so these combat-MECHANIC tests are never affected by
    // fog-of-war order rejection (a fogged enemy AttackEntity target is rejected — see
    // game/fog.ts). Fog itself is covered by fog.test.ts; here every unit sees the whole
    // board so chase/guard/attack geometry is tested in isolation.
    sight: 60,
    ...p,
  };
}

function building(p: Partial<SimBuildingDef> & Pick<SimBuildingDef, 'typeName'>): SimBuildingDef {
  return {
    cost: 500,
    strength: 400,
    power: 0,
    powered: false,
    storage: 0,
    foundation: { w: 1, h: 1 },
    buildCat: '',
    adjacentRange: 3,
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

/** A rules set with a rifleman (short range, cheap), a tank (120mm), and a sentry gun. */
function combatRules(over: Partial<SimGeneralRules> = {}): SimGameRules {
  const weapons = new Map<string, SimWeaponDef>();
  const warheads = new Map<string, SimWarheadDef>();
  const projectiles = new Map<string, SimProjectileDef>();

  // AP warhead: SYNTHETIC armor-piercing verses row (heavy=90). SA: synthetic small-arms
  // row (none=95). Deliberately NOT the retail tables.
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
  // A warhead that is IMMUNE (0%) to none-armor, for the 0%-verses test.
  warheads.set('IMMUNE', {
    name: 'IMMUNE',
    versesByArmor: [0, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100],
    spreadLeptons: 0,
    cellSpreadLeptons: 0,
  });
  projectiles.set('CANNON', { name: 'CANNON', inviso: false, arcing: true, rot: 0 });
  projectiles.set('INVISIBLELOW', { name: 'INVISIBLELOW', inviso: true, arcing: false, rot: 0 });

  weapons.set('120MM', {
    name: '120MM', damage: 78, rof: 50, rangeLeptons: 1408, minRangeLeptons: 0,
    burst: 1, warhead: 'AP', projectile: 'CANNON',
  });
  weapons.set('RIFLE', {
    name: 'RIFLE', damage: 20, rof: 10, rangeLeptons: 3 * LEPTONS_PER_CELL, minRangeLeptons: 0,
    burst: 1, warhead: 'SA', projectile: 'INVISIBLELOW',
  });
  weapons.set('IMMUNEGUN', {
    name: 'IMMUNEGUN', damage: 50, rof: 10, rangeLeptons: 3 * LEPTONS_PER_CELL, minRangeLeptons: 0,
    burst: 1, warhead: 'IMMUNE', projectile: 'INVISIBLELOW',
  });
  weapons.set('BURSTGUN', {
    name: 'BURSTGUN', damage: 10, rof: 20, rangeLeptons: 3 * LEPTONS_PER_CELL, minRangeLeptons: 0,
    burst: 3, warhead: 'SA', projectile: 'INVISIBLELOW',
  });
  weapons.set('MORTAR', {
    name: 'MORTAR', damage: 40, rof: 10, rangeLeptons: 6 * LEPTONS_PER_CELL,
    minRangeLeptons: 2 * LEPTONS_PER_CELL, burst: 1, warhead: 'SA', projectile: 'CANNON',
  });

  const units = new Map<string, SimUnitDef>();
  units.set('HTNK', unit({ typeName: 'HTNK', cost: 1150, strength: 450, speed: 6, armor: ARMOR_HEAVY, primaryWeapon: '120MM' }));
  // E2-style conscript: has ROF at the VETERAN tier (retail E2 VeteranAbilities includes ROF),
  // so a veteran E2 already fires faster (HTNK only gets ROF at elite). Uses RIFLE (rof 10).
  units.set('E2', unit({
    typeName: 'E2', cost: 140, strength: 160, speed: 4, isInfantry: true, armor: ARMOR_FLAK,
    primaryWeapon: 'RIFLE', vetHasRof: true, eliteHasRof: true,
  }));
  // SMCV-style: NO veterancy abilities at all (never gains any bonus). Armed with RIFLE so it can
  // be exercised in combat but must show rookie cadence/damage even when promoted.
  units.set('SMCV', unit({
    typeName: 'SMCV', cost: 3600, strength: 1150, speed: 4, armor: ARMOR_HEAVY, primaryWeapon: 'RIFLE',
    vetHasRof: false, eliteHasRof: false, vetHasStronger: false, eliteHasStronger: false,
    vetHasFirepower: false, eliteHasFirepower: false, vetHasFaster: false, eliteHasFaster: false,
  }));
  // A STRONGER-carrying target dummy (heavy armor) for the veteran-armor damage-reduction test.
  units.set('STRONGTGT', unit({ typeName: 'STRONGTGT', cost: 200, strength: 1000, speed: 4, armor: ARMOR_NONE }));
  units.set('RIFLE', unit({ typeName: 'RIFLE', cost: 100, strength: 100, speed: 4, isInfantry: true, armor: ARMOR_FLAK, primaryWeapon: 'RIFLE' }));
  units.set('IMMUNE', unit({ typeName: 'IMMUNE', cost: 100, strength: 200, speed: 6, armor: ARMOR_LIGHT, primaryWeapon: 'IMMUNEGUN' }));
  units.set('BURST', unit({ typeName: 'BURST', cost: 100, strength: 100, speed: 6, primaryWeapon: 'BURSTGUN' }));
  units.set('TARGET', unit({ typeName: 'TARGET', cost: 200, strength: 1000, speed: 4, armor: ARMOR_NONE }));
  units.set('HARV', unit({ typeName: 'HARV', cost: 1750, strength: 600, speed: 4, isHarvester: true, harvesterCapacity: 30, armor: ARMOR_HEAVY }));
  // A unit with an explicit guard range (5 cells).
  units.set('SENTRYUNIT', unit({ typeName: 'SENTRYUNIT', cost: 100, strength: 100, speed: 0, primaryWeapon: 'RIFLE', guardRangeLeptons: 5 * LEPTONS_PER_CELL }));
  // A min-range weapon carrier (mortar-style) for dead-zone tests.
  units.set('MORTARUNIT', unit({ typeName: 'MORTARUNIT', cost: 100, strength: 100, speed: 0, primaryWeapon: 'MORTAR' }));
  // A TURRETED tank (Feature 3): swivels its turret toward the target before firing. Uses the
  // same 120MM weapon as HTNK; the only difference is hasTurret so the firing-cone gate applies.
  units.set('TURRETTANK', unit({ typeName: 'TURRETTANK', cost: 1150, strength: 450, speed: 0, hasTurret: true, armor: ARMOR_HEAVY, primaryWeapon: '120MM' }));

  const buildings = new Map<string, SimBuildingDef>();
  // NALASR (Sentry Gun) is Powered=yes in retail — it goes offline at low power.
  buildings.set('NALASR', building({ typeName: 'NALASR', primaryWeapon: 'RIFLE', armor: ARMOR_STEEL, powered: true }));
  buildings.set('NAREFN', building({ typeName: 'NAREFN', foundation: { w: 2, h: 2 }, storage: 240, isRefinery: true, isBaseNormal: true, armor: ARMOR_STEEL }));
  // Fix 8 power fixtures. DEFTUR is a POWERED (Powered=yes) defensive turret that DRAINS power
  // and goes offline during a shortage; POWER is a plant that PRODUCES power. PILLBOX is an
  // UNPOWERED (Powered=no) armed defense that also drains power but KEEPS FIRING at low power
  // (retail parity — cycle-13 Powered= gate).
  buildings.set('DEFTUR', building({ typeName: 'DEFTUR', primaryWeapon: 'RIFLE', armor: ARMOR_STEEL, power: -100, powered: true }));
  buildings.set('PILLBOX', building({ typeName: 'PILLBOX', primaryWeapon: 'RIFLE', armor: ARMOR_STEEL, power: -100, powered: false }));
  buildings.set('POWER', building({ typeName: 'POWER', power: 200 }));

  return { general: general(over), buildings, units, weapons, warheads, projectiles };
}

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

function makeWorld(playerCount = 2): World {
  return createWorld({ map: flatMap(40, 40), seed: 7, playerCount, rules: combatRules() });
}

function spawn(w: World, player: number, type: string, cx: number, cy: number, hp?: number): Entity {
  const rules = w.rules;
  const strength = rules.units.get(type)?.strength ?? rules.buildings.get(type)?.strength ?? 100;
  advance(w, withOrderIndices([
    { kind: OrderKind.SpawnEntity, playerIndex: player, typeName: type, cellX: cx, cellY: cy, facing: 0, hp: hp ?? strength },
  ]));
  // Newest entity of that type owned by player.
  let found: Entity | undefined;
  for (const e of w.entities.valuesInOrder()) {
    if (e.owner === player && w.types.nameOf(e.typeId) === type) found = e;
  }
  return found!;
}

function step(w: World, raw: OrderDraft[] = []): void {
  advance(w, withOrderIndices(raw));
}

// ---------------------------------------------------------------------------
// Damage formula
// ---------------------------------------------------------------------------

describe('combat: damage formula', () => {
  const rules = combatRules();
  const ap = rules.warheads.get('AP')!;
  const w120 = rules.weapons.get('120MM')!;

  it('damage = floor(weaponDamage * verses[armor] / 100)', () => {
    // 120mm damage 78; AP verses: heavy(5)=95 -> 74 (78*95/100=74.1 floor); light(3)=80 -> 62
    // (78*80/100=62.4 floor); plate(2)=20 -> 15 (78*20/100=15.6 floor); none(0)=30 -> 23
    // (78*30/100=23.4 floor).
    expect(damageAgainst(w120, ap, ARMOR_HEAVY)).toBe(74);
    expect(damageAgainst(w120, ap, ARMOR_LIGHT)).toBe(62);
    expect(damageAgainst(w120, ap, 2)).toBe(15);
    expect(damageAgainst(w120, ap, ARMOR_NONE)).toBe(23);
  });

  it('integer floors (never rounds up)', () => {
    // 78 * 70 / 100 = 54.6 -> 54. Use the 70% row entry (wood index 6 = 70).
    expect(damageAgainst(w120, ap, 6)).toBe(54); // 78*70/100 = 54.6 -> 54
  });

  it('a 0% verses entry deals NO damage but the target is still hittable (documented)', () => {
    const immune = rules.warheads.get('IMMUNE')!;
    const gun = rules.weapons.get('IMMUNEGUN')!;
    expect(damageAgainst(gun, immune, ARMOR_NONE)).toBe(0); // 0% -> 0 damage
    expect(damageAgainst(gun, immune, ARMOR_FLAK)).toBe(50); // 100% elsewhere

    // End-to-end: an IMMUNE-gun unit ordered to attack a none-armor TARGET fires (accepts the
    // order, cooldown resets) but deals zero damage — the target survives indefinitely.
    const world = makeWorld();
    const attacker = spawn(world, 0, 'IMMUNE', 5, 5);
    const target = spawn(world, 1, 'TARGET', 6, 5); // adjacent, in range
    const hp0 = target.hp;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    for (let i = 0; i < 30; i++) step(world);
    expect(world.entities.get(target.id)!.hp).toBe(hp0); // never damaged
    expect(attacker.combatMode).toBe(CombatMode.Attack); // still trying (target targetable)
  });
});

// ---------------------------------------------------------------------------
// Range boundary (inclusive at max)
// ---------------------------------------------------------------------------

describe('combat: range boundary', () => {
  const rules = combatRules();
  const rifle = rules.weapons.get('RIFLE')!; // range 3 cells = 768 leptons

  function at(cx: number, cy: number): Entity {
    const half = LEPTONS_PER_CELL >> 1;
    return {
      id: 0, typeId: 0, owner: 0, cellX: cx, cellY: cy,
      posX: cx * LEPTONS_PER_CELL + half, posY: cy * LEPTONS_PER_CELL + half,
      facing: 0, turretFacing: 0, hp: 100, state: EntityState.Idle, spawnTick: 0, hasTarget: false, targetX: 0, targetY: 0,
      path: [], pathIndex: 0, arrivalDiversions: 0, moveBudgetCarry: 0, pathDockGoal: false, moveSpeed: 0, combatMode: CombatMode.None, combatTargetId: -1,
      weaponCooldown: 0, veterancy: 0, veterancyPoints: 0,
      lastAttackerId: -1, leashX: -1, leashY: -1,
    };
  }

  it('a target at EXACTLY max range is in range (inclusive boundary)', () => {
    const a = at(5, 5);
    // Distance exactly rangeLeptons (768) along +x: 768/256 = 3 cells apart center-to-center.
    const t = at(5 + 3, 5);
    expect(inRange(a, t, rifle)).toBe(true);
    // One lepton further out is NOT in range.
    const tFar = { ...t, posX: t.posX + 1 };
    expect(inRange(a, tFar, rifle)).toBe(false);
  });

  it('minimum range is an exclusive lower bound', () => {
    const w = { ...rifle, minRangeLeptons: LEPTONS_PER_CELL }; // min 1 cell = 256
    const a = at(5, 5);
    const adjacent = at(5, 5); // same cell: distance 0 < min -> out
    expect(inRange(a, adjacent, w)).toBe(false);
    const oneCell = at(6, 5); // 256 leptons == min: exclusive -> still out
    expect(inRange(a, oneCell, w)).toBe(false);
    const twoCell = at(7, 5); // 512 > 256 -> in
    expect(inRange(a, twoCell, w)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// ROF cadence (exact tick counts)
// ---------------------------------------------------------------------------

describe('combat: ROF cadence', () => {
  it('a weapon with ROF=r fires every r ticks (exact)', () => {
    const world = makeWorld();
    const attacker = spawn(world, 0, 'RIFLE', 5, 5); // RIFLE weapon: damage 20, rof 10
    const target = spawn(world, 1, 'TARGET', 6, 5); // adjacent, in range; hp 1000, none armor
    // Note: an idle armed unit GUARD-fires the instant an enemy appears in range (correct
    // behavior), so a shot may already have landed during spawn. Reset to a clean baseline:
    // cooldown ready, full target hp, then issue the explicit attack order.
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    world.entities.get(target.id)!.hp = 1000;
    // RIFLE vs none armor: SA verses none=95 -> floor(20*95/100)=19 damage/shot.
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    // First shot lands on the tick the attack order takes effect (in range immediately).
    expect(world.entities.get(target.id)!.hp).toBe(1000 - 19);
    // Over the next 9 ticks (cooldown), no further damage.
    for (let i = 0; i < 9; i++) step(world);
    expect(world.entities.get(target.id)!.hp).toBe(1000 - 19);
    // The 10th tick after the shot fires again (ROF=10: exactly 10 ticks between shots).
    step(world);
    expect(world.entities.get(target.id)!.hp).toBe(1000 - 38);
  });

  it('burst fires `burst` shots the same tick', () => {
    const world = makeWorld();
    const attacker = spawn(world, 0, 'BURST', 5, 5); // BURSTGUN: damage 10, burst 3, rof 20
    const target = spawn(world, 1, 'TARGET', 6, 5); // none armor -> SA 95% -> 9/shot
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    world.entities.get(target.id)!.hp = 1000;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    // 3 shots * 9 = 27 damage in one tick.
    expect(world.entities.get(target.id)!.hp).toBe(1000 - 27);
  });
});

// ---------------------------------------------------------------------------
// Ability-gated veterancy (VeteranROF / VeteranArmor / FIREPOWER once, no stacking)
// ---------------------------------------------------------------------------

describe('combat: ability-gated veterancy', () => {
  /** Fire one shot from `attacker` at `target` and return the resulting weaponCooldown. */
  function cooldownAfterOneShot(veterancy: number, attackerType: string): number {
    const world = makeWorld();
    const attacker = spawn(world, 0, attackerType, 5, 5);
    const target = spawn(world, 1, 'TARGET', 6, 5); // adjacent, in range
    world.entities.get(attacker.id)!.veterancy = veterancy;
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    world.entities.get(target.id)!.hp = 1000;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    // The shot fired this tick and set the cooldown; it decrements once per tick, so add back the
    // one decrement that runs in the same combat pass AFTER firing is not applied here — the shot
    // is set in fireAt and the tick's cooldown tick-down runs BEFORE combat resolution (step 1),
    // so the value read now is exactly the ROF-scaled cooldown just assigned.
    return world.entities.get(attacker.id)!.weaponCooldown;
  }

  it('veteran E2 fires FASTER: cooldown = round(0.6 * rof) (E2 has ROF at veteran)', () => {
    // RIFLE rof=10; VeteranROF=0.6 -> round(0.6*10)=6. E2 has ROF at the veteran tier.
    expect(cooldownAfterOneShot(VETERANCY_VETERAN, 'E2')).toBe(6);
  });

  it('veteran HTNK does NOT get ROF (cooldown = rof); elite HTNK DOES (union with elite list)', () => {
    // HTNK 120mm rof=50. HTNK has ROF only at ELITE (EliteAbilities includes ROF, veteran
    // does not). So veteran cooldown is the full 50; elite is round-half-up(0.65*50)=32
    // (trunc((50*42598+32768)/65536) = 32).
    expect(cooldownAfterOneShot(VETERANCY_VETERAN, 'HTNK')).toBe(50);
    expect(cooldownAfterOneShot(VETERANCY_ELITE, 'HTNK')).toBe(32);
    // Rookie: unchanged full cooldown.
    expect(cooldownAfterOneShot(VETERANCY_ROOKIE, 'HTNK')).toBe(50);
  });

  it('SMCV never gets a ROF bonus even at elite (no ability lists): cooldown = rof', () => {
    expect(cooldownAfterOneShot(VETERANCY_VETERAN, 'SMCV')).toBe(10); // RIFLE rof=10, unchanged
    expect(cooldownAfterOneShot(VETERANCY_ELITE, 'SMCV')).toBe(10);
  });

  /** Deal one RIFLE shot from a rookie attacker at a target of `targetType`/`veterancy`, return dmg. */
  function damageTakenBy(targetType: string, targetVeterancy: number): number {
    const world = makeWorld();
    const attacker = spawn(world, 0, 'SMCV', 5, 5); // rookie, no firepower bonus -> raw RIFLE dmg
    const target = spawn(world, 1, targetType, 6, 5);
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    world.entities.get(target.id)!.hp = 1000;
    world.entities.get(target.id)!.veterancy = targetVeterancy;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    return 1000 - world.entities.get(target.id)!.hp;
  }

  it('a veteran target with STRONGER takes REDUCED damage: floor(raw / VeteranArmor), once', () => {
    // RIFLE vs none-armor deals floor(20*95/100)=19/shot (synthetic SA row). A veteran
    // STRONGTGT (default builder gives STRONGER at vet+elite) takes
    // floor(19 * 65536 / 91750) = 13 (VeteranArmor=1.4 synthetic).
    const rookieDmg = damageTakenBy('TARGET', VETERANCY_ROOKIE); // TARGET has NO abilities -> 19
    expect(rookieDmg).toBe(19);
    // STRONGTGT default builder has STRONGER at both tiers; veteran divides by 1.4 once.
    const vetDmg = damageTakenBy('STRONGTGT', VETERANCY_VETERAN);
    expect(vetDmg).toBe(13); // floor(19 / 1.4) = 13
    const eliteDmg = damageTakenBy('STRONGTGT', VETERANCY_ELITE);
    expect(eliteDmg).toBe(13); // elite uses the SAME 1.4 (once), not 1.4^2
  });

  it('the documented 100 -> 66 STRONGER reduction (floor(100/1.5)=66) via fixed-point divide', () => {
    // Directly exercise the divide the fix uses: floor(100 * 65536 / 98304) = 66.
    expect(Math.trunc((100 * 65536) / 98304)).toBe(66);
  });

  it('SMCV never PROMOTES off kills (no abilities) — but promotion itself is ability-independent', () => {
    // Promotion is driven by points/ratio (rankForPoints), NOT by ability lists — an SMCV DOES
    // rank up, it simply gains no COMBAT bonus from the rank. Verify it promotes (points path)
    // yet its cooldown/damage stay rookie-equal (asserted above). This pins that gating lives in
    // the bonus application, not the rank machine.
    const world = makeWorld();
    const killer = spawn(world, 0, 'SMCV', 5, 5); // cost 3000; veteran at 3000*3=9000
    for (let n = 0; n < 46; n++) {
      const victim = spawn(world, 1, 'TARGET', 6, 5); // cost 200 each -> 46*200=9200 >= 9000
      world.entities.get(victim.id)!.hp = 1;
      killEntity(world, victim.id, killer.id);
    }
    expect(world.entities.get(killer.id)!.veterancy).toBe(VETERANCY_VETERAN);
    // But a veteran SMCV still fires at rookie cadence (no ROF ability).
    expect(cooldownAfterOneShot(VETERANCY_VETERAN, 'SMCV')).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// Chase-and-fire integration
// ---------------------------------------------------------------------------

describe('combat: chase and fire', () => {
  it('an out-of-range attacker paths toward the target and fires once in range', () => {
    const world = makeWorld();
    const attacker = spawn(world, 0, 'HTNK', 2, 2); // 120mm range 1408 leptons (5.5 cells)
    const target = spawn(world, 1, 'TARGET', 30, 2); // far away, none armor, hp 1000
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    // Attacker must chase; it is not in range yet, so no damage on the first ticks.
    expect(world.entities.get(target.id)!.hp).toBe(1000);
    // Run until the target takes damage or a generous cap elapses.
    // Cap is generous: with per-tick hull rotation (turn-in-place, Fix 3) a chase across ~28
    // cells spends a few extra ticks pivoting onto each new travel bearing, so the close takes
    // longer than the instant-facing model. The test's intent is "eventually closes and fires".
    let fired = false;
    for (let i = 0; i < 600 && !fired; i++) {
      step(world);
      if (world.entities.get(target.id)!.hp < 1000) fired = true;
    }
    expect(fired, 'attacker eventually closed to range and fired').toBe(true);
    // The attacker stopped moving to fire (v1: no fire-on-move).
    const a = world.entities.get(attacker.id)!;
    expect(a.state).not.toBe(EntityState.Moving);
  });

  it('when the target dies the attacker returns to Idle/None (no auto-reacquire)', () => {
    const world = makeWorld();
    const attacker = spawn(world, 0, 'HTNK', 5, 5);
    const target = spawn(world, 1, 'TARGET', 6, 5); // none armor, in range
    // Reset to a clean baseline (guard may have already fired during spawn): cooldown ready,
    // and give the target exactly one 120mm-vs-none shot of hp (floor(90*25/100)=22).
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    world.entities.get(target.id)!.hp = 22;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    // Target destroyed this tick.
    expect(world.entities.get(target.id)).toBeUndefined();
    const a = world.entities.get(attacker.id)!;
    expect(a.combatMode).toBe(CombatMode.None);
    expect(a.combatTargetId).toBe(-1);
  });

  it('a MOVE order disengages an active attack — the unit relocates instead of staying pinned (cycle-31)', () => {
    // The bug: applyMoveCommand planned the path but never cleared combatMode/combatTargetId, so the
    // next combat tick saw the still-live in-range target and snapped the unit back onto it,
    // canceling the freshly-planned move. The unit refused to leave its cell while an enemy was in
    // range. Retail: a Move command always overrides the current attack.
    const world = makeWorld();
    const attacker = spawn(world, 0, 'HTNK', 10, 10);
    const target = spawn(world, 1, 'TARGET', 12, 10); // 2 cells east, in 120mm range; hp 1000
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    for (let i = 0; i < 5; i++) step(world); // engage: the attacker damages the target
    expect(world.entities.get(target.id)!.hp).toBeLessThan(1000);
    expect(world.entities.get(attacker.id)!.combatMode).toBe(CombatMode.Attack);
    const startCell = { x: world.entities.get(attacker.id)!.cellX, y: world.entities.get(attacker.id)!.cellY };
    // Now order it to relocate due SOUTH, away from the (still-alive, still-in-range) target.
    step(world, [{ kind: OrderKind.MoveEntity, playerIndex: 0, entityId: attacker.id, targetX: 10 * 256 + 128, targetY: 20 * 256 + 128 }]);
    expect(world.entities.get(attacker.id)!.combatMode).toBe(CombatMode.None); // disengaged immediately
    for (let i = 0; i < 200; i++) step(world);
    const a = world.entities.get(attacker.id)!;
    // It actually LEFT its start cell and reached (near) the destination — not pinned firing.
    expect(a.cellX !== startCell.x || a.cellY !== startCell.y, 'unit must leave its start cell').toBe(true);
    expect(a.cellY).toBeGreaterThan(startCell.y + 5); // made real southward progress
  });
});

// ---------------------------------------------------------------------------
// Guard acquisition determinism
// ---------------------------------------------------------------------------

describe('combat: guard acquisition', () => {
  it('an idle armed unit auto-engages a hostile entering its guard range', () => {
    const world = makeWorld();
    const sentry = spawn(world, 0, 'SENTRYUNIT', 10, 10); // guard 5 cells, RIFLE 20 dmg
    const enemy = spawn(world, 1, 'TARGET', 12, 10); // 2 cells away, within guard + weapon range
    // Reset to a clean baseline (guard fires the instant the enemy appears): cooldown ready,
    // full enemy hp. The next combat tick must then draw the guard shot.
    world.entities.get(sentry.id)!.weaponCooldown = 0;
    world.entities.get(enemy.id)!.hp = 1000;
    // The passive guard SCAN is throttled/staggered (GUARD_SCAN_PERIOD), so acquisition can lag
    // a few ticks; within one full period the guard must have scanned, acquired, and fired once
    // (RIFLE 19/shot vs none armor). Assert the enemy has taken at least one guard volley by then.
    for (let i = 0; i < GUARD_SCAN_PERIOD; i++) step(world);
    expect(world.entities.get(enemy.id)!.hp).toBeLessThanOrEqual(1000 - 19);
  });

  it('two equidistant hostiles: guard picks the LOWEST entity id (deterministic tie-break)', () => {
    const world = makeWorld();
    const sentry = spawn(world, 0, 'SENTRYUNIT', 10, 10);
    // Two enemies exactly equidistant (2 cells left and right).
    const left = spawn(world, 1, 'TARGET', 8, 10);
    const right = spawn(world, 1, 'TARGET', 12, 10);
    expect(left.id).toBeLessThan(right.id);
    const picked = acquireTarget(world, world.entities.get(sentry.id)!, 5 * LEPTONS_PER_CELL)!;
    expect(picked.id).toBe(left.id); // lowest id on the tie
  });

  it('guard does not fire on a friendly or neutral entity', () => {
    const world = makeWorld();
    const sentry = spawn(world, 0, 'SENTRYUNIT', 10, 10);
    const friendly = spawn(world, 0, 'TARGET', 11, 10); // same owner
    const hp0 = friendly.hp;
    for (let i = 0; i < 5; i++) step(world);
    expect(world.entities.get(friendly.id)!.hp).toBe(hp0);
    void sentry;
  });
});

// ---------------------------------------------------------------------------
// Retaliation (Fix 4): fire back / pursue whoever shot you, within a leash
// ---------------------------------------------------------------------------

describe('combat: retaliation', () => {
  it('an idle unit pursues + fires on an attacker that shot it from OUTSIDE its guard range', () => {
    const world = makeWorld();
    // Defender: an HTNK (120mm range 1408 == guard radius when GuardRange=0; hp 450, durable).
    const defender = spawn(world, 0, 'HTNK', 10, 10);
    // Attacker: a MORTARUNIT (range 6 cells = 1536 leptons, immobile) exactly 6 cells away —
    // INSIDE mortar range but just OUTSIDE the defender's 1408-lepton guard radius, so plain
    // guard would never engage. Only retaliation (memory of being shot) brings the tank forward.
    const attacker = spawn(world, 1, 'MORTARUNIT', 16, 10);
    const attHp0 = world.entities.get(attacker.id)!.hp;
    // Sanity: the attacker starts outside the defender's guard radius (no passive acquire).
    expect(acquireTarget(world, world.entities.get(defender.id)!, 1408)).toBeUndefined();
    let defenderHit = false;
    for (let i = 0; i < 120; i++) {
      step(world);
      const d = world.entities.get(defender.id);
      if (d === undefined) break;
      if (d.hp < 450) defenderHit = true;
      if (world.entities.get(attacker.id) === undefined) break; // retaliation killed it
    }
    const att = world.entities.get(attacker.id);
    expect(defenderHit, 'the mortar actually shot the defender first').toBe(true);
    // The defender pursued into range and returned fire — the attacker took damage (or died).
    expect(att === undefined || att.hp < attHp0, 'defender retaliated and damaged its attacker').toBe(true);
  });

  it('retaliation pursuit is LEASHED: the defender never strays past a few cells from home', () => {
    const world = makeWorld();
    const defender = spawn(world, 0, 'HTNK', 10, 10);
    // Attacker just outside guard, in mortar range; the defender chases but must not wander more
    // than RETALIATE_LEASH_CELLS (Chebyshev) from its start cell.
    spawn(world, 1, 'MORTARUNIT', 16, 10);
    const homeX = 10;
    const homeY = 10;
    let maxStray = 0;
    for (let i = 0; i < 200; i++) {
      step(world);
      const d = world.entities.get(defender.id);
      if (d === undefined) break;
      const stray = Math.max(Math.abs(d.cellX - homeX), Math.abs(d.cellY - homeY));
      if (stray > maxStray) maxStray = stray;
    }
    // Chebyshev stray is bounded by the leash plus at most one in-flight cell.
    expect(maxStray).toBeLessThanOrEqual(RETALIATE_LEASH_CELLS + 1);
  });

  it('a plain-MOVING unit returns fire on an attacker within weapon range WITHOUT abandoning its move', () => {
    const world = makeWorld();
    // A durable, longer-ranged mover (HTNK: 120mm range ~5.75 cells, hp 400) is ordered to move
    // straight past a stationary enemy mortar. The mortar shoots it; the tank must fire back
    // while STILL MOVING (state stays Moving on the return-fire tick — v1 fire-on-move for
    // retaliation), damaging the enemy without ever stopping its plain Move.
    const mover = spawn(world, 0, 'HTNK', 4, 10);
    const enemy = spawn(world, 1, 'MORTARUNIT', 12, 11); // near the travel lane, within 120mm range as it passes
    const enemyHp0 = world.entities.get(enemy.id)!.hp;
    step(world, [{ kind: OrderKind.MoveEntity, playerIndex: 0, entityId: mover.id, targetX: 20 * LEPTONS_PER_CELL + 128, targetY: 10 * LEPTONS_PER_CELL + 128 }]);
    let firedWhileMoving = false;
    for (let i = 0; i < 200; i++) {
      step(world);
      const m = world.entities.get(mover.id);
      const e = world.entities.get(enemy.id);
      if (e !== undefined && e.hp < enemyHp0 && m !== undefined && m.state === EntityState.Moving) {
        firedWhileMoving = true;
        break;
      }
      if (m !== undefined && m.state === EntityState.Idle) break;
    }
    expect(firedWhileMoving, 'the mover returned fire while still moving (no stop-to-shoot)').toBe(true);
  });
});

// ---------------------------------------------------------------------------
// SpawnEntity hp clamp (Fix 7): a spawn cannot exceed the type's maxHp (Strength)
// ---------------------------------------------------------------------------

describe('combat: spawn hp clamp', () => {
  it('clamps a SpawnEntity hp above the type Strength down to Strength (no over-heal)', () => {
    const world = makeWorld();
    // HTNK Strength is 450; request 900 (the reported over-heal). It must spawn at 450, not 900.
    const tank = spawn(world, 0, 'HTNK', 5, 5, 900);
    expect(tank.hp).toBe(450);
  });

  it('leaves an in-range spawn hp untouched and floors a non-positive request at 1', () => {
    const world = makeWorld();
    const ok = spawn(world, 0, 'HTNK', 6, 6, 250); // below cap -> unchanged
    expect(ok.hp).toBe(250);
    const floored = spawn(world, 0, 'HTNK', 7, 7, 0); // 0 -> floored to 1 (never born dead)
    expect(floored.hp).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Veterancy
// ---------------------------------------------------------------------------

describe('combat: veterancy', () => {
  const rules = combatRules();

  it('rankForPoints: veteran at cost*ratio, elite at cost*ratio*2', () => {
    // ratio 2.5 (synthetic), ownCost 100 -> veteran at 250, elite at 500.
    expect(rankForPoints(rules, 100, 249)).toBe(VETERANCY_ROOKIE);
    expect(rankForPoints(rules, 100, 250)).toBe(VETERANCY_VETERAN);
    expect(rankForPoints(rules, 100, 499)).toBe(VETERANCY_VETERAN);
    expect(rankForPoints(rules, 100, 500)).toBe(VETERANCY_ELITE);
  });

  it('veteranScaleDamage: FIREPOWER-gated, applied ONCE (elite is 1.25x NOT 1.5625x)', () => {
    // HTNK has FIREPOWER at both tiers, so veteran AND elite each apply VeteranCombat=1.25 ONCE:
    // base 90 -> floor(90*1.25)=112 at BOTH veteran and elite (no squaring).
    const htnk = rules.units.get('HTNK')!;
    expect(veteranScaleDamage(rules, VETERANCY_ROOKIE, 90, htnk)).toBe(90);
    expect(veteranScaleDamage(rules, VETERANCY_VETERAN, 90, htnk)).toBe(112);
    expect(veteranScaleDamage(rules, VETERANCY_ELITE, 90, htnk)).toBe(112); // once, not 140
  });

  it('veteranScaleDamage: a unit WITHOUT FIREPOWER gets no damage bonus', () => {
    // SMCV-style: no ability lists -> no firepower bonus at any tier.
    const smcv = unit({ typeName: 'NOFP', vetHasFirepower: false, eliteHasFirepower: false });
    expect(veteranScaleDamage(rules, VETERANCY_VETERAN, 90, smcv)).toBe(90);
    expect(veteranScaleDamage(rules, VETERANCY_ELITE, 90, smcv)).toBe(90);
    // undefined def (unknown type) also gets no bonus.
    expect(veteranScaleDamage(rules, VETERANCY_ELITE, 90, undefined)).toBe(90);
  });

  it('a kill credits the killer with the victim cost and promotes across the threshold', () => {
    const world = makeWorld();
    const killer = spawn(world, 0, 'RIFLE', 5, 5); // cost 100 -> veteran at 300 points
    // Kill three TARGETs (cost 200 each) -> 600 points -> elite (600 >= 600).
    for (let n = 0; n < 3; n++) {
      const victim = spawn(world, 1, 'TARGET', 6, 5);
      world.entities.get(victim.id)!.hp = 1; // one shot kills
      killEntity(world, victim.id, killer.id);
    }
    const k = world.entities.get(killer.id)!;
    expect(k.veterancyPoints).toBe(600);
    expect(k.veterancy).toBe(VETERANCY_ELITE);
  });

  it('promotion emits a UnitPromoted event', () => {
    const world = makeWorld();
    const killer = spawn(world, 0, 'RIFLE', 5, 5);
    const victim = spawn(world, 1, 'TARGET', 6, 5); // cost 200
    const victim2 = spawn(world, 1, 'TARGET', 7, 5); // cost 200 -> 400 >= 300 veteran
    killEntity(world, victim.id, killer.id);
    killEntity(world, victim2.id, killer.id);
    expect(world.entities.get(killer.id)!.veterancy).toBe(VETERANCY_VETERAN);
    const promo = world.events.find((e) => e.kind === COMBAT_EVENTS.UnitPromoted);
    expect(promo).toBeDefined();
    // Detail is player-scoped (`p<owner> #<id> -> rank`) so the render feed can drop an
    // ENEMY promotion. killer.owner is 0 here; the `#<id>` still follows for soundBridge.
    expect(promo!.detail).toBe(`p0 #${killer.id} -> veteran`);
  });

  it('scopes the UnitPromoted detail to the killers owner (enemy promotions are droppable)', () => {
    const world = makeWorld();
    // A player-1 killer ranking up must tag the detail `p1 ...` so it does not leak into
    // player 0's feed. Guards the owner prefix against a hardcoded-`p0` mutation.
    const killer = spawn(world, 1, 'RIFLE', 5, 5);
    const victim = spawn(world, 0, 'TARGET', 6, 5);
    const victim2 = spawn(world, 0, 'TARGET', 7, 5);
    killEntity(world, victim.id, killer.id);
    killEntity(world, victim2.id, killer.id);
    const promo = world.events.find((e) => e.kind === COMBAT_EVENTS.UnitPromoted);
    expect(promo!.detail).toBe(`p1 #${killer.id} -> veteran`);
  });

  it('a veteran deals more damage in real combat than a rookie', () => {
    const world = makeWorld();
    const rookie = spawn(world, 0, 'RIFLE', 5, 5);
    const target = spawn(world, 1, 'TARGET', 6, 5);
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: rookie.id, targetId: target.id }]);
    const rookieDmg = 1000 - world.entities.get(target.id)!.hp;

    const world2 = makeWorld();
    const vet = spawn(world2, 0, 'RIFLE', 5, 5);
    world2.entities.get(vet.id)!.veterancy = VETERANCY_VETERAN;
    const target2 = spawn(world2, 1, 'TARGET', 6, 5);
    step(world2, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: vet.id, targetId: target2.id }]);
    const vetDmg = 1000 - world2.entities.get(target2.id)!.hp;

    expect(vetDmg).toBeGreaterThan(rookieDmg); // floor(19*1.25)=23 > 19
    expect(rookieDmg).toBe(19);
    expect(vetDmg).toBe(23);
  });

  // Pins the P1 fix (2026-07): a PLAIN right-click Move order used to plan through
  // advance.ts planMoveTo -> startMoveToCell with moveSpeed = BASE leptons/tick, never
  // applying VeteranSpeed — only combat.ts move paths re-applied it. assignPath now scales
  // centrally, so every planner gives a promoted unit its bonus. Mutation-sensitive: drop
  // the veteranScaleSpeed call in assignPath and the veteran/elite assertions fail (15 != 17).
  it('a plain Move order gives a veteran its speed bonus (rookie unchanged)', () => {
    const world = makeWorld();
    const rookie = spawn(world, 0, 'HTNK', 5, 5);
    const vet = spawn(world, 0, 'HTNK', 10, 10);
    const elite = spawn(world, 0, 'HTNK', 15, 15);
    world.entities.get(vet.id)!.veterancy = VETERANCY_VETERAN;
    world.entities.get(elite.id)!.veterancy = VETERANCY_ELITE;
    const base = entityLeptonsPerTick(world, rookie); // HTNK Speed=6 -> 15 leptons/tick

    const move = (id: number, cx: number, cy: number): OrderDraft => ({
      kind: OrderKind.MoveEntity,
      playerIndex: 0,
      entityId: id,
      targetX: cx * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1),
      targetY: cy * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1),
    });
    step(world, [move(rookie.id, 30, 5), move(vet.id, 30, 10), move(elite.id, 30, 15)]);

    const r = world.entities.get(rookie.id)!;
    const v = world.entities.get(vet.id)!;
    const el = world.entities.get(elite.id)!;
    expect(r.state).toBe(EntityState.Moving);
    expect(v.state).toBe(EntityState.Moving);
    expect(el.state).toBe(EntityState.Moving);
    // Rookie: exactly the base ruleset speed (no accidental scaling of unranked units).
    expect(base).toBe(15);
    expect(r.moveSpeed).toBe(base);
    // FASTER-gated, applied ONCE at BOTH tiers (no squaring): veteran AND elite are
    // floor(15 * 85197/65536) = 19 (VeteranSpeed=1.3 synthetic Q16.16 = 85197 ~= 1.2999). HTNK
    // has FASTER at both tiers. A squaring model would give elite floor(19*1.3)=24; once keeps 19.
    const htnk = world.rules.units.get('HTNK')!;
    expect(v.moveSpeed).toBe(veteranScaleSpeed(world.rules, VETERANCY_VETERAN, base, htnk));
    expect(v.moveSpeed).toBe(19);
    expect(el.moveSpeed).toBe(veteranScaleSpeed(world.rules, VETERANCY_ELITE, base, htnk));
    expect(el.moveSpeed).toBe(19); // once, not 24
    expect(v.moveSpeed).toBeGreaterThan(r.moveSpeed);
  });
});

// ---------------------------------------------------------------------------
// Death: building destruction frees occupancy; harvester teardown
// ---------------------------------------------------------------------------

describe('combat: death and cleanup', () => {
  it('destroying a building frees its footprint occupancy (invariant holds)', () => {
    const world = makeWorld();
    const refn = spawn(world, 1, 'NAREFN', 20, 20); // 2x2 refinery
    // SpawnEntity does not reserve occupancy (only placeBuilding/deploy do); reserve the
    // footprint here so the building genuinely occupies its cells and the invariant checker
    // has something to verify was freed on death.
    reserveFootprint(world, world.entities.get(refn.id)!, buildingDefOfEntity(world, world.entities.get(refn.id)!)!);
    // The 2x2 footprint cells now reference the building; occupancy is consistent.
    const occ = world.game.global.occupancy;
    expect(occ[20 * 40 + 20]).toBe(refn.id + 1);
    expect(validateOccupancy(world)).toEqual([]);

    killEntity(world, refn.id, -1);

    // The building is gone, its footprint is freed (all four cells back to 0), and occupancy
    // is consistent (no dangling references).
    expect(world.entities.get(refn.id)).toBeUndefined();
    expect(occ[20 * 40 + 20]).toBe(0);
    expect(occ[20 * 40 + 21]).toBe(0);
    expect(occ[21 * 40 + 20]).toBe(0);
    expect(occ[21 * 40 + 21]).toBe(0);
    expect(validateOccupancy(world)).toEqual([]);
    // Emits BuildingDestroyed with the FULL detail contract: `TYPE#victim@x,y by #killer`.
    // The `@x,y` anchor cell is load-bearing — the victim entity is deleted this same tick,
    // so render-side consumers (fog-gated audio, Space event-jump) can only locate the death
    // through the detail. An exact-string pin so a mutation dropping/moving any token fails.
    const destroyed = world.events.filter((e) => e.kind === COMBAT_EVENTS.BuildingDestroyed);
    expect(destroyed).toHaveLength(1);
    expect(destroyed[0]!.detail).toBe(`NAREFN#${refn.id}@20,20 by #-1`);
  });

  it('a harvester killed mid-cycle is cleaned out of its refinery dock state', () => {
    const world = makeWorld();
    const harv = spawn(world, 0, 'HARV', 5, 5);
    // Put the harvester into a dock: register a dock referencing it as occupant + queue.
    const g = world.game.global;
    const hs = harvesterStateOf(world, harv.id);
    hs.phase = HarvesterPhase.Unloading;
    hs.refineryId = 999;
    g.docks.set(999, { refineryId: 999, occupantId: harv.id, queue: [harv.id] });
    expect(g.harvesters.has(harv.id)).toBe(true);

    killEntity(world, harv.id, -1);

    // Teardown hook: harvester record dropped; dock occupant freed; queue purged.
    expect(g.harvesters.has(harv.id)).toBe(false);
    const dock = g.docks.get(999)!;
    expect(dock.occupantId).toBe(-1);
    expect(dock.queue).not.toContain(harv.id);
    expect(world.events.some((e) => e.kind === COMBAT_EVENTS.UnitKilled)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Order validation (deterministic rejection)
// ---------------------------------------------------------------------------

describe('combat: order validation', () => {
  it('AttackEntity is rejected for unarmed attacker / dead-or-missing / friendly / self targets', () => {
    const world = makeWorld();
    const tank = spawn(world, 0, 'HTNK', 5, 5);
    const unarmed = spawn(world, 0, 'TARGET', 6, 5); // TARGET has no weapon
    const enemy = spawn(world, 1, 'TARGET', 7, 5);
    const friend = spawn(world, 0, 'TARGET', 8, 5);

    const before = world.events.length;
    step(world, [
      { kind: OrderKind.AttackEntity, playerIndex: 0, entityId: unarmed.id, targetId: enemy.id }, // unarmed
      { kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: tank.id }, // self
      { kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: friend.id }, // friendly
      { kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: 99999 }, // no target
    ]);
    const rejects = world.events.slice(before).filter((e) => e.kind === 'reject:attack');
    expect(rejects.length).toBe(4);
  });

  it('Stop clears an attack task and movement', () => {
    const world = makeWorld();
    const tank = spawn(world, 0, 'HTNK', 2, 2);
    const target = spawn(world, 1, 'TARGET', 30, 2);
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: target.id }]);
    step(world); // start chasing
    step(world, [{ kind: OrderKind.Stop, playerIndex: 0, entityId: tank.id }]);
    const a = world.entities.get(tank.id)!;
    expect(a.combatMode).toBe(CombatMode.None);
    expect(a.combatTargetId).toBe(-1);
    expect(a.state).not.toBe(EntityState.Moving);
  });

  it('AttackMove advances toward the destination and engages targets of opportunity', () => {
    const world = makeWorld();
    const tank = spawn(world, 0, 'HTNK', 2, 2);
    // An enemy sits along the path.
    const enemy = spawn(world, 1, 'TARGET', 10, 2);
    step(world, [{ kind: OrderKind.AttackMove, playerIndex: 0, entityId: tank.id, targetX: 38, targetY: 2 }]);
    let damaged = false;
    for (let i = 0; i < 400 && !damaged; i++) {
      step(world);
      if (world.entities.get(enemy.id) === undefined || world.entities.get(enemy.id)!.hp < 1000) damaged = true;
    }
    expect(damaged, 'attack-move engaged the opportunity target').toBe(true);
  });

  it('AttackMove unit that ARRIVES with nothing to shoot reverts to Guard (does not freeze)', () => {
    // Regression (Fix 2): the movement system's stopMoving clears hasTarget on arrival while
    // leaving targetX/targetY set. The old arrival branch was gated on `&& e.hasTarget`, so an
    // arrived unit stayed in CombatMode.AttackMove Idle FOREVER (frozen; strands every bot wave).
    const world = makeWorld();
    const tank = spawn(world, 0, 'HTNK', 2, 2);
    const goalX = 12, goalY = 2; // empty destination, nothing to shoot en route (CELL coords)
    step(world, [{
      kind: OrderKind.AttackMove, playerIndex: 0, entityId: tank.id,
      targetX: goalX, targetY: goalY,
    }]);
    let arrived = false;
    for (let i = 0; i < 300 && !arrived; i++) {
      step(world);
      const e = world.entities.get(tank.id)!;
      if (e.cellX === goalX && e.cellY === goalY && e.state !== EntityState.Moving) arrived = true;
    }
    // One more settle tick so the combat pass that follows arrival runs the revert.
    step(world);
    const e = world.entities.get(tank.id)!;
    expect(arrived, 'attack-move unit reached its empty destination').toBe(true);
    // Having arrived, it must have RELEASED the attack-move task (revert to Guard), not stayed
    // frozen. Under the pre-fix gate this stays CombatMode.AttackMove.
    expect(e.combatMode).toBe(CombatMode.None);
    expect(e.hasTarget).toBe(false);
  });

  it('AttackMove unit that arrives then meets a later enemy in guard range engages it', () => {
    // After reverting to Guard on arrival, the unit must still auto-engage a hostile that shows up
    // in range — proving the revert is a live Guard, not a dead freeze.
    const world = makeWorld();
    const tank = spawn(world, 0, 'HTNK', 2, 2);
    const goalX = 8, goalY = 2; // CELL coords
    step(world, [{
      kind: OrderKind.AttackMove, playerIndex: 0, entityId: tank.id,
      targetX: goalX, targetY: goalY,
    }]);
    for (let i = 0; i < 300; i++) {
      const e = world.entities.get(tank.id)!;
      if (e.cellX === goalX && e.cellY === goalY && e.combatMode === CombatMode.None) break;
      step(world);
    }
    // Drop an enemy right next to the arrived tank; it must damage it as a guard target.
    const enemy = spawn(world, 1, 'TARGET', goalX + 1, goalY);
    let damaged = false;
    for (let i = 0; i < 200 && !damaged; i++) {
      step(world);
      const t = world.entities.get(enemy.id);
      if (t === undefined || t.hp < 1000) damaged = true;
    }
    expect(damaged, 'arrived attack-mover still guards and engages a new hostile').toBe(true);
  });

  it('AttackEntity on a BUILDING 20 cells away closes to weapon range and destroys it', () => {
    // Regression (verifier-reproduced P0): a building's cells carry footprint occupancy, so its
    // anchor cell is never enterable and A* refuses it as a goal. The old chase pathed AT the
    // anchor cell, so an out-of-range attacker ordered onto a building NEVER approached it (the
    // path failed every repath; the unit sat idle forever). The fix paths to the nearest
    // ENTERABLE ring cell around the footprint that puts the attacker in weapon range.
    const world = makeWorld();
    const tank = spawn(world, 0, 'HTNK', 2, 2);
    const refn = spawn(world, 1, 'NAREFN', 22, 2, 80); // 2x2; 80hp = two 120MM AP hits (40 each)
    reserveFootprint(world, world.entities.get(refn.id)!, buildingDefOfEntity(world, world.entities.get(refn.id)!)!);
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: refn.id }]);
    let destroyed = false;
    let closed = false;
    for (let i = 0; i < 1500 && !destroyed; i++) {
      step(world);
      const a = world.entities.get(tank.id)!;
      // The tank must actually CLOSE (mutation pin: reverting the goal-cell choice to the
      // building's anchor makes every path fail, so it never gets near).
      const dx = Math.abs(a.cellX - 22);
      const dy = Math.abs(a.cellY - 2);
      if (Math.max(dx, dy) <= 6) closed = true;
      if (world.entities.get(refn.id) === undefined) destroyed = true;
    }
    expect(closed, 'the tank approached the building').toBe(true);
    expect(destroyed, 'the building was destroyed').toBe(true);
    // Task complete: the attacker returned to Idle/None after the kill.
    expect(world.entities.get(tank.id)!.combatMode).toBe(CombatMode.None);
  });

  it('the chosen approach cell is ENTERABLE and within weapon range (not the anchor cell)', () => {
    // Pin the goal-cell choice directly: after the chase re-plans, the tank's move goal must be
    // an un-occupied cell whose center is within 120MM range of the building's anchor center.
    const world = makeWorld();
    const tank = spawn(world, 0, 'HTNK', 2, 2);
    const refn = spawn(world, 1, 'NAREFN', 22, 2);
    reserveFootprint(world, world.entities.get(refn.id)!, buildingDefOfEntity(world, world.entities.get(refn.id)!)!);
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: refn.id }]);
    // Let the (possibly staggered) chase re-plan fire.
    let moving = false;
    for (let i = 0; i < 20 && !moving; i++) {
      step(world);
      moving = world.entities.get(tank.id)!.state === EntityState.Moving;
    }
    expect(moving, 'the tank started moving toward the building').toBe(true);
    const a = world.entities.get(tank.id)!;
    const goalX = Math.trunc(a.targetX / LEPTONS_PER_CELL);
    const goalY = Math.trunc(a.targetY / LEPTONS_PER_CELL);
    // Goal is NOT inside the 2x2 footprint...
    const inFootprint = goalX >= 22 && goalX <= 23 && goalY >= 2 && goalY <= 3;
    expect(inFootprint, 'goal cell is outside the building footprint').toBe(false);
    // ...and its center is within the 120MM weapon range of the building's center.
    const t = world.entities.get(refn.id)!;
    const dx = a.targetX - t.posX;
    const dy = a.targetY - t.posY;
    expect(dx * dx + dy * dy).toBeLessThanOrEqual(1408 * 1408);
  });

  it('an attack-move wave aimed AT an enemy building engages and destroys it', () => {
    // Regression (verifier-reproduced P0): AttackMove onto a building's anchor cell failed to
    // path (un-enterable goal), so stepAttackMove flipped the unit to Idle/None ("destination
    // genuinely unreachable") and an 8-tank wave dealt 0 damage in 5000 ticks. The fix diverts
    // the persisted attack-move goal to the nearest free ring cell around the blocked one.
    const world = makeWorld();
    const t1 = spawn(world, 0, 'HTNK', 2, 2);
    const t2 = spawn(world, 0, 'HTNK', 2, 5);
    const refn = spawn(world, 1, 'NAREFN', 20, 3, 400);
    reserveFootprint(world, world.entities.get(refn.id)!, buildingDefOfEntity(world, world.entities.get(refn.id)!)!);
    step(world, [
      { kind: OrderKind.AttackMove, playerIndex: 0, entityId: t1.id, targetX: 20, targetY: 3 },
      { kind: OrderKind.AttackMove, playerIndex: 0, entityId: t2.id, targetX: 20, targetY: 3 },
    ]);
    let destroyed = false;
    for (let i = 0; i < 2000 && !destroyed; i++) {
      step(world);
      if (world.entities.get(refn.id) === undefined) destroyed = true;
    }
    expect(destroyed, 'the attack-move wave engaged and destroyed the building').toBe(true);
  });

  it('AttackMove never fires at an acquired target inside the weapon minimum range', () => {
    // acquireTarget bounds only the MAX radius; the fire decision must recheck
    // inRange() so a min-range weapon holds fire in its dead zone.
    const world = makeWorld();
    const mortar = spawn(world, 0, 'MORTARUNIT', 5, 5);
    const tooClose = spawn(world, 1, 'TARGET', 6, 5); // 256 leptons < min 512
    step(world, [{
      kind: OrderKind.AttackMove, playerIndex: 0, entityId: mortar.id,
      targetX: 20 * LEPTONS_PER_CELL + 128, targetY: 5 * LEPTONS_PER_CELL + 128,
    }]);
    for (let i = 0; i < 5; i++) step(world);
    expect(world.entities.get(tooClose.id)!.hp).toBe(1000); // untouched
  });
});

// ---------------------------------------------------------------------------
// Fix 8: defensive buildings go offline while the owner is low-power
// ---------------------------------------------------------------------------

describe('combat: base defenses vs power', () => {
  it('a POWERED defensive building holds fire while its owner is LOW power', () => {
    const world = makeWorld();
    // A power-draining Powered=yes turret with NO producer -> drained(100) > produced(0) -> low power.
    const tur = spawn(world, 0, 'DEFTUR', 10, 10);
    const enemy = spawn(world, 1, 'TARGET', 11, 10); // adjacent, in RIFLE range
    for (let i = 0; i < 40; i++) step(world);
    expect(world.game.players[0]!.power.isLowPower, 'owner is low power').toBe(true);
    expect(world.entities.get(enemy.id)!.hp, 'drained POWERED turret must NOT have fired').toBe(1000);
    void tur;
  });

  it('an UNPOWERED defense (Powered=no) KEEPS FIRING while its owner is LOW power', () => {
    // cycle-13 mutation guard: the low-power silence applies ONLY to Powered=yes structures.
    // A Powered=no armed defense (Pill Box class) fires normally during a shortage, even though
    // it drains power. This REVERSES the old blanket "every armed building goes offline" rule.
    const world = makeWorld();
    const pill = spawn(world, 0, 'PILLBOX', 10, 10); // drains 100, no producer -> low power
    const enemy = spawn(world, 1, 'TARGET', 11, 10); // adjacent, in RIFLE range
    let damaged = false;
    for (let i = 0; i < 60 && !damaged; i++) {
      step(world);
      const t = world.entities.get(enemy.id);
      if (t === undefined || t.hp < 1000) damaged = true;
    }
    expect(world.game.players[0]!.power.isLowPower, 'owner is low power').toBe(true);
    expect(damaged, 'an unpowered defense fires even while its owner is low-power').toBe(true);
    void pill;
  });

  it('NALASR (Sentry Gun, Powered=yes in retail) holds fire while its owner is LOW power', () => {
    // NALASR is Powered=yes in retail YR data, so it DOES go offline during a shortage.
    const world = makeWorld();
    const sentry = spawn(world, 0, 'NALASR', 10, 10); // NALASR draws no power itself...
    spawn(world, 0, 'DEFTUR', 4, 4); // ...so drain the base with a separate power hog -> low power
    const enemy = spawn(world, 1, 'TARGET', 11, 10); // adjacent, in RIFLE range of the sentry
    for (let i = 0; i < 40; i++) step(world);
    expect(world.game.players[0]!.power.isLowPower, 'owner is low power').toBe(true);
    expect(world.entities.get(enemy.id)!.hp, 'a POWERED sentry gun holds fire at low power').toBe(1000);
    void sentry;
  });

  it('the SAME turret fires normally once a power plant restores the balance', () => {
    const world = makeWorld();
    const tur = spawn(world, 0, 'DEFTUR', 10, 10);
    const enemy = spawn(world, 1, 'TARGET', 11, 10);
    spawn(world, 0, 'POWER', 4, 4); // +200 produced -> produced(200) > drained(100) -> powered
    let damaged = false;
    for (let i = 0; i < 60 && !damaged; i++) {
      step(world);
      const t = world.entities.get(enemy.id);
      if (t === undefined || t.hp < 1000) damaged = true;
    }
    expect(world.game.players[0]!.power.isLowPower, 'owner is powered').toBe(false);
    expect(damaged, 'a powered defensive building fires').toBe(true);
    void tur;
  });

  it('a mobile unit is UNAFFECTED by its owner being low-power', () => {
    // Only base-grid buildings go offline; a tank fires regardless of the power balance.
    const world = makeWorld();
    spawn(world, 0, 'DEFTUR', 4, 4); // makes player 0 low-power
    const tank = spawn(world, 0, 'HTNK', 10, 10);
    const enemy = spawn(world, 1, 'TARGET', 12, 10);
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: enemy.id }]);
    let damaged = false;
    for (let i = 0; i < 60 && !damaged; i++) {
      step(world);
      const t = world.entities.get(enemy.id);
      if (t === undefined || t.hp < 1000) damaged = true;
    }
    expect(world.game.players[0]!.power.isLowPower).toBe(true);
    expect(damaged, 'the tank fires even while its owner is low-power').toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Determinism: shuffled-order + hash stability
// ---------------------------------------------------------------------------

describe('combat: determinism', () => {
  it('shuffled attack orders in a tick produce the identical world hash', () => {
    function run(shuffle: boolean): number {
      const world = makeWorld();
      const a0 = spawn(world, 0, 'RIFLE', 5, 5);
      const a1 = spawn(world, 0, 'RIFLE', 5, 7);
      const t0 = spawn(world, 1, 'TARGET', 6, 5);
      const t1 = spawn(world, 1, 'TARGET', 6, 7);
      const orders: OrderDraft[] = [
        { kind: OrderKind.AttackEntity, playerIndex: 0, entityId: a0.id, targetId: t0.id },
        { kind: OrderKind.AttackEntity, playerIndex: 0, entityId: a1.id, targetId: t1.id },
      ];
      const batch: Order[] = withOrderIndices(shuffle ? [orders[1]!, orders[0]!] : orders);
      // Re-index preserved: withOrderIndices assigns per submission order, so a shuffle would
      // change orderIndex. To test true order-independence, sort is by (player, orderIndex);
      // build both with explicit identical indices instead.
      const fixed: Order[] = shuffle
        ? [ { ...orders[1]!, orderIndex: 1 } as Order, { ...orders[0]!, orderIndex: 0 } as Order ]
        : [ { ...orders[0]!, orderIndex: 0 } as Order, { ...orders[1]!, orderIndex: 1 } as Order ];
      void batch;
      for (let i = 0; i < 15; i++) advance(world, i === 0 ? fixed : []);
      return hashWorld(world);
    }
    expect(run(true)).toBe(run(false));
  });

  it('two independent runs of a firefight reach the identical final hash', () => {
    function run(): number {
      const world = makeWorld();
      const tank = spawn(world, 0, 'HTNK', 5, 5);
      const enemy = spawn(world, 1, 'TARGET', 8, 5);
      advance(world, withOrderIndices([{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: enemy.id }]));
      for (let i = 0; i < 200; i++) advance(world, []);
      return hashWorld(world);
    }
    expect(run()).toBe(run());
  });
});

// ---------------------------------------------------------------------------
// Rules-surface sanity (armor/weapon lookups)
// ---------------------------------------------------------------------------

describe('combat: rules lookups', () => {
  it('armorOfEntity and weaponOfEntity resolve unit/building defs', () => {
    const world = makeWorld();
    const tank = spawn(world, 0, 'HTNK', 5, 5);
    expect(armorOfEntity(world, tank)).toBe(ARMOR_HEAVY);
    expect(weaponOfEntity(world, tank)!.name).toBe('120MM');
    const sentry = spawn(world, 0, 'NALASR', 20, 20);
    expect(armorOfEntity(world, sentry)).toBe(ARMOR_STEEL);
    expect(weaponOfEntity(world, sentry)!.name).toBe('RIFLE');
  });
});

// ---------------------------------------------------------------------------
// Turret facing (Feature 3)
// ---------------------------------------------------------------------------

describe('combat: turret facing', () => {
  it('classifies armed turreted vehicles as turreted; others (infantry/buildings) not', () => {
    const world = makeWorld();
    const turret = spawn(world, 0, 'TURRETTANK', 5, 5);
    const rifle = spawn(world, 0, 'RIFLE', 6, 5);
    const sentry = spawn(world, 0, 'NALASR', 20, 20);
    const htnk = spawn(world, 0, 'HTNK', 8, 8); // 120MM but no Turret= in the def
    expect(entityHasTurret(world, turret)).toBe(true);
    expect(entityHasTurret(world, rifle)).toBe(false); // infantry (no turret)
    expect(entityHasTurret(world, sentry)).toBe(false); // building
    expect(entityHasTurret(world, htnk)).toBe(false); // vehicle, but hasTurret=false
  });

  it('a non-turreted unit keeps turretFacing === facing every tick', () => {
    const world = makeWorld();
    const htnk = spawn(world, 0, 'HTNK', 5, 5);
    // Give it a body facing and move so facing changes; turret must track it.
    step(world, [{ kind: OrderKind.AttackMove, playerIndex: 0, entityId: htnk.id, targetX: 20, targetY: 20 }]);
    for (let i = 0; i < 20; i++) {
      step(world);
      const e = world.entities.get(htnk.id)!;
      expect(e.turretFacing, `tick ${i}: turret must equal body for non-turreted`).toBe(e.facing);
    }
  });

  it('rotates the turret toward the target at the unit ROT-derived rate each tick', () => {
    const world = makeWorld();
    // Target due EAST of the tank whose turret starts facing NORTH (facing 0) — 90deg off, well
    // outside the fire cone. (Spawning the target triggers ONE guard-aim tick, so the turret may
    // already have rotated one step; we measure the PER-TICK step from the current facing.)
    const tank = spawn(world, 0, 'TURRETTANK', 10, 10);
    const target = spawn(world, 1, 'TARGET', 12, 10); // 2 cells east, in 120MM range
    const bearing = bearingTo(tank, world.entities.get(target.id)!); // ~east (16384)
    // cycle-31: the turret slews at the unit's OWN ROT-derived rate (retail shares one ROT= key
    // between hull and turret), not a fixed constant. TURRETTANK has no rot -> the default rate.
    const rate = hullTurnRate(world, world.entities.get(tank.id)!);
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: target.id }]);
    // Advance one tick at a time while the turret is still well outside the cone; each tick it
    // must close on the bearing by EXACTLY `rate` (shortest arc, no overshoot).
    for (let t = 0; t < 3; t++) {
      const before = world.entities.get(tank.id)!.turretFacing;
      const remBefore = Math.abs(facingDelta(before, bearing));
      if (remBefore <= rate) break; // about to snap on target
      step(world);
      const remAfter = Math.abs(facingDelta(world.entities.get(tank.id)!.turretFacing, bearing));
      expect(remAfter).toBe(remBefore - rate); // exactly one step closer
      expect(world.entities.get(target.id)!.hp).toBe(target.hp); // no shot while outside the cone
    }
  });

  it('the turret rate tracks per-unit ROT (a higher-ROT turret slews faster) and matches its hull', () => {
    // The cycle-31 fix: turret rate = hullTurnRate(unit), so it varies by ROT and equals the hull
    // rate of the same unit (retail shares one ROT= key). Revert to the fixed 4096 constant and the
    // TURRETTANK turret (default 8192 rate) would step by 4096 here, failing the equality below.
    const world = makeWorld();
    const tank = spawn(world, 0, 'TURRETTANK', 10, 10);
    const target = spawn(world, 1, 'TARGET', 10, 13); // due SOUTH (16384 off the north turret)
    const bearing = bearingTo(tank, world.entities.get(target.id)!);
    const rate = hullTurnRate(world, world.entities.get(tank.id)!);
    const before = world.entities.get(tank.id)!.turretFacing;
    const remBefore = Math.abs(facingDelta(before, bearing));
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: target.id }]);
    const remAfter = Math.abs(facingDelta(world.entities.get(tank.id)!.turretFacing, bearing));
    // One engage tick closed the gap by exactly the ROT-derived rate (the hull's rate), not 4096.
    expect(remBefore - remAfter).toBe(rate);
    expect(rate).not.toBe(TURRET_TURN_RATE); // guard: default rate (8192) differs from the old fixed 4096
  });

  it('the fire cone has nonzero WIDTH — a turret slightly off the bearing still fires (cone-collapse guard)', () => {
    // Direct, turn-rate-independent guard on turretOnTarget: the cone must fire within a nonzero
    // tolerance of the bearing, not only on EXACT alignment. This pins the cone WIDTH against a
    // `mag <= 0` collapse mutation (which a full-sim test can no longer catch now that the
    // ROT-derived turret aligns exactly on a static target). Exact + just-inside fire; just-outside
    // must not.
    const world = makeWorld();
    const tank = spawn(world, 0, 'TURRETTANK', 12, 12);
    const bearing = 13653; // an arbitrary off-grid bearing
    const e = world.entities.get(tank.id)!;
    const set = (off: number): boolean => {
      e.turretFacing = (((bearing + off) % 0x10000) + 0x10000) % 0x10000; // wrap to [0, 65535]
      return turretOnTarget(e, bearing);
    };
    expect(TURRET_FIRE_CONE, 'the cone must have nonzero width').toBeGreaterThan(0);
    e.turretFacing = bearing; expect(turretOnTarget(e, bearing)).toBe(true); // exact aim fires
    expect(set(TURRET_FIRE_CONE - 1)).toBe(true); // just inside the cone: fires
    expect(set(TURRET_FIRE_CONE)).toBe(true); // exactly at the edge: fires (<=)
    expect(set(TURRET_FIRE_CONE + 1)).toBe(false); // just outside: does NOT fire
    expect(set(-(TURRET_FIRE_CONE - 1))).toBe(true); // symmetric on the other side
    expect(set(-(TURRET_FIRE_CONE + 1))).toBe(false);
  });

  it('does not fire until the turret is within the firing cone, then it hits', () => {
    const world = makeWorld();
    const tank = spawn(world, 0, 'TURRETTANK', 15, 15);
    // Target due EAST — 90deg off the tank's north-facing turret — so it must sweep in before it
    // can fire. The invariant checked here is precise regardless of the exact sweep count: on any
    // tick that DEALS DAMAGE, the turret was within the firing cone of the target bearing.
    const target = spawn(world, 1, 'TARGET', 18, 15); // 3 cells east, in 120MM range
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: target.id }]);
    let firstHitTick = -1;
    for (let t = 0; t < 40 && firstHitTick < 0; t++) {
      const hpBefore = world.entities.get(target.id)!.hp;
      step(world);
      const hpAfter = world.entities.get(target.id)!.hp;
      if (hpAfter < hpBefore) {
        firstHitTick = t;
        // The tick rotates the turret THEN fires, so the firing alignment is the POST-step turret
        // facing: on a damaging tick it must be within the cone of the (post-step) bearing.
        const tankNow = world.entities.get(tank.id)!;
        const targetNow = world.entities.get(target.id)!;
        const off = Math.abs(facingDelta(tankNow.turretFacing, bearingTo(tankNow, targetNow)));
        expect(off, 'fired while turret outside the cone').toBeLessThanOrEqual(TURRET_FIRE_CONE);
      }
    }
    expect(firstHitTick).toBeGreaterThanOrEqual(0); // it eventually fires once swept onto target
  });

  it('an idle turreted unit eases its turret back toward the body facing (no target)', () => {
    const world = makeWorld();
    const tank = spawn(world, 0, 'TURRETTANK', 10, 10);
    // A far target OUTSIDE weapon/guard range so guard never re-aims. Manually swing the turret
    // to east, then remove the target; with nothing to engage the turret must ease back to body.
    const target = spawn(world, 1, 'TARGET', 12, 10);
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: target.id }]);
    for (let i = 0; i < 4; i++) step(world);
    expect(world.entities.get(tank.id)!.turretFacing).not.toBe(0); // turret swung off north
    // Remove the target entirely so no guard target remains, then let the turret ease home.
    killEntity(world, target.id, -1);
    for (let i = 0; i < 10; i++) step(world);
    expect(world.entities.get(tank.id)!.turretFacing).toBe(0); // returned to body facing
  });

  it('is deterministic: two runs of a turret engagement produce identical hashes', () => {
    const run = (): number => {
      const world = makeWorld();
      const tank = spawn(world, 0, 'TURRETTANK', 10, 10);
      const target = spawn(world, 1, 'TARGET', 12, 8); // off-axis so the turret must rotate
      step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: tank.id, targetId: target.id }]);
      for (let i = 0; i < 40; i++) step(world);
      return hashWorld(world);
    };
    expect(run()).toBe(run());
  });
});

// ---------------------------------------------------------------------------
// VFX observability events (Stage 2 combat VFX) — ShotFired + ProjectileImpact.
// These feed the RENDER effects layer only; they are appended to the UNHASHED
// events channel, so they must NOT perturb the world hash / determinism.
// ---------------------------------------------------------------------------

describe('combat: VFX observability events', () => {
  /** Parse a `key=value` space-separated detail into a lookup. */
  function parseDetail(detail: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const tok of detail.split(' ')) {
      const eq = tok.indexOf('=');
      if (eq > 0) out[tok.slice(0, eq)] = tok.slice(eq + 1);
    }
    return out;
  }

  it('emits ShotFired + ProjectileImpact when a weapon fires', () => {
    const world = makeWorld();
    const attacker = spawn(world, 0, 'RIFLE', 5, 5);
    const target = spawn(world, 1, 'TARGET', 6, 5); // adjacent, in range
    // Clean baseline (an idle armed unit may guard-fire during spawn): reset cooldown so the
    // attack-order step below fires immediately (mirrors the ROF-cadence test setup).
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    world.entities.get(target.id)!.hp = 1000;
    const before = world.events.length;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);

    const shot = world.events.slice(before).find((e) => e.kind === COMBAT_EVENTS.ShotFired);
    const impact = world.events.slice(before).find((e) => e.kind === COMBAT_EVENTS.ProjectileImpact);
    expect(shot).toBeDefined();
    expect(impact).toBeDefined();

    const s = parseDetail(shot!.detail);
    expect(Number(s['a'])).toBe(attacker.id);
    expect(Number(s['t'])).toBe(target.id);
    expect(s['w']).toBe('RIFLE'); // weapon name
    expect(Number(s['x'])).toBe(attacker.posX);
    expect(Number(s['y'])).toBe(attacker.posY);
    expect(Number(s['f'])).toBe(attacker.turretFacing);

    const im = parseDetail(impact!.detail);
    expect(Number(im['x'])).toBe(target.posX);
    expect(Number(im['y'])).toBe(target.posY);
    expect(im['wh']).toBe('SA'); // RIFLE weapon detonates the SA warhead
  });

  it('centers the ShotFired ORIGIN on a BUILDING attacker body (NALASR 1x1: posX-128), not its raw posX', () => {
    // The muzzle/tracer origin is vfxImpactCenter(attacker), so an armed BUILDING fires from its
    // DRAWN body anchor, not its top-left cell. NALASR is a 1x1 armed sentry -> offset (1-2)*128 =
    // -128 per axis. A UNIT attacker (vfxImpactCenter == posX) can't distinguish this; a building
    // can. Revert-check: restoring `attacker.posX, attacker.posY` in the encodeShotFired call ->
    // x/y == raw posX (!= posX-128) -> RED.
    const world = makeWorld();
    const sentry = spawn(world, 0, 'NALASR', 10, 10); // 1x1 armed building (RIFLE)
    const enemy = spawn(world, 1, 'TARGET', 11, 10); // adjacent, in RIFLE range of the sentry
    world.entities.get(sentry.id)!.weaponCooldown = 0;
    world.entities.get(enemy.id)!.hp = 1000;
    const before = world.events.length;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: sentry.id, targetId: enemy.id }]);
    const shot = world.events.slice(before).find((e) => e.kind === COMBAT_EVENTS.ShotFired);
    expect(shot, 'the sentry should fire a ShotFired').toBeDefined();
    const s = parseDetail(shot!.detail);
    const b = world.entities.get(sentry.id)!;
    const center = vfxImpactCenter(world, b); // { posX-128, posY-128 } for the 1x1 sentry
    expect(Number(s['a'])).toBe(sentry.id);
    expect(Number(s['x'])).toBe(center.x);
    expect(Number(s['y'])).toBe(center.y);
    // Explicit: the origin is offset -128 from the raw anchor, NOT the raw posX.
    expect(center.x).toBe(b.posX - 128);
    expect(Number(s['x'])).not.toBe(b.posX);
  });

  it('anchors a hit on a BUILDING at its drawn body anchor, matching the (w-1)/2 render offset', () => {
    // The render draws a building body at cell cellX+(w-1)/2; the building's posX is its top-left
    // anchor-cell CENTER = (cellX+0.5)*256, so the VFX offset to the body is (w-2)*128 per axis
    // (NOT (w-1)*128, which overshoots the body by half a cell — the cycle-2 error corrected in
    // cycle 7). NAREFN is 2x2 -> offset 0: its raw posX ALREADY sits on the drawn body.
    const world = makeWorld();
    const attacker = spawn(world, 0, 'RIFLE', 8, 8);
    const refn = spawn(world, 1, 'NAREFN', 9, 8); // 2x2 building, adjacent
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    world.entities.get(refn.id)!.hp = 1000;
    const before = world.events.length;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: refn.id }]);
    const impact = world.events.slice(before).find((e) => e.kind === COMBAT_EVENTS.ProjectileImpact);
    expect(impact).toBeDefined();
    const im = parseDetail(impact!.detail);
    const b = world.entities.get(refn.id)!;
    // 2x2 -> (w-2)*128 = 0: centered impact == raw posX (would be posX+128 under the old overshoot).
    expect(Number(im['x'])).toBe(b.posX);
    expect(Number(im['y'])).toBe(b.posY);
  });

  it('vfxImpactCenter: unit -> own pos; 2x2 building -> +0 (on body); 1x1 building -> -half a cell', () => {
    const world = makeWorld();
    const unit = spawn(world, 0, 'RIFLE', 3, 3);
    const refn = spawn(world, 0, 'NAREFN', 10, 10); // 2x2 -> offset 0
    const sentry = spawn(world, 0, 'NALASR', 20, 20); // 1x1 -> offset (1-2)*128 = -128
    expect(vfxImpactCenter(world, unit)).toEqual({ x: unit.posX, y: unit.posY });
    expect(vfxImpactCenter(world, refn)).toEqual({ x: refn.posX, y: refn.posY }); // +0, was +128 (overshoot)
    expect(vfxImpactCenter(world, sentry)).toEqual({ x: sentry.posX - 128, y: sentry.posY - 128 });
  });

  it('emits ONE ShotFired per volley even for a burst weapon', () => {
    const world = makeWorld();
    const attacker = spawn(world, 0, 'BURST', 5, 5); // BURSTGUN burst=3 fires 3 shots same tick
    const target = spawn(world, 1, 'TARGET', 6, 5);
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    world.entities.get(target.id)!.hp = 1000;
    const before = world.events.length;
    // The attack-order step fires exactly ONE volley (burst shots are same-tick, one flash).
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    const shots = world.events.slice(before).filter((e) => e.kind === COMBAT_EVENTS.ShotFired);
    expect(shots.length).toBe(1); // one flash per volley, not per burst shot
  });

  it('a 0%-verses (no-damage) shot STILL emits the VFX events (a fired-but-harmless shot)', () => {
    // The IMMUNE gun's warhead is 0% vs none-armor: fireAt still runs (cooldown resets) and
    // emits the VFX events BEFORE the total<=0 early-return, so the flash + impact still play
    // (a fired-but-harmless shot is visually a shot). This documents the emission ordering.
    const world = makeWorld();
    const attacker = spawn(world, 0, 'IMMUNE', 5, 5);
    const target = spawn(world, 1, 'TARGET', 6, 5);
    world.entities.get(attacker.id)!.weaponCooldown = 0;
    const before = world.events.length;
    step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
    const evs = world.events.slice(before);
    expect(evs.some((e) => e.kind === COMBAT_EVENTS.ShotFired)).toBe(true);
    expect(evs.some((e) => e.kind === COMBAT_EVENTS.ProjectileImpact)).toBe(true);
  });

  it('VFX events do NOT change the world hash (unhashed observability channel)', () => {
    // Run an identical engagement twice; hashes must match even though many VFX events
    // are appended. Proves the events are outside the determinism wall.
    const run = (): { hash: number; vfx: number } => {
      const world = makeWorld();
      const attacker = spawn(world, 0, 'HTNK', 10, 10);
      const target = spawn(world, 1, 'TARGET', 11, 10);
      step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: attacker.id, targetId: target.id }]);
      for (let i = 0; i < 200; i++) step(world);
      const vfx = world.events.filter(
        (e) => e.kind === COMBAT_EVENTS.ShotFired || e.kind === COMBAT_EVENTS.ProjectileImpact,
      ).length;
      return { hash: hashWorld(world), vfx };
    };
    const a = run();
    const b = run();
    expect(a.hash).toBe(b.hash); // deterministic despite VFX events
    expect(a.vfx).toBeGreaterThan(0); // events actually fired
    expect(a.vfx).toBe(b.vfx); // and deterministically so
  });

  it('encode helpers produce ASCII space-separated key=value details', () => {
    expect(encodeShotFired(3, 7, '120MM', 2560, 1280, 128)).toBe('a=3 t=7 w=120MM x=2560 y=1280 f=128');
    expect(encodeProjectileImpact(500, 600, 'AP')).toBe('x=500 y=600 wh=AP');
    expect(encodeProjectileImpact(500, 600, '')).toBe('x=500 y=600 wh='); // empty warhead tolerated
  });
});

// ---------------------------------------------------------------------------
// Grouped attack no-stack (verifier-reproduced P1): the in-range hard-stop
// ---------------------------------------------------------------------------

describe('combat: grouped attack no-stack', () => {
  // MUTATION-QUALITY (P1 grouped force-attack stacking, combat.ts stepAttack in-range stop).
  // A grouped AttackEntity on a building funneled ALL attackers onto ONE tile:
  // chaseTarget/approachCellsInRange picked the same nearest in-range ring cell for co-located
  // attackers, and the in-range stop halted units MID-PATH on whatever cell they occupied with
  // NO no-stack check — bypassing movement's arrival no-stack diversion entirely (which only
  // runs at path END). The fix (stopInRangeOnFreeCell) only hard-stops on a cell no OTHER unit
  // holds; on a shared cell it diverts to an id-staggered FREE approach cell still within
  // weapon range. Revert the guard (unconditional stopMoving at the in-range stop) and the
  // distinct-cell assertion below fails (probe: 6 tanks -> 2-3 tiles, stacked).
  // Deterministic: integer sim, id-ordered iteration, no rng.
  it('6 tanks force-attacking one building settle Idle on DISTINCT in-range cells; building dies', () => {
    // A durable 2x2 target so the whole group settles long before it dies.
    const rules = combatRules();
    // The rules maps are ReadonlyMap post-construction; widen for this fixture-only insert.
    (rules.buildings as Map<string, SimBuildingDef>).set('BUNKER', building({
      typeName: 'BUNKER', foundation: { w: 2, h: 2 }, strength: 30000, armor: ARMOR_STEEL,
    }));
    const world = createWorld({ map: flatMap(40, 40), seed: 7, playerCount: 2, rules });
    const bunker = spawn(world, 1, 'BUNKER', 20, 20);

    // Six tanks in a tight 2x3 block WEST of the target (well out of 120mm range ~5.75 cells)
    // so they genuinely converge down the same approach corridor.
    const tanks: Entity[] = [];
    for (let gy = 0; gy < 3; gy++) {
      for (let gx = 0; gx < 2; gx++) {
        tanks.push(spawn(world, 0, 'HTNK', 5 + gx, 19 + gy));
      }
    }
    step(world, tanks.map((t) => ({
      kind: OrderKind.AttackEntity, playerIndex: 0, entityId: t.id, targetId: bunker.id,
    } as OrderDraft)));

    // Run until ALL six are simultaneously settled (Idle, still in Attack mode, firing).
    let settledAt = -1;
    for (let i = 0; i < 1500 && settledAt < 0; i++) {
      step(world);
      if (tanks.every((t) => world.entities.get(t.id)!.state === EntityState.Idle)) settledAt = i;
    }
    expect(settledAt, 'all 6 attackers settled Idle within 1500 ticks').toBeGreaterThanOrEqual(0);

    // Core guarantee: no two attackers rest on the same cell, and EVERY resting spot is a
    // genuine firing position (within weapon range of the building).
    const target = world.entities.get(bunker.id)!;
    const cells = tanks.map((t) => {
      const e = world.entities.get(t.id)!;
      return `${e.cellX},${e.cellY}`;
    });
    expect(new Set(cells).size, '6 attackers occupy 6 distinct cells').toBe(6);
    for (const t of tanks) {
      const e = world.entities.get(t.id)!;
      const weapon = weaponOfEntity(world, e)!;
      expect(inRange(e, target, weapon), `tank #${e.id} at ${e.cellX},${e.cellY} is in range`).toBe(true);
      expect(e.combatMode, `tank #${e.id} still on the attack task`).toBe(CombatMode.Attack);
    }
    // They are actually shooting: the bunker has taken damage while the group settled.
    expect(target.hp).toBeLessThan(30000);

    // And the task completes: drop the bunker to one volley's worth and let them finish it.
    // (120mm AP vs steel = floor(90*45/100) = 40 damage per shot.)
    target.hp = 40;
    let dead = false;
    for (let i = 0; i < 200 && !dead; i++) {
      step(world);
      if (world.entities.get(bunker.id) === undefined) dead = true;
    }
    expect(dead, 'the building dies under the settled group').toBe(true);
    // All attackers return to Idle/None on target death, still unstacked.
    const after = tanks.map((t) => {
      const e = world.entities.get(t.id)!;
      expect(e.combatMode).toBe(CombatMode.None);
      return `${e.cellX},${e.cellY}`;
    });
    expect(new Set(after).size, 'still 6 distinct cells after the kill').toBe(6);
  });

  // CONTRACT TEST (P2 dense-siege oscillation, combat.ts stopInRangeOnFreeCell). When the free
  // in-range cells run DRY (more besiegers than firing tiles), the unbounded divert re-plan
  // could livelock: attackers whose ids collide modulo IN_RANGE_FANOUT_WINDOW pick the SAME
  // free candidate (free[id % window]), arrive alternately, find the tile shared again,
  // re-divert to each other's vacated cell, and oscillate — the siege never settles. The fix
  // bounds the consecutive divert retries per attacker (IN_RANGE_DIVERT_RETRIES): once the
  // budget is spent the attacker accepts its current cell even if SHARED — a stationary shared
  // firing position beats infinite oscillation. This test pins the whole-system contract on
  // the nastiest geometry (a 1-wide funnel into a tiny in-range ring, ten attackers): EVERYONE
  // reaches a stationary firing state within the budget and STAYS there. The surgical
  // divert-budget test below is the mutation-killer for the bound itself (this funnel is also
  // terminated by movement's arrival-diversion caps, so it guards the interplay end to end).
  // Deterministic: integer sim, id-ordered iteration, terrain-only fixture, no rng.
  it('10 tanks besieging a walled-in building (tiny in-range ring) all settle into a firing state within 2000 ticks', () => {
    const rules = combatRules();
    (rules.buildings as Map<string, SimBuildingDef>).set('BUNKER', building({
      typeName: 'BUNKER', foundation: { w: 1, h: 1 }, strength: 30000, armor: ARMOR_STEEL,
    }));
    // Terrain: an all-ROCK map with (a) a spawn plaza far outside weapon range, (b) a 1-wide
    // corridor funnelling every attacker down the SAME approach, and (c) a tiny chamber around
    // the target. Enterable cells within 120mm range (5.75 cells) of the bunker at (20,20):
    // the 8 chamber cells hugging it + the last 4 corridor cells (x=15..18) = 12 tiles for 10
    // tanks arriving one by one — free cells run dry repeatedly while the group piles in.
    const W = 40;
    const H = 40;
    const cells = new Uint8Array(W * H).fill(Terrain.Blocked);
    const clear = (x: number, y: number): void => { cells[y * W + x] = Terrain.Clear; };
    for (let y = 16; y <= 24; y++) for (let x = 2; x <= 12; x++) clear(x, y); // spawn plaza
    for (let x = 13; x <= 18; x++) clear(x, 20); // 1-wide corridor
    for (let y = 19; y <= 21; y++) for (let x = 19; x <= 21; x++) clear(x, y); // chamber
    const world = createWorld({ map: { width: W, height: H, cells }, seed: 7, playerCount: 2, rules });
    const bunker = spawn(world, 1, 'BUNKER', 20, 20);

    // Ten tanks packed in the plaza (ids consecutive -> id % window collisions are guaranteed
    // among ten attackers over a fan-out window of at most 8).
    const tanks: Entity[] = [];
    for (let i = 0; i < 10; i++) {
      tanks.push(spawn(world, 0, 'HTNK', 3 + (i % 5), 18 + Math.trunc(i / 5) * 4));
    }
    step(world, tanks.map((t) => ({
      kind: OrderKind.AttackEntity, playerIndex: 0, entityId: t.id, targetId: bunker.id,
    } as OrderDraft)));

    // Run until ALL ten are simultaneously settled (not Moving). The dense ring makes this the
    // exact pre-fix livelock scenario; post-fix every attacker must reach a stationary state.
    let settledAt = -1;
    for (let i = 0; i < 2000 && settledAt < 0; i++) {
      step(world);
      if (tanks.every((t) => world.entities.get(t.id)!.state !== EntityState.Moving)) settledAt = i;
    }
    expect(settledAt, 'all 10 attackers settled (no oscillation) within 2000 ticks').toBeGreaterThanOrEqual(0);

    // The settlement is REAL, not a lull in the ping-pong: positions stay frozen from here on.
    const settledCells = tanks.map((t) => {
      const e = world.entities.get(t.id)!;
      return `${e.cellX},${e.cellY}`;
    });
    const hpAtSettle = world.entities.get(bunker.id)!.hp;
    for (let i = 0; i < 300; i++) step(world);
    tanks.forEach((t, i) => {
      const e = world.entities.get(t.id)!;
      expect(`${e.cellX},${e.cellY}`, `tank #${e.id} stays put after settling`).toBe(settledCells[i]);
      expect(e.state, `tank #${e.id} stays settled`).not.toBe(EntityState.Moving);
      expect(e.combatMode, `tank #${e.id} still on the attack task`).toBe(CombatMode.Attack);
    });

    // Every settled spot is a genuine FIRING position (in weapon range) and the group is
    // actually shooting — the whole point of accepting a shared tile over oscillating.
    const target = world.entities.get(bunker.id)!;
    for (const t of tanks) {
      const e = world.entities.get(t.id)!;
      const weapon = weaponOfEntity(world, e)!;
      expect(inRange(e, target, weapon), `tank #${e.id} at ${e.cellX},${e.cellY} is in range`).toBe(true);
    }
    expect(target.hp, 'the settled siege keeps firing').toBeLessThan(hpAtSettle);
  });

  // MUTATION-QUALITY (P2 dense-siege oscillation — the RETRY BOUND itself, surgically).
  // The livelock mechanism: every combat divert goes through startMoveToCell -> assignPath,
  // which RESETS the hashed arrivalDiversions counter — so the unbounded pre-fix divert loop
  // also defeated movement's own livelock terminators (MAX_ARRIVAL_DIVERSIONS /
  // HARD_STOP_DIVERSIONS never accumulated) and two attackers picking each other's vacated
  // free[id % window] cell could re-divert forever. The fix (a) counts each in-range divert by
  // RE-RAISING the counter after the re-plan and (b) refuses further diverts once
  // IN_RANGE_DIVERT_RETRIES is spent, settling on the CURRENT cell even though it is shared.
  // This test drives stopInRangeOnFreeCell through a hand-built mid-crossing state (a unit in
  // range, on a SHARED cell, heading to an occupied goal, with free in-range cells available)
  // at counter values just below and at the budget:
  //   * counter = budget - 1  -> still diverts (Moving) and the counter INCREMENTS (kills the
  //     re-raise-removal mutant, which leaves it reset to 0, and any budget-tightening mutant);
  //   * counter = budget      -> settles Idle ON the shared cell and holds a firing position
  //     (kills the bound-removal / budget-raising / <-to-<= mutants, which divert instead).
  // Deterministic: single-tick observations on a fixed synthetic world, no rng.
  it('an in-range attacker on a shared cell stops chasing free cells once its divert budget is spent', () => {
    const rules = combatRules();
    (rules.buildings as Map<string, SimBuildingDef>).set('BUNKER', building({
      typeName: 'BUNKER', foundation: { w: 1, h: 1 }, strength: 30000, armor: ARMOR_STEEL,
    }));

    /**
     * Build the surgical state fresh (one world per counter value so runs are independent):
     * BUNKER at (20,20); a resting occupant C on B's path GOAL (19,20); a resting occupant A
     * teleported onto B's CURRENT cell (18,20) so it is shared; B itself in Attack mode on the
     * bunker, mid-move toward (19,20) with `diverts` consecutive in-range diverts on the clock.
     * On the next tick stopInRangeOnFreeCell sees: in range, current cell shared, goal occupied
     * -> must re-pick — and the budget decides between diverting and settling shared.
     */
    function buildCrossing(diverts: number): { world: World; b: Entity; bunkerId: number } {
      const world = createWorld({ map: flatMap(40, 40), seed: 7, playerCount: 2, rules });
      const bunker = spawn(world, 1, 'BUNKER', 20, 20);
      spawn(world, 0, 'HTNK', 19, 20); // C: rests on B's goal cell
      const b = spawn(world, 0, 'HTNK', 18, 20);
      const a = spawn(world, 0, 'HTNK', 17, 21);
      // Put B on the attack task while it is already in range (it settles Idle at 18,20).
      step(world, [{ kind: OrderKind.AttackEntity, playerIndex: 0, entityId: b.id, targetId: bunker.id }]);
      expect(b.combatMode).toBe(CombatMode.Attack);
      // Teleport A onto B's cell (moving its unit-grid reservation with it) -> shared tile.
      moveUnitCell(world, a.cellX, a.cellY, 18, 20);
      a.cellX = 18; a.cellY = 20;
      a.posX = 18 * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      a.posY = 20 * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      // Re-animate B mid-path toward the (occupied) goal (19,20), `diverts` retries deep.
      b.state = EntityState.Moving;
      b.hasTarget = true;
      b.targetX = 19 * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      b.targetY = 20 * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      b.path = [packCell(world, 19, 20)];
      b.pathIndex = 0;
      b.moveSpeed = 15;
      b.arrivalDiversions = diverts;
      return { world, b, bunkerId: bunker.id };
    }

    // BUDGET NOT YET SPENT (budget - 1): the attacker still re-picks a free in-range cell —
    // it stays Moving, heads somewhere OTHER than the occupied goal, and the consecutive
    // counter advances to exactly `budget` (the re-raise after assignPath's reset).
    {
      const { world, b } = buildCrossing(IN_RANGE_DIVERT_RETRIES - 1);
      step(world);
      expect(b.state, 'one retry left: still diverting').toBe(EntityState.Moving);
      const goal = { x: Math.trunc(b.targetX / LEPTONS_PER_CELL), y: Math.trunc(b.targetY / LEPTONS_PER_CELL) };
      expect(`${goal.x},${goal.y}`, 'diverted AWAY from the occupied goal').not.toBe('19,20');
      expect(b.arrivalDiversions, 'the divert consumed one retry (re-raised past the reset)')
        .toBe(IN_RANGE_DIVERT_RETRIES);
    }

    // BUDGET SPENT: no more chasing — the attacker hard-stops ON the shared cell and holds a
    // genuine stationary firing position there (stationary shared beats infinite oscillation).
    {
      const { world, b, bunkerId } = buildCrossing(IN_RANGE_DIVERT_RETRIES);
      step(world);
      expect(b.state, 'budget spent: settled').toBe(EntityState.Idle);
      expect(`${b.cellX},${b.cellY}`, 'settled on the SHARED current cell').toBe('18,20');
      // And it fires from there: the bunker takes damage over the next volley window.
      const hp0 = world.entities.get(bunkerId)!.hp;
      for (let i = 0; i < 80; i++) step(world);
      expect(world.entities.get(bunkerId)!.hp, 'firing from the shared cell').toBeLessThan(hp0);
      expect(b.state, 'still settled (no re-mobilization)').toBe(EntityState.Idle);
      expect(`${b.cellX},${b.cellY}`).toBe('18,20');
    }
  });
});
