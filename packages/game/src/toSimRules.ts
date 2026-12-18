// RulesDb -> SimGameRules projection for a faction slice.
//
// @vanguard/game is the composition layer and MAY import both @vanguard/formats
// and @vanguard/sim. This module turns the typed (but method-bearing, formats-
// coupled) RulesDb into the plain-data SimGameRules the sim consumes, restricted
// to a hand-verified slice of techno ids (v1: the Soviet skirmish core).
//
// PREREQUISITE DNF RECONSTRUCTION
// -------------------------------
// RulesDb.getTechno().prerequisite is ALREADY alias-expanded and flattened into a
// single list, which loses the AND/OR structure the sim needs (see rules.ts
// Prerequisites). We therefore reconstruct the Disjunctive Normal Form from the
// RAW `Prerequisite=` list on each section plus the `[General]` alias groups:
//   * each raw term is one AND-term;
//   * an alias term (e.g. POWER) becomes that term's OR-alternatives (the alias
//     members); a literal id becomes a single-element alternative list.
// This requires the raw IniFile, which the adapter takes alongside the RulesDb.

import type {
  IniFile,
  RulesDb,
  BuildingType,
  UnitType,
  TechnoType,
  WeaponType,
  WarheadType,
  ProjectileType,
  ArmorClass,
} from '@vanguard/formats';
import { ARMOR_CLASSES, LEPTONS_PER_CELL } from '@vanguard/formats';
import {
  canonType,
  type FactoryKind,
  type Prerequisites,
  type SimBuildingDef,
  type SimGameRules,
  type SimGeneralRules,
  type SimUnitDef,
  type SimWeaponDef,
  type SimWarheadDef,
  type SimProjectileDef,
} from '@vanguard/sim';

/**
 * The hand-listed Soviet v1 skirmish slice — verified against retail YR rulesmd
 * (see the extract-then-log scratch pass). All ids exist and carry the stats the
 * integration test asserts. The set is the minimum to stand up a Soviet base:
 *
 *   Buildings: NACNST (Con Yard), NAPOWR (Tesla Reactor / power),
 *              NAREFN (Ore Refinery), NAWEAP (War Factory),
 *              NAHAND (Barracks), NARADR (Radar).
 *   Units:     SMCV (Soviet MCV, deploys into NACNST), HARV (Ore Miner),
 *              HTNK (Rhino Tank), E2 (Conscript).
 *
 * NOTES ON IDS (verified against real data, deviations from the prompt's guesses):
 *   * The Construction Yard is `NACNST` (the Soviet Con Yard). The prompt listed
 *     `GACNST`, which is the ALLIED Con Yard (Owner=British,French,...). We use
 *     NACNST so the slice is coherently Soviet and SMCV (DeploysInto=NACNST)
 *     resolves within the slice.
 *   * The Barracks is `NAHAND` (Soviet Barracks); the War Factory `NAWEAP`; the
 *     Radar `NARADR`; the Refinery `NAREFN`; the power plant `NAPOWR`. All are
 *     Russians-owned in retail data.
 *   * The base unit for Soviets is `SMCV` (Soviet MCV). `[General] BaseUnit=` lists
 *     AMCV (Allied) first; for a Soviet slice we override baseUnit to SMCV.
 *   * The harvester is `HARV` (matches `[General] HarvesterUnit=HARV`).
 */
export const SOVIET_SLICE: readonly string[] = [
  // Buildings
  'NACNST',
  'NAPOWR',
  'NAREFN',
  'NAWEAP',
  'NAHAND',
  'NARADR',
  // NALASR — Soviet Sentry Gun (base defense). Added in Stage 2 (combat): an armed
  // BaseNormal structure with Primary=Vulcan, giving the slice a defensive weapon chain
  // (Vulcan -> SA warhead -> InvisibleLow projectile). Verified present in retail data.
  'NALASR',
  // Units
  'SMCV',
  'HARV',
  'HTNK',
  'E2',
];

/** The base/MCV unit id for the Soviet slice (Soviet MCV). */
export const SOVIET_BASE_UNIT = 'SMCV';

/**
 * Reconstruct DNF prerequisites from a section's RAW `Prerequisite=` list and the
 * alias groups. Returns an array of AND-terms, each an array of OR-alternatives.
 * `[General]` alias names (case-insensitive) expand to their members; a literal
 * id becomes a single-alternative term. Empty/absent list -> no prerequisites.
 */
function reconstructPrereqs(
  rawTerms: readonly string[],
  aliases: ReadonlyMap<string, readonly string[]>,
): Prerequisites {
  const out: string[][] = [];
  for (const term of rawTerms) {
    const t = term.trim();
    if (t === '') continue;
    const group = aliases.get(t.toLowerCase());
    if (group && group.length > 0) {
      // Alias term: any member satisfies it (OR). Canonicalize the alternatives.
      out.push(group.map((m) => canonType(m)));
    } else {
      // Literal id: a single-alternative AND-term.
      out.push([canonType(t)]);
    }
  }
  return out;
}

/** Read a section's raw `Prerequisite=` list (unexpanded), or [] if absent. */
function rawPrerequisite(rules: IniFile, id: string): readonly string[] {
  const sec = rules.getSection(id);
  return sec ? sec.getList('Prerequisite') : [];
}

/** Map an ArmorClass string to its integer index in the RA2 armor enum (0=none). */
function armorIndex(armor: ArmorClass): number {
  const i = (ARMOR_CLASSES as readonly string[]).indexOf(armor);
  return i < 0 ? 0 : i;
}

/** A techno's primary/secondary weapon ids, canonicalized, '' when absent. */
function weaponIds(t: TechnoType): { primary: string; secondary: string } {
  return {
    primary: t.primary ? canonType(t.primary) : '',
    secondary: t.secondary ? canonType(t.secondary) : '',
  };
}

/** Project a formats WeaponType into the sim's plain-data SimWeaponDef. */
function toWeaponDef(w: WeaponType): SimWeaponDef {
  return {
    name: canonType(w.id),
    damage: w.damage,
    // ROF is in game frames == ticks. Clamp to >= 1 so a weapon always has a cadence.
    rof: w.rof > 0 ? w.rof : 1,
    rangeLeptons: w.range, // WeaponType.range is already leptons (see formats rulesDb)
    minRangeLeptons: 0, // MinimumRange is not surfaced by WeaponType; v1 uses 0 (documented)
    burst: w.burst > 0 ? w.burst : 1,
    warhead: w.warhead ? canonType(w.warhead) : '',
    projectile: w.projectile ? canonType(w.projectile) : '',
  };
}

/** Project a formats WarheadType into the sim's plain-data SimWarheadDef. */
function toWarheadDef(w: WarheadType): SimWarheadDef {
  // Spread/CellSpread are Q16.16 CELLS; convert to leptons (cells * 256): fx*256>>16.
  const toLeptons = (fx: number): number => Math.trunc((fx * LEPTONS_PER_CELL) / 65536);
  return {
    name: canonType(w.id),
    versesByArmor: [...w.verses], // already length-11 int percents, index-aligned
    spreadLeptons: toLeptons(w.spread),
    cellSpreadLeptons: toLeptons(w.cellSpread),
  };
}

/** Project a formats ProjectileType into the sim's plain-data SimProjectileDef. */
function toProjectileDef(p: ProjectileType): SimProjectileDef {
  return { name: canonType(p.id), inviso: p.inviso, arcing: p.arcing, rot: p.rot };
}

/** Classify a building's production line from its Factory=/WeaponsFactory= fields. */
function factoryKindOf(b: BuildingType): FactoryKind {
  // Vanilla `Factory=` names the TypeList a factory produces.
  const f = (b.factory ?? '').trim().toLowerCase();
  if (f === 'buildingtype') return 'building';
  if (f === 'infantrytype') return 'infantry';
  if (f === 'unittype' || f === 'aircrafttype' || f === 'navaltype' || b.weaponsFactory) {
    // Land slice: vehicle/aircraft/naval factories collapse into `vehicle`.
    return 'vehicle';
  }
  return 'none';
}

/**
 * Is this building a Construction Yard? Vanilla marks Con Yards via
 * `Factory=BuildingType` (they build structures). We also require it to be the
 * deploy target of the slice's base unit when derivable, but Factory=BuildingType
 * alone is the reliable signal.
 */
function isConYard(b: BuildingType): boolean {
  return factoryKindOf(b) === 'building';
}

/** Is this an ore Refinery? Vanilla refineries carry Storage>0 and dock harvesters. */
function isRefinery(b: BuildingType): boolean {
  // FIDELITY: vanilla identifies refineries via the harvester's Dock/UnloadingClass
  // and the building's `NumberOfDocks`/`Refinery` logic. For the v1 slice we key
  // off Storage>0 combined with the Resource build category, which uniquely
  // identifies NAREFN/GAREFN in retail data. Documented approximation.
  return b.storage > 0 && (b.buildCat ?? '').trim().toLowerCase() === 'resource';
}

/** Read a building's `FreeUnit=` (first entry) off the raw section, or '' if absent. */
function freeUnitOf(rules: IniFile, id: string): string {
  const sec = rules.getSection(id);
  if (!sec) return '';
  const raw = sec.getString('FreeUnit', '').split(',')[0]?.trim() ?? '';
  return raw === '' ? '' : canonType(raw);
}

function toBuildingDef(b: BuildingType, rules: IniFile, aliases: ReadonlyMap<string, readonly string[]>): SimBuildingDef {
  return {
    typeName: canonType(b.id),
    cost: b.cost,
    strength: b.strength,
    power: b.power,
    powered: b.powered,
    storage: b.storage,
    foundation: { w: b.foundationWidth, h: b.foundationHeight },
    buildCat: b.buildCat ?? '',
    adjacentRange: b.adjacent,
    factoryKind: factoryKindOf(b),
    sight: b.sight,
    isBaseNormal: b.baseNormal,
    isConYard: isConYard(b),
    isRefinery: isRefinery(b),
    freeUnit: freeUnitOf(rules, b.id),
    techLevel: b.techLevel,
    buildTimeMultiplierFx: b.buildTimeMultiplier,
    prerequisites: reconstructPrereqs(rawPrerequisite(rules, b.id), aliases),
    armor: armorIndex(b.armor),
    primaryWeapon: weaponIds(b).primary,
    secondaryWeapon: weaponIds(b).secondary,
  };
}

/**
 * The set of veterancy-ability keywords (uppercased) a unit lists under `key`
 * (`VeteranAbilities=` or `EliteAbilities=`), read off the raw section. Empty when absent.
 * Retail lists are comma-separated CSVs (e.g. `STRONGER,FIREPOWER,SIGHT,FASTER`).
 */
function abilityFlags(rules: IniFile, id: string, key: string): Set<string> {
  const sec = rules.getSection(id);
  const out = new Set<string>();
  if (!sec) return out;
  for (const raw of sec.getList(key)) {
    const t = raw.trim().toUpperCase();
    if (t !== '') out.add(t);
  }
  return out;
}

function toUnitDef(u: UnitType, rules: IniFile, aliases: ReadonlyMap<string, readonly string[]>): SimUnitDef {
  const wp = weaponIds(u);
  // Per-unit veterancy ability gating (VeteranAbilities= / EliteAbilities=). The `vet*` flags
  // read the veteran CSV; the `elite*` flags read the RAW elite CSV — the elite TIER is the
  // UNION of both, combined at the combat/movement use site (hasVeterancyAbility).
  const vetAbil = abilityFlags(rules, u.id, 'VeteranAbilities');
  const eliteAbil = abilityFlags(rules, u.id, 'EliteAbilities');
  const base: SimUnitDef = {
    typeName: canonType(u.id),
    cost: u.cost,
    strength: u.strength,
    speed: u.speed,
    sight: u.sight,
    techLevel: u.techLevel,
    buildTimeMultiplierFx: u.buildTimeMultiplier,
    prerequisites: reconstructPrereqs(rawPrerequisite(rules, u.id), aliases),
    isInfantry: u.kind === 'infantry',
    hasTurret: u.turret,
    isHarvester: u.harvester,
    armor: armorIndex(u.armor),
    primaryWeapon: wp.primary,
    secondaryWeapon: wp.secondary,
    // GuardRange= is in cells; convert to leptons. 0 (the retail default) means "no
    // explicit guard radius" — combat falls back to the weapon's range (see combat.ts).
    guardRangeLeptons: u.guardRange > 0 ? u.guardRange * LEPTONS_PER_CELL : 0,
    // Veterancy ability flags (raw per-tier CSV membership; elite union done at use site).
    vetHasRof: vetAbil.has('ROF'),
    eliteHasRof: eliteAbil.has('ROF'),
    vetHasStronger: vetAbil.has('STRONGER'),
    eliteHasStronger: eliteAbil.has('STRONGER'),
    vetHasFirepower: vetAbil.has('FIREPOWER'),
    eliteHasFirepower: eliteAbil.has('FIREPOWER'),
    vetHasFaster: vetAbil.has('FASTER'),
    eliteHasFaster: eliteAbil.has('FASTER'),
  };
  // exactOptionalPropertyTypes: only attach optional fields when present.
  const deploysInto = u.deploysInto ? canonType(u.deploysInto) : undefined;
  // A harvester's carry capacity is its `Storage=` (ore bails). We read it off the
  // raw section since UnitType does not surface Storage.
  const sec = rules.getSection(u.id);
  const harvesterCapacity = u.harvester ? (sec ? sec.getInt('Storage', 0) : 0) : undefined;
  return {
    ...base,
    ...(deploysInto !== undefined ? { deploysInto } : {}),
    ...(harvesterCapacity !== undefined ? { harvesterCapacity } : {}),
  };
}

/**
 * The default ore type's per-bail credit value. Vanilla stores ore-type economics
 * in the `[Riparius]`/`[Cruentus]`/... Tiberium sections; the green "Riparius" ore is
 * the default field type maps seed and is what a harvester collects in the v1 slice.
 * We read `[Riparius] Value=` off the raw IniFile (RulesDb does not surface Tiberium
 * sections). Retail Riparius Value=25. Falls back to {@link DEFAULT_ORE_VALUE} if the
 * section/key is absent so a partial ruleset still yields a sane, non-zero value.
 */
const DEFAULT_ORE_VALUE = 25;
function oreValuePerBail(rules: IniFile): number {
  const sec = rules.getSection('Riparius');
  if (!sec) return DEFAULT_ORE_VALUE;
  return sec.getInt('Value', DEFAULT_ORE_VALUE);
}

/**
 * Read a `[General]` decimal (e.g. VeteranRatio=3.0) as Q16.16. RulesDb does not surface
 * the veterancy keys, so we parse them off the raw IniFile with the same string->fixed
 * conversion used elsewhere. `fallback` is a Q16.16 value used when the key is absent.
 */
function generalFx(rules: IniFile, key: string, fallbackFx: number): number {
  const sec = rules.getSection('General');
  if (!sec) return fallbackFx;
  const raw = sec.getString(key, '').trim();
  if (raw === '') return fallbackFx;
  // parseDecimalToFx is not exported to game; reuse getInt-style parse via a tiny local
  // fixed conversion: split on '.', accumulate integer and fractional (up to 5 digits).
  return decimalToFx(raw, fallbackFx);
}

/** Minimal string->Q16.16 (value*65536) parser for [General] veteran decimals. */
function decimalToFx(raw: string, fallbackFx: number): number {
  const m = /^(-?)(\d*)(?:\.(\d+))?$/.exec(raw.trim());
  if (!m) return fallbackFx;
  const sign = m[1] === '-' ? -1 : 1;
  const intPart = m[2] === '' ? 0 : Number.parseInt(m[2]!, 10);
  const fracStr = m[3] ?? '';
  let fracFx = 0;
  if (fracStr !== '') {
    // fraction = 0.fracStr; fracFx = round(fraction * 65536).
    const num = Number.parseInt(fracStr, 10);
    const den = 10 ** fracStr.length;
    fracFx = Math.trunc((num * 65536 + den / 2) / den);
  }
  return sign * (intPart * 65536 + fracFx);
}

// Retail veterancy defaults (VeteranRatio=3.0, VeteranCombat=1.1, VeteranSpeed=1.2,
// VeteranArmor=1.5, VeteranROF=0.6) as Q16.16, used when the ruleset omits the key. These
// match the extracted real values.
const DEFAULT_VETERAN_RATIO_FX = 3 * 65536;
const DEFAULT_VETERAN_COMBAT_FX = 72090; // round(1.1 * 65536)
const DEFAULT_VETERAN_SPEED_FX = 78643; // round(1.2 * 65536)
const DEFAULT_VETERAN_ARMOR_FX = 98304; // 1.5 * 65536
const DEFAULT_VETERAN_ROF_FX = 39322; // round(0.6 * 65536)
// Retail low-power proportional-penalty defaults: LowPowerPenaltyModifier=1,
// MinLowPowerProductionSpeed=.5, MaxLowPowerProductionSpeed=.8 (Q16.16).
const DEFAULT_LOW_POWER_MODIFIER_FX = 1 * 65536;
const DEFAULT_MIN_LOW_POWER_SPEED_FX = 32768; // 0.5 * 65536
const DEFAULT_MAX_LOW_POWER_SPEED_FX = 52429; // round(0.8 * 65536)
// Retail MultipleFactory=0.8 (Q16.16).
const DEFAULT_MULTIPLE_FACTORY_FX = 52429; // round(0.8 * 65536)

function toGeneral(db: RulesDb, rules: IniFile, baseUnitOverride?: string): SimGeneralRules {
  return {
    buildSpeedFx: db.general.buildSpeed,
    refundPercent: db.general.refundPercent,
    growthRateFx: db.general.growthRate,
    tiberiumGrows: db.general.tiberiumGrows,
    oreValuePerBail: oreValuePerBail(rules),
    baseUnit: baseUnitOverride ?? db.general.baseUnit ?? '',
    harvesterUnit: db.general.harvesterUnit ?? '',
    veteranRatioFx: generalFx(rules, 'VeteranRatio', DEFAULT_VETERAN_RATIO_FX),
    veteranCombatFx: generalFx(rules, 'VeteranCombat', DEFAULT_VETERAN_COMBAT_FX),
    veteranSpeedFx: generalFx(rules, 'VeteranSpeed', DEFAULT_VETERAN_SPEED_FX),
    veteranArmorFx: generalFx(rules, 'VeteranArmor', DEFAULT_VETERAN_ARMOR_FX),
    veteranRofFx: generalFx(rules, 'VeteranROF', DEFAULT_VETERAN_ROF_FX),
    lowPowerPenaltyModifierFx: generalFx(rules, 'LowPowerPenaltyModifier', DEFAULT_LOW_POWER_MODIFIER_FX),
    minLowPowerProductionSpeedFx: generalFx(rules, 'MinLowPowerProductionSpeed', DEFAULT_MIN_LOW_POWER_SPEED_FX),
    maxLowPowerProductionSpeedFx: generalFx(rules, 'MaxLowPowerProductionSpeed', DEFAULT_MAX_LOW_POWER_SPEED_FX),
    multipleFactoryFx: generalFx(rules, 'MultipleFactory', DEFAULT_MULTIPLE_FACTORY_FX),
  };
}

/** Options for {@link toSimRules}. */
export interface ToSimRulesOptions {
  /**
   * The techno ids to include in the slice. Defaults to {@link SOVIET_SLICE}.
   * Ids not present in the RulesDb (or of the wrong kind) are skipped.
   */
  readonly include?: readonly string[];
  /**
   * Override for `general.baseUnit` (the slice's MCV). Defaults to
   * {@link SOVIET_BASE_UNIT} when {@link include} is the Soviet slice, else the
   * RulesDb `[General] BaseUnit`.
   */
  readonly baseUnit?: string;
}

/**
 * Project a {@link RulesDb} (and its backing rules {@link IniFile}, needed for raw
 * prerequisite DNF reconstruction) into a {@link SimGameRules} restricted to the
 * given slice of techno ids. Buildings and infantry/vehicle units are included;
 * aircraft/naval are out of the v1 land slice and skipped.
 */
export function toSimRules(db: RulesDb, rules: IniFile, opts: ToSimRulesOptions = {}): SimGameRules {
  const include = opts.include ?? SOVIET_SLICE;
  const aliases = db.general.prerequisiteAliases;
  const buildings = new Map<string, SimBuildingDef>();
  const units = new Map<string, SimUnitDef>();
  const weapons = new Map<string, SimWeaponDef>();
  const warheads = new Map<string, SimWarheadDef>();
  const projectiles = new Map<string, SimProjectileDef>();

  // Resolve and register the full firing chain (weapon -> warhead -> projectile) for BOTH
  // weapon slots of a techno in the slice. Idempotent: a weapon shared by two units is
  // registered once. Unknown/none refs are simply absent (already in db.diagnostics).
  const registerWeaponChain = (id: string, slot: 'primary' | 'secondary'): void => {
    const chain = db.resolveTechno(id, slot);
    if (!chain || !chain.weapon) return;
    const key = canonType(chain.weapon.id);
    if (!weapons.has(key)) weapons.set(key, toWeaponDef(chain.weapon));
    if (chain.warhead) {
      const wk = canonType(chain.warhead.id);
      if (!warheads.has(wk)) warheads.set(wk, toWarheadDef(chain.warhead));
    }
    if (chain.projectile) {
      const pk = canonType(chain.projectile.id);
      if (!projectiles.has(pk)) projectiles.set(pk, toProjectileDef(chain.projectile));
    }
  };

  // SIDEBAR ORDER (cycle-4 P1-3): the client sorts each BUILD/DEFENSE/etc. tab by
  // (techLevel, iniIndex), where iniIndex is the def's insertion position in these maps (Map
  // preserves insertion order; hud.ts candidatesFor derives iniIndex from it). If we inserted in
  // `include` (SOVIET_SLICE hand) order, the BUILD tab would follow that hand order (NAWEAP before
  // NAHAND). Retail lays cameos out in raw [BuildingTypes]/[VehicleTypes]/[InfantryTypes]
  // DECLARATION order. So we insert in the raw registry order (db.typeLists.*), filtered to the
  // included slice — giving iniIndex = raw INI declaration position and the retail cameo layout
  // (expected BUILD tab: NAPOWR, NAREFN, NAHAND, NAWEAP, NARADR). Weapon-chain registration still
  // runs in include order below (order there is irrelevant — those maps are keyed lookups).
  const includeSet = new Set(include.map((id) => id.toLowerCase()));
  for (const id of db.typeLists.buildings) {
    if (!includeSet.has(id.toLowerCase())) continue;
    const techno = db.getTechno(id);
    if (!techno || techno.kind !== 'building') continue;
    buildings.set(canonType(techno.id), toBuildingDef(techno as BuildingType, rules, aliases));
  }
  // Units: infantry then vehicles, each in its own raw registry order (matches RulesDb's own
  // registration order). The client's units map carries a single iniIndex, but each tab filters by
  // queueKind, so only the RELATIVE order within a tab (all-infantry / all-vehicle) is observed.
  for (const id of [...db.typeLists.infantry, ...db.typeLists.vehicles]) {
    if (!includeSet.has(id.toLowerCase())) continue;
    const techno = db.getTechno(id);
    if (!techno || (techno.kind !== 'infantry' && techno.kind !== 'vehicle')) continue;
    units.set(canonType(techno.id), toUnitDef(techno as UnitType, rules, aliases));
  }

  // Weapon/warhead/projectile chains for every included techno (aircraft skipped — no def emitted,
  // but a weapon chain it references is still resolvable if listed). Keyed maps: order is irrelevant.
  for (const id of include) {
    const techno: TechnoType | undefined = db.getTechno(id);
    if (!techno) continue;
    if (techno.kind === 'aircraft') continue;
    registerWeaponChain(id, 'primary');
    registerWeaponChain(id, 'secondary');
  }

  const baseUnit =
    opts.baseUnit ?? (include === SOVIET_SLICE ? SOVIET_BASE_UNIT : undefined);

  return {
    general: toGeneral(db, rules, baseUnit),
    buildings,
    units,
    weapons,
    warheads,
    projectiles,
  };
}
