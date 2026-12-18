// Game state containers attached to the World as `world.game`.
//
// SCOPE
// -----
// Stage 1 defines the STATE SHAPE that later stages fill in:
//   * construction + placement           -> writes occupancy, production queues
//   * power + production queues           -> writes power, production
//   * ore economy                         -> writes economy, oreByCell
// The containers exist and are hashed now, so adding behavior in later stages does
// not move the hash boundary again — only the values that flow through them.
//
// INTEGER-ONLY / HASHED
// ---------------------
// Every field here is an integer (or a small enum encoded as an int, or a typed
// array of ints). All of it is folded into hashWorld.ts. See the COMPLETENESS RULE
// at the top of hashWorld.ts before adding a field.
//
// RELATIONSHIP TO `Player`
// ------------------------
// `Player` (world.ts) already carries `credits`, `powerProduced`, `powerDrained`.
// Those remain the authoritative CREDITS and raw power totals. The per-player game
// state here holds the DERIVED / higher-level economy + production bookkeeping that
// the base sim (advance without rules) does not need:
//   * economy.oreStored / storageCapacity — ore-bail accounting distinct from spent
//     credits (a refinery/silo raises capacity; a harvester unload raises oreStored,
//     which the economy system later converts to credits).
//   * power.produced / drained / isLowPower — the resolved power balance for this
//     player, recomputed each tick by the (future) power system from live buildings.
//     Mirrors Player.powerProduced/Drained but is the game-layer's view and adds the
//     low-power flag. Kept in sync by the power system; hashed independently so a
//     desync in either is caught.
//   * production — one queue per FactoryKind-ish line.

import { createPlayerFog, type PlayerFogGrids } from './fog.js';

/**
 * Production queue kinds. One ordered queue per line, mirroring the RA2 sidebar
 * tabs the v1 slice supports. Indices are STABLE (used as array offsets and folded
 * into the hash in this fixed order) — never renumber; append only.
 */
export enum QueueKind {
  /** Buildings (Construction Yard drives this). */
  Building = 0,
  /** Infantry (Barracks). */
  Infantry = 1,
  /** Vehicles (War Factory). */
  Vehicle = 2,
  /**
   * Static defenses (retail sidebar BuildCat=Combat). RA2 gives base defenses their OWN
   * concurrent queue off the Construction Yard, so a defense builds ALONGSIDE (not behind) an
   * economy/tech structure on the Building queue. Buildings whose def buildCat is 'Combat' route
   * here; everything else routes to {@link Building}. Same con-yard factory gate and cap-of-1 as
   * the Building queue (one defense at a time), and placements flow through the same
   * building-placement path (keyed by type/isBuilding, not queue kind). Appended last so the
   * stable indices 0..2 never move.
   */
  Defense = 3,
}

/** Number of production queue kinds (array length for per-player queues). */
export const QUEUE_KIND_COUNT = 4;

/** Lifecycle state of a single production item. Stable int encoding (hashed). */
export enum ProductionItemState {
  /** Waiting behind other items in the queue (not yet charging). */
  Queued = 0,
  /** Actively charging cost/time. */
  Building = 1,
  /** Fully paid; awaiting placement (buildings) or exit (units). */
  Ready = 2,
  /** Paused because the player is in low power (build slows/halts). */
  OnHold = 3,
}

/**
 * One item in a production queue. Both a cost-remaining and a ticks-remaining
 * field are carried so a later stage can drive production by whichever model it
 * chooses (RA2 charges credits incrementally against elapsed build frames); both
 * are integers and both are hashed.
 */
export interface ProductionItem {
  /** Interned type id of the thing being produced (see World.types). */
  typeId: number;
  /**
   * Remaining cost to charge, in credits (integer). Starts at the def cost and is
   * drawn down as the item builds; 0 means fully paid.
   */
  remainingCost: number;
  /** Remaining build frames (integer). 0 means time-complete. */
  ticksRemaining: number;
  /**
   * Build-ticks CHARGED so far (integer, starts 0). The pay-as-you-build schedule draws
   * credits by cumulative floor over the item's build-tick count T: charge(k) =
   * spentTarget(k) - spentTarget(k-1). Under the MultipleFactory feature T can CHANGE
   * mid-build (a factory built/destroyed rescales T), so counting charged ticks as
   * `T - ticksRemaining` (the old scheme) breaks the total-cost invariant when T moves.
   * We instead track the charged-tick count DIRECTLY here and key each tick's charge off
   * `charged` -> `charged+1` (both clamped to the CURRENT T), so the running total spent
   * always equals spentTarget(min(charged,T), T) regardless of how T shifted, and the item
   * pays EXACTLY its cost across the whole build. Reset to 0 on completion/cancel. HASHED
   * (hashWorld.writeQueue) — a new mutable sim field.
   */
  charged: number;
  /** Item lifecycle state. */
  state: ProductionItemState;
}

/** A single production line for one player: an ordered queue + its primary factory. */
export interface ProductionQueue {
  /** Which line this is (matches its index in the per-player queues array). */
  readonly kind: QueueKind;
  /** Ordered queue items; index 0 is the actively-building/front item. */
  items: ProductionItem[];
  /**
   * The entity id of the "primary" factory for this line (where produced units
   * exit / which building's rally applies), or -1 when none is set. Vanilla lets a
   * player pick a primary factory per line; -1 means "use the first eligible".
   */
  primaryEntityId: number;
  /**
   * Build-progress accumulator as Q16.16 (value*65536): each tick the front item advances,
   * this accrues the per-tick build SPEED (65536 == 1.0 at full power; a clamped fraction in
   * [min,max] when low power). The item is charged ONE build tick each time the accumulator
   * crosses 65536 (which is then subtracted). At full power the accumulator crosses every tick
   * (identical to the old every-tick charge); low power crosses less often, so builds slow
   * PROPORTIONALLY to the shortfall. HASHED (hashWorld.writeQueue) — a new mutable sim field.
   * Reset to 0 whenever the queue's front item changes (completed/cancelled) so a fresh item
   * always starts a clean accumulator.
   */
  progressAccFx: number;
}

/** Per-player ore/credit economy bookkeeping (credits live on `Player`). */
export interface PlayerEconomy {
  /**
   * Ore bails currently stored (integer), distinct from spent credits. Harvesters
   * unload into this; the economy system converts it to credits up to capacity.
   */
  oreStored: number;
  /** Total ore storage capacity from live refineries/silos (integer bails). */
  storageCapacity: number;
}

/** Per-player resolved power balance (recomputed each tick by the power system). */
export interface PlayerPower {
  /** Total power output of live buildings. */
  produced: number;
  /** Total power draw of live buildings. */
  drained: number;
  /** True when drained > produced (units/production run degraded). */
  isLowPower: boolean;
  /**
   * Power-shortfall fraction as Q16.16 (value*65536): ((drained - produced) << 16) / drained
   * when drained > produced, else 0. Drives the PROPORTIONAL low-power production penalty
   * (production.ts): a bigger shortfall slows builds more. 0 at adequate power. Recomputed each
   * tick by the power system; HASHED (hashWorld.writePlayerGameState) — a new mutable sim field.
   */
  powerShortFx: number;
}

/**
 * Harvester cycle phases (stable int encoding — HASHED; append only, never renumber).
 * The harvester economy system (game/economy.ts) drives one {@link HarvesterState}
 * per harvester entity through this machine each tick.
 */
export enum HarvesterPhase {
  /** No task: will auto-pick the nearest ore field next tick. */
  Idle = 0,
  /** Moving toward a chosen ore cell. */
  SeekOre = 1,
  /** Sitting on an ore cell, drawing bails out of it over time. */
  Harvesting = 2,
  /** Full (or ordered home): moving toward a chosen refinery's dock cell. */
  ReturnToRefinery = 3,
  /** At/near the refinery, waiting in the dock FIFO for the dock to free. */
  Docking = 4,
  /** Docked: converting cargo bails to credits over time. */
  Unloading = 5,
  /**
   * Player-overridden: a MoveEntity order took manual control of this harvester. The economy
   * state machine does NOTHING for a Manual harvester (it neither auto-seeks ore nor re-docks)
   * so the player's move is not immediately overridden. It resumes auto-harvest (-> Idle) only
   * once the harvester finishes the manual move and is genuinely Idle again (see stepOneHarvester).
   * Cargo is preserved across the override.
   */
  Manual = 6,
  /**
   * STOP-HELD: the player issued a Stop order (game/combat.ts stopEntity) on this harvester. Unlike
   * {@link Manual}, this phase does NOT auto-revert to Idle when the harvester stops moving — the
   * harvester stays put at rest, holding its cargo, and does NOTHING each tick until the player
   * re-orders it (a HarvestOrder resumes the cycle; a MoveEntity switches it to Manual). Retail Stop
   * idles a harvester in place rather than letting it immediately re-plan and drive off. Cargo, the
   * directed field, and the refinery pin are all cleared by stopEntity EXCEPT cargo (kept). Append-
   * only int (HASHED via the phase field; never renumber).
   */
  Stopped = 7,
}

/**
 * Per-harvester state machine record. One per harvester entity; keyed by entity id in
 * {@link GlobalGameState.harvesters}. Every field is an integer and is HASHED (see
 * hashWorld.ts) in ascending entity-id order.
 */
export interface HarvesterState {
  /** The harvester entity id this record tracks. */
  readonly entityId: number;
  /** Current cycle phase. */
  phase: HarvesterPhase;
  /** Ore bails currently carried (0..harvesterCapacity). */
  cargo: number;
  /** Target ore cell X while seeking/harvesting, else -1. */
  oreCellX: number;
  /** Target ore cell Y while seeking/harvesting, else -1. */
  oreCellY: number;
  /** Target refinery entity id while returning/docking/unloading, else -1. */
  refineryId: number;
  /**
   * Countdown of ticks until the next per-load event: while Harvesting, ticks until
   * the next bail is drawn; while Unloading, ticks until the next bail is deposited.
   * 0 means "act this tick". Reset from the relevant rate constant after each action.
   */
  timer: number;
  /**
   * Player-directed harvest field, or (-1,-1) when auto-harvesting. Set by
   * HarvestOrder; the harvester seeks ore at/near this cell instead of the globally
   * nearest field until the directed field is exhausted, then reverts to auto.
   */
  directedCellX: number;
  directedCellY: number;
  /**
   * Fix (harvester wedge): the LAST ore cell this harvester tried to path to and could
   * NOT reach (empty A* route), packed as `y*width + x`, or -1 when none. seekOre blacklists
   * the current target here when steerToCell fails so the very next re-selection skips it and
   * picks a DIFFERENT reachable field instead of re-picking the same unreachable one forever
   * (the wedge). Cleared (-1) the moment the harvester successfully steers toward a target or
   * actually arrives to harvest. A single slot excludes only ONE cell per selection; escaping
   * SEVERAL unreachable pockets is handled by {@link seekFailures} (ordinal skip). When every
   * field is unreachable the harvester parks Idle on a slow staggered cadence and retries.
   * Integer, HASHED (game/state.ts field set + hashWorld writeHarvester).
   */
  lastFailedOreCell: number;
  /**
   * Fix (multi-pocket wedge): count of CONSECUTIVE ore-seek selections that ended on an
   * unreachable target (empty A* route) since the last SUCCESSFUL steer/arrival. seekOre
   * passes this as the ORDINAL SKIP to nearestOreCell — "skip the N nearest harvestable
   * cells" — so each consecutive failure deterministically probes the NEXT-nearest field
   * instead of ping-ponging between the same unreachable pockets forever (the single
   * {@link lastFailedOreCell} slot can exclude only ONE cell, so with >=2 unreachable pockets
   * nearer than the first reachable field the old re-selection never escaped them). Reset to 0
   * on any successful steer/arrival, and when the skip exhausts every ore cell (bounded — the
   * probe then restarts from the nearest). PERSISTS across the staggered idle-retry cadence:
   * that persistence is what walks the ordinal past 3+ unreachable pockets over successive
   * retries. Integer >= 0, HASHED (hashWorld writeHarvester).
   */
  seekFailures: number;
  /**
   * PINNED-REFINERY flag (0/1). Set to 1 when a player HarvestOrder named a specific live own
   * refinery (right-click a refinery): the harvester returns and unloads at THAT refinery
   * ({@link refineryId}) instead of the auto-nearest, so beginReturn does NOT re-pick the nearest
   * refinery while pinned. Cleared (0) when the pinned refinery dies (existing nearest fallback
   * takes over) or a later order retargets the harvester (a new HarvestOrder / MoveEntity override).
   * A plain ore-cell harvest order clears it (auto-nearest resumes). Integer 0/1, HASHED
   * (hashWorld writeHarvester + reflection test).
   */
  pinnedRefinery: number;
}

/**
 * Per-refinery docking state. One per refinery entity; keyed by entity id in
 * {@link GlobalGameState.docks}. HASHED in ascending entity-id order.
 *
 * DOCK MODEL: each refinery has a single dock (vanilla NAREFN `NumberOfDocks=1`). The
 * harvester currently occupying the dock is {@link occupantId} (-1 when free). Others
 * waiting are held in {@link queue}, a FIFO of harvester entity ids in arrival order.
 * Arrival order is deterministic because it is assigned as harvesters reach the
 * refinery during the ordered per-tick economy pass (entity-id order), so the queue is
 * reproducible across peers.
 */
export interface RefineryDock {
  /** The refinery entity id this dock belongs to. */
  readonly refineryId: number;
  /** Harvester entity id currently docked/unloading, or -1 when the dock is free. */
  occupantId: number;
  /** FIFO of waiting harvester entity ids, in arrival order (front = next served). */
  queue: number[];
}

/** All per-player game state (one entry per World player, index-aligned). */
export interface PlayerGameState {
  readonly economy: PlayerEconomy;
  readonly power: PlayerPower;
  /** One queue per {@link QueueKind}, length {@link QUEUE_KIND_COUNT}. */
  readonly production: ProductionQueue[];
  /**
   * MATCH-END (Stage: match end): true once this player has ESTABLISHED a base — owned at
   * least one live building OR a deployable base-seed unit (MCV/SMCV) at some point. HASHED
   * (0/1 int). A player can only be DEFEATED once established: this guards worlds that never
   * gave a player any structure (unit-only test worlds, a not-yet-spawned player on tick 0)
   * from being spuriously eliminated the first tick they hold zero buildings. Set exactly once
   * (a latch) by game/matchEnd.ts and never cleared. Defaults false.
   */
  established: boolean;
  /**
   * MATCH-END (Stage: match end): true once this player has been ELIMINATED — vanilla
   * RA2 short-game "lose when all your STRUCTURES are gone". Set exactly once (a latch;
   * never cleared) by the match-end system (game/matchEnd.ts) in a fixed pipeline slot
   * when the player has ZERO live buildings AND owns no structure-in-waiting (an
   * undeployed MCV/SMCV counts as not-yet-defeated — it can redeploy a base). HASHED
   * (folded as a 0/1 int by hashWorld.ts). Once defeated, the player's remaining units
   * live on but its orders are deterministically rejected (advance() Phase A) and a bot
   * that sees its own flag stops issuing. A defeated flag flip is a real state change so
   * it must be in the hash. Defaults false.
   */
  defeated: boolean;
  /**
   * Fog-of-war bit-grids for this player (Stage 3): `explored` (ever-seen, sticky) and
   * `visible` (in-sight this tick, recomputed every tick by game/fog.ts). Packed one bit
   * per cell into Uint32 words and HASHED. See game/fog.ts.
   */
  readonly fog: PlayerFogGrids;
}

/**
 * Global (non-per-player) game state grids.
 *
 * OCCUPANCY encoding: `occupancy[y*width + x]` holds `entityId + 1` for the entity
 * occupying that cell, or 0 when free. The +1 bias lets 0 mean "free" while still
 * addressing entity id 0. Uint16 caps ids at 65534; the v1 skirmish slice never
 * approaches that. A later stage that needs more will widen this to Uint32.
 *
 * oreByCell: `oreByCell[y*width + x]` holds the ore amount (bails) in that cell,
 * 0 when none. Populated from map overlay data at setup and mutated by the ore
 * economy (harvesting draws it down; growth regrows it).
 *
 * UNIT-OCCUPANCY encoding (Stage 1 collision — DISTINCT from the building `occupancy`
 * grid above): `unitOccupancy[y*width + x]` is a COUNT of live mobile units whose
 * current resting cell is (x,y), NOT an entityId index. A count (rather than an
 * entityId+1 index like the building grid) is used because vanilla-style SOFT collision
 * lets multiple units transit the SAME cell momentarily (they may move THROUGH each
 * other's cells en route — see path/astar.ts), so a cell can legitimately hold more than
 * one unit for a tick; a count stays a faithful, order-independent boolean-occupancy
 * signal ("cell has >=1 unit") through those transient overlaps. It is maintained
 * incrementally by the movement/spawn/removal paths (decrement the old cell, increment
 * the new one on every cellX/cellY change) and is HASHED (see hashWorld.ts) — every
 * mutable sim field is. Pathfinding treats a unit-occupied cell as BLOCKED only for a
 * move's FINAL destination (arrival diverts to the nearest free ring cell); intermediate
 * cells ignore it (soft collision). Buildings never touch this grid.
 */
export interface GlobalGameState {
  readonly width: number;
  readonly height: number;
  /** entityId+1 per cell, 0 == free. Length width*height. */
  readonly occupancy: Uint16Array;
  /** Ore bails per cell. Length width*height. */
  readonly oreByCell: Uint16Array;
  /**
   * Count of live mobile units resting on each cell, 0 == no unit. Length width*height.
   * See the UNIT-OCCUPANCY note above. Distinct from building {@link occupancy}.
   */
  readonly unitOccupancy: Uint16Array;
  /**
   * Per-harvester cycle state, keyed by harvester entity id. Created lazily by the
   * economy system when a harvester first needs a task; removed when the harvester
   * dies. HASHED in ascending entity-id order (deterministic-collections rule).
   */
  readonly harvesters: Map<number, HarvesterState>;
  /**
   * Per-refinery dock state, keyed by refinery entity id. Created when a refinery
   * comes into existence and a harvester first targets it; removed when the refinery
   * is removed. HASHED in ascending entity-id order.
   */
  readonly docks: Map<number, RefineryDock>;
  /**
   * Global ore-regrowth countdown (ticks until the next regrowth pass). Driven by the
   * ruleset GrowthRate; see game/economy.ts. HASHED. Kept global (not per-cell) so the
   * regrowth cadence is independent of map content and always consumes rng identically.
   */
  oreGrowthTimer: number;
  /**
   * MATCH-END (Stage: match end): true once the match has been decided — set exactly once
   * (a latch) by the match-end system (game/matchEnd.ts) when at most one non-defeated
   * player remains. HASHED (0/1 int). The sim keeps advancing after this (spectate / mop-up);
   * this flag is a signal the client reads to raise the victory/defeat overlay. Defaults false.
   */
  matchOver: boolean;
  /**
   * MATCH-END winner player index once {@link matchOver} is true, or -1 (no winner / draw /
   * not over). Set together with matchOver by game/matchEnd.ts to the sole surviving
   * non-defeated player's index; -1 when all remaining players were eliminated on the same
   * tick (a mutual-destruction draw). HASHED. Never changes after matchOver latches.
   */
  winner: number;
}

/** The complete game-layer state attached to a World. */
export interface GameState {
  /** Per-player state, index-aligned with World.players. */
  readonly players: PlayerGameState[];
  /** Global grids. */
  readonly global: GlobalGameState;
}

/** Build the fixed-length per-player production queues (one per kind). */
function makeQueues(): ProductionQueue[] {
  const queues: ProductionQueue[] = [];
  for (let k = 0; k < QUEUE_KIND_COUNT; k++) {
    queues.push({ kind: k as QueueKind, items: [], primaryEntityId: -1, progressAccFx: 0 });
  }
  return queues;
}

/**
 * Build zeroed per-player game state. `width`/`height` size the fog bit-grids (nothing
 * explored or visible at start).
 */
export function createPlayerGameState(width: number, height: number): PlayerGameState {
  return {
    economy: { oreStored: 0, storageCapacity: 0 },
    power: { produced: 0, drained: 0, isLowPower: false, powerShortFx: 0 },
    production: makeQueues(),
    fog: createPlayerFog(width, height),
    established: false,
    defeated: false,
  };
}

/**
 * Build the full game state for a World of `playerCount` players and a
 * `width`x`height` cell grid. `oreByCell`, when provided, seeds the ore grid
 * (defensively copied); its length must equal width*height. All other state is
 * zeroed.
 */
export function createGameState(
  playerCount: number,
  width: number,
  height: number,
  oreByCell?: Uint16Array,
): GameState {
  const w = width | 0;
  const h = height | 0;
  const cellCount = w * h;
  if (oreByCell !== undefined && oreByCell.length !== cellCount) {
    throw new RangeError(
      `createGameState: oreByCell length ${oreByCell.length} != width*height ${cellCount}`,
    );
  }
  const players: PlayerGameState[] = [];
  for (let i = 0; i < (playerCount | 0); i++) players.push(createPlayerGameState(w, h));
  return {
    players,
    global: {
      width: w,
      height: h,
      occupancy: new Uint16Array(cellCount),
      oreByCell: oreByCell ? Uint16Array.from(oreByCell) : new Uint16Array(cellCount),
      unitOccupancy: new Uint16Array(cellCount),
      harvesters: new Map(),
      docks: new Map(),
      oreGrowthTimer: 0,
      matchOver: false,
      winner: -1,
    },
  };
}
