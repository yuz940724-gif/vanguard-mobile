import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni, MixFile, Vfs, RulesDb, type IniFile } from '@vanguard/formats';
import { buildTicks, queueKindForType, QueueKind } from '@vanguard/sim';
import { toSimRules, SOVIET_SLICE, SOVIET_BASE_UNIT } from './toSimRules.js';

const RA2_DIR = process.env.RA2_DIR;

function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Load the real retail rules + art in-memory from ra2md.mix -> localmd.mix (never
 * copied into the repo), returning both the RulesDb and the raw rules IniFile that
 * toSimRules needs for DNF prerequisite reconstruction.
 */
function buildRealRules(): { db: RulesDb; rules: IniFile } {
  const ra2md = MixFile.parse(loadMix('ra2md.mix'));
  const vfs = new Vfs();
  vfs.mount(ra2md);
  vfs.mountNested(ra2md, 'localmd.mix');
  const rulesBytes = vfs.openFile('rulesmd.ini');
  const artBytes = vfs.openFile('artmd.ini');
  expect(rulesBytes).toBeDefined();
  expect(artBytes).toBeDefined();
  const rules = parseIni(rulesBytes!);
  const db = RulesDb.build(rules, parseIni(artBytes!));
  return { db, rules };
}

describe.skipIf(!RA2_DIR)('toSimRules integration (real RA2/YR install)', () => {
  it('builds the Soviet slice with all core buildings + units present', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    // Buildings.
    for (const id of ['NACNST', 'NAPOWR', 'NAREFN', 'NAWEAP', 'NAHAND', 'NARADR']) {
      expect(sim.buildings.has(id), `missing building ${id}`).toBe(true);
    }
    // Units.
    for (const id of ['SMCV', 'HARV', 'HTNK', 'E2']) {
      expect(sim.units.has(id), `missing unit ${id}`).toBe(true);
    }
    // Every included id resolved to exactly one of the two registries.
    expect(sim.buildings.size + sim.units.size).toBe(SOVIET_SLICE.length);
  });

  it('NAPOWR (Tesla Reactor): power positive, footprint, power buildCat', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const b = sim.buildings.get('NAPOWR')!;
    expect(b.cost).toBe(600);
    expect(b.strength).toBe(750);
    expect(b.power).toBe(150); // positive: produces power
    expect(b.power).toBeGreaterThan(0);
    expect(b.foundation).toEqual({ w: 3, h: 2 });
    expect(b.buildCat).toBe('Power');
    expect(b.factoryKind).toBe('none');
    expect(b.isConYard).toBe(false);
    expect(b.techLevel).toBe(1);
  });

  it('NAREFN (Ore Refinery): storage>0, negative power, flagged as refinery, FreeUnit=HARV', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const b = sim.buildings.get('NAREFN')!;
    expect(b.cost).toBe(2000);
    expect(b.storage).toBe(200);
    expect(b.storage).toBeGreaterThan(0);
    expect(b.power).toBe(-50); // draws power
    expect(b.isRefinery).toBe(true);
    expect(b.buildCat).toBe('Resource');
    expect(b.foundation).toEqual({ w: 4, h: 3 });
    // Refinery grants a free harvester on placement (vanilla FreeUnit=HARV).
    expect(b.freeUnit).toBe('HARV');
  });

  it('non-refinery buildings carry no FreeUnit', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    expect(sim.buildings.get('NAPOWR')!.freeUnit).toBe('');
    expect(sim.buildings.get('NACNST')!.freeUnit).toBe('');
  });

  it('NACNST (Con Yard): a BuildingType factory, marked isConYard', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const b = sim.buildings.get('NACNST')!;
    expect(b.cost).toBe(3000);
    expect(b.foundation).toEqual({ w: 4, h: 4 });
    expect(b.factoryKind).toBe('building');
    expect(b.isConYard).toBe(true);
  });

  it('NAWEAP (War Factory) is a vehicle factory; NAHAND (Barracks) is infantry', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    expect(sim.buildings.get('NAWEAP')!.factoryKind).toBe('vehicle');
    expect(sim.buildings.get('NAHAND')!.factoryKind).toBe('infantry');
  });

  it('emits buildings/units in RAW [BuildingTypes]/[VehicleTypes]/[InfantryTypes] order, not slice order (P1-3)', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    // The buildings map insertion order (which the client turns into iniIndex) must follow the raw
    // [BuildingTypes] registry declaration order restricted to the slice — NOT the SOVIET_SLICE hand
    // order. Concretely NAHAND declares before NAWEAP in the raw registry, so the map must too.
    const rawBuildingOrder = db.typeLists.buildings
      .map((id) => id.toUpperCase())
      .filter((id) => SOVIET_SLICE.map((s) => s.toUpperCase()).includes(id));
    expect([...sim.buildings.keys()]).toEqual(rawBuildingOrder);
    // Specifically: NAHAND precedes NAWEAP (both TechLevel 2; iniIndex breaks the tie).
    const keys = [...sim.buildings.keys()];
    expect(keys.indexOf('NAHAND')).toBeLessThan(keys.indexOf('NAWEAP'));

    // Units map: infantry registry order then vehicle registry order, filtered to the slice.
    const rawUnitOrder = [...db.typeLists.infantry, ...db.typeLists.vehicles]
      .map((id) => id.toUpperCase())
      .filter((id) => SOVIET_SLICE.map((s) => s.toUpperCase()).includes(id));
    expect([...sim.units.keys()]).toEqual(rawUnitOrder);
  });

  it('HTNK (Rhino Tank): golden cost/strength/speed, not a harvester', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const u = sim.units.get('HTNK')!;
    expect(u.cost).toBe(900);
    expect(u.strength).toBe(400);
    expect(u.speed).toBe(6);
    expect(u.isInfantry).toBe(false);
    expect(u.isHarvester).toBe(false);
    expect(u.harvesterCapacity).toBeUndefined();
    expect(u.techLevel).toBe(2);
    // Retail [HTNK] BuildTimeMultiplier=1.5 -> 98304 Q16.16 (0x18000). HTNK is the ONLY slice
    // techno carrying the key — every other type defaults to 65536 (1.0). Verified by dumping
    // BuildTimeMultiplier= across all 11 slice sections against the real rulesmd.ini.
    expect(u.buildTimeMultiplierFx).toBe(98304);
    // A non-carrying type projects the 1.0 default. E2 (Conscript) omits the key.
    expect(sim.units.get('E2')!.buildTimeMultiplierFx).toBe(65536);
    // Buildings omit the key too (no slice structure carries BuildTimeMultiplier).
    expect(sim.buildings.get('NAWEAP')!.buildTimeMultiplierFx).toBe(65536);
  });

  it('HTNK BuildTimeMultiplier=1.5 slows its build: 850 ticks (n=1) vs 567 at 1.0', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const cost = sim.units.get('HTNK')!.cost; // 900
    const bs = sim.general.buildSpeedFx; // 45875 (0.7)
    const btm = sim.units.get('HTNK')!.buildTimeMultiplierFx; // 98304 (1.5)
    // With the real btm folded in, HTNK n=1 builds in 850 ticks (56.7s @ 15fps).
    expect(buildTicks(cost, bs, 1, 65536, btm)).toBe(850);
    // Ignoring btm (the old, buggy behaviour) gave 567 — prove the multiplier actually moved T.
    expect(buildTicks(cost, bs, 1, 65536, 65536)).toBe(567);
  });

  it('HARV (Ore Miner): is a harvester with capacity 40 (its Storage)', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const u = sim.units.get('HARV')!;
    expect(u.cost).toBe(1400);
    expect(u.isHarvester).toBe(true);
    expect(u.harvesterCapacity).toBe(40);
  });

  it('SMCV (Soviet MCV) deploys into NACNST', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const u = sim.units.get('SMCV')!;
    expect(u.deploysInto).toBe('NACNST');
  });

  it('E2 (Conscript): cheap infantry', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const u = sim.units.get('E2')!;
    expect(u.cost).toBe(100);
    expect(u.isInfantry).toBe(true);
  });

  it('reconstructs prerequisite DNF: NAREFN = (any power) AND NACNST', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    // Raw Prerequisite=POWER,NACNST -> [ powerAliasMembers, [NACNST] ].
    const pre = sim.buildings.get('NAREFN')!.prerequisites;
    expect(pre).toHaveLength(2);
    // First term is the POWER alias group (OR of all power plants).
    expect(pre[0]!.length).toBeGreaterThan(1);
    expect(pre[0]).toContain('NAPOWR');
    expect(pre[0]).toContain('GAPOWR');
    // Second term is the literal NACNST (single alternative).
    expect(pre[1]).toEqual(['NACNST']);
  });

  it('reconstructs prerequisite DNF: HTNK = just NAWEAP (single literal term)', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    expect(sim.units.get('HTNK')!.prerequisites).toEqual([['NAWEAP']]);
  });

  it('general economy: buildSpeed/refund/growth + Soviet baseUnit override', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    expect(sim.general.buildSpeedFx).toBe(45875); // BuildSpeed=.7 -> Q16.16
    expect(sim.general.refundPercent).toBe(50);
    expect(sim.general.growthRateFx).toBe(327680); // GrowthRate=5 -> 5*65536
    expect(sim.general.tiberiumGrows).toBe(true);
    // Ore value per bail from [Riparius] Value=25 (a full 40-bail HARV load = 1000cr).
    expect(sim.general.oreValuePerBail).toBe(25);
    expect(sim.general.harvesterUnit).toBe('HARV');
    // Soviet slice overrides baseUnit to the Soviet MCV (retail BaseUnit lists AMCV first).
    expect(sim.general.baseUnit).toBe(SOVIET_BASE_UNIT);
    expect(sim.general.baseUnit).toBe('SMCV');
  });

  it('is feedable into a World as its rules', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    // Sanity: the shape is plain-data (maps of plain objects), so a sim World can
    // hold it without importing formats. We just assert the registries are Maps.
    expect(sim.buildings instanceof Map).toBe(true);
    expect(sim.units instanceof Map).toBe(true);
    expect(sim.weapons instanceof Map).toBe(true);
    expect(sim.warheads instanceof Map).toBe(true);
    expect(sim.projectiles instanceof Map).toBe(true);
  });

  // -------------------------------------------------------------------------
  // STAGE 2 — combat golden facts (extract-then-log verified against retail).
  // HTNK 120mm damage/rof/range + its AP warhead's heavy-armor verses; E2 M1Carbine
  // vs none-armor; NALASR sentry gun's Vulcan chain; veterancy [General] ratios.
  // -------------------------------------------------------------------------

  it('HTNK 120mm: damage=90, rof=65, range=1472 leptons (5.75 cells), burst=1, warhead AP, arcing Cannon', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const htnk = sim.units.get('HTNK')!;
    expect(htnk.primaryWeapon).toBe('120MM');
    expect(htnk.armor).toBe(5); // heavy armor (RA2 armor enum index 5)
    const w = sim.weapons.get('120MM')!;
    expect(w.damage).toBe(90);
    expect(w.rof).toBe(65);
    expect(w.rangeLeptons).toBe(1472); // Range=5.75 cells * 256
    expect(w.burst).toBe(1);
    expect(w.warhead).toBe('AP');
    expect(w.projectile).toBe('CANNON');
    const proj = sim.projectiles.get('CANNON')!;
    expect(proj.inviso).toBe(false); // Cannon travels (arcing) — v1 defers travel (documented)
    expect(proj.arcing).toBe(true);
  });

  it('AP warhead verses row: heavy armor (index 5) = 100%, plate (2) = 15%, none (0) = 25%', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const ap = sim.warheads.get('AP')!;
    expect(ap.versesByArmor).toHaveLength(11);
    expect(ap.versesByArmor[5]).toBe(100); // heavy: full AP damage
    expect(ap.versesByArmor[2]).toBe(15); // plate
    expect(ap.versesByArmor[0]).toBe(25); // none
    // A 120mm shot at a heavy-armor HTNK deals floor(90*100/100)=90.
    expect(Math.trunc((90 * ap.versesByArmor[5]!) / 100)).toBe(90);
  });

  it('E2 M1Carbine vs none-armor: damage=15, SA verses none=100%, inviso projectile', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const e2 = sim.units.get('E2')!;
    expect(e2.primaryWeapon).toBe('M1CARBINE');
    expect(e2.armor).toBe(1); // flak armor
    const w = sim.weapons.get('M1CARBINE')!;
    expect(w.damage).toBe(15);
    expect(w.rof).toBe(25);
    expect(w.rangeLeptons).toBe(1024); // 4 cells * 256
    const sa = sim.warheads.get('SA')!;
    expect(sa.versesByArmor[0]).toBe(100); // none armor: full small-arms damage
    // M1Carbine at a none-armor target deals floor(15*100/100)=15.
    expect(Math.trunc((15 * sa.versesByArmor[0]!) / 100)).toBe(15);
    expect(sim.projectiles.get('INVISIBLELOW')!.inviso).toBe(true);
  });

  it('NALASR (Sentry Gun) is an armed base-defense building: Vulcan primary, steel armor', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const nalasr = sim.buildings.get('NALASR')!;
    expect(nalasr.primaryWeapon).toBe('VULCAN');
    expect(nalasr.armor).toBe(7); // steel
    // Retail NALASR has BaseNormal=no (a defense structure does not itself extend the base
    // build radius); it is placed within radius of the con yard (Prerequisite=NACNST).
    expect(nalasr.isBaseNormal).toBe(false);
    // Retail NALASR is Powered=yes (verified against the real rulesmd.ini), so it goes offline
    // (holds fire) during a power shortage — projected through as SimBuildingDef.powered.
    expect(nalasr.powered).toBe(true);
    const w = sim.weapons.get('VULCAN')!;
    expect(w.damage).toBe(50);
    expect(w.rof).toBe(26);
    expect(w.rangeLeptons).toBe(1408); // 5.5 cells * 256
    expect(w.warhead).toBe('SA');
  });

  it('LIVE PATH: NALASR routes to the concurrent Defense queue; the War Factory stays on Building', () => {
    // End-to-end on REAL rules via toSimRules (not a fixture): a static defense (NALASR — a
    // non-factory Combat building) must route to QueueKind.Defense so it builds concurrently with
    // economy/tech structures, while the War Factory (also a Combat building, but a vehicle factory)
    // stays on the Building queue. This is the discriminator queueKindForType applies over the SAME
    // SimGameRules the live game runs.
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    expect(sim.buildings.get('NALASR')!.factoryKind).toBe('none');
    expect(queueKindForType(sim, 'NALASR')).toBe(QueueKind.Defense);
    expect(queueKindForType(sim, 'NAWEAP')).toBe(QueueKind.Building);
    // A plain economy/tech structure also stays on the Building queue.
    expect(queueKindForType(sim, 'NAPOWR')).toBe(QueueKind.Building);
  });

  it('veterancy [General] ratios: VeteranRatio=3.0, VeteranCombat=1.1, VeteranSpeed=1.2 (Q16.16)', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    expect(sim.general.veteranRatioFx).toBe(3 * 65536); // 3.0
    expect(sim.general.veteranCombatFx).toBe(72090); // round(1.1 * 65536)
    expect(sim.general.veteranSpeedFx).toBe(78643); // round(1.2 * 65536)
    // Ability-gated veterancy fx (Fix 1): VeteranArmor=1.5, VeteranROF=0.6.
    expect(sim.general.veteranArmorFx).toBe(98304); // 1.5 * 65536
    expect(sim.general.veteranRofFx).toBe(39322); // round(0.6 * 65536)
  });

  it('per-unit veterancy ability flags: HTNK/E2/HARV lists + SMCV has none (elite = union)', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const htnk = sim.units.get('HTNK')!;
    // HTNK: Vet STRONGER/FIREPOWER/SIGHT/FASTER (no ROF at veteran); Elite adds SELF_HEAL,ROF.
    expect(htnk.vetHasRof).toBe(false);
    expect(htnk.eliteHasRof).toBe(true); // elite tier gets ROF (union)
    expect(htnk.vetHasStronger).toBe(true);
    expect(htnk.vetHasFirepower).toBe(true);
    expect(htnk.vetHasFaster).toBe(true);
    const e2 = sim.units.get('E2')!;
    // E2: Vet includes ROF (a veteran E2 fires faster).
    expect(e2.vetHasRof).toBe(true);
    expect(e2.eliteHasRof).toBe(true);
    expect(e2.vetHasFirepower).toBe(true);
    const harv = sim.units.get('HARV')!;
    expect(harv.vetHasRof).toBe(false);
    expect(harv.eliteHasRof).toBe(true);
    expect(harv.vetHasStronger).toBe(true);
    // SMCV: NO ability lists -> never gains any bonus.
    const smcv = sim.units.get('SMCV')!;
    expect(smcv.vetHasRof).toBe(false);
    expect(smcv.eliteHasRof).toBe(false);
    expect(smcv.vetHasStronger).toBe(false);
    expect(smcv.eliteHasStronger).toBe(false);
    expect(smcv.vetHasFirepower).toBe(false);
    expect(smcv.eliteHasFirepower).toBe(false);
    expect(smcv.vetHasFaster).toBe(false);
    expect(smcv.eliteHasFaster).toBe(false);
  });

  it('low-power proportional penalty + MultipleFactory [General] (Q16.16)', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    // LowPowerPenaltyModifier=1, MinLowPowerProductionSpeed=.5, MaxLowPowerProductionSpeed=.8.
    expect(sim.general.lowPowerPenaltyModifierFx).toBe(65536); // 1.0
    expect(sim.general.minLowPowerProductionSpeedFx).toBe(32768); // 0.5
    expect(sim.general.maxLowPowerProductionSpeedFx).toBe(52429); // round(0.8*65536)
    // MultipleFactory=0.8.
    expect(sim.general.multipleFactoryFx).toBe(52429); // round(0.8*65536)
  });

  it('MultipleFactory build-time: 2 NAWEAPs build a HTNK in ~0.8x the 1-factory time', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    // buildTicks is the sim projection's formula; verify the real MultipleFactory fx scales T.
    const cost = sim.units.get('HTNK')!.cost;
    const bs = sim.general.buildSpeedFx;
    const mff = sim.general.multipleFactoryFx;
    const t1 = buildTicks(cost, bs, 1, mff);
    const t2 = buildTicks(cost, bs, 2, mff);
    expect(t2).toBe(Math.round(t1 * 0.8));
    expect(t2).toBeLessThan(t1);
  });
});
