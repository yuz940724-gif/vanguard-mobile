// The combat system — weapons, warheads, attack orders, guard, veterancy, and death.
//
// SCOPE (Stage 2 of the game layer)
// ---------------------------------
// This module owns everything between "a unit wants to shoot" and "a target dies":
//   * AttackEntity / AttackMove / Stop orders (validated in advance() Phase A, applied here
//     via the small order helpers below).
//   * ENGAGEMENT: an armed entity in range of a valid target fires when its weapon cooldown
//     is ready, dealing warhead-scaled damage immediately (v1 same-tick hit for ALL weapons
//     incl. non-inviso — a documented deferral of projectile travel).
//   * CHASE: an out-of-range attacker paths toward its target (reusing path/movement.ts) and
//     re-evaluates every ENGAGE_REPATH_INTERVAL ticks; it stops to fire once in range (v1
//     does not fire while moving — documented).
//   * GUARD: an idle armed unit auto-engages the nearest hostile within its guard radius.
//   * DEATH: hp<=0 removes the entity through the single removal path (buildings via
//     construction.removeBuilding to free occupancy; units via entity removal + a harvester/
//     dock economy-teardown hook), and credits the killer with veterancy.
//   * VETERANCY promotion + the veteran combat/speed multipliers.
//   * EVENTS: UnitKilled / BuildingDestroyed / UnitPromoted (EVA hooks).
//
// WHERE IT RUNS (pipeline SLOT ordering, documented in world/systems.ts)
// ----------------------------------------------------------------------
// combatSystem is a new fixed slot that runs AFTER movementSystem: movement integrates the
// tick's positions first, then combat resolves engagement against the FINAL positions for
// the tick. This means a unit that reaches range this tick can fire this tick, and an
// attacker that must chase sets its move goal here and the (earlier-in-pipeline) movement
// integrates it NEXT tick — the one-tick chase latency is deterministic and documented.
//
// ============================================================================
// RANGE / DAMAGE / COOLDOWN SEMANTICS (verified against ModEnc + the Stage-2 brief)
// ============================================================================
// RANGE: center-to-center distance in leptons, compared as SQUARED euclidean against
// rangeLeptons^2 to stay integer-only (no sqrt). The boundary is INCLUSIVE: a target at
// EXACTLY rangeLeptons is in range (distSq <= range^2). MinimumRange, when > 0, is an
// EXCLUSIVE lower bound (distSq > minRange^2) — a target inside the min range cannot be
// hit. Both boundaries are boundary-tested. Distances use squaredEuclideanLeptons.
//
// DAMAGE: dealt = floor(weaponDamage * verses[targetArmor] / 100), integer floor (RA2
// truncates). verses[targetArmor] is the warhead's per-armor percent (rules.ts). A 0%
// verses entry yields 0 damage. FIDELITY: vanilla treats 0% as a FORBIDDEN target (the
// weapon refuses the attack) and 1% as "no passive-acquire but manual/force/retaliate
// allowed"; per the brief the v1 slice implements 0% as NO-DAMAGE-BUT-STILL-TARGETABLE and
// defers the 1%/2% acquisition special-cases (documented). Veterancy scales damage AFTER
// the verses multiplier (see veteranScaleDamage).
//
// COOLDOWN: after a volley the attacker's weaponCooldown is set to the weapon's ROF (ticks);
// it decrements once per combat tick and the weapon may fire again at 0. Exact cadence: a
// weapon with ROF=r fires on tick t, then not again until tick t+r (r ticks between shots).
//
// BURST: a weapon with Burst=n fires n shots in the SAME tick (n immediate damage
// applications). FIDELITY: vanilla STAGGERS burst shots a few frames apart (BurstDelay); v1
// applies them together, which is equivalent for total damage and keeps the sim tick-atomic.
//
// PROJECTILE TRAVEL: v1 resolves EVERY hit the same tick, inviso or not. FIDELITY: real
// non-inviso projectiles (Cannon/arcing, missiles) travel over several frames and can miss a
// moving target; deferred. The projectile flags are carried in the rules for that later
// stage.
//
// ACQUISITION RULE (deterministic — the guard + attack-move target picker)
// ------------------------------------------------------------------------
// The nearest HOSTILE entity within weapon range, scanning entities in ASCENDING ENTITY-ID
// order and keeping the best only on a STRICTLY-smaller squared distance, so equidistant
// candidates resolve to the LOWEST entity id. "Hostile" = alive, owned by a DIFFERENT
// non-neutral player (owner >= 0 and != attacker.owner), and targetable by the attacker's
// warhead (verses row exists). FIDELITY: vanilla uses a richer threat-rating (unit value,
// weapon effectiveness, current target); v1's nearest-then-lowest-id rule is deferred-from
// that but is fully deterministic and documented.
//
// TURRET FACING (Stage 1, Feature 3 — sim side only; render reads it next stage)
// -------------------------------------------------------------------------------
// Entities carry both a BODY facing (`facing`, the travel direction) and a TURRET facing
// (`turretFacing`). A TURRETED vehicle (SimUnitDef.hasTurret, i.e. rules `Turret=yes`) that is
// engaging swivels its turret toward the target's bearing at a documented turn rate
// ({@link TURRET_TURN_RATE} binary-angle units/tick, shortest-arc via facingDelta) while the
// hull keeps travelling; when idle (no target) the turret EASES back to the body facing at the
// same rate. A NON-turreted unit (and every building) keeps turretFacing === facing every tick
// (it aims by rotating the whole body), so turretFacing is always a total, defined field.
//
// FIRING CONE: a turreted unit fires only when its turret is within {@link TURRET_FIRE_CONE}
// of the exact target bearing (|facingDelta(turretFacing, bearing)| <= cone) AND in range —
// so a unit that just acquired a target off to its side must first rotate the turret onto it
// before the first shot (vanilla-style; simple + deterministic). Non-turreted units have no
// cone gate (body-aim is not modeled as a fire delay in v1 — documented), matching the prior
// behaviour so their combat timing is unchanged. Buildings (sentry guns) are treated as
// non-turreted for firing (their turret, if any, is cosmetic and deferred to render).
//
// Facing is only ever CHANGED by movement (body) and by this turret logic (turret); combat
// still does not rotate the BODY to face a target when firing (the pre-existing FIDELITY note
// below), so the non-turreted turretFacing === facing invariant is maintained by syncing
// turretFacing to facing here each tick for every non-turreted entity.
//
// DETERMINISM: integer-only, no float/Date/random, all iteration over the ordered entity
// store (ascending insertion == id order). No rng is consumed by combat. Turret rotation is
// pure integer binary-angle math (coords.ts facingDelta/rotateFacing/facingToward — no atan2).

import type { World, Entity } from '../world/world.js';
import { EntityState, CombatMode } from '../world/world.js';
import { LEPTONS_PER_CELL, squaredEuclideanLeptons, leptonToCell, facingToward, facingDelta, rotateFacing } from '../world/coords.js';
import {
  getUnitDef,
  getWarheadDef,
  primaryWeaponOfDef,
  type SimGameRules,
  type SimUnitDef,
  type SimWeaponDef,
  type SimWarheadDef,
  ARMOR_CLASS_COUNT,
  VETERANCY_ROOKIE,
  VETERANCY_VETERAN,
  VETERANCY_ELITE,
  applyFx,
  veteranScaleSpeed,
  hasVeterancyAbility,
} from './rules.js';
// Re-export the veterancy API from its new home (rules.ts) so existing importers of
// combat.ts (tests, UI) are unaffected. See rules.ts for why it moved: movement.ts
// applies the veteran speed multiplier centrally and cannot import combat.ts (cycle).
export { VETERANCY_ROOKIE, VETERANCY_VETERAN, VETERANCY_ELITE, veteranScaleSpeed } from './rules.js';
import { buildingDefOfEntity, removeBuilding, firstFreeRingCell } from './construction.js';
import { stopHarvester } from './economy.js';
import { startMoveToCell, stopMoving, entityLeptonsPerTick, cellEnterable, hullTurnRate } from '../path/movement.js';
import { removeUnitCell, unitCountAt, cellHasUnit } from '../world/unitGrid.js';
import { isCellVisible } from './fog.js';

/** SimEvent kind strings emitted by combat (EVA / UI hooks). Stable, PascalCase. */
export const COMBAT_EVENTS = {
  /** A (non-building) unit was destroyed. detail: `TYPE#victim by #killer` — the leading TYPE
   * name lets render consumers size the death effect (infantry piff vs vehicle fireball) since the
   * victim is deleted this tick. No `@x,y` (units carry no placeable anchor). NOT hashed — additive. */
  UnitKilled: 'UnitKilled',
  /**
   * A building was destroyed. detail: `TYPE#victim@x,y by #killer` — the `@x,y` is the
   * victim building's ANCHOR CELL (same `#id@x,y` convention UnitReady uses), so render-side
   * consumers (event-jump camera, fog-gated audio) can locate the death without the entity
   * (the sim deletes the victim the same tick). Events are NOT hashed — additive only.
   */
  BuildingDestroyed: 'BuildingDestroyed',
  /** A unit was promoted. detail: `#id -> veteran|elite`. */
  UnitPromoted: 'UnitPromoted',
  /**
   * A weapon FIRED this tick (Stage 2 combat VFX — a RENDER observability hook the
   * effects layer reads to spawn a muzzle flash + tracer). detail is a compact
   * space-free key=value list (see {@link encodeShotFired}):
   *   `a=<attackerId> t=<targetId> w=<WEAPON> x=<attackerLeptonX> y=<attackerLeptonY> f=<turretFacing>`
   * The attacker position + turret facing let the renderer place/orient the muzzle
   * flash at the barrel; the target id lets it draw a tracer to the target's live
   * position. Emitted once per volley (NOT per burst shot — a burst is one flash in
   * v1, matching the same-tick burst model). PURE observability: the events list is
   * NOT part of hashWorld or the replay (see world.ts SimEvent) — additive + free.
   */
  ShotFired: 'ShotFired',
  /**
   * A projectile IMPACTED a point this tick (Stage 2 combat VFX). detail:
   *   `x=<leptonX> y=<leptonY> wh=<WARHEAD>`
   * The renderer spawns an impact effect (piff / explosion, scaled by warhead) at
   * (x,y). v1 resolves every hit the same tick (see PROJECTILE TRAVEL note), so an
   * impact is emitted at the target's position the tick the shot fires. Also NOT
   * hashed — additive observability.
   */
  ProjectileImpact: 'ProjectileImpact',
} as const;

/**
 * Encode a {@link COMBAT_EVENTS.ShotFired} detail string: a space-separated
 * key=value list the render effects layer parses. All values are integers except
 * the weapon name (uppercase, ASCII, no spaces — canonical rules key). Kept ASCII
 * so it round-trips through the plain SimEvent channel.
 */
export function encodeShotFired(
  attackerId: number,
  targetId: number,
  weaponName: string,
  leptonX: number,
  leptonY: number,
  turretFacing: number,
): string {
  return `a=${attackerId | 0} t=${targetId | 0} w=${weaponName} x=${leptonX | 0} y=${leptonY | 0} f=${turretFacing | 0}`;
}

/**
 * Encode a {@link COMBAT_EVENTS.ProjectileImpact} detail string. `(leptonX,leptonY)`
 * is the impact point in leptons; `warheadName` is the canonical uppercase warhead
 * id (or '' when the weapon has no resolvable warhead — the renderer then uses a
 * default small impact).
 */
export function encodeProjectileImpact(leptonX: number, leptonY: number, warheadName: string): string {
  return `x=${leptonX | 0} y=${leptonY | 0} wh=${warheadName}`;
}

/**
 * The lepton position a hit VFX should anchor to on `target`: a UNIT's own `posX/posY` (its body
 * center), but a BUILDING's drawn body anchor. The render draws a building at
 * `cellToScreen(cellX+(w-1)/2, cellY+(h-1)/2)`, i.e. lepton `(cellX+(w-1)/2)*L`. A building's own
 * `posX` is the top-left anchor cell CENTER = `(cellX+0.5)*L`, so the offset to the body anchor is
 * `((w-1)/2 - 0.5)*L = (w-2)*L/2` — NOT `(w-1)*L/2` (that overshoots by exactly half a cell / 15px,
 * the cycle-2 error this corrects: a 2x2 building's raw posX already sits ON the body, offset 0).
 * `(w-2)*L` is even (L is a power of two) so `>>1` is exact for all w incl. w=1 (=> -L/2). Pure;
 * VFX-only (unhashed observability). Exported so the client tracer endpoints center the same way.
 */
export function vfxImpactCenter(world: World, target: Entity): { x: number; y: number } {
  const b = buildingDefOfEntity(world, target);
  if (b === undefined) return { x: target.posX, y: target.posY };
  return {
    x: (target.posX + (((b.foundation.w - 2) * LEPTONS_PER_CELL) >> 1)) | 0,
    y: (target.posY + (((b.foundation.h - 2) * LEPTONS_PER_CELL) >> 1)) | 0,
  };
}

/**
 * Ticks between an out-of-range attacker's chase repath re-evaluations. An attacker whose
 * target moved re-plans its route toward the target's current cell at most this often
 * (bounded work, deterministic — keyed off the global hashed world.tick). Between repaths
 * the unit keeps following its existing planned path (the movement system integrates it).
 */
export const ENGAGE_REPATH_INTERVAL = 8;

/**
 * Turret rotation speed in binary-angle units per combat tick (see coords.ts: a full turn is
 * 65536). 4096/tick = 1/16 turn per tick, so a turret sweeps a full circle in 16 ticks (~1.07s
 * at TICKS_PER_SECOND=15) and covers the worst-case 180-degree slew in 8 ticks. FIDELITY: real
 * RA2 turrets have a per-unit `ROT=` (rate-of-turn); v1 uses ONE documented constant for all
 * turreted units (per-unit ROT is deferred). Deterministic integer step via {@link rotateFacing}.
 */
export const TURRET_TURN_RATE = 4096;

/**
 * Firing cone half-width in binary-angle units: a turreted unit may fire only when the shortest
 * angle between its turretFacing and the exact target bearing is <= this (|facingDelta| <= cone).
 * 4096 == 22.5 degrees (a 45-degree total cone). FIDELITY: retail lets a weapon fire within a
 * small tolerance of alignment; v1 uses one documented cone. Chosen so a turret that is roughly
 * on-target fires without waiting for pixel-perfect alignment, but a target well off the turret's
 * current bearing must be swept onto first. Non-turreted units ignore the cone (body-aim delay
 * not modeled — see module header).
 */
export const TURRET_FIRE_CONE = 4096;

/**
 * Retaliation pursuit leash in CELLS: an idle armed unit that breaks to chase the attacker that
 * shot it (its {@link Entity.lastAttackerId}) pursues at most this many cells from the cell it
 * was standing on ({@link Entity.leashX}/leashY anchor). Beyond the leash — or once the attacker
 * dies — it returns to the anchor and drops the retaliation. Keeps a defender from being dragged
 * across the map by a fleeing raider while still letting it punish a shooter just out of guard
 * range. Deterministic integer Chebyshev bound.
 */
export const RETALIATE_LEASH_CELLS = 4;

/**
 * How often (in ticks) an idle guarding unit runs its O(entities) nearest-hostile SCAN. The
 * scan is throttled to once per this many ticks, STAGGERED by entity id ((tick + id) % period)
 * so the per-tick scan cost is spread across the population deterministically rather than every
 * armed idle unit scanning every tick. Between scans a guard still (cheaply) engages a target it
 * already holds and still retaliates against a fresh attacker (that path is driven by the O(1)
 * lastAttackerId memory, not the scan), so responsiveness to being SHOT is unthrottled; only the
 * passive "spot an enemy that wandered into range" acquisition is delayed by up to period-1
 * ticks. 5 ticks == ~1/3s at 15 TPS. Deterministic integer stagger (keyed on hashed tick + id).
 */
export const GUARD_SCAN_PERIOD = 5;

/** True iff `e` should run its throttled guard scan on `world.tick` (staggered by id). */
function guardScanDue(world: World, e: Entity): boolean {
  const period = GUARD_SCAN_PERIOD;
  const phase = (world.tick + e.id) % period;
  return phase === 0;
}

// ---------------------------------------------------------------------------
// Weapon / armor / range queries (pure)
// ---------------------------------------------------------------------------

/** The armor class index an entity presents to warheads (0 `none` if unknown). */
export function armorOfEntity(world: World, e: Entity): number {
  const name = world.types.nameOf(e.typeId);
  if (name === undefined) return 0;
  const b = buildingDefOfEntity(world, e);
  if (b !== undefined) return clampArmor(b.armor);
  const u = getUnitDef(world.rules, name);
  return u !== undefined ? clampArmor(u.armor) : 0;
}

/** Clamp an armor index into the valid [0, ARMOR_CLASS_COUNT) range. */
function clampArmor(a: number): number {
  const i = a | 0;
  if (i < 0) return 0;
  return i >= ARMOR_CLASS_COUNT ? ARMOR_CLASS_COUNT - 1 : i;
}

/** The (primary, falling back to secondary) weapon def an entity fires with, or undefined. */
export function weaponOfEntity(world: World, e: Entity): SimWeaponDef | undefined {
  const name = world.types.nameOf(e.typeId);
  if (name === undefined) return undefined;
  const b = buildingDefOfEntity(world, e);
  if (b !== undefined) return primaryWeaponOfDef(world.rules, b);
  const u = getUnitDef(world.rules, name);
  return u !== undefined ? primaryWeaponOfDef(world.rules, u) : undefined;
}

/** The SimUnitDef of an entity (its veterancy ability flags etc.), or undefined for buildings/unknown. */
function unitDefOfEntity(world: World, e: Entity): SimUnitDef | undefined {
  const name = world.types.nameOf(e.typeId);
  return name !== undefined ? getUnitDef(world.rules, name) : undefined;
}

/** True iff `e` is alive and has a usable weapon (armed). */
export function isArmed(world: World, e: Entity): boolean {
  return e.state !== EntityState.Dead && weaponOfEntity(world, e) !== undefined;
}

// ---------------------------------------------------------------------------
// Turret facing (Feature 3) — pure integer binary-angle helpers
// ---------------------------------------------------------------------------

/**
 * True iff `e` aims with an independent rotating TURRET: it is an ARMED, non-building unit whose
 * def has `hasTurret`. Buildings are excluded (their turret is cosmetic — deferred to render), and
 * an unarmed unit has nothing to aim, so both keep turretFacing === facing (body-aim). Pure query.
 */
export function entityHasTurret(world: World, e: Entity): boolean {
  if (buildingDefOfEntity(world, e) !== undefined) return false;
  const name = world.types.nameOf(e.typeId);
  const u = name !== undefined ? getUnitDef(world.rules, name) : undefined;
  return u?.hasTurret === true && weaponOfEntity(world, e) !== undefined;
}

/** The binary-angle bearing from `attacker` toward `target` (integer octant math; no atan2). */
export function bearingTo(attacker: Entity, target: Entity): number {
  return facingToward(target.posX - attacker.posX, target.posY - attacker.posY);
}

/**
 * Rotate `e.turretFacing` toward `desired` by at most `rate` binary-angle units this tick, along
 * the shortest arc (coords.ts facingDelta picks the sign). Snaps exactly onto `desired` when the
 * remaining angle is within one step (no overshoot/oscillation). Mutates and returns nothing.
 *
 * `rate` is the unit's ROT-derived turn rate (same as its hull — retail RA2 shares ONE `ROT=` key
 * between hull and turret, so a turreted unit slews its turret at exactly the rate it turns its
 * body). Falls back to {@link TURRET_TURN_RATE} only when a rate is not supplied.
 */
function rotateTurretToward(e: Entity, desired: number, rate: number = TURRET_TURN_RATE): void {
  const step = rate > 0 ? rate : TURRET_TURN_RATE;
  const delta = facingDelta(e.turretFacing, desired); // [-32768, 32767], + == clockwise
  const mag = delta < 0 ? -delta : delta;
  if (mag <= step) {
    e.turretFacing = desired;
    return;
  }
  e.turretFacing = rotateFacing(e.turretFacing, delta < 0 ? -step : step);
}

/** True iff the turret is within {@link TURRET_FIRE_CONE} of `bearing` (aligned enough to fire). Exported for a direct cone-width unit test. */
export function turretOnTarget(e: Entity, bearing: number): boolean {
  const d = facingDelta(e.turretFacing, bearing);
  const mag = d < 0 ? -d : d;
  return mag <= TURRET_FIRE_CONE;
}

/** Keep a non-turreted entity's turret aligned with its body (turretFacing === facing). */
function syncTurretToBody(e: Entity): void {
  if (e.turretFacing !== e.facing) e.turretFacing = e.facing;
}

/**
 * The guard radius (leptons) an idle armed unit auto-engages within: the unit def's
 * guardRangeLeptons when > 0, else a fallback to the unit's WEAPON range so an armed unit
 * still defends itself when the ruleset gives GuardRange=0 (the retail default). Documented.
 */
export function guardRangeOf(world: World, e: Entity, weapon: SimWeaponDef): number {
  const name = world.types.nameOf(e.typeId);
  const u = name !== undefined ? getUnitDef(world.rules, name) : undefined;
  const g = u?.guardRangeLeptons ?? 0;
  return g > 0 ? g : weapon.rangeLeptons;
}

/**
 * Damage a weapon+warhead deals to a target of armor class `targetArmor`, BEFORE veterancy:
 * floor(weaponDamage * verses[targetArmor] / 100). A missing warhead / short verses row
 * defaults that entry to 100% (full damage). Integer floor (documented).
 */
export function damageAgainst(
  weapon: SimWeaponDef,
  warhead: SimWarheadDef | undefined,
  targetArmor: number,
): number {
  const pct = warhead !== undefined ? (warhead.versesByArmor[targetArmor] ?? 100) : 100;
  // floor(damage * pct / 100). damage and pct are non-negative integers.
  return Math.trunc((weapon.damage * pct) / 100);
}

/**
 * True iff `attacker` at its current position is within firing range of `target`:
 * distSq <= rangeLeptons^2 AND (minRangeLeptons == 0 OR distSq > minRangeLeptons^2). Range
 * is measured center-to-center in leptons. Boundary is inclusive at max, exclusive at min.
 */
export function inRange(attacker: Entity, target: Entity, weapon: SimWeaponDef): boolean {
  const distSq = squaredEuclideanLeptons(
    { x: attacker.posX, y: attacker.posY },
    { x: target.posX, y: target.posY },
  );
  const maxSq = weapon.rangeLeptons * weapon.rangeLeptons;
  if (distSq > maxSq) return false;
  if (weapon.minRangeLeptons > 0) {
    const minSq = weapon.minRangeLeptons * weapon.minRangeLeptons;
    if (distSq <= minSq) return false;
  }
  return true;
}

/** True iff `target` is a valid hostile of `attacker` (alive, enemy, non-neutral owner). */
export function isHostile(attacker: Entity, target: Entity): boolean {
  if (target.state === EntityState.Dead) return false;
  if (target.id === attacker.id) return false;
  if (target.owner < 0) return false; // neutral/unowned is not auto-hostile
  return target.owner !== attacker.owner;
}

// ---------------------------------------------------------------------------
// Veterancy
// ---------------------------------------------------------------------------

/** The build cost of an entity's type (for veterancy points + promotion thresholds), or 0. */
export function costOfEntity(world: World, e: Entity): number {
  const name = world.types.nameOf(e.typeId);
  if (name === undefined) return 0;
  const b = buildingDefOfEntity(world, e);
  if (b !== undefined) return b.cost;
  const u = getUnitDef(world.rules, name);
  return u?.cost ?? 0;
}

/**
 * Scale a base (post-verses) damage by the attacker's veterancy using the ruleset
 * VeteranCombat (FIREPOWER) multiplier (Q16.16), gated per-unit by the FIREPOWER ability
 * and applied EXACTLY ONCE. Integer floor. Rookie = unchanged.
 *
 * FIDELITY (corrected 2026-07): retail applies VeteranCombat ONCE per shot (an elite is NOT
 * 1.21x — the extra elite firepower in retail comes from separate `Elite*` weapon overrides,
 * which the v1 slice does not model). We therefore apply the multiplier once at BOTH veteran
 * and elite (elite == veteran == 1.1x here), gated by the unit's FIREPOWER ability at its tier
 * (veteran list at veteran; union of veteran+elite lists at elite). A unit without FIREPOWER at
 * its tier gets no damage bonus. `def` undefined (unknown type) => no bonus.
 */
export function veteranScaleDamage(
  rules: SimGameRules,
  veterancy: number,
  baseDamage: number,
  def: SimUnitDef | undefined,
): number {
  if (veterancy <= VETERANCY_ROOKIE || def === undefined) return baseDamage;
  if (!hasVeterancyAbility(veterancy, def.vetHasFirepower, def.eliteHasFirepower)) return baseDamage;
  const fx = rules.general.veteranCombatFx;
  if (fx <= 0) return baseDamage;
  return applyFx(baseDamage, fx);
}

/**
 * The veterancy rank implied by `points` (accumulated victim cost) for a unit of `ownCost`
 * under the ruleset VeteranRatio. veteran once points >= ownCost * ratio; elite once
 * points >= ownCost * ratio * 2. FIDELITY: ModEnc's rule promotes after destroying strictly
 * MORE THAN ratio*cost (a +1-credit boundary) and caps at VeteranCap ranks; v1 uses ">=" and
 * exactly two levels (== VeteranCap 2), documented. Ratio is Q16.16.
 */
export function rankForPoints(rules: SimGameRules, ownCost: number, points: number): number {
  const ratioFx = rules.general.veteranRatioFx;
  if (ratioFx <= 0 || ownCost <= 0) return VETERANCY_ROOKIE;
  const veteranThreshold = applyFx(ownCost, ratioFx); // ownCost * ratio
  const eliteThreshold = veteranThreshold * 2; // ownCost * ratio * 2
  if (points >= eliteThreshold) return VETERANCY_ELITE;
  if (points >= veteranThreshold) return VETERANCY_VETERAN;
  return VETERANCY_ROOKIE;
}

/**
 * Credit `killer` with the victim's cost as veterancy points and promote it if it crossed a
 * threshold. Buildings never gain veterancy (a sentry gun does not level). Emits UnitPromoted
 * on a rank increase. Applies the new speed multiplier to an in-progress move immediately.
 */
function creditVeterancy(world: World, killer: Entity, victimCost: number): void {
  if (buildingDefOfEntity(world, killer) !== undefined) return; // buildings don't rank up
  const name = world.types.nameOf(killer.typeId);
  const u = name !== undefined ? getUnitDef(world.rules, name) : undefined;
  if (u === undefined || !isArmed(world, killer)) return;
  killer.veterancyPoints = (killer.veterancyPoints + victimCost) | 0;
  const newRank = rankForPoints(world.rules, u.cost, killer.veterancyPoints);
  if (newRank > killer.veterancy) {
    killer.veterancy = newRank;
    world.pushEvent({
      tick: world.tick,
      // Player-scope the detail (`p<owner> #<id> -> rank`) so the render feed keeps a promotion
      // only for its owner (hud keepFeedEvent scopes by the leading `p<N>`); without the tag an
      // ENEMY promotion leaked into the local feed. soundBridge already gates via the local-id
      // snapshot, and its victimIdOf greps the first `#<id>` anywhere so the prefix is transparent.
      kind: COMBAT_EVENTS.UnitPromoted,
      detail: `p${killer.owner} #${killer.id} -> ${newRank === VETERANCY_ELITE ? 'elite' : 'veteran'}`,
    });
    // A promoted unit that is currently moving gets its faster speed applied at once.
    if (killer.state === EntityState.Moving) {
      killer.moveSpeed = veteranScaleSpeed(
        world.rules,
        killer.veterancy,
        entityLeptonsPerTick(world, killer),
        u,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Death / removal (the single removal path, with economy teardown hook)
// ---------------------------------------------------------------------------

/**
 * Kill `victim`: emit the right event, credit the killer's veterancy (when killer given),
 * and remove the entity through the SINGLE removal path — buildings via
 * construction.removeBuilding (frees footprint occupancy); non-building units via the
 * economy teardown hook (harvester/dock cleanup) + entity removal. Idempotent: a
 * already-dead/absent victim is a no-op. `killerId` is -1 for non-attributed deaths.
 */
export function killEntity(world: World, victimId: number, killerId: number): void {
  const victim = world.entities.get(victimId);
  if (victim === undefined || victim.state === EntityState.Dead) return;
  const victimCost = costOfEntity(world, victim);
  const bdef = buildingDefOfEntity(world, victim);
  const victimTypeName = world.types.nameOf(victim.typeId) ?? '?';

  if (bdef !== undefined) {
    world.pushEvent({
      tick: world.tick,
      kind: COMBAT_EVENTS.BuildingDestroyed,
      // `@x,y` = the victim's anchor cell: the victim entity is deleted this tick, so the
      // detail is the ONLY way render-side consumers (audio fog gate, Space-jump) can place it.
      detail: `${victimTypeName}#${victimId}@${victim.cellX},${victim.cellY} by #${killerId}`,
    });
    // removeBuilding frees the footprint occupancy and drops the entity (state -> Dead).
    removeBuilding(world, victimId);
  } else {
    world.pushEvent({
      tick: world.tick,
      kind: COMBAT_EVENTS.UnitKilled,
      // Lead with the victim TYPE NAME (like BuildingDestroyed) so render consumers can size the
      // death effect (infantry piff vs vehicle fireball) — the victim entity is deleted this tick,
      // so the detail is the ONLY class hint available. UNHASHED observability; parsers take the
      // FIRST `#id` as the victim (tolerant of the optional leading TYPE token).
      detail: `${victimTypeName}#${victimId} by #${killerId}`,
    });
    // ECONOMY TEARDOWN HOOK: a dying harvester must release any dock it holds/queued for so
    // the refinery FIFO never blocks on a ghost (economy.ts owns the harvester/dock state).
    teardownHarvesterOnDeath(world, victimId);
    // Stage-1 unit occupancy: release the dead unit's resting cell so pathing/spawns treat it
    // as free again (buildings use the separate footprint-occupancy path in removeBuilding).
    removeUnitCell(world, victim.cellX, victim.cellY);
    victim.state = EntityState.Dead;
    world.entities.delete(victimId);
  }

  // Any attackers whose persisted target was this victim lose their task (return to Idle);
  // AttackMove keeps its destination and reacquires the next opportunity target.
  clearTargetReferences(world, victimId);

  // Credit the killer AFTER removal so a self-kill edge (killer == victim) can't crash.
  if (killerId >= 0 && killerId !== victimId) {
    const killer = world.entities.get(killerId);
    if (killer !== undefined && killer.state !== EntityState.Dead) {
      creditVeterancy(world, killer, victimCost);
    }
  }
}

/**
 * Economy teardown for a dying harvester (the hook the brief requires): if the entity has a
 * harvester state, release it from any refinery dock (occupant or queued) and drop its
 * harvester record so the FIFO stays consistent. No-op for non-harvesters. The economy
 * system's own reap pass (E2) is the steady-state cleaner; this hook makes teardown happen
 * AT death so a mid-cycle kill never leaves a ghost occupying a dock for a tick.
 */
function teardownHarvesterOnDeath(world: World, entityId: number): void {
  const g = world.game.global;
  const hs = g.harvesters.get(entityId);
  if (hs === undefined) return;
  // Release from whichever dock references it.
  for (const d of g.docks.values()) {
    if (d.occupantId === entityId) d.occupantId = -1;
    if (d.queue.length > 0) d.queue = d.queue.filter((h) => h !== entityId);
  }
  g.harvesters.delete(entityId);
}

/** Clear any entity's combat target that referenced `victimId` (return those to Idle). */
function clearTargetReferences(world: World, victimId: number): void {
  for (const e of world.entities.valuesInOrder()) {
    if (e.combatMode === CombatMode.Attack && e.combatTargetId === victimId) {
      e.combatMode = CombatMode.None;
      e.combatTargetId = -1;
      if (e.state === EntityState.Moving) stopMoving(e);
    }
    // Retaliation memory pointing at the dead attacker is dropped so a pursuer stops chasing a
    // ghost; it will return to its leash anchor on its next guard step (see stepGuard).
    if (e.lastAttackerId === victimId) e.lastAttackerId = -1;
  }
}

// ---------------------------------------------------------------------------
// Firing
// ---------------------------------------------------------------------------

/**
 * Fire `attacker`'s weapon at `target` this tick: apply `burst` immediate damage
 * applications (v1 same-tick), scaled by veterancy, and set the cooldown to ROF. If the
 * target's hp reaches 0 it is killed (attributed to `attacker`), which also credits
 * veterancy. Assumes the caller verified range + cooldown-ready + validity.
 */
function fireAt(world: World, attacker: Entity, target: Entity, weapon: SimWeaponDef): void {
  const warhead = getWarheadDef(world.rules, weapon.warhead);
  const targetArmor = armorOfEntity(world, target);
  const attackerDef = unitDefOfEntity(world, attacker);
  const base = damageAgainst(weapon, warhead, targetArmor);
  let perShot = veteranScaleDamage(world.rules, attacker.veterancy, base, attackerDef);
  // VETERAN ARMOR (STRONGER, retail-gated): a promoted TARGET that has the STRONGER ability at
  // its tier takes REDUCED damage — incoming damage divided by VeteranArmor (1.5) ONCE
  // (100 -> floor(100/1.5) == 66). Fixed-point divide: floor(dmg * 65536 / veteranArmorFx).
  const targetDef = unitDefOfEntity(world, target);
  if (
    target.veterancy > VETERANCY_ROOKIE &&
    targetDef !== undefined &&
    hasVeterancyAbility(target.veterancy, targetDef.vetHasStronger, targetDef.eliteHasStronger)
  ) {
    const armorFx = world.rules.general.veteranArmorFx;
    if (armorFx > 0) perShot = Math.trunc((perShot * 65536) / armorFx) | 0;
  }
  const shots = weapon.burst > 0 ? weapon.burst : 1;
  const total = (perShot * shots) | 0;
  // COOLDOWN with ROF veterancy gating: base cadence is the weapon ROF; a promoted attacker
  // with the ROF ability at its tier fires FASTER (cooldown *= VeteranROF 0.6, once), rounded,
  // min 1. Applied exactly once (elite uses the same 0.6).
  let cd = weapon.rof > 0 ? weapon.rof : 1;
  if (
    attacker.veterancy > VETERANCY_ROOKIE &&
    attackerDef !== undefined &&
    hasVeterancyAbility(attacker.veterancy, attackerDef.vetHasRof, attackerDef.eliteHasRof)
  ) {
    const rofFx = world.rules.general.veteranRofFx;
    if (rofFx > 0) {
      cd = Math.trunc((cd * rofFx + 32768) / 65536) | 0; // round-half-up
      if (cd < 1) cd = 1;
    }
  }
  attacker.weaponCooldown = cd;
  // FIDELITY: v1 does not rotate the attacker to face its target when firing — a firing unit
  // holds its last movement facing. Facing does not affect damage (it is cosmetic here), so
  // leaving it unchanged keeps combat purely damage-driven and deterministic. Turret/body
  // aiming is deferred to the projectile-travel stage.
  //
  // VFX OBSERVABILITY (Stage 2): emit ShotFired (muzzle flash + tracer source) and
  // ProjectileImpact (impact effect at the target). These are appended to the UNHASHED
  // events channel — they do NOT affect the sim hash, replay, or goldens (verified: hashWorld
  // and syncHash never read world.events). Emitted BEFORE any kill so the impact records the
  // target's live position this tick even when the shot is lethal. The muzzle flash is oriented
  // by the attacker's TURRET facing (turretFacing === facing for non-turreted units).
  // Center the muzzle/tracer ORIGIN on the attacker's drawn body the same way the impact centers
  // on the target — an armed BUILDING (v1: NALASR sentry) draws its body at the footprint anchor,
  // not its top-left cell, so a raw-posX muzzle would float off the gun (a unit is its own center).
  const muzzle = vfxImpactCenter(world, attacker);
  world.pushEvent({
    tick: world.tick,
    kind: COMBAT_EVENTS.ShotFired,
    detail: encodeShotFired(attacker.id, target.id, weapon.name, muzzle.x, muzzle.y, attacker.turretFacing),
  });
  // VFX ANCHOR: a building's posX/posY is its TOP-LEFT anchor cell center, but the render draws
  // the body at the FOOTPRINT CENTER — so an impact/death VFX at raw posX/posY lands off the body
  // toward its top-left corner (27–42px for the big multi-cell structures). Emit the impact at the
  // footprint center for a building target so the explosion sits ON the structure. This also
  // re-centers the death explosion (it reuses the last impact) and the fog gate. UNHASHED
  // observability — the sim hash/replay/goldens never read events, so this is determinism-safe.
  const impact = vfxImpactCenter(world, target);
  world.pushEvent({
    tick: world.tick,
    kind: COMBAT_EVENTS.ProjectileImpact,
    detail: encodeProjectileImpact(impact.x, impact.y, warhead?.name ?? ''),
  });
  if (total <= 0) return; // 0% verses (or 0 damage): still targeted, deals nothing (FIDELITY)
  target.hp = (target.hp - total) | 0;
  // RETALIATION memory: record who shot us so an idle/plain-moving target can return fire or
  // pursue this attacker even outside its normal guard scan radius (see stepGuard). Recorded
  // before the possible kill (harmless on a lethal shot — a dead target is skipped next tick).
  target.lastAttackerId = attacker.id;
  if (target.hp <= 0) {
    killEntity(world, target.id, attacker.id);
  }
}

// ---------------------------------------------------------------------------
// Acquisition (deterministic nearest-hostile-in-range)
// ---------------------------------------------------------------------------

/**
 * The nearest hostile entity to `attacker` within `radiusLeptons` (squared compare),
 * scanning entities in ascending id order and keeping the best only on a STRICTLY-smaller
 * squared distance so equidistant candidates resolve to the lowest id. Only targets the
 * attacker's warhead can reach (armor row exists — always true for length-11 rows) are
 * considered. Returns the target entity, or undefined if none.
 */
export function acquireTarget(world: World, attacker: Entity, radiusLeptons: number): Entity | undefined {
  const radSq = radiusLeptons * radiusLeptons;
  let best: Entity | undefined;
  let bestDist = 0;
  for (const e of world.entities.valuesInOrder()) {
    if (!isHostile(attacker, e)) continue;
    const distSq = squaredEuclideanLeptons(
      { x: attacker.posX, y: attacker.posY },
      { x: e.posX, y: e.posY },
    );
    if (distSq > radSq) continue;
    if (best === undefined || distSq < bestDist) {
      best = e;
      bestDist = distSq;
    }
    // Equal distance: ascending-id scan + strictly-smaller replace keeps the lowest id.
  }
  return best;
}

// ---------------------------------------------------------------------------
// Orders: AttackEntity / AttackMove / Stop (applied from advance() Phase A)
// ---------------------------------------------------------------------------

/** Result of an attack-order attempt. */
export interface AttackResult {
  readonly ok: boolean;
  readonly reason:
    | 'bad-player'
    | 'no-entity'
    | 'not-owner'
    | 'dead'
    | 'unarmed'
    | 'immovable'
    | 'no-target'
    | 'target-dead'
    | 'self'
    | 'friendly'
    | 'fogged'
    | '';
}

/** Apply an AttackEntity order: validate then set the attacker's Attack task. */
export function attackEntity(
  world: World,
  playerIndex: number,
  entityId: number,
  targetId: number,
): AttackResult {
  if (world.player(playerIndex) === undefined) return { ok: false, reason: 'bad-player' };
  const e = world.entities.get(entityId);
  if (e === undefined) return { ok: false, reason: 'no-entity' };
  if (e.owner !== playerIndex) return { ok: false, reason: 'not-owner' };
  if (e.state === EntityState.Dead) return { ok: false, reason: 'dead' };
  if (!isArmed(world, e)) return { ok: false, reason: 'unarmed' };
  if (targetId === entityId) return { ok: false, reason: 'self' };
  const t = world.entities.get(targetId);
  if (t === undefined) return { ok: false, reason: 'no-target' };
  if (t.state === EntityState.Dead) return { ok: false, reason: 'target-dead' };
  if (t.owner === e.owner) return { ok: false, reason: 'friendly' };
  // FOG-OF-WAR (Stage 3): a player may not directly attack-order a target it cannot
  // currently SEE. An ENEMY target whose cell is not in the issuing player's `visible`
  // grid is rejected 'fogged' (you can't click-attack a unit hidden in shroud). Only
  // enemy-owned targets are gated — a player's OWN units (attackable via friendly-fire
  // paths) and any already-visible target pass. This mirrors retail: force-fire onto a
  // fogged CELL (AttackMove) is allowed, but targeting a specific hidden ENTITY is not.
  // The bot is unaffected in practice (it reveals its own surroundings and only targets
  // what its squads have reached); the check is per issuing player's fog, symmetric.
  if (t.owner >= 0 && t.owner !== playerIndex && !isCellVisible(world, playerIndex, t.cellX, t.cellY)) {
    return { ok: false, reason: 'fogged' };
  }
  e.combatMode = CombatMode.Attack;
  e.combatTargetId = targetId;
  // Clear any leftover move path; the combat system (re)plans the chase.
  stopMoving(e);
  return { ok: true, reason: '' };
}

/** Apply an AttackMove order: validate then set the AttackMove task + destination cell. */
export function attackMove(
  world: World,
  playerIndex: number,
  entityId: number,
  targetCellX: number,
  targetCellY: number,
): AttackResult {
  if (world.player(playerIndex) === undefined) return { ok: false, reason: 'bad-player' };
  const e = world.entities.get(entityId);
  if (e === undefined) return { ok: false, reason: 'no-entity' };
  if (e.owner !== playerIndex) return { ok: false, reason: 'not-owner' };
  if (e.state === EntityState.Dead) return { ok: false, reason: 'dead' };
  // A building is IMMOVABLE — an ARMED defense (e.g. NALASR) would otherwise pass the isArmed gate
  // and accept an attack-move, then try to path/relocate. Reject before mutating any state.
  if (buildingDefOfEntity(world, e) !== undefined) return { ok: false, reason: 'immovable' };
  if (!isArmed(world, e)) return { ok: false, reason: 'unarmed' };
  e.combatMode = CombatMode.AttackMove;
  e.combatTargetId = -1;
  // Path toward the destination now; the combat system diverts to engage opportunity
  // targets and resumes toward the destination once they die.
  if (!startMoveToCell(world, e, targetCellX | 0, targetCellY | 0)) {
    // Unreachable destination: keep the AttackMove task (it will still guard where it
    // stands) but the unit is Idle. targetX/targetY hold the goal for later retry.
    e.hasTarget = true;
    e.targetX = (targetCellX | 0) * 256 + 128;
    e.targetY = (targetCellY | 0) * 256 + 128;
  }
  return { ok: true, reason: '' };
}

/**
 * Clear a unit's active combat task (attack / attack-move / guard) WITHOUT touching movement.
 * A fresh Move order calls this so the unit disengages and relocates instead of being snapped
 * back onto its old target by the next combat tick (retail: a Move command always overrides the
 * current attack). Unlike {@link stopEntity} this leaves state/path alone — the caller is about
 * to plan the move itself. No-op-safe on an already-idle unit.
 */
export function disengageCombat(e: Entity): void {
  e.combatMode = CombatMode.None;
  e.combatTargetId = -1;
  e.leashX = -1;
  e.leashY = -1;
}

/** Apply a Stop order: clear movement + combat task, go Idle. */
export function stopEntity(world: World, playerIndex: number, entityId: number): boolean {
  const e = world.entities.get(entityId);
  if (e === undefined || e.owner !== playerIndex) return false;
  e.combatMode = CombatMode.None;
  e.combatTargetId = -1;
  stopMoving(e);
  // cycle-4 P2-5: a Stop on a harvester must also HALT its economy cycle — otherwise the harvester
  // phase machine keeps running and it re-plans + drives off next tick (the Stop's stopMoving is a
  // no-op against the economy loop). stopHarvester parks it Stopped-at-rest (cargo kept); a no-op
  // for non-harvesters, so ordinary units are unaffected.
  stopHarvester(world, entityId);
  return true;
}

// ---------------------------------------------------------------------------
// The per-tick combat system (combatSystem — a pipeline SLOT after movement)
// ---------------------------------------------------------------------------

/**
 * combatSystem body. In the entity store's deterministic (ascending-id) order:
 *   1. tick down every entity's weapon cooldown,
 *   2. for each ALIVE ARMED entity, resolve its combat task:
 *        Attack     — chase the persisted target; fire when in range + cooldown ready.
 *        AttackMove — engage the nearest opportunity target in range; else advance toward
 *                     the destination.
 *        None       — GUARD: auto-engage the nearest hostile within the guard radius.
 * Iterating a SNAPSHOT of the current ids (taken up front) keeps the pass total even though
 * kills mutate the entity store mid-iteration: a target removed earlier this tick is simply
 * skipped (get() returns undefined / Dead).
 */
export function runCombatSystem(world: World): void {
  // Snapshot ids in ascending order so mid-pass removals (kills) don't disturb iteration.
  const ids: number[] = [];
  for (const e of world.entities.valuesInOrder()) ids.push(e.id);

  // 1. Cooldown tick-down for everyone (armed or not; harmless for unarmed). Also keep every
  //    NON-turreted entity's turret aligned with its body here (turretFacing === facing) so the
  //    invariant holds for unarmed movers and idle units that never reach the combat step below;
  //    turreted units have their turret driven in step 2 instead.
  for (let i = 0; i < ids.length; i++) {
    const e = world.entities.get(ids[i]!);
    if (e === undefined) continue;
    if (e.weaponCooldown > 0) e.weaponCooldown = (e.weaponCooldown - 1) | 0;
    if (!entityHasTurret(world, e)) syncTurretToBody(e);
  }

  // 2. Resolve each entity's combat behavior.
  for (let i = 0; i < ids.length; i++) {
    const e = world.entities.get(ids[i]!);
    if (e === undefined || e.state === EntityState.Dead) continue;
    const weapon = weaponOfEntity(world, e);
    if (weapon === undefined) continue; // unarmed: nothing to do
    switch (e.combatMode) {
      case CombatMode.Attack:
        stepAttack(world, e, weapon);
        break;
      case CombatMode.AttackMove:
        stepAttackMove(world, e, weapon);
        break;
      default:
        stepGuard(world, e, weapon);
        break;
    }
  }
}

/** Attack task: chase the persisted target into range, then fire (v1 no fire-on-move). */
function stepAttack(world: World, e: Entity, weapon: SimWeaponDef): void {
  const target = world.entities.get(e.combatTargetId);
  if (target === undefined || target.state === EntityState.Dead || target.owner === e.owner) {
    // Target gone/dead/no-longer-hostile: task complete, return to Idle (no reacquire).
    e.combatMode = CombatMode.None;
    e.combatTargetId = -1;
    if (e.state === EntityState.Moving) stopMoving(e);
    easeTurretToBody(world, e);
    return;
  }
  // Aim the turret at the target whether in range or still closing (a turreted unit rotates its
  // turret onto the target while the hull approaches). Non-turreted units keep the turret on the
  // body; the body faces travel direction (movement) until it stops.
  aimTurret(world, e, target);
  if (inRange(e, target, weapon)) {
    // In range: stop moving and fire when the cooldown is ready AND the turret is on target.
    // The stop applies the movement system's NO-STACK rule (see stopInRangeOnFreeCell): a
    // grouped attack must never hard-stop several units onto one shared tile. While a unit is
    // still sliding to a free in-range cell it holds fire (v1 no fire-on-move).
    if (e.state === EntityState.Moving && !stopInRangeOnFreeCell(world, e, target, weapon)) {
      return;
    }
    tryFire(world, e, target, weapon);
    return;
  }
  // Out of range: chase. Buildings cannot move — a stationary weapon just waits.
  if (buildingDefOfEntity(world, e) !== undefined) return;
  chaseTarget(world, e, target, weapon);
}

/** AttackMove task: engage opportunity targets in weapon range, else advance to destination. */
function stepAttackMove(world: World, e: Entity, weapon: SimWeaponDef): void {
  const target = acquireTarget(world, e, weapon.rangeLeptons);
  if (target !== undefined) {
    // An opportunity target is already in weapon range: stop, aim the turret, and fire when the
    // turret is on target (v1 no fire-on-move). inRange() rechecks the MIN range too —
    // acquireTarget only bounds the max radius, and a min-range weapon must not fire too close.
    if (e.state === EntityState.Moving) stopMoving(e);
    aimTurret(world, e, target);
    if (inRange(e, target, weapon)) tryFire(world, e, target, weapon);
    return;
  }
  // No opportunity target: ease the turret back toward the hull as we resume travelling.
  easeTurretToBody(world, e);
  // No target in range and not moving -> resolve the destination. This branch MUST NOT gate on
  // e.hasTarget: when the movement system delivers the unit to its path end it calls stopMoving,
  // which sets hasTarget=false while LEAVING targetX/targetY holding the attack-move goal. The old
  // `&& e.hasTarget` gate therefore never ran after a normal arrival, so the unit sat Idle in
  // AttackMove forever (never reverting to Guard, never re-pathing) — freezing every arrived unit
  // and stranding every bot wave. We instead always consult the persisted goal (targetX/targetY).
  if (e.state !== EntityState.Moving) {
    let goal = leptonToCell({ x: e.targetX, y: e.targetY });
    // BUILDING-DESTINATION DIVERSION (verifier-reproduced P0 fix): an attack-move aimed AT an
    // enemy building lands its goal INSIDE the building's footprint. A footprint cell is never
    // enterable (occupancy != 0), so A* refuses it as a goal, startMoveToCell below failed every
    // tick, and the old code declared the destination "genuinely unreachable" — flipping the
    // whole wave to Idle at range (probe: 8 tanks attack-moving onto a Con Yard dealt 0 damage
    // in 5000 ticks). Divert the PERSISTED goal (targetX/targetY) to the nearest free ring cell
    // around the blocked cell so the wave closes in; the opportunity acquisition at the top of
    // this function then engages the base buildings as they come into weapon range.
    if (!cellEnterable(world, goal.x, goal.y)) {
      const div = firstFreeRingCell(world, goal.x, goal.y, 1, 1);
      if (div !== undefined) {
        goal = div;
        e.targetX = div.x * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
        e.targetY = div.y * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      }
    }
    if (e.cellX === goal.x && e.cellY === goal.y) {
      // Arrived at the destination with nothing to shoot: attack-move done -> revert to Guard so a
      // later hostile in guard radius is still engaged (re-acquire runs each tick at the top).
      e.combatMode = CombatMode.None;
      e.hasTarget = false;
    } else if (startMoveToCell(world, e, goal.x, goal.y)) {
      // Short of the goal and stalled (earlier-unreachable or path-end that was not the goal
      // because the goal cell was occupied): re-path toward the attack-move destination.
      // (assignPath applies the veteran speed multiplier centrally.)
    } else {
      // The destination is genuinely unreachable: drop it and revert to plain guard rather than
      // freezing in place.
      e.combatMode = CombatMode.None;
      e.hasTarget = false;
    }
  }
}

/**
 * Guard: an idle armed unit auto-engages the nearest hostile within its guard radius, and
 * RETALIATES against whoever shot it (Fix 4):
 *   (b) A plain-MOVING unit that took fire from an attacker currently in weapon range returns
 *       fire IN PLACE for a volley without abandoning its move (it keeps its path; a turreted
 *       unit rotates the turret and fires, a non-turreted unit fires this tick). Otherwise a
 *       moving unit just eases its turret back to the hull as before.
 *   (a) An IDLE unit with nothing in its guard radius but a live attacker in {@link
 *       Entity.lastAttackerId} PURSUES that attacker within a bounded leash
 *       ({@link RETALIATE_LEASH_CELLS} from a remembered anchor), firing when it closes to
 *       range, then returns to the anchor. This lets a defender punish a shooter just outside
 *       its guard range without being dragged across the map.
 * Target STICKINESS: the retaliation attacker is preferred over a fresh nearest-scan while it
 * is a live hostile in guard range, so a guard does not flip between equidistant targets.
 */
function stepGuard(world: World, e: Entity, weapon: SimWeaponDef): void {
  if (e.state === EntityState.Moving) {
    // (b) Fire-on-move retaliation: if the attacker that shot us is a live hostile in range,
    // return fire in place WITHOUT stopping (buildings never move, so this branch is units).
    const attacker = retaliationAttacker(world, e);
    if (attacker !== undefined && inRange(e, attacker, weapon)) {
      aimTurret(world, e, attacker);
      tryFire(world, e, attacker, weapon);
      return;
    }
    easeTurretToBody(world, e);
    return;
  }
  const radius = guardRangeOf(world, e, weapon);
  // Stickiness: prefer the attacker that shot us when it is a live hostile within guard radius
  // (this path is O(1) — no scan — so retaliation stays responsive every tick). The passive
  // nearest-hostile SCAN is throttled to guardScanDue ticks to bound per-tick cost (Fix 5).
  const attacker = retaliationAttacker(world, e);
  let target = attacker !== undefined && withinRadius(e, attacker, radius) ? attacker : undefined;
  if (target === undefined && guardScanDue(world, e)) target = acquireTarget(world, e, radius);
  if (target !== undefined) {
    aimTurret(world, e, target);
    if (inRange(e, target, weapon)) tryFire(world, e, target, weapon);
    // A guard that has something in range holds position; it does not need the leash chase.
    // Clear any stale leash (we are engaging from where we stand).
    if (e.leashX >= 0) clearLeash(e);
    return;
  }
  // (a) Nothing in guard radius. If a live attacker shot us, PURSUE it within a bounded leash.
  if (attacker !== undefined && buildingDefOfEntity(world, e) === undefined) {
    pursueAttacker(world, e, attacker);
    return;
  }
  // Idle with nothing to do: drop any leash and ease the turret to rest.
  if (e.leashX >= 0) returnToLeashAnchor(world, e);
  easeTurretToBody(world, e);
}

/**
 * The live hostile recorded as this unit's last attacker ({@link Entity.lastAttackerId}), or
 * undefined if none/dead/no-longer-hostile. Clears the stale memory as a side effect so it does
 * not linger. Pure aside from that self-heal.
 */
function retaliationAttacker(world: World, e: Entity): Entity | undefined {
  if (e.lastAttackerId < 0) return undefined;
  const a = world.entities.get(e.lastAttackerId);
  if (a === undefined || a.state === EntityState.Dead || !isHostile(e, a)) {
    e.lastAttackerId = -1;
    return undefined;
  }
  return a;
}

/** True iff `target` is within `radiusLeptons` of `e` (squared compare, inclusive). */
function withinRadius(e: Entity, target: Entity, radiusLeptons: number): boolean {
  const distSq = squaredEuclideanLeptons(
    { x: e.posX, y: e.posY },
    { x: target.posX, y: target.posY },
  );
  return distSq <= radiusLeptons * radiusLeptons;
}

/**
 * Pursue `attacker` within a bounded leash: anchor the unit's current cell on the first chase
 * step, then chase toward the attacker while it stays within {@link RETALIATE_LEASH_CELLS} of
 * the anchor. When the attacker moves beyond the leash, return to the anchor and drop the
 * retaliation. Fires when it closes into range. Reuses the movement repath cadence so pursuit
 * is bounded work. Deterministic integer Chebyshev leash.
 */
function pursueAttacker(world: World, e: Entity, attacker: Entity): void {
  if (e.leashX < 0) {
    e.leashX = e.cellX;
    e.leashY = e.cellY;
  }
  const weapon = weaponOfEntity(world, e)!;
  aimTurret(world, e, attacker);
  if (inRange(e, attacker, weapon)) {
    // Closed to range: stop and fire. The pursuit succeeded.
    if (e.state === EntityState.Moving) stopMoving(e);
    tryFire(world, e, attacker, weapon);
    return;
  }
  // Give up when the shooter is UNREACHABLE within the leash: even standing at the leash edge
  // (RETALIATE_LEASH_CELLS from the anchor) the defender could not bring the attacker into
  // weapon range. Measured in cells (Chebyshev anchor->attacker vs leash + weapon-range-cells).
  const anchorDx = Math.abs(attacker.cellX - e.leashX);
  const anchorDy = Math.abs(attacker.cellY - e.leashY);
  const anchorToAttacker = anchorDx >= anchorDy ? anchorDx : anchorDy;
  const rangeCells = Math.trunc(weapon.rangeLeptons / LEPTONS_PER_CELL);
  if (anchorToAttacker > RETALIATE_LEASH_CELLS + rangeCells) {
    e.lastAttackerId = -1;
    returnToLeashAnchor(world, e);
    return;
  }
  // Also stop advancing if we have already reached the leash edge and still are not in range
  // (the attacker is dodging within reach but we must not stray further): hold position.
  const strayDx = Math.abs(e.cellX - e.leashX);
  const strayDy = Math.abs(e.cellY - e.leashY);
  if ((strayDx >= strayDy ? strayDx : strayDy) >= RETALIATE_LEASH_CELLS) {
    if (e.state === EntityState.Moving) stopMoving(e);
    return;
  }
  // Out of range but reachable within leash: chase (bounded repath cadence).
  maybeRepathToward(world, e, attacker.cellX, attacker.cellY);
}

/** Head back to the leash anchor and clear it; a unit that arrives there resumes plain guard. */
function returnToLeashAnchor(world: World, e: Entity): void {
  const ax = e.leashX;
  const ay = e.leashY;
  clearLeash(e);
  if (ax < 0) return;
  if (e.cellX === ax && e.cellY === ay) return; // already home
  if (buildingDefOfEntity(world, e) === undefined) startMoveToCell(world, e, ax, ay);
}

/** Clear a unit's pursuit-leash anchor (no active leash). */
function clearLeash(e: Entity): void {
  e.leashX = -1;
  e.leashY = -1;
}

/**
 * Aim `e`'s turret at `target`: for a turreted unit, rotate turretFacing toward the target
 * bearing by one {@link TURRET_TURN_RATE} step; for a non-turreted unit, keep the turret on the
 * body (turretFacing === facing). Called every tick the unit is engaging.
 */
function aimTurret(world: World, e: Entity, target: Entity): void {
  if (entityHasTurret(world, e)) {
    rotateTurretToward(e, bearingTo(e, target), hullTurnRate(world, e));
  } else {
    syncTurretToBody(e);
  }
}

/**
 * Ease `e`'s turret toward its resting position when NOT engaging: a turreted unit rotates its
 * turret back toward the body facing one step; a non-turreted unit snaps to the body (they are
 * always equal). This gives idle turreted units the vanilla "turret returns to face forward"
 * behaviour deterministically.
 */
function easeTurretToBody(world: World, e: Entity): void {
  if (entityHasTurret(world, e)) {
    rotateTurretToward(e, e.facing, hullTurnRate(world, e));
  } else {
    syncTurretToBody(e);
  }
}

/**
 * Fire at `target` if allowed this tick: the weapon cooldown must be ready, and (for a turreted
 * unit) the turret must be within {@link TURRET_FIRE_CONE} of the target bearing. Non-turreted
 * units have no cone gate (body-aim delay not modeled — see module header), preserving their
 * prior firing cadence. The caller has already verified range.
 */
function tryFire(world: World, e: Entity, target: Entity, weapon: SimWeaponDef): void {
  if (e.weaponCooldown > 0) return;
  // Fix 8 (cycle-13 refinement): a defensive BUILDING goes OFFLINE when the owner's power is
  // drained — BUT ONLY if the structure is `Powered=yes` in the rules. Retail takes a defense
  // offline during a shortage only when it is a powered structure (Tesla Coil, Prism Cannon, and
  // the Sentry Gun / NALASR, which is Powered=yes in retail YR data). A `Powered=no` armed
  // defense (e.g. the Pill Box) keeps firing during a shortage even though it may draw power via
  // Power=. Mobile units are never on the base power grid. def.powered is a STATIC def property;
  // isLowPower is recomputed each tick from the live building set.
  const bdef = buildingDefOfEntity(world, e);
  if (bdef !== undefined && bdef.powered && world.game.players[e.owner]!.power.isLowPower) {
    return;
  }
  if (entityHasTurret(world, e) && !turretOnTarget(e, bearingTo(e, target))) return;
  fireAt(world, e, target, weapon);
}

/**
 * Repath an out-of-range attacker toward (cellX, cellY) at most once every
 * ENGAGE_REPATH_INTERVAL ticks (keyed off the global hashed world.tick), and only when it
 * is not already heading there. Between repaths the movement system keeps following the
 * existing path. (assignPath applies the veteran speed multiplier centrally.)
 */
function maybeRepathToward(world: World, e: Entity, cellX: number, cellY: number): void {
  const goalCell = e.hasTarget ? leptonToCell({ x: e.targetX, y: e.targetY }) : undefined;
  const headingThere = e.state === EntityState.Moving && goalCell !== undefined && goalCell.x === cellX && goalCell.y === cellY;
  if (headingThere && world.tick % ENGAGE_REPATH_INTERVAL !== 0) return;
  startMoveToCell(world, e, cellX, cellY);
}

/**
 * Max candidate approach cells {@link chaseTarget} will attempt to PATH to per re-plan when the
 * target sits on an un-enterable cell (a building). Each attempt is one A* call; a failed call
 * can flood the attacker's whole connected region, so the count is bounded and the re-plan is
 * throttled (see chaseTarget). 16 covers all sides of the v1 slice's small footprints so a
 * building reachable only from its far side is still approached. Documented constant.
 */
export const APPROACH_PATH_TRIES = 16;

/**
 * True iff standing at the CENTER of cell (cx, cy) puts an attacker within firing range of
 * `target` under the {@link inRange} convention: center-to-center leptons, max inclusive,
 * min exclusive. Used to pick approach cells around a building footprint — a unit that ends
 * a move snapped onto such a cell's center is guaranteed in range on arrival.
 */
function cellCenterInWeaponRange(cx: number, cy: number, target: Entity, weapon: SimWeaponDef): boolean {
  const half = LEPTONS_PER_CELL >> 1;
  const dx = cx * LEPTONS_PER_CELL + half - target.posX;
  const dy = cy * LEPTONS_PER_CELL + half - target.posY;
  const distSq = dx * dx + dy * dy;
  if (distSq > weapon.rangeLeptons * weapon.rangeLeptons) return false;
  if (weapon.minRangeLeptons > 0 && distSq <= weapon.minRangeLeptons * weapon.minRangeLeptons) {
    return false;
  }
  return true;
}

/**
 * The deterministic list of candidate APPROACH cells for attacking `target` (which rests on an
 * un-enterable cell — a building footprint): every ENTERABLE cell in the outward ring scan
 * around the target's footprint whose center is within weapon range (see
 * {@link cellCenterInWeaponRange}), sorted by squared lepton distance to the attacker
 * ascending, tie-broken by packed cell index ascending — so the CLOSEST in-range firing spot
 * is tried first and the order is a pure function of the world (no rng; peers agree). The scan
 * covers rings out to the weapon range in cells (+1 for the footprint-to-center slack), which
 * always includes the cells hugging the footprint on the attacker's side.
 */
function approachCellsInRange(
  world: World,
  e: Entity,
  target: Entity,
  weapon: SimWeaponDef,
): { x: number; y: number }[] {
  const def = buildingDefOfEntity(world, target);
  const fw = def?.foundation.w ?? 1;
  const fh = def?.foundation.h ?? 1;
  const fx0 = target.cellX;
  const fy0 = target.cellY;
  const fx1 = fx0 + fw - 1;
  const fy1 = fy0 + fh - 1;
  const rangeCells = Math.trunc(weapon.rangeLeptons / LEPTONS_PER_CELL);
  const maxRing = rangeCells + 1 < 1 ? 1 : rangeCells + 1;
  const out: { x: number; y: number; distSq: number; idx: number }[] = [];
  for (let d = 1; d <= maxRing; d++) {
    const x0 = fx0 - d;
    const y0 = fy0 - d;
    const x1 = fx1 + d;
    const y1 = fy1 + d;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        // Only the border of THIS ring (Chebyshev distance exactly d from the footprint).
        const insidePrev = x >= x0 + 1 && x <= x1 - 1 && y >= y0 + 1 && y <= y1 - 1;
        if (insidePrev) continue;
        if (!cellEnterable(world, x, y)) continue;
        if (!cellCenterInWeaponRange(x, y, target, weapon)) continue;
        const ddx = x * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1) - e.posX;
        const ddy = y * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1) - e.posY;
        out.push({ x, y, distSq: ddx * ddx + ddy * ddy, idx: y * world.width + x });
      }
    }
  }
  out.sort((a, b) => (a.distSq !== b.distSq ? a.distSq - b.distSq : a.idx - b.idx));
  return out;
}

/**
 * Chase an out-of-range attack target (verifier-reproduced P0 fix).
 *
 * A target resting on an ENTERABLE cell (a mobile unit in the open) is chased at its own cell —
 * the pre-existing {@link maybeRepathToward} behavior, unchanged. But a BUILDING's cells all
 * carry footprint occupancy (and a docked harvester rests on such a cell), so A* — whose goal
 * must be enterable — refuses the target's cell as a goal: the old code pathed AT the anchor
 * cell, every plan failed, and a unit ordered to attack a building from out of range NEVER
 * approached it (probe: AttackEntity on a Con Yard from 20 cells did nothing forever). Instead,
 * path to the nearest enterable cell that brings the attacker within weapon range of the
 * target ({@link approachCellsInRange}), trying candidates in deterministic nearest-first order
 * until one is reachable (bounded by {@link APPROACH_PATH_TRIES}).
 *
 * THROTTLING (bounded work, deterministic): while already heading to a goal cell that still
 * puts us in range, keep following the path and only re-plan on the ENGAGE_REPATH_INTERVAL
 * cadence (same as the unit chase). While NOT moving (a fresh order, or every candidate failed
 * because the target is walled in), the re-plan attempt itself is staggered by (tick + id) %
 * ENGAGE_REPATH_INTERVAL — a failed candidate sweep costs up to APPROACH_PATH_TRIES A* floods,
 * so it must not run every tick for every besieging unit. If nothing in range is reachable the
 * unit holds position (still in Attack mode) and retries on the stagger as the field changes.
 */
function chaseTarget(world: World, e: Entity, target: Entity, weapon: SimWeaponDef): void {
  if (cellEnterable(world, target.cellX, target.cellY)) {
    maybeRepathToward(world, e, target.cellX, target.cellY);
    return;
  }
  if (e.state === EntityState.Moving && e.hasTarget) {
    const goal = leptonToCell({ x: e.targetX, y: e.targetY });
    const goalStillGood =
      cellEnterable(world, goal.x, goal.y) && cellCenterInWeaponRange(goal.x, goal.y, target, weapon);
    if (goalStillGood && world.tick % ENGAGE_REPATH_INTERVAL !== 0) return;
  } else if ((world.tick + e.id) % ENGAGE_REPATH_INTERVAL !== 0) {
    return; // staggered retry while stalled (see THROTTLING above)
  }
  const candidates = approachCellsInRange(world, e, target, weapon);
  const tries = candidates.length < APPROACH_PATH_TRIES ? candidates.length : APPROACH_PATH_TRIES;
  for (let i = 0; i < tries; i++) {
    const c = candidates[i]!;
    if (startMoveToCell(world, e, c.x, c.y)) {
      return; // assignPath applies the veteran speed multiplier centrally
    }
  }
  // No enterable in-range cell is currently reachable (the target is walled off): hold position
  // in Attack mode; the staggered retry above re-attempts as the battlefield changes.
}

/**
 * Fan-out window for {@link stopInRangeOnFreeCell}: a diverting attacker picks its free
 * in-range cell id-staggered over at most this many NEAREST candidates. Big enough to spread a
 * co-located group (which sees an identical candidate list) onto distinct cells in one pick,
 * small enough that no unit is sent around the far side of the target. Two attackers whose ids
 * collide modulo the window are separated by the movement arrival diversion on landing.
 */
export const IN_RANGE_FANOUT_WINDOW = 8;

/**
 * Bound on CONSECUTIVE in-range divert retries per attacker in {@link stopInRangeOnFreeCell}
 * (dense-siege oscillation fix). Two attackers whose ids collide modulo
 * {@link IN_RANGE_FANOUT_WINDOW} pick the SAME free candidate every re-plan; when the free
 * in-range cells run dry (more besiegers than firing tiles) they arrive alternately, find the
 * tile shared again, re-divert to each other's vacated cell, and oscillate FOREVER. After this
 * many consecutive diverts the attacker accepts its current cell even if shared — the same
 * bounded co-occupation fallback movement's arrival diversion terminates with (a stationary
 * shared firing position beats infinite oscillation; the dense case is rare). The count is
 * carried on the hashed `arrivalDiversions` entity field (movement's consecutive-diversion
 * counter, reset by every genuinely new path plan and RE-RAISED after our own divert, mirroring
 * the integrator's pattern) so it is deterministic and replay-safe. 4 comfortably exceeds the
 * 1-2 diverts a normal group fan-out needs, so ordinary sieges still settle on distinct cells.
 */
export const IN_RANGE_DIVERT_RETRIES = 4;

/**
 * In-range hard-stop with the movement system's NO-STACK rule (verifier-reproduced P1 fix).
 *
 * A grouped force-attack (AttackEntity) on a building stacked ALL attackers onto ONE tile:
 * {@link chaseTarget}/{@link approachCellsInRange} pick the same nearest in-range ring cell for
 * co-located attackers, and the old in-range stop halted each unit MID-PATH on whatever cell it
 * happened to occupy with no occupancy check — bypassing movement's arrival no-stack diversion
 * entirely (that diversion only runs at path END, which an in-range stop never reaches). Probe:
 * 6 tanks ordered onto one bunker all ended Idle on a single shared cell.
 *
 * Rule: only hard-stop on a FREE cell. Movement reconciles the unit grid before combat runs, so
 * this unit's own reservation sits on its current cell — a count above 1 means ANOTHER unit
 * (resting or passing) already holds the tile. On a shared tile, divert to a FREE approach cell
 * that is STILL within weapon range of the target, picked id-staggered from the deterministic
 * {@link approachCellsInRange} candidate list so co-located attackers (identical lists) fan out
 * to DISTINCT cells up front. Bounded work: while already heading to a still-free, still-in-range
 * goal the unit just keeps following its path (no re-plan per tick). If no free in-range cell
 * exists or none is reachable, stop on the shared cell — the same bounded co-occupation fallback
 * the movement arrival diversion terminates with (deadlock avoidance beats strict distinctness).
 *
 * Deterministic: pure function of the hashed world + entity id (no rng; combat iterates ids
 * ascending, and a settled unit's reservation is visible to every later-id unit the same tick).
 *
 * @returns true when the unit hard-stopped (callers may fire), false while it is still moving
 *          to a free in-range cell (v1 no fire-on-move: hold fire this tick).
 */
function stopInRangeOnFreeCell(world: World, e: Entity, target: Entity, weapon: SimWeaponDef): boolean {
  // Own reservation counts 1 on this cell; > 1 means the tile is shared with another unit.
  if (unitCountAt(world, e.cellX, e.cellY) <= 1) {
    stopMoving(e);
    return true;
  }
  // Already diverting to a goal that is still free, enterable, and a firing position? Keep
  // following the existing path — no re-plan.
  if (e.hasTarget) {
    const goal = leptonToCell({ x: e.targetX, y: e.targetY });
    if (
      (goal.x !== e.cellX || goal.y !== e.cellY) &&
      cellEnterable(world, goal.x, goal.y) &&
      !cellHasUnit(world, goal.x, goal.y) &&
      cellCenterInWeaponRange(goal.x, goal.y, target, weapon)
    ) {
      return false;
    }
  }
  // Pick a free in-range cell, id-staggered over the nearest IN_RANGE_FANOUT_WINDOW candidates.
  // RETRY BOUND (dense-siege oscillation fix, see {@link IN_RANGE_DIVERT_RETRIES}): each divert
  // re-plan increments the consecutive-diversion counter; once the budget is spent the attacker
  // stops chasing free tiles and settles on its current (shared) cell. Without the bound, two
  // attackers with ids colliding mod the fan-out window re-pick each other's vacated cell forever
  // when the free in-range ring runs dry.
  if (e.arrivalDiversions < IN_RANGE_DIVERT_RETRIES) {
    const candidates = approachCellsInRange(world, e, target, weapon);
    const free = candidates.filter((c) => !cellHasUnit(world, c.x, c.y));
    if (free.length > 0) {
      const window = free.length < IN_RANGE_FANOUT_WINDOW ? free.length : IN_RANGE_FANOUT_WINDOW;
      const pick = free[e.id % window]!;
      // startMoveToCell -> assignPath resets arrivalDiversions to 0 (a fresh plan); re-raise it
      // to the incremented count so OUR OWN consecutive diverts keep accumulating toward the
      // budget (the exact pattern movement's arrival diversion uses). Any genuinely new intent
      // (a fresh order, a chase re-plan) still resets the count via its own assignPath.
      const diverts = e.arrivalDiversions;
      if (startMoveToCell(world, e, pick.x, pick.y)) {
        e.arrivalDiversions = (diverts + 1) | 0;
        return false;
      }
    }
  }
  // No free in-range cell (or unreachable, or the divert budget is spent): bounded
  // co-occupation fallback — settle shared.
  stopMoving(e);
  return true;
}
