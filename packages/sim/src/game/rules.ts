// SimGameRules — the plain-data rules the deterministic sim consumes.
//
// WHY A SECOND RULES SHAPE (vs @vanguard/formats RulesDb)?
// -------------------------------------------------------
// The sim package must NOT import @vanguard/formats (determinism-boundary rule in
// index.ts). It also must be feedable with synthetic fixtures in unit tests with
// no game install. So the sim consumes its OWN plain-data rules interfaces —
// integers, Q16.16-as-number, strings, and booleans only — with no methods and no
// dependency on the formats layer. The @vanguard/game adapter (toSimRules.ts)
// projects a RulesDb into these shapes for a given faction slice.
//
// NUMERIC CONVENTIONS (identical to the rest of the sim)
// ------------------------------------------------------
//   * Costs, strength, storage, power, techLevel, foundation dims, ranges-in-cells
//     and frame counts are PLAIN INTEGERS.
//   * Fractional rules values (BuildSpeed, GrowthRate) are Q16.16 fixed-point
//     integers (value * 65536), matching packages/sim/src/fixed. Field names that
//     carry Q16.16 end in `Fx`.
//   * Percentages (RefundPercent) are integer percents (50 == 50%).
// No floating point appears anywhere in these structures.
//
// INTERNING-FRIENDLY
// ------------------
// Every def is keyed by its uppercase-canonical typeName string (the INI id). The
// registries below are plain string-keyed maps built once at load; the sim interns
// type strings into small ints via the World's TypeRegistry when entities spawn,
// so per-tick hot paths never touch these string maps.

/**
 * Which production line a building drives, if any. Vanilla derives this from a
 * building's `Factory=` / `WeaponsFactory=` fields:
 *   - `building`  : produces BuildingTypes (Construction Yard, `Factory=BuildingType`).
 *   - `infantry`  : produces InfantryTypes (Barracks, `Factory=InfantryType`).
 *   - `vehicle`   : produces UnitTypes / vehicles (War Factory, `Factory=UnitType`
 *                   and/or `WeaponsFactory=yes`).
 *   - `none`      : not a factory.
 * Aircraft/naval factories collapse into `vehicle` for the v1 land slice and are
 * documented where they occur.
 */
export type FactoryKind = 'none' | 'building' | 'infantry' | 'vehicle';

/**
 * Number of RA2 armor classes. A warhead's {@link SimWarheadDef.versesByArmor} is a
 * length-{@link ARMOR_CLASS_COUNT} int[] of integer PERCENTS index-aligned to the RA2
 * armor enum (0=none, 1=flak, 2=plate, 3=light, 4=medium, 5=heavy, 6=wood, 7=steel,
 * 8=concrete, 9=special_1, 10=special_2). An entity's {@link SimUnitDef.armor} /
 * {@link SimBuildingDef.armor} is an index into this range. Mirrors
 * @vanguard/formats ARMOR_CLASSES exactly (the adapter passes the already-int[11] Verses
 * table straight through), duplicated here only because the sim must not import formats.
 */
export const ARMOR_CLASS_COUNT = 11;

/**
 * Plain-data WEAPON definition consumed by the sim combat system. Mirrors the fields of
 * the real rulesmd WeaponType the v1 slice needs. All quantities are plain integers.
 */
export interface SimWeaponDef {
  /** Canonical INI id (e.g. `120mm`). */
  readonly name: string;
  /** Base damage before the warhead's per-armor Verses multiplier. Vanilla `Damage=`. */
  readonly damage: number;
  /**
   * Rate of fire: TICKS between shots (the weapon's cooldown after firing). Vanilla
   * `ROF=` is already in game frames and the sim runs at that frame rate, so it maps
   * one-to-one to ticks. Clamped to >= 1 by the adapter so a weapon always has a cadence.
   */
  readonly rof: number;
  /** Maximum engagement range in LEPTONS (center-to-center). Vanilla `Range=`*256. */
  readonly rangeLeptons: number;
  /** Minimum range in LEPTONS (0 for most weapons). Vanilla `MinimumRange=`*256. */
  readonly minRangeLeptons: number;
  /** Shots fired per volley (same tick in v1; vanilla staggers). Vanilla `Burst=`. */
  readonly burst: number;
  /** Canonical warhead id this weapon detonates. Vanilla `Warhead=`. */
  readonly warhead: string;
  /** Canonical projectile id, or '' if none. Vanilla `Projectile=`. */
  readonly projectile: string;
}

/**
 * Plain-data WARHEAD definition consumed by the sim combat system. The damage a shot
 * deals to a target is `weaponDamage * versesByArmor[targetArmor] / 100` (integer floor,
 * see combat.ts). Mirrors the real WarheadType Verses/Spread/CellSpread.
 */
export interface SimWarheadDef {
  /** Canonical INI id (e.g. `AP`). */
  readonly name: string;
  /**
   * Damage-vs-armor table: integer PERCENT per armor class, length
   * {@link ARMOR_CLASS_COUNT}, index-aligned to the RA2 armor enum. `100` == full damage,
   * `0` == no damage. FIDELITY: vanilla treats 0% as a FORBIDDEN target (the weapon
   * refuses an attack command against that armor) and 1% as "no passive acquire but
   * manual/force/retaliate allowed"; per the Stage-2 brief the v1 slice implements 0% as
   * NO-DAMAGE-BUT-STILL-TARGETABLE (documented deviation) and defers the 1%/2% acquisition
   * special-cases. See combat.ts damageAgainst.
   */
  readonly versesByArmor: readonly number[];
  /**
   * Splash falloff radius in LEPTONS. Vanilla `Spread=` is in cells; the adapter converts
   * to leptons. v1 combat is POINT DAMAGE (full damage to the single target entity) with a
   * documented linear-falloff hook; retail's per-cell-ring area falloff (Spread/CellSpread)
   * is deferred. Kept so a later stage can implement area damage without a rules change.
   */
  readonly spreadLeptons: number;
  /**
   * Full-damage splash radius in LEPTONS (from `CellSpread=`, cells->leptons). Same v1
   * deferral as {@link spreadLeptons}. FIDELITY-noted in combat.ts.
   */
  readonly cellSpreadLeptons: number;
}

/**
 * Plain-data PROJECTILE definition consumed by the sim combat system. v1 combat resolves
 * every hit the same tick it fires (see combat.ts); the projectile flags are carried so a
 * later stage can model travel time. Mirrors the real ProjectileType.
 */
export interface SimProjectileDef {
  /** Canonical INI id (e.g. `Cannon`). */
  readonly name: string;
  /**
   * Instant-hit / no travel model. Vanilla `Inviso=`. In v1 EVERY weapon hits the same
   * tick (documented in combat.ts) regardless of this flag; a non-inviso weapon carries a
   * FIDELITY note deferring projectile travel. Kept for the later travel-time model.
   */
  readonly inviso: boolean;
  /** Follows a ballistic arc (later travel model). Vanilla `Arcing=`. */
  readonly arcing: boolean;
  /** Rate of turn / homing agility (later travel model). Vanilla `ROT=`. */
  readonly rot: number;
}

/**
 * Prerequisites in Disjunctive Normal Form (DNF).
 *
 * VANILLA SEMANTICS
 * -----------------
 * A building's `Prerequisite=A,B,C` list is an AND: every term must be satisfied.
 * Each term may be a literal building id (e.g. `NACNST`) OR an alias group (e.g.
 * `POWER`, expanded via `[General] PrerequisitePower=`), which is satisfied by
 * OWNING ANY of the group's members (an OR).
 *
 * We therefore model prerequisites as an array of AND-terms, where each term is an
 * array of OR-alternatives (the accepted building ids for that term). A player
 * satisfies the prerequisite iff, for EVERY term, they own at least one building
 * whose typeName is in that term's alternatives.
 *
 *   Prerequisite=POWER,NACNST  with PrerequisitePower=GAPOWR,NAPOWR,NANRCT,YAPOWR
 *   -> [ ["GAPOWR","NAPOWR","NANRCT","YAPOWR"], ["NACNST"] ]
 *      = (own any power plant) AND (own NACNST)
 *
 * An empty outer array means "no prerequisites" (always buildable if teched/owned).
 * A term is never empty (a literal id becomes a single-element alternative list).
 */
export type Prerequisites = readonly (readonly string[])[];

/** A building's footprint in whole cells. */
export interface Foundation {
  readonly w: number;
  readonly h: number;
}

/** Plain-data building definition consumed by the sim. */
export interface SimBuildingDef {
  /** Canonical INI id (e.g. `NAPOWR`). */
  readonly typeName: string;
  /** Credits to build. */
  readonly cost: number;
  /** Hit points (Strength). */
  readonly strength: number;
  /** Power produced (positive) or drawn (negative). Vanilla `Power=`. */
  readonly power: number;
  /**
   * Requires a powered-up base to operate. Vanilla `Powered=` (default false/`no`).
   * A `powered` ARMED defense (Tesla Coil, Prism Cannon, Sentry Gun / NALASR) holds fire
   * while its owner is low-power; a NON-powered armed defense (e.g. the Pill Box) keeps
   * firing during a shortage even though it may draw power via `Power=`. This is a STATIC
   * def property (never hashed mutable state) read by combat.ts tryFire — see combat's
   * low-power gate. Defaults false when the ruleset omits it.
   */
  readonly powered: boolean;
  /** Ore/credit storage capacity contributed while alive. Vanilla `Storage=`. */
  readonly storage: number;
  /** Footprint in cells. */
  readonly foundation: Foundation;
  /** Sidebar build category (`Power`, `Resource`, `Tech`, ...), or ''. */
  readonly buildCat: string;
  /** Cells this building extends the base build radius by. Vanilla `Adjacent=`. */
  readonly adjacentRange: number;
  /** Which production line this building drives. */
  readonly factoryKind: FactoryKind;
  /**
   * Sight radius in CELLS (vanilla `Sight=`). Every live building of a player reveals a
   * deterministic integer circle of this radius around its footprint into that player's
   * fog-of-war visibility grid each tick (game/fog.ts). 0 means the building reveals only
   * the cells it occupies. Defaults to 0 when the ruleset omits it.
   */
  readonly sight: number;
  /** Counts as a base structure for placement/adjacency. Vanilla `BaseNormal=`. */
  readonly isBaseNormal: boolean;
  /** True if this is a Construction Yard (drives BuildingType production). */
  readonly isConYard: boolean;
  /** True if this is an ore Refinery (contributes storage + is a dock target). */
  readonly isRefinery: boolean;
  /**
   * Unit id this building spawns for free when it comes into existence, or '' when
   * none. Vanilla `FreeUnit=` — the Ore Refinery (NAREFN) has `FreeUnit=HARV`, giving
   * a free harvester on placement. Canonical uppercase id.
   */
  readonly freeUnit: string;
  /** Tech level gate; -1 means unbuildable. */
  readonly techLevel: number;
  /** Build prerequisites in DNF (see {@link Prerequisites}). */
  readonly prerequisites: Prerequisites;
  /**
   * Per-type build-time multiplier as Q16.16 (value * 65536). Vanilla `BuildTimeMultiplier=`.
   * Folded into the build-tick computation (production.ts buildTicks) ON TOP OF the global
   * `[General] BuildSpeed`, so a structure carrying e.g. 1.5 takes 1.5x as long. Defaults to
   * 65536 (1.0 — no effect) when the ruleset omits it.
   */
  readonly buildTimeMultiplierFx: number;
  /**
   * Armor class index (0..{@link ARMOR_CLASS_COUNT}-1) this building presents to
   * warheads. Vanilla `Armor=`. Used by combat to pick the attacker's warhead Verses
   * row. Defaults to 0 (`none`) when the ruleset omits it.
   */
  readonly armor: number;
  /**
   * Canonical id of this building's primary weapon (base-defense sentry gun), or '' when
   * unarmed. Vanilla `Primary=`. Buildings in the v1 slice are unarmed EXCEPT the sentry
   * gun (NALASR) added to the Soviet slice for base defense.
   */
  readonly primaryWeapon: string;
  /** Canonical id of this building's secondary weapon, or ''. Vanilla `Secondary=`. */
  readonly secondaryWeapon: string;
}

/** Plain-data unit (infantry/vehicle) definition consumed by the sim. */
export interface SimUnitDef {
  /** Canonical INI id (e.g. `HTNK`). */
  readonly typeName: string;
  /** Credits to build. */
  readonly cost: number;
  /** Hit points (Strength). */
  readonly strength: number;
  /** Movement speed (vanilla `Speed=`, engine units). */
  readonly speed: number;
  /**
   * Sight radius in CELLS (vanilla `Sight=`). Every live unit of a player reveals a
   * deterministic integer circle of this radius around its resting cell into that player's
   * fog-of-war visibility grid each tick (game/fog.ts). 0 reveals only its own cell.
   * Defaults to 0 when the ruleset omits it.
   */
  readonly sight: number;
  /** Tech level gate; -1 means unbuildable. */
  readonly techLevel: number;
  /** Build prerequisites in DNF (see {@link Prerequisites}). */
  readonly prerequisites: Prerequisites;
  /**
   * Per-type build-time multiplier as Q16.16 (value * 65536). Vanilla `BuildTimeMultiplier=`.
   * Folded into the build-tick computation (production.ts buildTicks) ON TOP OF the global
   * `[General] BuildSpeed`, so a unit carrying e.g. 1.5 (HTNK Rhino) takes 1.5x as long to
   * build. Defaults to 65536 (1.0 — no effect) when the ruleset omits it.
   */
  readonly buildTimeMultiplierFx: number;
  /** True for infantry, false for vehicles (affects which factory builds it). */
  readonly isInfantry: boolean;
  /**
   * True if this unit has a rotating turret that aims independently of the hull. Vanilla
   * `Turret=yes`. A turreted vehicle rotates its {@link Entity.turretFacing} toward its combat
   * target while the body keeps its travel facing; a turret-less unit keeps
   * turretFacing === facing (it aims by turning the whole body). Read by combat.ts (Stage 1,
   * Feature 3) to drive turret rotation + the firing cone. Defaults false.
   */
  readonly hasTurret: boolean;
  /**
   * Hull rate-of-turn (vanilla `ROT=`): how fast the BODY swivels toward its travel
   * direction. Higher = snappier. The movement integrator (path/movement.ts) converts this to
   * a per-tick binary-angle step and holds forward motion while the hull is more than one
   * facing sector off the segment bearing (turn-in-place), so a reversing tank pivots visibly
   * before driving off. Optional: absent (base sim / a ruleset that omits ROT) uses a
   * documented default turn rate. Units, not leptons.
   */
  readonly rot?: number;
  /** Building id this unit deploys into (e.g. SMCV -> NACNST), if any. */
  readonly deploysInto?: string;
  /** True if this unit gathers ore. Vanilla `Harvester=`. */
  readonly isHarvester: boolean;
  /**
   * Ore bails this harvester can carry before it must unload. Vanilla `Storage=`
   * on the harvester unit. Present only when {@link isHarvester} is true.
   */
  readonly harvesterCapacity?: number;
  /**
   * Armor class index (0..{@link ARMOR_CLASS_COUNT}-1) this unit presents to warheads.
   * Vanilla `Armor=`. Defaults to 0 (`none`) when the ruleset omits it.
   */
  readonly armor: number;
  /** Canonical id of this unit's primary weapon, or '' when unarmed. Vanilla `Primary=`. */
  readonly primaryWeapon: string;
  /** Canonical id of this unit's secondary weapon, or ''. Vanilla `Secondary=`. */
  readonly secondaryWeapon: string;
  /**
   * Auto-fire guard radius in LEPTONS: an idle armed unit auto-engages hostiles that
   * enter this radius. Vanilla `GuardRange=` (cells) * 256. When the ruleset gives 0 (the
   * retail default for most units), combat falls back to the unit's WEAPON range as the
   * guard radius (documented in combat.ts) so an armed unit still defends itself.
   */
  readonly guardRangeLeptons: number;
  // -------------------------------------------------------------------------
  // VETERANCY ABILITY GATING (retail `VeteranAbilities=` / `EliteAbilities=`)
  // -------------------------------------------------------------------------
  // Retail gates each veterancy BONUS behind a per-unit ability flag: a unit only
  // gets the ROF/damage/speed/armor bonus at a tier if that tier's ability CSV lists
  // the corresponding keyword. The VETERAN tier reads the raw `VeteranAbilities=`
  // list; the ELITE tier is the UNION of `VeteranAbilities=` and `EliteAbilities=`
  // (an elite unit keeps every veteran ability plus its elite-only ones). Each bonus
  // applies EXACTLY ONCE per shot/move (no per-tier stacking/squaring). These booleans
  // are the resolved per-tier flags (the `vet*` = the veteran-tier flag; the `elite*`
  // = the RAW elite-list flag, combined as `vet* || elite*` at the elite tier by the
  // use site in combat.ts). Default false (a unit with no ability lists — e.g. SMCV —
  // never gains any bonus).
  /** ROF (rate-of-fire) bonus present in the VeteranAbilities list. */
  readonly vetHasRof: boolean;
  /** ROF bonus present in the raw EliteAbilities list (union with vet at elite tier). */
  readonly eliteHasRof: boolean;
  /** STRONGER (armor) bonus present in the VeteranAbilities list. */
  readonly vetHasStronger: boolean;
  /** STRONGER (armor) bonus present in the raw EliteAbilities list. */
  readonly eliteHasStronger: boolean;
  /** FIREPOWER (damage) bonus present in the VeteranAbilities list. */
  readonly vetHasFirepower: boolean;
  /** FIREPOWER (damage) bonus present in the raw EliteAbilities list. */
  readonly eliteHasFirepower: boolean;
  /** FASTER (speed) bonus present in the VeteranAbilities list. */
  readonly vetHasFaster: boolean;
  /** FASTER (speed) bonus present in the raw EliteAbilities list. */
  readonly eliteHasFaster: boolean;
}

/** Global economy/production constants the sim needs. */
export interface SimGeneralRules {
  /** Global build-time multiplier, Q16.16 (BuildSpeed=.7 -> 45875). */
  readonly buildSpeedFx: number;
  /** Fraction of cost refunded on sell, integer percent (50 == 50%). */
  readonly refundPercent: number;
  /** Ore regrowth rate, Q16.16 (GrowthRate in minutes). */
  readonly growthRateFx: number;
  /** Whether ore/tiberium regrows. Vanilla `TiberiumGrows=`. */
  readonly tiberiumGrows: boolean;
  /**
   * Credits gained per single ore bail when a harvester unloads. Vanilla sources
   * this from the default ore type's `[Riparius] Value=` (Tiberium Riparius, the
   * green ore); retail Riparius Value=25. A full HARV (Storage/harvesterCapacity=40)
   * therefore unloads for 40*25 = 1000 credits. Plain integer.
   */
  readonly oreValuePerBail: number;
  /** Default base/MCV unit id for this slice, or ''. */
  readonly baseUnit: string;
  /** Default harvester unit id for this slice, or ''. */
  readonly harvesterUnit: string;
  /**
   * Veterancy promotion threshold multiplier, Q16.16 (VeteranRatio=3.0 -> 196608). A
   * unit is promoted to VETERAN once its accumulated victim-cost points reach
   * `own cost * VeteranRatio`, and to ELITE at `own cost * VeteranRatio * 2`. FIDELITY:
   * ModEnc's VeteranRatio is "how many times its own value a unit must destroy MORE than
   * to be promoted" — one threshold per rank step; retail also caps promotion at
   * VeteranCap ranks (2 above rookie). The v1 slice models exactly two promotion levels
   * (veteran at 1x ratio, elite at 2x ratio) which matches VeteranCap=2; the strictly
   * "more than" (+1 credit) boundary is approximated as ">=" and documented in combat.ts.
   */
  readonly veteranRatioFx: number;
  /**
   * Combat (FIREPOWER) multiplier a promoted unit applies to its weapon damage, Q16.16
   * (VeteranCombat=1.1 -> 72090). Applied EXACTLY ONCE (retail-correct — no per-tier
   * squaring) and only when the unit has the FIREPOWER ability at its tier (per-unit
   * gating via VeteranAbilities/EliteAbilities). See combat.ts veteranScaleDamage.
   */
  readonly veteranCombatFx: number;
  /**
   * Speed (FASTER) multiplier a promoted unit applies to its movement speed, Q16.16
   * (VeteranSpeed=1.2 -> 78643). Applied EXACTLY ONCE and only when the unit has the
   * FASTER ability at its tier. See rules.ts veteranScaleSpeed.
   */
  readonly veteranSpeedFx: number;
  /**
   * Armor (STRONGER) DAMAGE-REDUCTION divisor a promoted TARGET applies to incoming
   * damage, Q16.16 (VeteranArmor=1.5 -> 98304). When the target has the STRONGER
   * ability at its tier, incoming damage is DIVIDED by this once (100 -> floor(100/1.5)
   * == 66). Applied exactly once (elite uses the same 1.5). See combat.ts fireAt.
   */
  readonly veteranArmorFx: number;
  /**
   * Rate-of-fire (ROF) cooldown MULTIPLIER a promoted attacker applies to its weapon
   * cooldown, Q16.16 (VeteranROF=0.6 -> 39322). When the attacker has the ROF ability
   * at its tier, the post-shot cooldown is multiplied by this once (a shorter cooldown
   * == faster fire), rounded, min 1. Applied exactly once. See combat.ts fireAt.
   */
  readonly veteranRofFx: number;
  // -------------------------------------------------------------------------
  // LOW-POWER PROPORTIONAL PENALTY (retail LowPowerPenaltyModifier / Min/Max)
  // -------------------------------------------------------------------------
  // Retail slows production PROPORTIONALLY to the power shortfall rather than a flat
  // half-speed: buildSpeed = clamp(1 - shortFrac*modifier, min, max) where
  // shortFrac = (drained - produced) / drained. See production.ts chargeFrontItem.
  /** LowPowerPenaltyModifier as Q16.16 (retail 1 -> 65536). Scales the shortfall fraction. */
  readonly lowPowerPenaltyModifierFx: number;
  /** MinLowPowerProductionSpeed as Q16.16 (retail .5 -> 32768). Lower clamp on build speed. */
  readonly minLowPowerProductionSpeedFx: number;
  /** MaxLowPowerProductionSpeed as Q16.16 (retail .8 -> 52429). Upper clamp on build speed. */
  readonly maxLowPowerProductionSpeedFx: number;
  /**
   * MultipleFactory speed multiplier per EXTRA live same-kind factory, Q16.16 (retail
   * 0.8 -> 52429; 65536 == no bonus). Build time is scaled by fx^(n-1) where n is the
   * count of the owning player's live factories of the queue's kind. See production.ts.
   */
  readonly multipleFactoryFx: number;
}

/**
 * The complete sim-facing rules database for a faction slice. String-keyed
 * registries keyed by canonical uppercase typeName. Construct once and attach to
 * the World (see world.ts / state.ts).
 */
export interface SimGameRules {
  readonly general: SimGeneralRules;
  /** Buildings keyed by uppercase typeName. */
  readonly buildings: ReadonlyMap<string, SimBuildingDef>;
  /** Units keyed by uppercase typeName. */
  readonly units: ReadonlyMap<string, SimUnitDef>;
  /** Weapons keyed by uppercase name (see {@link canonType}). */
  readonly weapons: ReadonlyMap<string, SimWeaponDef>;
  /** Warheads keyed by uppercase name. */
  readonly warheads: ReadonlyMap<string, SimWarheadDef>;
  /** Projectiles keyed by uppercase name. */
  readonly projectiles: ReadonlyMap<string, SimProjectileDef>;
}

/** Uppercase-canonicalize a type id for registry keying (ASCII ids only). */
export function canonType(id: string): string {
  return id.toUpperCase();
}

/** Look up a building def by (case-insensitive) typeName. */
export function getBuildingDef(rules: SimGameRules, typeName: string): SimBuildingDef | undefined {
  return rules.buildings.get(canonType(typeName));
}

/** Look up a unit def by (case-insensitive) typeName. */
export function getUnitDef(rules: SimGameRules, typeName: string): SimUnitDef | undefined {
  return rules.units.get(canonType(typeName));
}

/** Look up a weapon def by (case-insensitive) name. */
export function getWeaponDef(rules: SimGameRules, name: string): SimWeaponDef | undefined {
  return name === '' ? undefined : rules.weapons.get(canonType(name));
}

/** Look up a warhead def by (case-insensitive) name. */
export function getWarheadDef(rules: SimGameRules, name: string): SimWarheadDef | undefined {
  return name === '' ? undefined : rules.warheads.get(canonType(name));
}

/** Look up a projectile def by (case-insensitive) name. */
export function getProjectileDef(rules: SimGameRules, name: string): SimProjectileDef | undefined {
  return name === '' ? undefined : rules.projectiles.get(canonType(name));
}

/**
 * The primary weapon def of an entity's def (unit or building), or undefined if unarmed
 * / unknown. Prefers `primaryWeapon`; falls back to `secondaryWeapon` when the primary is
 * empty but a secondary exists. Pure lookup over the rules registries.
 */
export function primaryWeaponOfDef(
  rules: SimGameRules,
  def: { readonly primaryWeapon: string; readonly secondaryWeapon: string },
): SimWeaponDef | undefined {
  return getWeaponDef(rules, def.primaryWeapon) ?? getWeaponDef(rules, def.secondaryWeapon);
}

// ---------------------------------------------------------------------------
// Veterancy (rank constants + speed scaling)
// ---------------------------------------------------------------------------
// These live HERE (not combat.ts) because path/movement.ts must apply the veteran
// speed multiplier centrally in assignPath — every move plan, including a plain
// right-click Move order — and combat.ts already imports movement.ts, so hosting
// them in combat would create an import cycle. combat.ts re-exports them so its
// public veterancy API is unchanged.

/** Veterancy ranks (matches Entity.veterancy encoding). */
export const VETERANCY_ROOKIE = 0;
export const VETERANCY_VETERAN = 1;
export const VETERANCY_ELITE = 2;

/** Multiply an integer by a Q16.16 factor, integer floor: floor(v * fx / 65536). */
export function applyFx(v: number, fx: number): number {
  return Math.trunc((v * fx) / 65536);
}

/**
 * True iff a unit at `veterancy` has the ability whose veteran-tier flag is `vetFlag`
 * and raw-elite-tier flag is `eliteFlag`. Retail ability gating: at the VETERAN tier the
 * veteran list decides; at the ELITE tier the ability is the UNION of the veteran and raw
 * elite lists (an elite keeps every veteran ability plus its elite-only ones). Rookie has
 * no abilities.
 */
export function hasVeterancyAbility(
  veterancy: number,
  vetFlag: boolean,
  eliteFlag: boolean,
): boolean {
  if (veterancy >= VETERANCY_ELITE) return vetFlag || eliteFlag;
  if (veterancy >= VETERANCY_VETERAN) return vetFlag;
  return false;
}

/**
 * Scale a base leptons/tick speed by the unit's veterancy using VeteranSpeed (Q16.16),
 * gated by the FASTER ability: the multiplier is applied EXACTLY ONCE (retail-correct — no
 * per-tier squaring) and only when the unit has FASTER at its tier (veteran list at veteran,
 * union at elite). Integer floor, clamped to >= the base (a promotion never slows a unit) and
 * to at least 1. Applied CENTRALLY by path/movement.ts assignPath whenever a move is
 * (re)planned, and by combat's mid-move promotion hook. `def` is the unit's SimUnitDef (its
 * FASTER flags); undefined (buildings, unknown types) never gets the bonus.
 */
export function veteranScaleSpeed(
  rules: SimGameRules,
  veterancy: number,
  baseSpeed: number,
  def: SimUnitDef | undefined,
): number {
  if (veterancy <= VETERANCY_ROOKIE || def === undefined) return baseSpeed;
  if (!hasVeterancyAbility(veterancy, def.vetHasFaster, def.eliteHasFaster)) return baseSpeed;
  const fx = rules.general.veteranSpeedFx;
  if (fx <= 0) return baseSpeed;
  const s = applyFx(baseSpeed, fx);
  if (s < baseSpeed) return baseSpeed;
  return s < 1 ? 1 : s;
}

/** An empty rules set — the default a World uses when none is supplied (tests). */
export const EMPTY_SIM_GAME_RULES: SimGameRules = {
  general: {
    buildSpeedFx: 0,
    refundPercent: 0,
    growthRateFx: 0,
    tiberiumGrows: false,
    oreValuePerBail: 0,
    baseUnit: '',
    harvesterUnit: '',
    veteranRatioFx: 0,
    veteranCombatFx: 0,
    veteranSpeedFx: 0,
    veteranArmorFx: 0,
    veteranRofFx: 0,
    // Neutral defaults so an empty ruleset never over-penalizes/over-speeds production:
    // no low-power penalty (modifier 0 -> speed clamps to max 1.0) and no factory bonus.
    lowPowerPenaltyModifierFx: 0,
    minLowPowerProductionSpeedFx: 65536,
    maxLowPowerProductionSpeedFx: 65536,
    multipleFactoryFx: 65536,
  },
  buildings: new Map(),
  units: new Map(),
  weapons: new Map(),
  warheads: new Map(),
  projectiles: new Map(),
};
