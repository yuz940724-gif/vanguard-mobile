// Shared types + read-only world helpers for the modular skirmish bot.
//
// THE BOT IS A PLAYER, NOT A SYSTEM. Every module here reads the World and
// returns typed {@link Order}s (an {@link OrderDraft}, actually — the caller
// assigns orderIndex). NOTHING in this directory mutates world/entity/game
// state; all state change flows through the orders the facade returns, which
// the caller feeds into the next advance(). (A verifier greps for this: no
// assignment to `world.*`, `e.*`, `.game.*` anywhere under bot/.)
//
// DETERMINISM. The bot owns its OWN SimRng, seeded by the caller — it never
// consumes world.rng. Given (world snapshot, own rng state) the emitted order
// stream is byte-identical across runs. Modules iterate only over ordered
// structures (entity insertion order via valuesInOrder, or arrays we sort
// explicitly), never raw Map/Set iteration whose order could vary.

import type {
  World,
  Entity,
  OrderDraft,
  SimRng,
  SimGameRules,
  SimBuildingDef,
  SimUnitDef,
} from '@vanguard/sim';
import {
  EntityState,
  getBuildingDef,
  getUnitDef,
  LEPTONS_PER_CELL,
} from '@vanguard/sim';
import type { AiDb } from '@vanguard/formats';

import type { DifficultyParams } from './difficulty.js';

/**
 * A running bot module. Each module is a small, single-responsibility unit
 * (OpenRA BotModule spirit) that the facade runs in a FIXED order every tick.
 * `onTick` reads the shared {@link BotContext} and returns the orders it wants
 * issued this tick (never mutating anything).
 *
 * Heavy modules THROTTLE their decision cadence: they only do real work every
 * `K` ticks (K documented per module), returning `[]` on the off-ticks. The
 * facade always calls every module every tick; throttling is the module's own
 * concern so the pipeline stays a simple fixed sweep.
 */
export interface BotModule {
  /** Stable module name (for debugging/ordering docs). */
  readonly name: string;
  /**
   * Produce this module's orders for the current tick. MUST be a pure function
   * of (ctx.world snapshot, ctx.rng state, this module's own persisted memory).
   * MUST NOT mutate the world. May advance ctx.rng and its own memory.
   */
  onTick(ctx: BotContext): OrderDraft[];
}

/**
 * The per-tick shared context handed to every module. Read-only view of the
 * world plus the bot's identity, its rng, its difficulty bundle, and the
 * resolved AI database (task forces). Cheap derived facts a module wants can be
 * computed via the helpers below.
 */
export interface BotContext {
  /** The authoritative world (READ-ONLY to modules). */
  readonly world: World;
  /** The bot's player index. */
  readonly playerIndex: number;
  /** The bot's own deterministic rng (NEVER world.rng). */
  readonly rng: SimRng;
  /** The sim rules the game is running (same object the world holds). */
  readonly rules: SimGameRules;
  /** Resolved AI database (task forces / team types) from aimd. */
  readonly aiDb: AiDb;
  /** Difficulty parameter bundle (see difficulty.ts). */
  readonly difficulty: DifficultyParams;
}

// ---------------------------------------------------------------------------
// Read-only world query helpers (shared by modules). All are pure and iterate
// only over deterministic structures.
// ---------------------------------------------------------------------------

/** True iff `e` is alive (not in the Dead lifecycle state). */
export function isAlive(e: Entity): boolean {
  return e.state !== EntityState.Dead;
}

/** The type string of an entity, or '' if the type is somehow unknown. */
export function typeNameOf(world: World, e: Entity): string {
  return world.types.nameOf(e.typeId) ?? '';
}

/** The building def for an entity's type, or undefined if it is not a building. */
export function buildingDefOf(
  world: World,
  rules: SimGameRules,
  e: Entity,
): SimBuildingDef | undefined {
  const name = typeNameOf(world, e);
  return name === '' ? undefined : getBuildingDef(rules, name);
}

/** The unit def for an entity's type, or undefined if it is not a unit. */
export function unitDefOf(
  world: World,
  rules: SimGameRules,
  e: Entity,
): SimUnitDef | undefined {
  const name = typeNameOf(world, e);
  return name === '' ? undefined : getUnitDef(rules, name);
}

/**
 * All ALIVE entities owned by `owner`, in deterministic entity-insertion order.
 * The single canonical iteration the modules build on.
 */
export function ownedEntities(world: World, owner: number): Entity[] {
  const out: Entity[] = [];
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner === owner && isAlive(e)) out.push(e);
  }
  return out;
}

/** Alive buildings owned by `owner`, insertion order. */
export function ownedBuildings(
  world: World,
  rules: SimGameRules,
  owner: number,
): Entity[] {
  return ownedEntities(world, owner).filter(
    (e) => buildingDefOf(world, rules, e) !== undefined,
  );
}

/** Alive units (non-buildings) owned by `owner`, insertion order. */
export function ownedUnits(
  world: World,
  rules: SimGameRules,
  owner: number,
): Entity[] {
  return ownedEntities(world, owner).filter(
    (e) => buildingDefOf(world, rules, e) === undefined,
  );
}

/** Count of alive owned entities whose type string equals `typeName` (case-insensitive). */
export function countOwnedType(
  world: World,
  owner: number,
  typeName: string,
): number {
  const want = typeName.toUpperCase();
  let n = 0;
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== owner || !isAlive(e)) continue;
    if (typeNameOf(world, e).toUpperCase() === want) n++;
  }
  return n;
}

/** The bot's live Construction Yard entity (first in insertion order), or undefined. */
export function conYardOf(
  world: World,
  rules: SimGameRules,
  owner: number,
): Entity | undefined {
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== owner || !isAlive(e)) continue;
    const def = buildingDefOf(world, rules, e);
    if (def?.isConYard === true) return e;
  }
  return undefined;
}

/**
 * The lepton centroid of a player's buildings (or a single fallback point), used
 * as a stable "base center". Integer-only average. Returns undefined if the
 * player owns no buildings.
 */
export function baseCentroid(
  world: World,
  rules: SimGameRules,
  owner: number,
): { x: number; y: number } | undefined {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const e of ownedBuildings(world, rules, owner)) {
    sx += e.posX;
    sy += e.posY;
    n++;
  }
  if (n === 0) return undefined;
  return { x: Math.trunc(sx / n), y: Math.trunc(sy / n) };
}

/**
 * Convert a cell coordinate to the lepton position of its CENTER. Shared by
 * modules that want to aim orders at a cell.
 */
export function cellCenterLeptons(cellX: number, cellY: number): { x: number; y: number } {
  return {
    x: cellX * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1),
    y: cellY * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1),
  };
}
