# `@vanguard/sim` game layer

The **game layer** sits on top of the base movement/entity sim and turns a bag of
entities into a playable RA2 skirmish: buildings you construct and place, a power grid
that gates production, sidebar build queues that charge credits over time, and an ore
economy that funds it all. It lives entirely inside `@vanguard/sim` (it must **not**
import `@vanguard/formats`; the `@vanguard/game` adapter projects real `rulesmd.ini`
data into the plain-data `SimGameRules` this layer consumes).

Everything here obeys the package determinism contract: integer-only math (Q16.16 for
fractional rules values), no floats / `Math.*` transcendentals / `Date` / unseeded
random, and iteration only over ordered structures (entity insertion order, or map keys
sorted ascending). Every field of game state is folded into `world/hashWorld.ts` — see
its COMPLETENESS RULE before adding a field.

---

## Where it plugs in

`advance(world, orders)` runs three fixed phases (`world/advance.ts`):

- **Phase A — order application.** Player orders (`orders/orders.ts`) are sorted by
  `(playerIndex, orderIndex)` and applied one at a time. This is where the *discrete*,
  player-initiated game actions happen: `DeployEntity`, `PlaceBuilding`,
  `StartProduction`, `CancelProduction`, `SetRallyPoint`, `SetPrimary`, `Harvest`. An
  invalid order is rejected deterministically as a `reject:*` `SimEvent` and mutates
  nothing.
- **Phase B — the system pipeline** (`world/systems.ts`), a fixed ordered array:
  `SLOT_CONSTRUCTION → SLOT_PRODUCTION → SLOT_ECONOMY → movementSystem → combatSystem`.
  Order is load-bearing (part of the determinism contract). Each system runs to completion
  before the next.
- **Phase C — tick advance** (`world.tick++`).

State containers live in `game/state.ts` and hang off `world.game`
(`GameState = { players: PlayerGameState[], global: GlobalGameState }`). `game/rules.ts`
defines the immutable `SimGameRules` (buildings, units, general economy) the systems
read — it is setup input, not hashed; everything it *drives* lives in `world.game` and
**is** hashed.

---

## Pipeline order and why

The relative order of the seven systems is deliberate and must not change:

| # | System | Runs in | Contract (one line) |
|---|--------|---------|---------------------|
| 0 | `SLOT_CONSTRUCTION` | Phase B | **Documented deferral — empty in v1.** Construction is order-driven (Phase A); this slot reserves the pipeline position for future buildup-animation timing (which must land *before* production so a building finishing buildup this tick is a valid factory the same tick). |
| 1 | `SLOT_PRODUCTION` (`production.ts`) | Phase B | Recompute the power ledger from live buildings, then charge each player's front queue items (pay-as-you-build), hold finished buildings ready-to-place, spawn finished units at a factory exit (honoring rally + primary). |
| 2 | `SLOT_ECONOMY` (`economy.ts`) | Phase B | Recompute storage caps, reap dead harvesters/refineries, step every harvester's cycle state machine, sweep unloaded ore → credits, regrow ore (one rng draw/pass). |
| 3 | `movementSystem` (`systems.ts`) | Phase B | Integrate in-progress path-following movement for every entity — advance each along its planned A* grid path (`path/astar.ts`) at its def-derived speed, updating facing and repathing once if a next cell became blocked (`path/movement.ts`). |
| 4 | `combatSystem` (`combat.ts`) | Phase B | Resolve combat against the tick's FINAL positions: tick down weapon cooldowns, then per armed entity in ascending-id order run its task — Attack (chase the target, fire in range), AttackMove (engage nearest opportunity target, else advance), or Guard (idle auto-defense within guard/weapon range). Applies warhead-scaled damage, kills through the single removal path (buildings free occupancy; harvesters clean up dock state), credits killer veterancy. Runs after movement so a unit that reached range this tick fires this tick. |
| 5 | `fogSystem` (`fog.ts`) | Phase B | Recompute each player's fog-of-war (explored + currently-visible cell grids) from the tick's FINAL entity positions and per-type Sight. Runs after combat so reveals reflect who is alive and where they ended the tick. Both grids are hashed state. |
| 6 | `matchEndSystem` (`matchEnd.ts`) | Phase B | Per-player elimination detection and the match-over/winner decision (latches `established`/`defeated` per player and `matchOver`/`winner` globally). Runs LAST, on the fully-resolved tick state; consumes no rng. |

**Rationale.** Construction/production/economy resolve the frame's *discrete* state
(what exists, what is owed/paid, what power/ore is available) before *continuous*
movement integrates. A unit spawned by a factory this tick is present in a consistent
world before it (or others) move; harvester movement goals set by the economy this tick
are integrated by `movementSystem` the same tick.

`recomputePower` runs at the **top of `SLOT_PRODUCTION`** (not in the economy phase): it
is a pure, idempotent function of the live building set, so running it there removes any
one-tick lag between a power change and its effect on build speed, at no determinism
cost.

---

## System contracts

### `state.ts` — hashed containers

Defines the *shape* every other module fills in and `hashWorld` folds:
`PlayerGameState.{economy, power, production[]}`, and `GlobalGameState.{occupancy,
oreByCell, unitOccupancy, harvesters, docks, oreGrowthTimer}`. Enum encodings (`QueueKind`,
`ProductionItemState`, `HarvesterPhase`) are **stable** — append-only, never renumber
(they are hashed as ints). `createGameState` builds zeroed state; the ore grid is
optionally seeded from map overlay data.

**Unit occupancy (Stage 1 collision).** `global.unitOccupancy` is a per-cell **count** of
live *mobile* units resting on that cell — distinct from the building `occupancy` grid
(which stores `entityId+1` for footprints). A count, not an index, because vanilla-style
**soft** collision lets units transit the *same* cell momentarily, so a cell can legitimately
hold >1 unit for a tick and a count stays an order-independent "≥1 unit here" signal. It is
maintained incrementally (`world/unitGrid.ts`: `addUnitCell`/`removeUnitCell`/`moveUnitCell`)
by every path that spawns, moves, or removes a unit, and is hashed. Buildings never touch it.

### `rules.ts` — plain-data ruleset

`SimBuildingDef` / `SimUnitDef` / `SimGeneralRules`, keyed by uppercase-canonical
typeName. DNF `Prerequisites` (array of AND-terms, each an array of OR-alternatives).
`EMPTY_SIM_GAME_RULES` is the default a World uses when none is supplied (base sim /
movement-only tests).

### `construction.ts` — deploy, place, occupancy

- `deployEntity` — an entity with `deploysInto` (SMCV → NACNST) transforms in place;
  the deploy anchor centers the foundation on the unit's cell; hp carries over by
  strength ratio.
- `placeBuilding` / `checkPlacement` — validate footprint cells (in-bounds, passable,
  unoccupied) **and** build-radius adjacency (`rectChebyshevGap ≤ adjacentRange` from a
  friendly `BaseNormal` building). `checkPlacement` is a pure query for the render layer.
- Occupancy: `reserveFootprint` / `freeFootprint` / `removeBuilding` keep
  `global.occupancy` a faithful `entityId+1` index of live building footprints;
  `validateOccupancy` is the invariant checker.
- `firstFreeRingCell` — the **single** deterministic outward ring-scan for a free cell
  around a footprint, shared by the factory-exit scan and the free-unit spawn scan.
- `readyToPlace*` — an off-band (WeakMap) index of buildings production has finished and
  is holding for placement. The authoritative source is the hashed `Ready` queue item;
  production keeps this index in sync, so it is reconstructed identically on replay.

### `power.ts` — the power ledger

`recomputePower` sums each player's live buildings' signed `power` into
`produced`/`drained` and derives `isLowPower = drained > produced`, mirroring into both
`world.game.players[i].power` and the base `Player.powerProduced/Drained`. Emits
`LowPower` / `PowerRestored` once per transition edge. Full recompute each tick (trivially
correct, order-stable). *FIDELITY:* damaged-building power falloff is deferred (binary
live/dead output); the hook is `buildingPowerOutput`.

### `production.ts` — sidebar build queues

- **Build time:** `T_ticks = round(Cost × BuildSpeed × 900 / 1000)` in exact BigInt
  (`buildTicks`), from `[General] BuildSpeed`.
- **Pay-as-you-build:** credits drain on a cumulative-floor schedule
  (`spentTarget(k) = floor(Cost·k/T)`) so `spent = Cost − remainingCost` is always an
  exact integer and cancel refunds are exact.
- **Credit exhaustion** pauses the item (`OnHold`, one `ProductionPaused` on the edge);
  it resumes when credits return.
- **Low power** halves build rate (`LOW_POWER_SPEED_NUM/DEN = 1/2`, keyed off the global
  hashed `world.tick`). *FIDELITY:* half-speed is a documented stand-in.
- **Queue caps (Stage 1 fidelity).** Unit queues (Infantry/Vehicle) keep the FIFO cap
  `MAX_QUEUE_LEN = 30` (one active + waiting list). The **Building** queue is capped at
  `MAX_BUILDING_QUEUE_LEN = 1` — vanilla RA2 has **no structure build backlog**: only one
  building may be under construction at a time. A `startProduction` on the building line
  while it already holds an item is a deterministic `queue-full` reject; the next structure
  starts only after the current one is placed (`consumeReadyBuilding` frees the slot) or
  cancelled. The HUD greys building cameos with that reason via the shared producibles logic.
- Completion: buildings are held ready-to-place; units spawn at `exitCellFor` and, if the
  queue has a rally point, launch already moving toward it. Orders: `startProduction`,
  `cancelProduction`, `setRallyPoint` (off-band, a control setting), `setPrimary` (hashed
  `primaryEntityId`). *FIDELITY:* `MultipleFactory` speed bonus is deferred (hook in
  `buildTicks`).

### `economy.ts` — the ore loop

Per-harvester state machine
(`Idle → SeekOre → Harvesting → ReturnToRefinery → Docking → Unloading → …`), refinery
dock FIFO (one dock per refinery, deterministic arrival order), storage cap with a
`SilosNeeded` overflow event, and ore regrowth. The `SLOT_ECONOMY` body runs a fixed
sub-phase order **E1–E6** (recompute storage → reap dead → step harvesters → sweep buffer
to credits → regrow ore → emit `CreditsChanged`). Regrowth draws the rng **exactly once
per pass** regardless of map content, keeping the rng stream map-independent. Refineries
grant a `FreeUnit=HARV` on placement (via the construction hook). *FIDELITY:* the
unprocessed-ore buffer IS capped at `storageCapacity` and a bail deposited into a full
buffer is LOST with a `SilosNeeded` event (the retail silo-overflow mechanic); however the
E4 sweep converts the whole buffer to (uncapped) spendable credits every tick, so in normal
play the buffer rarely reaches the cap and the overflow path is exercised mainly by the
storage-cap tests forcing a full buffer. Ore regrows in-place without spread; the dock tile
is the foundation's bottom-left cell — all documented.

### `path/movement.ts` + `path/astar.ts` — path-following movement

Movement is **A\* path-following**, not teleport-stepping. `path/astar.ts` (`findPath`) is
the sole path producer: a pure, integer-only grid A\* (straight-cost 10 / diagonal 14,
octile heuristic, buildings block, no corner-cutting, a **total** `(f, h, cellIndex)` heap
tie-break so equal-cost alternatives never desync). A move is planned once into an ordered
cell list stored on the entity as **packed cell indices** (`path`) with a cursor
(`pathIndex`); `movementSystem` (the pipeline's 4th slot) integrates each `Moving` entity
up to `moveSpeed` **leptons/tick** along the straight segment to its next waypoint, hopping
waypoints exactly reached, updating `facing` by integer octant math (no `atan2`), and
**repathing AT MOST ONCE per tick** if the next cell became blocked (a failed repath stops
the unit). The integrator reconciles the unit-occupancy grid each step (remove old cell →
step → add final cell), so a later entity this tick sees earlier ones' updated cells.

**Unit collision (Stage 1 — vanilla soft collision).** Units do **not** stack. A move's
**final destination** cannot be a cell another unit already rests on: `startMoveToCell`
diverts a unit-occupied goal to the nearest free ring cell (shared `firstFreeRingCell`,
whose "free" now excludes resting units) *before* planning, and the integrator re-checks on
**arrival** — if the destination was claimed by another unit while en route, it diverts once
to the nearest free cell and finishes the short hop. **Intermediate** cells ignore unit
occupancy, so units pass *through* each other while travelling (soft collision); only the
resting destination is kept clear. **Exemptions:** `allowOccupiedGoal` callers (harvester
docking onto the refinery dock tile) and **harvesters** (whose economy state machine owns
their positioning — they rest on ore cells / the shared dock) bypass diversion but still
*reserve* their cell so other units divert around them. Factory-exit and free-unit spawn
scans use the same occupancy-aware "free" definition, so fresh units no longer pile on one
exit cell. Speed is a property of the unit type: `rulesmd Speed → leptons/tick` via the
documented ModEnc conversion `clamp(floor(min(Speed,100)*256/100), 1, 255)` — it replaced
the old per-order `stepLeptons`. `startMoveToCell` is the single planning entry point used
by order application, repath, and combat chase. *FIDELITY:* constant per-segment speed (no
accel/decel), grid-follow (no string-pulling), units transparent to the planner (only
buildings block) — all documented.

### `combat.ts` — weapons, veterancy, death

Runs in the pipeline's **combat** slot (index 4), `combatSystem`, after movement but
before `fogSystem` (5) and `matchEndSystem` (6), so it resolves engagement against the
tick's FINAL (post-movement) positions — a unit that reached range this tick fires this
tick. Per tick it (1) ticks down every entity's `weaponCooldown`, then (2) for
each alive armed entity in **ascending-id** order resolves its `combatMode`:

- **Attack** — chase the persisted `combatTargetId` into range (reusing `startMoveToCell`,
  repathing every `ENGAGE_REPATH_INTERVAL` ticks), stop and fire when in range; on the
  target's death return to Idle (no auto-reacquire).
- **AttackMove** — advance toward the destination, engaging the deterministic nearest
  in-range hostile (opportunity targets) along the way.
- **None** — GUARD: an idle armed unit auto-engages the nearest hostile within its guard
  radius (falls back to weapon range when `GuardRange=0`); does not chase in v1.

**Range** is squared-euclidean leptons (inclusive at max, exclusive at min — no sqrt).
**Damage** = `floor(weaponDamage · verses[targetArmor] / 100)`, then veterancy-scaled
(`VeteranCombat`, veteran ×1 / elite ×2). **Burst** applies all shots the same tick; the
cooldown is set to `ROF`. **Acquisition** is nearest-then-lowest-id (strictly-smaller
replace over the ascending-id scan) — fully deterministic. **Veterancy**: a killer accrues
the victim's cost as `veterancyPoints`; crossing `ownCost · VeteranRatio` promotes to
veteran (×2 for elite), applying the combat + speed multipliers (a moving promoted unit
gets its faster speed at once). **Death** flows through the single removal path —
`killEntity` — which routes buildings via `construction.removeBuilding` (frees footprint
occupancy) and units via the economy teardown hook (releases any refinery dock the harvester
held/queued) + entity removal, then credits the killer. Combat consumes **no rng**.
*FIDELITY:* every hit resolves the same tick (projectile travel deferred); point damage only
(area falloff deferred); 0% verses is no-damage-but-still-targetable — all documented in the
module header.

**Turret facing (Stage 1, sim side only — render reads it next stage).** Every entity carries
a hashed `turretFacing` (uint16 BAM) alongside the body `facing`. A **turreted** vehicle
(`SimUnitDef.hasTurret`, from rules `Turret=yes` via `toSimRules`) rotates its turret toward
the target bearing at `TURRET_TURN_RATE` (4096/tick = 1/16 turn, shortest-arc, snap-no-
overshoot) while the hull keeps its travel facing; an **idle** turret eases back to the body
facing. A turreted unit fires only when its turret is within `TURRET_FIRE_CONE` (4096 =
±22.5°) of the exact target bearing — a freshly-acquired off-axis target must be swept onto
first. **Non-turreted** units and buildings keep `turretFacing === facing` every tick (they
aim by turning the whole body) with **no** cone gate, so their prior firing cadence is
unchanged. *FIDELITY:* one global turn-rate/cone (per-unit `ROT=` deferred); building turrets
treated as cosmetic (non-turreted for firing).

---

## Event vocabulary

Systems append observability `SimEvent`s (not hashed; a side-channel for EVA/UI). Kinds
are PascalCase, grouped by module constant, and stable:

- `CONSTRUCTION_EVENTS`: `ConstructionComplete`, `BuildingPlaced`, `CannotDeploy`
- `POWER_EVENTS`: `LowPower`, `PowerRestored`
- `PRODUCTION_EVENTS`: `ProductionStarted`, `ProductionPaused`, `ProductionComplete`,
  `UnitReady`
- `ECONOMY_EVENTS`: `OreDepleted`, `HarvesterFull`, `CreditsChanged`, `SilosNeeded`
- `COMBAT_EVENTS`: `UnitKilled`, `BuildingDestroyed`, `UnitPromoted`, `ShotFired`,
  `ProjectileImpact`
  - `ShotFired` / `ProjectileImpact` are Stage-2 **combat VFX** hooks: the render
    effects layer reads them each frame to spawn muzzle flashes, tracers, and impact
    explosions. Their `detail` is a compact `key=value` list (see
    `encodeShotFired` / `encodeProjectileImpact` in `combat.ts`): `ShotFired` carries
    `a=<attackerId> t=<targetId> w=<WEAPON> x=<leptonX> y=<leptonY> f=<turretFacing>`;
    `ProjectileImpact` carries `x=<leptonX> y=<leptonY> wh=<WARHEAD>`. One `ShotFired`
    is emitted per volley (a burst is one flash). Like all events they are **outside the
    hash/replay** (verified by `combat.test.ts` "VFX events do NOT change the world hash"),
    so they add render observability without touching determinism or the goldens.
- Rejected orders (advance() Phase A): `reject:<order>` (e.g. `reject:place`,
  `reject:attack`, `reject:attackMove`, `reject:stop`).

---

## Tests

- Per-module unit tests: `state.test.ts`, `construction.test.ts`, `power.test.ts`,
  `production.test.ts`, `economy.test.ts`, `combat.test.ts`, `fog.test.ts`,
  `matchEnd.test.ts`, plus `path/astar.test.ts` and `path/movement.test.ts`.
- **`goldenSkirmish.test.ts`** — the four-system ECONOMY keystone: a scripted 2000-tick
  two-player scenario (construction/power/production/economy), frozen per-250-tick + final
  hashes, a serialize→binary→playback torture pass, a credit-conservation ledger, and
  gameplay invariants.
- **`goldenBattle.test.ts`** — the movement+combat keystone: a scripted **3000-tick**
  two-player fight layered on the economy beats — both bases build a NALASR base defense; a
  rhino column ATTACK-MOVES into the sentry line and **loses a tank to it**; a hunter HTNK
  **promotes to veteran** off two harvester kills (exercising the dock-teardown hook); one
  building is destroyed with the **occupancy invariant** re-checked; and the run ends on an
  asserted surviving-entity census. Same frozen-hash + determinism + replay-round-trip +
  byte-corruption structure as the skirmish.
- Regenerate either golden's frozen hashes ONLY via `REGEN_GOLDEN=1` per the procedure in
  that file's header (and explain the diff when they move).
- The base-sim keystone `replay/goldenMaster.test.ts` (empty rules) and the whole-world
  hash completeness reflection in `world/hashWorld.test.ts` (which auto-enrolls every entity
  field, so new movement/combat fields are proven hashed) cover the state surface.
