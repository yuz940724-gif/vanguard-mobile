import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, type SimMapData } from '../world/world.js';
import { advance } from '../world/advance.js';
import { hashWorld } from '../world/hashWorld.js';
import { OrderKind, withOrderIndices, type Order, type OrderDraft } from '../orders/orders.js';
import { REPLAY_FORMAT_VERSION, toBinary, fromBinary, playback, makeReplay, type ReplayHeader } from './replay.js';

// GOLDEN MASTER — the keystone determinism test.
// ==============================================
// A scripted 500-tick scenario (spawns, moves, credit changes) is generated
// deterministically. Crucially the scenario driver draws from the WORLD's own
// SimRng to choose order parameters, so the rng state evolves and is folded into
// every per-tick hash — exercising the full state surface.
//
// The test asserts:
//   1. Running the scenario twice from the same seed yields identical per-tick
//      hash arrays (self-consistency / no hidden nondeterminism).
//   2. The final hash and a handful of checkpoint hashes match HARD-CODED golden
//      values frozen below (regression guard against any accidental sim change).
//   3. Serialize -> binary -> deserialize -> playback reproduces the same hashes.
//   4. Mutating a single byte of a serialized order batch makes playback diverge
//      (proves the hash actually covers the state the order affects).
//
// REGENERATION PROCEDURE (do this ONLY when a sim change is intentional):
//   - Temporarily set REGEN=true below (or run with env REGEN_GOLDEN=1).
//   - Run: npx vitest run packages/sim/src/replay/goldenMaster.test.ts
//   - Copy the printed GOLDEN_* values into the constants below.
//   - Set REGEN back to false and re-run; the test must pass.
//   - Commit the new goldens WITH the sim change and explain why they moved.

const MAP_W = 24;
const MAP_H = 24;
const SEED = 0x51ede;
const TICKS = 500;

const HEADER: ReplayHeader = {
  formatVersion: REPLAY_FORMAT_VERSION,
  engineVersion: 'vanguard-golden-1',
  rulesetHash: 0x12345678,
  seed: SEED,
  mapHash: 0x9abcdef0,
};

function scenarioMap(): SimMapData {
  // Mostly-clear map with a deterministic sprinkle of blocked cells so terrain is
  // non-trivial (and thus meaningfully part of the hash), without needing RNG.
  const cells = new Uint8Array(MAP_W * MAP_H).fill(Terrain.Clear);
  for (let i = 0; i < cells.length; i += 37) cells[i] = Terrain.Blocked;
  return { width: MAP_W, height: MAP_H, cells };
}

function makeWorld(): World {
  return createWorld({ map: scenarioMap(), seed: SEED, playerCount: 2, startingCredits: 10000 });
}

/**
 * Build the 500-tick batch list. The driver reads the world's RNG to choose
 * parameters, so a fresh world must be passed in and mutated in lockstep with the
 * batches it produces. We therefore generate the batches by actually advancing a
 * scratch world; `run()` re-advances an independent world with those recorded
 * batches so batches are pure data.
 */
function generateBatches(): Order[][] {
  const w = makeWorld();
  const batches: Order[][] = [];
  const liveEntityIds: number[] = [];

  for (let t = 0; t < TICKS; t++) {
    const raw: OrderDraft[] = [];

    // Every 10th tick: each player spawns a unit at an RNG-chosen in-bounds cell.
    if (t % 10 === 0) {
      for (let p = 0; p < 2; p++) {
        const cellX = w.rng.nextInt(0, MAP_W);
        const cellY = w.rng.nextInt(0, MAP_H);
        const facing = w.rng.nextInt(0, 65536);
        const hp = w.rng.nextInt(50, 400);
        raw.push({
          kind: OrderKind.SpawnEntity,
          playerIndex: p,
          typeName: p === 0 ? 'GGI' : 'E1',
          cellX,
          cellY,
          facing,
          hp,
        });
      }
    }

    // Every 3rd tick: move a previously-spawned entity toward an RNG target.
    if (t % 3 === 1 && liveEntityIds.length > 0) {
      const pick = liveEntityIds[w.rng.nextInt(0, liveEntityIds.length)]!;
      const owner = pick % 2; // ids 0,2,4.. player0; 1,3,5.. player1 by spawn order
      // Consume the same rng draws as before (targetX, targetY, and a now-unused draw that
      // used to be stepLeptons) so the ORDER STREAM the scenario generates is unchanged;
      // only the movement MODEL changed (path-following at def-derived speed). Keeping the
      // rng consumption identical isolates the golden diff to the movement rework alone.
      const mtX = w.rng.nextInt(0, MAP_W * 256);
      const mtY = w.rng.nextInt(0, MAP_H * 256);
      w.rng.nextInt(40, 200); // retired stepLeptons draw — preserved to keep rng alignment
      raw.push({
        kind: OrderKind.MoveEntity,
        playerIndex: owner === 0 ? 0 : 1,
        entityId: pick,
        targetX: mtX,
        targetY: mtY,
      });
    }

    // Every 7th tick: adjust a player's credits by an RNG delta.
    if (t % 7 === 3) {
      const p = w.rng.nextInt(0, 2);
      const player = w.player(p)!;
      const delta = w.rng.nextInt(-500, 500);
      raw.push({ kind: OrderKind.SetCredits, playerIndex: p, credits: (player.credits + delta) | 0 });
    }

    const batch = withOrderIndices(raw);
    batches.push(batch);
    advance(w, batch);

    // Track ids that now exist so later moves target real entities. The spawn
    // order is deterministic, so entity ids are assigned predictably.
    for (const [id] of w.entities.entries()) {
      if (!liveEntityIds.includes(id)) liveEntityIds.push(id);
    }
  }
  return batches;
}

/** Advance a fresh world through the given batches, returning per-tick hashes. */
function run(batches: readonly (readonly Order[])[]): number[] {
  const w = makeWorld();
  const hashes: number[] = [];
  for (const batch of batches) {
    advance(w, batch);
    hashes.push(hashWorld(w));
  }
  return hashes;
}

// ---- FROZEN GOLDEN VALUES (regenerate per the procedure above) --------------
const REGEN = process.env.REGEN_GOLDEN === '1';
// Frozen 2026-07 (Stage 1): hashWorld now folds world.game — per-player economy,
// power, and production queues (game/state.ts) plus the global occupancy +
// oreByCell grids. This scenario never mutates that game state, so the shift is
// purely the newly-hashed zeroed-state bytes; the per-tick self-consistency and
// serialize/playback invariants below still hold, confirming the move is benign.
//
// Re-frozen 2026-07 (Stage 4 / ore economy): hashWorld now also folds the ore-economy
// containers (per-harvester state machines, per-refinery docks) and the global
// ore-growth timer (game/state.ts). This scenario runs on EMPTY_SIM_GAME_RULES (no
// harvesters, no refineries, tiberiumGrows=false), so those containers stay empty and
// the growth timer never ticks — the shift is again purely the newly-hashed
// zeroed-state bytes. The self-consistency + serialize/playback + byte-mutation
// invariants still hold, confirming the move is benign; only the frozen constants move.
//
// Re-frozen 2026-07 (Stage 1 / real path movement): this is a BEHAVIORAL change, not a
// state-shape shift. MoveEntity no longer teleport-steps a raw lepton target at a per-order
// step; it plans an A* grid path (path/astar.ts) and follows it at the unit's def-derived
// speed (EMPTY rules -> DEFAULT_LEPTONS_PER_TICK = 15), arriving at CELL CENTERS. The Entity
// gained hashed fields (path[], pathIndex, moveSpeed replacing stepLeptons). The scenario's
// ORDER STREAM is byte-identical to before (the retired stepLeptons rng draw is preserved
// for alignment), so this diff is exactly "the same commands, executed by the real movement
// system." Every non-golden invariant (per-tick determinism across two runs, serialize->
// binary->playback equality, load-bearing byte mutation) still holds; only the frozen hashes
// move because units now traverse real paths and land on cell centers.
//
// Re-frozen 2026-07 (Stage 2 / combat): a pure STATE-SHAPE shift, not behavioral. The Entity
// gained five hashed combat fields (combatMode, combatTargetId=-1, weaponCooldown=0,
// veterancy=0, veterancyPoints=0) which hashWorld now folds after the movement fields. This
// scenario runs on EMPTY_SIM_GAME_RULES (no weapons, no combat orders), so combatSystem is a
// no-op every tick and every entity keeps the zeroed combat defaults — the shift is purely
// the newly-hashed default bytes (combatTargetId's -1 in particular changes the digest). The
// self-consistency, serialize->playback, and byte-mutation invariants all still hold; only the
// frozen constants move.
//
// Re-frozen 2026-07 (Stage 1 fidelity / unit collision + turret facing): BOTH a state-shape
// shift AND a mild behavioral one. (1) hashWorld now folds the new `unitOccupancy` COUNT grid
// (game/state.ts) and each Entity's new `turretFacing` (world.ts) — a newly-hashed field. On
// EMPTY_SIM_GAME_RULES this scenario has no combat, so turretFacing stays equal to facing every
// tick (kept in sync by the combat cooldown pass) and simply mirrors the body; the unitOccupancy
// grid is now maintained as units move (each mobile entity reserves its resting cell). (2) The
// UNIT-COLLISION behavior itself can shift arrival cells: a MoveEntity whose destination is
// occupied by another unit now diverts to the nearest free ring cell (units no longer stack),
// though intermediate cells remain transparent (soft collision). This scenario's moves land on
// distinct cells, so the primary shift here is the newly-hashed turretFacing + unitOccupancy
// bytes plus any diverted arrivals. Per-tick determinism (two runs), serialize->binary->playback
// equality, and load-bearing byte mutation all still hold; only the frozen constants move.
//
// Re-frozen 2026-07 (Stage 3 / fog of war): a pure STATE-SHAPE shift, not behavioral. hashWorld
// now folds each player's two fog bit-grids (explored + visible words) from the new SLOT_FOG
// pipeline slot (game/fog.ts), and PlayerGameState carries them. Under EMPTY_SIM_GAME_RULES every
// def has Sight 0, so each entity reveals ONLY its own cell each tick — the grids are non-empty
// but tiny, deterministic, and consume no rng. No order rejection fires (this scenario issues no
// AttackEntity). The movement/collision behavior is byte-for-byte unchanged; the diff is purely
// the newly-hashed fog words (+ the SLOT_FOG slot appended to Phase B). Determinism, replay
// round-trip, and byte-mutation divergence all still hold; only the frozen constants move.
//
// Re-frozen 2026-07 (match end): a pure STATE-SHAPE shift, not behavioral. hashWorld now folds
// three new latch fields — each player's `established` + `defeated` (game/state.ts) and the
// global `matchOver` + `winner` — set by the new SLOT_MATCH_END pipeline slot (game/matchEnd.ts).
// This scenario runs under EMPTY_SIM_GAME_RULES so no def is a building or deployable base-seed:
// NO player is ever "established", hence none is defeated and matchOver never latches (winner
// stays -1). The diff is therefore ONLY the constant `established=0`/`defeated=0` int per player
// and `matchOver=0`/`winner=-1` appended to the hash each tick — the entity/movement behavior is
// byte-for-byte unchanged and the match-end pass consumes no rng. Determinism, replay round-trip,
// and byte-mutation divergence all still hold; only the frozen constants move.
//
// REGEN 2026-07 (QA20 pathfinding livelock fix): the ARRIVAL DIVERSION now breaks ties with an
// entity-id-seeded ring scan (firstFreeRingCellFrom) instead of the plain firstFreeRingCell, so
// two units diverting off the same arrival cell land on DIFFERENT free cells (fixes the group-move
// livelock). In this scripted scenario a late-run diversion picks a different cell, so the FINAL
// hash moved (0x18b89eff -> 0x61be5a49); checkpoints 0/99/249 are byte-identical (the divergence
// only occurs after tick 249). Two-run determinism, replay round-trip, and byte-mutation
// divergence all still hold; regenerated once via REGEN_GOLDEN=1.
//
// REGEN 2026-07 (SIM movement/combat feel lane): a bundle of movement/combat changes moved every
// hash including tick 0. (1) Diagonal ground speed now consumes the true octile (14/10) segment
// length instead of Chebyshev, so diagonal movers step slower — positions along any diagonal run
// differ. (2) Hull facing now rotates GRADUALLY toward the travel direction (turn-in-place) rather
// than snapping instantly, so `facing` differs from the first moving tick. (3) Combat gained
// retaliation, which adds three hashed per-entity fields (lastAttackerId/leashX/leashY, all -1 at
// rest) — this alone shifts even the tick-0 hash (entities carry the new fields at spawn). (4)
// Passive guard scans are throttled/staggered. Two-run determinism, replay round-trip, and
// byte-mutation divergence all still hold; regenerated via REGEN_GOLDEN=1.
//
// REGEN 2026-07 (SIM group-move livelock breaker lane): hashWorld now folds one new per-entity
// i32, `arrivalDiversions` (the consecutive arrival-diversion counter that terminates the 1-wide
// choke ping-pong livelock, world.ts/movement.ts). It stays 0 throughout this scenario (no unit
// ever exhausts its diversion budget here), so this is a pure HASH-LAYOUT shift — one extra zeroed
// i32 appended to each entity's hash stream — with no state-value change. Every hash including
// tick 0 moves. Two-run determinism, replay round-trip, and byte-mutation divergence all still
// hold, confirming the move is benign; only the frozen constants move. Regenerated via
// REGEN_GOLDEN=1.
//
// REGEN 2026-07 (SIM open-ground stacking fix): the ARRIVAL DIVERSION was reworked so a group
// ordered onto one open-ground cell never leaves two Idle units stacked (movement.ts): (a) the
// free-cell ring scan is now seeded by the entity id MIXED WITH the diversion count instead of the
// bare id (breaks a co-located pair whose ids are congruent modulo the ring size), and (b) once the
// soft diversion cap is passed the unit SNAP-settles directly onto its free ring cell instead of
// path-diverting (atomic reservation, so a co-located twin fans out to a distinct cell). In THIS
// scripted scenario a single diversion fires after tick 249 and now picks a DIFFERENT free cell
// (the id-mixed seed), so only the FINAL hash moved (0x8caeaaa5 -> 0xdd435ab9); checkpoints
// 0/99/249 are byte-identical (the diversion is late-run, so the hash layout and all earlier state
// are unchanged — proving the change is a behavioral tie-break, not a state-shape shift). Two-run
// determinism, replay round-trip, and byte-mutation divergence all still hold; regenerated once via
// REGEN_GOLDEN=1.
//
// REGEN 2026-07 (SIM retail-parity lane — proportional low-power + multiple-factory + veterancy):
// hashWorld now folds TWO new always-present sim fields: a per-player `power.powerShortFx` (Q16.16
// power-shortfall fraction, 0 at adequate power) and a per-queue `progressAccFx` (Q16.16 build
// accumulator, 0 at full power) — both extend the digest on EVERY tick including tick 0, so all
// four frozen hashes move by the constant zeroed-field add. This scripted base-sim scenario has no
// low-power state and stays at full power, so the fields are 0 throughout — a pure HASH-LAYOUT shift
// with no state-value change (the ability-gated-veterancy and MultipleFactory logic exists but is
// not exercised by this movement-only scenario). Two-run determinism, replay round-trip, and
// byte-mutation divergence all still hold; regenerated via REGEN_GOLDEN=1.
//
// REGEN 2026-07 (cycle-2: charged field hashed + Defense queue hashed + bot recall): hashWorld now
// folds a new per-production-item `charged` field (pay-as-you-build tick counter, 0 at rest) and the
// per-player production array grew from 3 to 4 queues (the appended QueueKind.Defense). Both extend
// the digest on EVERY tick including tick 0, so all four frozen hashes move by the constant
// zeroed-field add. This scripted base-sim scenario queues no production, so charged stays 0 and the
// new Defense queue stays empty throughout — a pure HASH-LAYOUT shift with no state-value change.
// Two-run determinism, replay round-trip, and byte-mutation divergence all still hold.
//
// REGEN 2026-07 (cycle-7 FIX 2: pathDockGoal folded): hashWorld now folds one new per-entity boolean
// `pathDockGoal` (world.ts) as a 0/1 u32 — the dock-goal intent of the current move, which the
// mid-path repath reads to divert a plain move off a building placed on its goal (vs preserve an
// occupied dock goal). This EMPTY_SIM_GAME_RULES movement-only scenario has no refinery/dock move,
// so the field stays 0 (false) throughout and no repath-diversion race occurs — a pure HASH-LAYOUT
// shift: one extra zeroed u32 appended to each entity's hash stream on EVERY tick including tick 0,
// with no state-value or movement change. Two-run determinism, replay round-trip, and byte-mutation
// divergence all still hold, confirming the move is benign; regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (cycle-30: diagonal sub-lepton movement carry): hashWorld folds one new hashed
// per-entity i32 `moveBudgetCarry` after arrivalDiversions (the unspent movement budget banked
// tick-to-tick for octile-correct diagonal speed). This movement-only scenario DOES move units on
// diagonals, so both effects apply: a hash-layout shift (one i32/entity/tick) and the behavioral
// correction (diagonals advance at ~1.4x, previously too slow). Two-run determinism, replay
// round-trip, and byte-mutation divergence all still hold; only the frozen hashes move. REGEN_GOLDEN=1.
// REGEN 2026-07 (round-4 QA c2 — Entity.spawnTick): every entity gained one hashed immutable
// i32, `spawnTick` (creation tick), so the render keys buildup timing off SIM truth instead of
// first-render-sight (which replayed whole buildups for buildings first seen late under render
// starvation / scroll-away / scouting). Pure state-shape change: no behavior moved (verified —
// selftest scenario milestones identical, only hashes shift by the extra folded field).
// Regenerated via REGEN_GOLDEN=1.
// REGEN 2026-07 (round-4 P1 A* heap-key freeze — SHORTEST-PATH fix): findPath's open-set heap
// used to key its comparator on the LIVE gScore/hScore arrays, so A*'s decrease-key re-push
// mutated a stale in-heap entry's sort key underneath its heap position, corrupting the heap
// invariant and letting pop() close a cell with a NON-optimal g — findPath returned NON-shortest
// paths (path/astar.ts). The fix FREEZES each heap entry's (f,h) key at push time. This scenario
// exercises real A* movement, so units now traverse the true shortest paths and land on different
// cells from tick 1 onward: FINAL 0xf46152a5 -> 0xc551ce73; checkpoint 99 0x16c1a72e -> 0xd5a4856d,
// 249 0x64cc8d76 -> 0xd29c8f7b, 499 0xf46152a5 -> 0xc551ce73. Checkpoint 0 is BYTE-IDENTICAL
// (0x3bd5344e) — tick 0 issues only spawns, no move has been followed yet, proving the diff is
// purely path QUALITY (movement), not a state-shape shift. The three semantic invariants (two-run
// determinism, serialize->binary->playback equality, load-bearing byte-mutation divergence) all
// still pass; only the frozen path-dependent hashes move. Regenerated via REGEN_GOLDEN=1.
const GOLDEN_FINAL_HASH = 0xc551ce73;
const GOLDEN_CHECKPOINTS: Record<number, number> = { 0: 0x3bd5344e, 99: 0xd5a4856d, 249: 0xd29c8f7b, 499: 0xc551ce73 };
// -----------------------------------------------------------------------------

describe('golden master: 500-tick deterministic scenario', () => {
  it('produces identical per-tick hashes on two independent runs from the same seed', () => {
    const batches = generateBatches();
    const first = run(batches);
    const second = run(batches);
    expect(first).toHaveLength(TICKS);
    expect(second).toEqual(first);
  });

  it('matches the frozen golden final + checkpoint hashes', () => {
    const batches = generateBatches();
    const hashes = run(batches);

    if (REGEN) {
      console.log('GOLDEN_FINAL_HASH = 0x' + (hashes[TICKS - 1]! >>> 0).toString(16));
      console.log(
        'GOLDEN_CHECKPOINTS =',
        JSON.stringify(
          Object.fromEntries(
            [0, 99, 249, 499].map((i) => [i, '0x' + (hashes[i]! >>> 0).toString(16)]),
          ),
        ),
      );
      return;
    }

    expect(hashes[TICKS - 1]! >>> 0).toBe(GOLDEN_FINAL_HASH >>> 0);
    for (const [tickStr, expected] of Object.entries(GOLDEN_CHECKPOINTS)) {
      const tick = Number(tickStr);
      expect(hashes[tick]! >>> 0, `checkpoint tick ${tick}`).toBe(expected >>> 0);
    }
  });

  it('survives binary serialize -> deserialize -> playback with identical hashes', () => {
    const batches = generateBatches();
    const direct = run(batches);

    const replay = makeReplay(HEADER, batches);
    const bytes = toBinary(replay);
    const decoded = fromBinary(bytes);
    const played = playback(decoded, makeWorld);

    expect(played.tickHashes).toEqual(direct);
    expect(played.finalHash).toBe(direct[TICKS - 1]);
  });

  it('diverges when a load-bearing serialized order byte is mutated', () => {
    const batches = generateBatches();
    const replay = makeReplay(HEADER, batches);
    const bytes = toBinary(replay);
    const baseline = playback(fromBinary(bytes), makeWorld);

    // Flip one byte at a time across a window of the batch region and assert that AT LEAST
    // ONE flip changes the playback (or fails to parse). Not every order byte is load-bearing
    // anymore: since Stage-1 movement quantizes a MoveEntity lepton target to its CONTAINING
    // CELL, flipping a low bit of a target coordinate that stays within the same cell yields
    // the identical grid path and hence identical hashes. That is correct behavior, so the
    // test now proves the STREAM is load-bearing (some byte matters) rather than every byte.
    const start = Math.floor(bytes.length / 3);
    const end = Math.min(bytes.length, start + 64);
    let sawDivergence = false;
    for (let idx = start; idx < end && !sawDivergence; idx++) {
      const mutated = bytes.slice();
      mutated[idx] = (mutated[idx]! ^ 0xff) & 0xff; // flip all bits: maximally disruptive
      try {
        const divergent = playback(fromBinary(mutated), makeWorld).tickHashes;
        if (JSON.stringify(divergent) !== JSON.stringify(baseline.tickHashes)) sawDivergence = true;
      } catch {
        // A structural corruption that fails to parse also proves the byte mattered.
        sawDivergence = true;
      }
    }
    expect(sawDivergence).toBe(true);
  });
});
