// Typed player orders — the ONLY inputs that mutate the world.
//
// An order is a small plain-data command issued by a player for a given tick.
// Orders are assumed already syntactically validated by the network/UI layer;
// SEMANTIC validation ("can this player actually do this right now?") happens
// deterministically inside advance() (see world/advance.ts), which either applies
// the order or records a rejection event. This keeps the order envelope a pure
// data description with no behavior.
//
// DETERMINISTIC ORDERING
// ----------------------
// Within a tick, orders are applied in a fixed sort key: (playerIndex, orderIndex).
// `orderIndex` is the position of the order within that player's submission for the
// tick and MUST be assigned by the caller (or by `withOrderIndices`) so the sort is
// total and stable regardless of the order the network delivered them.
//
// All numeric payload fields are integers. Coordinates are in leptons unless a
// field name says otherwise. No floats anywhere.

/** Discriminant for the order union. String literal for readability + JSON safety. */
export enum OrderKind {
  /** Does nothing. Useful as a keepalive / tick marker. */
  Noop = 'Noop',
  /** Debug/test: create an entity of a type at a cell for a player. */
  SpawnEntity = 'SpawnEntity',
  /** Move an entity one deterministic step toward a lepton target this tick. */
  MoveEntity = 'MoveEntity',
  /** Test: set a player's credits to an exact value. */
  SetCredits = 'SetCredits',
  /** Deploy a deployable entity (MCV -> Construction Yard) in place. */
  DeployEntity = 'DeployEntity',
  /** Place a completed (ready-to-place) building at a cell anchor. */
  PlaceBuilding = 'PlaceBuilding',
  /** Queue a techno type for production on the queue its kind implies. */
  StartProduction = 'StartProduction',
  /** Cancel a queued/building item on a production queue (refunds spend). */
  CancelProduction = 'CancelProduction',
  /** Set a production queue's rally point (in leptons). */
  SetRallyPoint = 'SetRallyPoint',
  /** Set the primary factory (by entity id) for its production queue. */
  SetPrimary = 'SetPrimary',
  /** Direct a harvester to gather ore at/near a specific cell. */
  Harvest = 'Harvest',
  /** Order an entity to attack a specific target entity. */
  AttackEntity = 'AttackEntity',
  /** Order an entity to move to a point, engaging targets of opportunity en route. */
  AttackMove = 'AttackMove',
  /** Clear an entity's movement + combat task (stop where it is, go Idle). */
  Stop = 'Stop',
}

/** Fields common to every order. */
interface OrderBase {
  /** Issuing player index. */
  readonly playerIndex: number;
  /**
   * Position of this order within the player's submission for the tick. Assigned
   * by the caller; used as the secondary sort key for deterministic application.
   */
  readonly orderIndex: number;
}

/** No-op order. */
export interface NoopOrder extends OrderBase {
  readonly kind: OrderKind.Noop;
}

/** Spawn an entity (debug/test). Position given as a cell; entity is centered in it. */
export interface SpawnEntityOrder extends OrderBase {
  readonly kind: OrderKind.SpawnEntity;
  /** Entity type string (interned by the World). */
  readonly typeName: string;
  /** Cell to spawn into. */
  readonly cellX: number;
  readonly cellY: number;
  /** Initial facing (binary angle, will be normalized). */
  readonly facing: number;
  /** Initial hit points. */
  readonly hp: number;
}

/**
 * Move an entity toward a lepton destination. Applying this order runs A* pathfinding
 * (path/astar.ts) from the entity's current cell to the cell containing the target and
 * assigns the resulting grid path to the entity; the movement integrator (path/movement.ts)
 * then follows it at the unit type's def-derived speed. There is NO per-order step: speed
 * is a property of the unit type (its `Speed=`), not the command. If the target cell is
 * blocked/occupied, application paths to the nearest reachable adjacent cell instead; if
 * nothing is reachable the order is rejected deterministically.
 */
export interface MoveEntityOrder extends OrderBase {
  readonly kind: OrderKind.MoveEntity;
  /** Id of the entity to move. Must be owned by playerIndex. */
  readonly entityId: number;
  /** Destination in leptons (the containing cell is the pathfinding goal). */
  readonly targetX: number;
  readonly targetY: number;
}

/** Set a player's credits to an exact value (test). */
export interface SetCreditsOrder extends OrderBase {
  readonly kind: OrderKind.SetCredits;
  /** New credit value. */
  readonly credits: number;
}

/**
 * Deploy a deployable entity in place. The entity's type must have `deploysInto`
 * (e.g. SMCV -> NACNST); it transforms into a building whose foundation is centered
 * on the deploying unit's cell (see construction.ts deployAnchorFor). Rejected
 * deterministically if the entity is missing/not owned/not deployable, or the
 * resulting foundation is out-of-bounds / on impassable terrain / occupied.
 */
export interface DeployEntityOrder extends OrderBase {
  readonly kind: OrderKind.DeployEntity;
  /** Id of the entity to deploy. Must be owned by playerIndex. */
  readonly entityId: number;
}

/**
 * Place a completed building at a cell anchor. The building type must be present in
 * the player's ready-to-place set (production completed it). `cellX,cellY` is the
 * foundation's TOP-LEFT anchor cell. Rejected deterministically if the type is not
 * ready, any foundation cell is invalid, or it is not within build radius of a
 * friendly BaseNormal structure (see construction.ts checkPlacement).
 */
export interface PlaceBuildingOrder extends OrderBase {
  readonly kind: OrderKind.PlaceBuilding;
  /** Building type id to place (case-insensitive). */
  readonly typeName: string;
  /** Foundation top-left anchor cell. */
  readonly cellX: number;
  readonly cellY: number;
}

/**
 * Queue a techno type for production. The queue (Building/Infantry/Vehicle) is
 * derived from the type itself (game/production.ts queueKindForType). Rejected
 * deterministically if the player/type is invalid, no factory of the matching kind
 * is owned, prerequisites are unmet, or the queue is full.
 */
export interface StartProductionOrder extends OrderBase {
  readonly kind: OrderKind.StartProduction;
  /** Techno type id to produce (case-insensitive). */
  readonly typeName: string;
}

/**
 * Cancel an item on a production queue, refunding exactly the credits already spent.
 * `queueKind` is the {@link import('../game/state.js').QueueKind} index
 * (0=Building,1=Infantry,2=Vehicle). `itemIndex` selects which item (0 == active).
 */
export interface CancelProductionOrder extends OrderBase {
  readonly kind: OrderKind.CancelProduction;
  /** QueueKind index (0=Building,1=Infantry,2=Vehicle). */
  readonly queueKind: number;
  /** Index of the item to cancel within the queue (0 == active). */
  readonly itemIndex: number;
}

/**
 * Set a production queue's rally point in leptons. Units finishing on that queue are
 * steered toward this point on spawn.
 */
export interface SetRallyPointOrder extends OrderBase {
  readonly kind: OrderKind.SetRallyPoint;
  /** QueueKind index (0=Building,1=Infantry,2=Vehicle). */
  readonly queueKind: number;
  /** Rally destination in leptons. */
  readonly leptonX: number;
  readonly leptonY: number;
}

/**
 * Set the primary factory (by entity id) for its production queue. The factory's
 * QueueKind is derived from the building's factoryKind. Units of that queue exit from
 * this factory and its rally applies.
 */
export interface SetPrimaryOrder extends OrderBase {
  readonly kind: OrderKind.SetPrimary;
  /** Entity id of the factory building to make primary. Must be owned + live. */
  readonly entityId: number;
}

/**
 * Direct a harvester to gather ore at/near a specific cell. The harvester seeks that
 * field (instead of the globally-nearest) until it is exhausted, then reverts to
 * auto-harvest. Rejected deterministically if the entity is missing/not owned/dead or
 * is not a harvester (see game/economy.ts harvestOrder).
 */
export interface HarvestOrder extends OrderBase {
  readonly kind: OrderKind.Harvest;
  /** Id of the harvester to direct. Must be owned by playerIndex. */
  readonly entityId: number;
  /** Target ore field cell. */
  readonly cellX: number;
  readonly cellY: number;
  /**
   * Optional: a specific OWN refinery entity id to DOCK at (a right-click on a friendly refinery).
   * Absent or -1 means a plain ore-cell harvest (auto-nearest refinery on return). When it resolves
   * to a live owned refinery the harvester PINS that refinery — it returns/unloads there instead of
   * the nearest — until the pin is cleared (the refinery dies, or a later order retargets it). A
   * foreign / hostile / non-refinery id is rejected to plain ore-harvest semantics (see
   * game/economy.ts harvestOrder + world/advance.ts applyHarvest).
   */
  readonly refineryId?: number;
}

/**
 * Order an entity to attack a specific target entity. The attacker chases the target into
 * weapon range (reusing path movement) and fires when in range and its weapon cooldown is
 * ready. When the target dies/vanishes the attacker returns to Idle (deterministic, no
 * auto-reacquire). Rejected deterministically if the attacker is missing/not owned/dead/
 * unarmed, or the target is missing/dead/self/friendly (see game/combat.ts attackEntity).
 */
export interface AttackEntityOrder extends OrderBase {
  readonly kind: OrderKind.AttackEntity;
  /** Id of the attacking entity. Must be owned by playerIndex. */
  readonly entityId: number;
  /** Id of the entity to attack. */
  readonly targetId: number;
}

/**
 * Order an entity to attack-move to a destination in CELLS: it paths toward the target
 * cell and, along the way, engages the nearest hostile that enters weapon range (the
 * deterministic acquisition rule in combat.ts). Rejected deterministically if the entity
 * is missing/not owned/dead/unarmed.
 */
export interface AttackMoveOrder extends OrderBase {
  readonly kind: OrderKind.AttackMove;
  /** Id of the entity to attack-move. Must be owned by playerIndex. */
  readonly entityId: number;
  /** Destination cell. */
  readonly targetX: number;
  readonly targetY: number;
}

/**
 * Stop an entity: clear its movement path AND any standing combat task (Attack/AttackMove),
 * returning it to Idle where it stands. An idle armed unit still auto-defends via GUARD.
 * Rejected deterministically if the entity is missing / not owned.
 */
export interface StopOrder extends OrderBase {
  readonly kind: OrderKind.Stop;
  /** Id of the entity to stop. Must be owned by playerIndex. */
  readonly entityId: number;
}

/** The order envelope union. */
export type Order =
  | NoopOrder
  | SpawnEntityOrder
  | MoveEntityOrder
  | SetCreditsOrder
  | DeployEntityOrder
  | PlaceBuildingOrder
  | StartProductionOrder
  | CancelProductionOrder
  | SetRallyPointOrder
  | SetPrimaryOrder
  | HarvestOrder
  | AttackEntityOrder
  | AttackMoveOrder
  | StopOrder;

/**
 * Distributive omit: applies `Omit` to EACH member of a union separately. A bare
 * `Omit<Union, K>` collapses the union to its common properties; this preserves
 * each variant's own fields. `T extends unknown` forces distribution because `T`
 * is a naked type parameter.
 */
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

/**
 * An order without its `orderIndex`, distributed over the union so each variant's
 * own fields are preserved. Used by `withOrderIndices`.
 */
export type OrderDraft = DistributiveOmit<Order, 'orderIndex'>;

/**
 * Total, stable comparator over orders: primary key playerIndex, secondary key
 * orderIndex. Both are integers so subtraction is a safe comparator. This is the
 * documented application order used by advance().
 */
export function compareOrders(a: Order, b: Order): number {
  if (a.playerIndex !== b.playerIndex) return a.playerIndex - b.playerIndex;
  return a.orderIndex - b.orderIndex;
}

/**
 * Return a new array of the orders sorted by `compareOrders`. Does not mutate the
 * input. The sort is total (playerIndex, orderIndex is unique per tick by
 * contract), so the result is independent of the input arrangement.
 */
export function sortOrders(orders: readonly Order[]): Order[] {
  return [...orders].sort(compareOrders);
}

/**
 * DUPLICATE-KEY GUARD (cycle-4 P2-8). The (playerIndex, orderIndex) sort key is a UNIQUE-per-tick
 * contract, but a malformed/malicious/network-glitched batch can deliver two orders sharing one
 * key. `compareOrders` returns 0 for them, so a stable sort keeps them in ARRIVAL order — and
 * arrival order can differ across peers, so applying both would DIVERGE the sim (peer A applies
 * A-then-B, peer B applies B-then-A -> different state, undetected until a later sync-hash mismatch).
 *
 * Fix: given orders ALREADY sorted by {@link compareOrders}, drop EVERY order that shares its
 * (playerIndex, orderIndex) key with any other order in the batch — reject the whole collision group
 * rather than guessing a winner. This is deterministic regardless of arrival order (a colliding
 * batch reduces to the same survivor set on every peer) and defensible (a duplicate key is
 * malformed input; dropping both is the safe, auditable choice). Non-colliding orders pass through
 * untouched. Returns a new array; input is not mutated. `onDropped` (optional) is called once per
 * dropped order so the caller can emit an observability/reject event.
 *
 * PRECONDITION: `sorted` must be in compareOrders order (collisions are then adjacent). advance()
 * sorts first, so this holds on the live path; tests that call it directly must pre-sort.
 */
export function dropDuplicateOrderKeys(
  sorted: readonly Order[],
  onDropped?: (order: Order) => void,
): Order[] {
  const out: Order[] = [];
  let i = 0;
  while (i < sorted.length) {
    // Extent of the run sharing this (playerIndex, orderIndex) key (collisions are adjacent).
    let j = i + 1;
    const a = sorted[i] as Order;
    while (
      j < sorted.length &&
      (sorted[j] as Order).playerIndex === a.playerIndex &&
      (sorted[j] as Order).orderIndex === a.orderIndex
    ) {
      j++;
    }
    if (j - i === 1) {
      out.push(a); // unique key: keep it
    } else {
      // Collision group of size >= 2: drop ALL members (reject both/all as malformed).
      if (onDropped) for (let k = i; k < j; k++) onDropped(sorted[k] as Order);
    }
    i = j;
  }
  return out;
}

/**
 * Assign sequential `orderIndex` values to a list of orders that lack meaningful
 * ones, grouped so each player's orders are indexed 0,1,2,... in the order given.
 * Useful for tests/tools that build orders without tracking submission position.
 * Returns fresh objects (orders are readonly).
 */
export function withOrderIndices(orders: readonly OrderDraft[]): Order[] {
  const perPlayer = new Map<number, number>();
  const out: Order[] = [];
  for (const o of orders) {
    const next = perPlayer.get(o.playerIndex) ?? 0;
    perPlayer.set(o.playerIndex, next + 1);
    out.push({ ...o, orderIndex: next } as Order);
  }
  return out;
}
