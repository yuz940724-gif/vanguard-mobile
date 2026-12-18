// The deterministic world state and its construction.
//
// The World is the complete authoritative simulation state for one game. It is
// a plain-data object graph (no floats, no wall-clock, no unordered iteration)
// so that two peers advancing the same World with the same ordered orders reach
// bitwise-identical states every tick — the foundation of lockstep multiplayer.
//
// FORMAT-AGNOSTIC INPUT
// ---------------------
// This module (and this whole package) never imports @vanguard/formats. Map and
// ruleset data enter as plain-data interfaces (`SimMapData`, entity type strings),
// keeping the sim headless and testable with synthetic fixtures.
//
// ENTITY TYPE INTERNING
// ---------------------
// Entity "type" is a human-readable string (e.g. "GGI", "HTNK") but hashing and
// per-tick comparisons want small integers. The World owns a `TypeRegistry` that
// interns each type string to a monotonically-assigned int id the first time it
// is seen. Interning is deterministic because type ids are assigned in the fixed
// order strings are first registered (which the sim controls via ordered orders).

import { createRng, type SimRng } from '../prng/prng.js';
import { OrderedIdMap } from '../collections/deterministic.js';
import { EMPTY_SIM_GAME_RULES, type SimGameRules } from '../game/rules.js';
import { createGameState, type GameState } from '../game/state.js';

/**
 * Plain-data map input. `cells` is a row-major (`y * width + x`) grid of terrain
 * passability codes — one byte per cell. The sim only needs passability here;
 * richer terrain metadata is a rules concern handled elsewhere.
 */
export interface SimMapData {
  readonly width: number;
  readonly height: number;
  /** Row-major terrain codes, length must equal width*height. */
  readonly cells: Uint8Array;
}

/** Terrain passability codes stored per cell. Extend as movement zones grow. */
export enum Terrain {
  /** Ground units may enter. */
  Clear = 0,
  /** Impassable to ground (walls, rock). */
  Blocked = 1,
  /** Water — passable to naval only. */
  Water = 2,
}

/** High-level entity lifecycle/behavior state. v1 keeps this minimal. */
export enum EntityState {
  Idle = 0,
  Moving = 1,
  Dead = 2,
}

/**
 * A unit's standing combat task (Stage 2). Drives the combat system (game/combat.ts).
 * Stable int encoding — HASHED; append only, never renumber.
 *
 *   None       — no combat task. An armed idle unit still auto-defends via GUARD (its
 *                weapon/guard range) but carries no persisted target.
 *   Attack     — ordered to attack a specific entity ({@link Entity.combatTargetId}). Chase
 *                into range, fire; when the target dies the unit returns to Idle/None.
 *   AttackMove — ordered to move to (targetX,targetY) engaging targets of opportunity along
 *                the way (the deterministic nearest-in-range acquisition rule).
 */
export enum CombatMode {
  None = 0,
  Attack = 1,
  AttackMove = 2,
}

/**
 * A simulation entity (unit or structure). Every field here participates in the
 * world hash — see hashWorld.ts. Position is stored in BOTH cell and lepton form:
 * `cell` is the occupied tile, `pos` is the exact sub-cell lepton position. They
 * are kept consistent by movement systems.
 */
export interface Entity {
  /** Deterministically-allocated unique id (monotonic per World). */
  readonly id: number;
  /** Interned type id (see TypeRegistry). */
  typeId: number;
  /** Owning player index into World.players. -1 for neutral/unowned. */
  owner: number;
  /** Occupied cell (tile) coordinate. */
  cellX: number;
  cellY: number;
  /** Exact sub-cell position in leptons. */
  posX: number;
  posY: number;
  /** Facing as a 16-bit binary angle [0, 65535]. This is the BODY/hull facing (travel dir). */
  facing: number;
  /**
   * Turret facing as a 16-bit binary angle [0, 65535]. HASHED. For a TURRETED vehicle
   * (SimUnitDef.hasTurret) the combat system rotates this toward the current target at a
   * documented turn rate while {@link facing} keeps the travel direction; an idle turret
   * eases back to {@link facing}. For a NON-turreted unit (or building) this is kept EQUAL to
   * {@link facing} (the unit aims by turning its whole body), so it is a total, always-defined
   * field. The combat system fires only when the turret is within a documented cone of the
   * target bearing (game/combat.ts, Stage 1 Feature 3). The render layer reads it next stage.
   */
  turretFacing: number;
  /** Current hit points (integer). */
  hp: number;
  /**
   * The world tick this entity was CREATED on (spawn order applied / factory exit /
   * building placed / free-unit granted). Immutable after spawn; HASHED like every
   * other entity field (reflection-completeness enforces this). Round-4 c2: the render
   * layer keys construction/buildup animation off this instead of a first-seen guess —
   * a building first RENDERED long after placement (render starvation, scroll-away,
   * late scouting) must draw its idle body, not replay its buildup from scratch.
   */
  spawnTick: number;
  /** Behavior state. */
  state: EntityState;
  /**
   * Final movement goal in leptons, if any. Present only while `state === Moving`.
   * Stored as separate fields (never undefined coordinates) with a `hasTarget`
   * flag so hashing is total and exactOptionalPropertyTypes-clean. This is the
   * CENTER of the last cell of {@link path}; the movement integrator snaps onto it
   * exactly on arrival, and a repath re-plans toward the cell containing it.
   */
  hasTarget: boolean;
  targetX: number;
  targetY: number;
  /**
   * The planned grid path as PACKED cell indices (`y * world.width + x`), start-cell
   * inclusive, produced by A* (path/astar.ts) and followed by the movement integrator
   * (path/movement.ts). Part of world state and HASHED (length + each element) so a
   * MoveEntity planned on one tick keeps being followed on subsequent ticks with no
   * fresh order, and two peers follow the identical cell sequence. Empty when not moving.
   */
  path: number[];
  /**
   * Cursor into {@link path}: the index of the NEXT waypoint cell the entity is heading
   * toward. Advances as waypoints are reached. Hashed.
   */
  pathIndex: number;
  /**
   * Count of CONSECUTIVE arrival-diversions on the CURRENT move order (path/movement.ts). When a
   * unit reaches its planned final cell only to find another unit resting there, it diverts once
   * to a nearby free cell and re-plans; this counter increments each such diversion. A fresh move
   * plan ({@link assignPath} via a real order / repath) resets it to 0. Once it reaches
   * {@link MAX_ARRIVAL_DIVERSIONS} the integrator STOPS diverting and accepts the current cell as
   * final (goes Idle) — the deterministic livelock breaker for a group of units funneling through
   * a 1-wide choke to one destination, where ping-pong diversions could otherwise never settle.
   * HASHED (it changes observable movement behavior and must stay bit-identical across peers).
   */
  arrivalDiversions: number;
  /**
   * Unspent movement budget (in the 10x-scaled octile cost space) carried from this tick to the
   * next. HASHED. The integrator spends `moveSpeed * 10 + moveBudgetCarry` scaled units per tick;
   * when the leftover is too small to advance a whole lepton (a slow unit's sub-lepton fraction on
   * a diagonal), it is banked here instead of discarded. Without this, per-axis truncation on every
   * diagonal partial-step silently dropped that fraction each tick, making diagonal ground travel
   * 7-43% slower than its octile target for the slowest units (Speed=4 harvester/MCV/infantry).
   * Reset to 0 on a fresh plan ({@link assignPath}) and on {@link stopMoving}; always 0 for a unit
   * not mid-diagonal-fraction, so it is a small, bounded (< one diagonal step's cost) accumulator.
   */
  moveBudgetCarry: number;
  /**
   * True iff the CURRENT move deliberately targets an OCCUPIED goal cell (a harvester heading to a
   * refinery dock tile inside the footprint, or a deploy/return that legitimately rests on an
   * occupied cell). HASHED. Set by {@link startMoveToCell} to mirror its `allowOccupiedGoal` opt,
   * cleared by {@link stopMoving}. The mid-path repath-on-block (path/movement.ts) reads it to decide
   * whether to preserve `allowOccupiedGoal` on the replan: a genuine dock move keeps aiming at the
   * occupied dock tile, while a PLAIN move whose goal cell merely gained a building AFTER planning is
   * diverted to a free adjacent cell (never parking on the new footprint). Without this the repath
   * inferred allow-occupied purely from goal geometry and a plain move could rest on a building
   * placed mid-path. Preserved across the integrator's own repath/arrival replans (they continue the
   * same move); a fresh {@link startMoveToCell} re-sets it, and {@link stopMoving} clears it.
   */
  pathDockGoal: boolean;
  /**
   * Movement speed in LEPTONS per tick, derived from the unit def's `Speed=` via the
   * documented conversion (path/movement.ts speedToLeptonsPerTick). Persisted (hashed) so
   * movement integrates across ticks without re-deriving. 0 means not moving. Replaces the
   * old per-order `stepLeptons`: speed is now a property of the unit type, not the order.
   */
  moveSpeed: number;
  /**
   * Standing combat task (Stage 2). See {@link CombatMode}. HASHED. `None` for unarmed
   * units, freshly-spawned units, and buildings.
   */
  combatMode: CombatMode;
  /**
   * The entity id this unit is attacking while {@link combatMode} is `Attack`, or -1.
   * HASHED. When the referenced entity dies/vanishes the combat system clears the task.
   * (AttackMove uses targetX/targetY for its destination and acquires opportunistic
   * targets fresh each tick, so it does not persist a target id.)
   */
  combatTargetId: number;
  /**
   * Ticks until this entity may fire again (weapon cooldown / reload). 0 == ready to fire.
   * Decremented each combat tick; set to the weapon's ROF after a volley. HASHED.
   */
  weaponCooldown: number;
  /**
   * Veterancy rank: 0 = rookie, 1 = veteran, 2 = elite. HASHED. Set by the combat system
   * when accumulated {@link veterancyPoints} cross the ruleset thresholds; drives the
   * veteran combat/speed multipliers (game/combat.ts). Buildings never gain veterancy.
   */
  veterancy: number;
  /**
   * Accumulated veterancy points = sum of the COSTS of enemies this unit has killed.
   * HASHED. Compared against `own cost * VeteranRatio` (and *2 for elite) to promote.
   */
  veterancyPoints: number;
  /**
   * The entity id of the last hostile that DEALT DAMAGE to this unit, or -1. HASHED. Set by the
   * combat system when a shot lands (game/combat.ts fireAt). Drives RETALIATION: an idle or
   * plain-moving armed unit that took fire returns fire on / pursues this attacker even when the
   * attacker is outside its normal guard scan radius. Cleared when the attacker dies/vanishes or
   * the retaliation completes. Not a persisted ORDER (that is combatMode/combatTargetId) — it is
   * a transient "who shot me" memory that guard/move behaviour consults.
   */
  lastAttackerId: number;
  /**
   * The cell (leashX, leashY) a retaliating unit will return to after a bounded pursuit, or -1
   * (no active leash). HASHED. Set to the unit's cell when it FIRST breaks from Idle to chase a
   * {@link lastAttackerId} attacker; the pursuit is bounded to a few cells from this anchor
   * (game/combat.ts RETALIATE_LEASH_CELLS), after which the unit returns here and clears the
   * leash. Keeps a defender from being dragged across the map by a fleeing raider.
   */
  leashX: number;
  leashY: number;
}

/** Per-player economic + power bookkeeping. All integers. */
export interface Player {
  /** Player index (position in World.players). */
  readonly index: number;
  credits: number;
  powerProduced: number;
  powerDrained: number;
}

/**
 * A deterministically-recorded event (e.g. a rejected order). Events are appended
 * in processing order during advance() and are part of neither the hash nor the
 * replay by default — they are an observability side-channel. Kept ASCII.
 */
export interface SimEvent {
  readonly tick: number;
  readonly kind: string;
  readonly detail: string;
}

/**
 * Interns entity type strings to monotonic int ids. Deterministic: ids are
 * handed out in first-seen order. Serializable via `entries()` so a replay or
 * hash can reconstruct/verify the exact mapping.
 */
export class TypeRegistry {
  private readonly toId = new Map<string, number>();
  private readonly toName: string[] = [];

  /** Intern a type string, returning its stable int id (assigning one if new). */
  intern(name: string): number {
    const existing = this.toId.get(name);
    if (existing !== undefined) return existing;
    const id = this.toName.length;
    this.toId.set(name, id);
    this.toName.push(name);
    return id;
  }

  /** Resolve an int id back to its type string, or undefined if unknown. */
  nameOf(id: number): string | undefined {
    return this.toName[id];
  }

  /** Number of interned types. */
  get size(): number {
    return this.toName.length;
  }

  /** Type names in id order (id === index). */
  entries(): readonly string[] {
    return this.toName;
  }
}

/** Options for constructing a World. */
export interface WorldOptions {
  readonly map: SimMapData;
  readonly seed: number;
  /** Number of players. Each starts with `startingCredits`. */
  readonly playerCount: number;
  /** Starting credits per player (integer). Defaults to 0. */
  readonly startingCredits?: number;
  /**
   * The sim-facing rules for this game. Defaults to {@link EMPTY_SIM_GAME_RULES}
   * so existing tests (and the base movement sim) construct a World without any
   * game install. The @vanguard/game adapter supplies real rules.
   */
  readonly rules?: SimGameRules;
  /**
   * Per-cell ore amounts (bails), row-major, length must equal map.width*height.
   * Seeds `world.game.global.oreByCell`. Defaults to all-zero. Defensively copied.
   */
  readonly oreByCell?: Uint16Array;
}

/**
 * The complete authoritative simulation state.
 *
 * MUTATION MODEL: the World is mutated in place by advance() for performance,
 * but advance() is the single entry point and runs single-threaded in a fixed
 * phase order, so determinism holds. Nothing else should mutate a World.
 */
export class World {
  /** Current tick number (starts at 0, incremented once per advance()). */
  tick = 0;
  /** The deterministic RNG. Its state is part of the world hash. */
  readonly rng: SimRng;
  /** Map dimensions. */
  readonly width: number;
  readonly height: number;
  /** Per-cell terrain passability, row-major. Owned copy (defensive). */
  readonly terrain: Uint8Array;
  /** Entity store in deterministic (insertion) order. */
  readonly entities = new OrderedIdMap<Entity>();
  /** Players, indexed by player index. */
  readonly players: Player[] = [];
  /** Type-string interning registry. */
  readonly types = new TypeRegistry();
  /**
   * Observability event log, appended in processing order via {@link pushEvent}. Bounded to the
   * most-recent {@link MAX_EVENTS} entries: older events are dropped from the FRONT so the array
   * can never grow without limit over a long match (it was previously appended to forever). The
   * count of dropped-from-front events is tracked in {@link eventsDropped} so a consumer that
   * reasons about ABSOLUTE event indices (e.g. "process every event after the one I last saw")
   * stays correct: the absolute index of `events[i]` is `eventsDropped + i`. Events are NOT part
   * of the world hash (hashWorld.ts never reads them), so this cap is hash-free and needs no
   * golden regen. Do not `.push()` onto this array directly — go through {@link pushEvent} so the
   * cap and drop-count stay consistent.
   */
  readonly events: SimEvent[] = [];
  /**
   * The number of events dropped from the FRONT of {@link events} by the {@link MAX_EVENTS} cap
   * over this world's lifetime. Absolute event index of `events[i]` == `eventsDropped + i`.
   * Monotonically non-decreasing. Not hashed (events are an unhashed observability side-channel).
   */
  eventsDropped = 0;
  /**
   * The sim-facing rules for this game (buildings, units, general economy). Never
   * mutated after construction. Read by game-layer systems (construction, power,
   * economy). Defaults to {@link EMPTY_SIM_GAME_RULES}. Not folded into the hash
   * directly (it is immutable input, like terrain-source rules), but every piece
   * of DERIVED state it drives lives in {@link game} and IS hashed.
   */
  readonly rules: SimGameRules;
  /** The game-layer state (per-player economy/power/production + global grids). */
  readonly game: GameState;
  /** Monotonic entity-id allocator. Next id to hand out. */
  private nextEntityId = 0;

  constructor(opts: WorldOptions) {
    const { map, seed, playerCount } = opts;
    if ((map.width | 0) <= 0 || (map.height | 0) <= 0) {
      throw new RangeError('World: map dimensions must be positive');
    }
    if (map.cells.length !== map.width * map.height) {
      throw new RangeError(
        `World: map.cells length ${map.cells.length} != width*height ${map.width * map.height}`,
      );
    }
    this.width = map.width | 0;
    this.height = map.height | 0;
    // Defensive copy so external mutation of the input can't desync the sim.
    this.terrain = Uint8Array.from(map.cells);
    this.rng = createRng(seed | 0);
    const starting = (opts.startingCredits ?? 0) | 0;
    for (let i = 0; i < (playerCount | 0); i++) {
      this.players.push({ index: i, credits: starting, powerProduced: 0, powerDrained: 0 });
    }
    this.rules = opts.rules ?? EMPTY_SIM_GAME_RULES;
    this.game = createGameState(
      playerCount | 0,
      this.width,
      this.height,
      opts.oreByCell,
    );
    // Prime the ore-regrowth countdown to a FULL period so the first growth pass fires
    // after `period` ticks rather than on tick 0. The period is derived from the
    // ruleset GrowthRate (see game/economy.ts oreGrowthPeriodTicks); computed here at
    // setup so the initial hashed state is identical across peers built from the same
    // rules. Left at 0 (fire-immediately) only when growth is disabled/degenerate.
    this.game.global.oreGrowthTimer = initialOreGrowthTimer(this.rules);
  }

  /** True if (x, y) is inside the map bounds. */
  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Terrain code at a cell; Terrain.Blocked for out-of-bounds cells. */
  terrainAt(x: number, y: number): number {
    if (!this.inBounds(x, y)) return Terrain.Blocked;
    return this.terrain[y * this.width + x] as number;
  }

  /** True if ground units may occupy (x, y): in-bounds and Clear terrain. */
  isPassable(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.terrainAt(x, y) === Terrain.Clear;
  }

  /** Allocate the next deterministic entity id. */
  allocEntityId(): number {
    const id = this.nextEntityId;
    this.nextEntityId = (this.nextEntityId + 1) | 0;
    return id;
  }

  /** The current value of the entity-id allocator (for hashing/serialization). */
  peekNextEntityId(): number {
    return this.nextEntityId;
  }

  /**
   * Restore the entity-id allocator to a specific value. Only for deserialization
   * paths that rebuild a World from a snapshot; never called during advance().
   */
  restoreNextEntityId(value: number): void {
    this.nextEntityId = value | 0;
  }

  /** Look up a player by index, or undefined if out of range. */
  player(index: number): Player | undefined {
    return this.players[index];
  }

  /**
   * Append an observability event, enforcing the {@link MAX_EVENTS} sliding window. When the log
   * is at capacity the OLDEST event is shifted off the front and {@link eventsDropped} is bumped,
   * so `events` holds at most the last MAX_EVENTS entries while absolute indexing
   * (`eventsDropped + i`) stays correct. Deterministic (no rng/clock); events are unhashed so this
   * does not affect the sync hash. The single append entry point — all sim-side emitters use it.
   */
  pushEvent(evt: SimEvent): void {
    this.events.push(evt);
    if (this.events.length > MAX_EVENTS) {
      // Drop from the front to keep the most-recent window. length-MAX_EVENTS is >=1 here; use a
      // loop-free splice so a single over-cap push drops exactly one, and a caller that somehow
      // seeded a longer array is still trimmed to the cap in one call.
      const overflow = this.events.length - MAX_EVENTS;
      this.events.splice(0, overflow);
      this.eventsDropped = (this.eventsDropped + overflow) | 0;
    }
  }
}

/**
 * The maximum number of observability events retained in {@link World.events}. Older events are
 * dropped from the front (see {@link World.pushEvent}) with the count tracked in
 * {@link World.eventsDropped}. 512 is generous for a single frame's worth of consumer polling
 * while bounding memory over an arbitrarily long match. Events are an UNHASHED side-channel, so
 * this window is purely a memory bound and never affects determinism.
 */
export const MAX_EVENTS = 512;

/** Convenience: build a World from options. */
export function createWorld(opts: WorldOptions): World {
  return new World(opts);
}

/**
 * The default values for an entity's Stage-2 combat fields (no combat task, no target,
 * ready to fire, rookie, zero points). Spread into every entity literal at spawn so the
 * combat fields are always initialized consistently and adding a future combat field is a
 * single-site change. Kept a factory (returns a fresh object) so no literal shares state.
 */
export function newCombatFields(): {
  combatMode: CombatMode;
  combatTargetId: number;
  weaponCooldown: number;
  veterancy: number;
  veterancyPoints: number;
  lastAttackerId: number;
  leashX: number;
  leashY: number;
} {
  return {
    combatMode: CombatMode.None,
    combatTargetId: -1,
    weaponCooldown: 0,
    veterancy: 0,
    veterancyPoints: 0,
    lastAttackerId: -1,
    leashX: -1,
    leashY: -1,
  };
}

/**
 * Initial value for the ore-regrowth countdown: a full growth period so the first
 * regrowth pass fires after `period` ticks rather than on tick 0. Mirrors
 * game/economy.ts oreGrowthPeriodTicks EXACTLY (kept as a local copy to avoid a
 * world<->economy runtime import cycle; the two are covered by a shared test so they
 * cannot drift). Returns 0 when growth is disabled or GrowthRate is degenerate, which
 * simply lets the (guarded) growth pass fire on the first tick — harmless when
 * tiberiumGrows is false because the pass early-returns.
 *
 * period = round(GrowthRate_minutes * 60 * TICKS_PER_SECOND) from the Q16.16 minutes.
 * TICKS_PER_SECOND is 15 (see game/production.ts TICKS_PER_SECOND — same constant).
 */
function initialOreGrowthTimer(rules: SimGameRules): number {
  if (!rules.general.tiberiumGrows) return 0;
  const TICKS_PER_SECOND = 15;
  const g = BigInt(rules.general.growthRateFx | 0); // Q16.16 minutes
  const numer = g * BigInt(60 * TICKS_PER_SECOND);
  const denom = 65536n;
  const t = (numer + denom / 2n) / denom;
  const ti = Number(t);
  return ti < 1 ? 0 : ti | 0;
}
