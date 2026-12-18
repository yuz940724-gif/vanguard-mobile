// Replay: deterministic record + playback of a game as a seed plus per-tick
// order batches.
//
// A replay is ALL the input needed to reconstruct a game bit-for-bit: the seed,
// identifying hashes (ruleset, map), engine/format versions, and the ordered
// orders for each tick. Because advance() is deterministic, replaying the same
// header + batches on a fresh World produces the same per-tick sync hashes and
// the same final hash — which is exactly how we verify determinism and detect
// desync/regressions.
//
// TWO SERIALIZATIONS
// ------------------
//   1. A compact JSON-safe object (`ReplayDoc`) for human inspection / tooling.
//   2. A versioned little-endian binary `Uint8Array` codec for compact storage
//      and byte-level tamper tests. Both round-trip losslessly.
//
// The binary codec is little-endian throughout and begins with a magic + format
// version so old files fail loudly rather than silently misparsing.

import type { World } from '../world/world.js';
import { advance } from '../world/advance.js';
import { hashWorld } from '../world/hashWorld.js';
import {
  OrderKind,
  type Order,
  type NoopOrder,
  type SpawnEntityOrder,
  type MoveEntityOrder,
  type SetCreditsOrder,
  type DeployEntityOrder,
  type PlaceBuildingOrder,
  type StartProductionOrder,
  type CancelProductionOrder,
  type SetRallyPointOrder,
  type SetPrimaryOrder,
  type HarvestOrder,
  type AttackEntityOrder,
  type AttackMoveOrder,
  type StopOrder,
} from '../orders/orders.js';

/**
 * Current replay format version. Bump on any breaking change to the layout.
 * v2: MoveEntity dropped its per-order `stepLeptons` field — movement now derives speed
 * from the unit type and pathfinds (Stage 1 real movement), so the order no longer carries
 * a step. This is a wire-format change, hence the bump.
 * v3: Harvest gained a trailing i32 `refineryId` (dock-at-a-specific-refinery orders). A v2
 * Harvest has NO trailing i32; decode is formatVersion-keyed so v2 replays still load (their
 * Harvest orders read refineryId as absent -> plain ore-cell harvest).
 */
export const REPLAY_FORMAT_VERSION = 3;

/** The oldest replay format version this build can still DECODE (back-compat read path). */
export const MIN_SUPPORTED_FORMAT_VERSION = 2;

/** Four-byte magic ("VGRP" = VanGuard RePlay) at the start of the binary form. */
const MAGIC = 0x56475250; // 'V''G''R''P'

/** Replay header — the immutable identifying context for the recorded game. */
export interface ReplayHeader {
  readonly formatVersion: number;
  /** Engine version string (injected by the caller; ASCII). */
  readonly engineVersion: string;
  /** Ruleset content hash (uint32), injected — ties a replay to a ruleset build. */
  readonly rulesetHash: number;
  /** RNG seed the game was created with. */
  readonly seed: number;
  /** Map content hash (uint32), injected — ties a replay to a specific map. */
  readonly mapHash: number;
}

/** A replay: header plus per-tick order batches (batch i = orders applied on tick i). */
export interface Replay {
  readonly header: ReplayHeader;
  /** batches[i] is the ordered orders passed to advance() for the i-th tick. */
  readonly batches: readonly (readonly Order[])[];
}

/** JSON-safe document form of a Replay. Orders are plain objects already. */
export interface ReplayDoc {
  readonly header: ReplayHeader;
  readonly batches: Order[][];
}

/** Result of a playback run. */
export interface PlaybackResult {
  /** Sync hash after each tick, in tick order. Length === number of batches. */
  readonly tickHashes: number[];
  /** Sync hash of the final world state (=== last element of tickHashes). */
  readonly finalHash: number;
}

// ---------------------------------------------------------------------------
// JSON-safe serialization
// ---------------------------------------------------------------------------

/**
 * Convert a Replay to a plain JSON-safe document (deep copy of batches).
 *
 * UPGRADE-ON-WRITE: the emitted header is always stamped at REPLAY_FORMAT_VERSION,
 * regardless of the input header's formatVersion. The in-memory Order objects are
 * already in the current-version shape (a v2-origin Harvest decoded to
 * `refineryId: -1`), so serializing them at the current version is lossless — and
 * it keeps the codec symmetric: every field writeOrder emits at the current
 * version is read back by readOrder at that same version. Writing a v2 header while
 * emitting current-version order bytes would desync the reader (see P1-1).
 */
export function toDoc(replay: Replay): ReplayDoc {
  return {
    header: { ...replay.header, formatVersion: REPLAY_FORMAT_VERSION },
    batches: replay.batches.map((batch) => batch.map((o) => ({ ...o }) as Order)),
  };
}

/** Reconstruct a Replay from a document, validating the format version. */
export function fromDoc(doc: ReplayDoc): Replay {
  if (
    doc.header.formatVersion < MIN_SUPPORTED_FORMAT_VERSION ||
    doc.header.formatVersion > REPLAY_FORMAT_VERSION
  ) {
    throw new Error(
      `replay: unsupported formatVersion ${doc.header.formatVersion} (supported ${MIN_SUPPORTED_FORMAT_VERSION}..${REPLAY_FORMAT_VERSION})`,
    );
  }
  return {
    header: { ...doc.header },
    batches: doc.batches.map((batch) => batch.map((o) => ({ ...o }) as Order)),
  };
}

// ---------------------------------------------------------------------------
// Binary codec (little-endian, versioned)
// ---------------------------------------------------------------------------
//
// Layout:
//   u32  magic (MAGIC)
//   u32  formatVersion
//   u32  engineVersion length, then that many UTF-8/ASCII bytes
//   u32  rulesetHash
//   i32  seed
//   u32  mapHash
//   u32  batchCount
//   for each batch:
//     u32 orderCount
//     for each order: u8 kind tag, then kind-specific fields (see writeOrder)

/** Numeric tag per order kind for the binary form (stable; do not renumber). */
const KIND_TAG: Record<OrderKind, number> = {
  [OrderKind.Noop]: 0,
  [OrderKind.SpawnEntity]: 1,
  [OrderKind.MoveEntity]: 2,
  [OrderKind.SetCredits]: 3,
  [OrderKind.DeployEntity]: 4,
  [OrderKind.PlaceBuilding]: 5,
  [OrderKind.StartProduction]: 6,
  [OrderKind.CancelProduction]: 7,
  [OrderKind.SetRallyPoint]: 8,
  [OrderKind.SetPrimary]: 9,
  [OrderKind.Harvest]: 10,
  [OrderKind.AttackEntity]: 11,
  [OrderKind.AttackMove]: 12,
  [OrderKind.Stop]: 13,
};
const TAG_KIND: OrderKind[] = [
  OrderKind.Noop,
  OrderKind.SpawnEntity,
  OrderKind.MoveEntity,
  OrderKind.SetCredits,
  OrderKind.DeployEntity,
  OrderKind.PlaceBuilding,
  OrderKind.StartProduction,
  OrderKind.CancelProduction,
  OrderKind.SetRallyPoint,
  OrderKind.SetPrimary,
  OrderKind.Harvest,
  OrderKind.AttackEntity,
  OrderKind.AttackMove,
  OrderKind.Stop,
];

/** Growable little-endian byte writer. */
class ByteWriter {
  private buf = new Uint8Array(256);
  private len = 0;

  private ensure(extra: number): void {
    if (this.len + extra <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + extra) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  u8(v: number): void {
    this.ensure(1);
    this.buf[this.len++] = v & 0xff;
  }

  u32(v: number): void {
    this.ensure(4);
    const x = v >>> 0;
    this.buf[this.len++] = x & 0xff;
    this.buf[this.len++] = (x >>> 8) & 0xff;
    this.buf[this.len++] = (x >>> 16) & 0xff;
    this.buf[this.len++] = (x >>> 24) & 0xff;
  }

  i32(v: number): void {
    this.u32(v | 0);
  }

  str(s: string): void {
    // ASCII/UTF-8 bytes, length-prefixed.
    const bytes: number[] = [];
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) {
        bytes.push(c);
      } else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else {
        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    this.u32(bytes.length);
    this.ensure(bytes.length);
    for (let i = 0; i < bytes.length; i++) this.buf[this.len++] = bytes[i] as number;
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

/** Little-endian byte reader with bounds checking. */
class ByteReader {
  private pos = 0;
  constructor(private readonly buf: Uint8Array) {}

  private need(n: number): void {
    if (this.pos + n > this.buf.length) {
      throw new Error(`replay binary: truncated (need ${n} at ${this.pos}/${this.buf.length})`);
    }
  }

  u8(): number {
    this.need(1);
    return this.buf[this.pos++] as number;
  }

  u32(): number {
    this.need(4);
    const b0 = this.buf[this.pos++] as number;
    const b1 = this.buf[this.pos++] as number;
    const b2 = this.buf[this.pos++] as number;
    const b3 = this.buf[this.pos++] as number;
    return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
  }

  i32(): number {
    return this.u32() | 0;
  }

  str(): string {
    const n = this.u32();
    this.need(n);
    let out = '';
    let i = 0;
    while (i < n) {
      const b0 = this.buf[this.pos + i] as number;
      if (b0 < 0x80) {
        out += String.fromCharCode(b0);
        i += 1;
      } else if ((b0 & 0xe0) === 0xc0) {
        const b1 = this.buf[this.pos + i + 1] as number;
        out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
        i += 2;
      } else {
        const b1 = this.buf[this.pos + i + 1] as number;
        const b2 = this.buf[this.pos + i + 2] as number;
        out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
        i += 3;
      }
    }
    this.pos += n;
    return out;
  }

  atEnd(): boolean {
    return this.pos >= this.buf.length;
  }
}

function writeOrder(w: ByteWriter, o: Order): void {
  w.u8(KIND_TAG[o.kind]);
  w.i32(o.playerIndex);
  w.i32(o.orderIndex);
  switch (o.kind) {
    case OrderKind.Noop:
      return;
    case OrderKind.SpawnEntity:
      w.str(o.typeName);
      w.i32(o.cellX);
      w.i32(o.cellY);
      w.i32(o.facing);
      w.i32(o.hp);
      return;
    case OrderKind.MoveEntity:
      w.i32(o.entityId);
      w.i32(o.targetX);
      w.i32(o.targetY);
      return;
    case OrderKind.SetCredits:
      w.i32(o.credits);
      return;
    case OrderKind.DeployEntity:
      w.i32(o.entityId);
      return;
    case OrderKind.PlaceBuilding:
      w.str(o.typeName);
      w.i32(o.cellX);
      w.i32(o.cellY);
      return;
    case OrderKind.StartProduction:
      w.str(o.typeName);
      return;
    case OrderKind.CancelProduction:
      w.i32(o.queueKind);
      w.i32(o.itemIndex);
      return;
    case OrderKind.SetRallyPoint:
      w.i32(o.queueKind);
      w.i32(o.leptonX);
      w.i32(o.leptonY);
      return;
    case OrderKind.SetPrimary:
      w.i32(o.entityId);
      return;
    case OrderKind.Harvest:
      w.i32(o.entityId);
      w.i32(o.cellX);
      w.i32(o.cellY);
      // v3+: the optional dock-at refinery id (absent -> -1). Always written at the current version.
      w.i32(o.refineryId ?? -1);
      return;
    case OrderKind.AttackEntity:
      w.i32(o.entityId);
      w.i32(o.targetId);
      return;
    case OrderKind.AttackMove:
      w.i32(o.entityId);
      w.i32(o.targetX);
      w.i32(o.targetY);
      return;
    case OrderKind.Stop:
      w.i32(o.entityId);
      return;
    default: {
      const bad: never = o;
      throw new Error(`writeOrder: unknown kind ${String((bad as { kind?: unknown }).kind)}`);
    }
  }
}

function readOrder(r: ByteReader, formatVersion: number): Order {
  const tag = r.u8();
  const kind = TAG_KIND[tag];
  if (kind === undefined) throw new Error(`readOrder: unknown tag ${tag}`);
  const playerIndex = r.i32();
  const orderIndex = r.i32();
  switch (kind) {
    case OrderKind.Noop:
      return { kind, playerIndex, orderIndex } satisfies NoopOrder;
    case OrderKind.SpawnEntity:
      return {
        kind,
        playerIndex,
        orderIndex,
        typeName: r.str(),
        cellX: r.i32(),
        cellY: r.i32(),
        facing: r.i32(),
        hp: r.i32(),
      } satisfies SpawnEntityOrder;
    case OrderKind.MoveEntity:
      return {
        kind,
        playerIndex,
        orderIndex,
        entityId: r.i32(),
        targetX: r.i32(),
        targetY: r.i32(),
      } satisfies MoveEntityOrder;
    case OrderKind.SetCredits:
      return {
        kind,
        playerIndex,
        orderIndex,
        credits: r.i32(),
      } satisfies SetCreditsOrder;
    case OrderKind.DeployEntity:
      return {
        kind,
        playerIndex,
        orderIndex,
        entityId: r.i32(),
      } satisfies DeployEntityOrder;
    case OrderKind.PlaceBuilding:
      return {
        kind,
        playerIndex,
        orderIndex,
        typeName: r.str(),
        cellX: r.i32(),
        cellY: r.i32(),
      } satisfies PlaceBuildingOrder;
    case OrderKind.StartProduction:
      return {
        kind,
        playerIndex,
        orderIndex,
        typeName: r.str(),
      } satisfies StartProductionOrder;
    case OrderKind.CancelProduction:
      return {
        kind,
        playerIndex,
        orderIndex,
        queueKind: r.i32(),
        itemIndex: r.i32(),
      } satisfies CancelProductionOrder;
    case OrderKind.SetRallyPoint:
      return {
        kind,
        playerIndex,
        orderIndex,
        queueKind: r.i32(),
        leptonX: r.i32(),
        leptonY: r.i32(),
      } satisfies SetRallyPointOrder;
    case OrderKind.SetPrimary:
      return {
        kind,
        playerIndex,
        orderIndex,
        entityId: r.i32(),
      } satisfies SetPrimaryOrder;
    case OrderKind.Harvest: {
      const entityId = r.i32();
      const cellX = r.i32();
      const cellY = r.i32();
      // v3+ carries a trailing i32 refineryId; a v2 Harvest does NOT (back-compat read path) — omit
      // the field so it decodes as a plain ore-cell harvest.
      const refineryId = formatVersion >= 3 ? r.i32() : -1;
      return {
        kind,
        playerIndex,
        orderIndex,
        entityId,
        cellX,
        cellY,
        refineryId,
      } satisfies HarvestOrder;
    }
    case OrderKind.AttackEntity:
      return {
        kind,
        playerIndex,
        orderIndex,
        entityId: r.i32(),
        targetId: r.i32(),
      } satisfies AttackEntityOrder;
    case OrderKind.AttackMove:
      return {
        kind,
        playerIndex,
        orderIndex,
        entityId: r.i32(),
        targetX: r.i32(),
        targetY: r.i32(),
      } satisfies AttackMoveOrder;
    case OrderKind.Stop:
      return {
        kind,
        playerIndex,
        orderIndex,
        entityId: r.i32(),
      } satisfies StopOrder;
    default: {
      const bad: never = kind;
      throw new Error(`readOrder: unhandled kind ${String(bad)}`);
    }
  }
}

/**
 * Serialize a Replay to a compact little-endian binary buffer.
 *
 * UPGRADE-ON-WRITE: the header is always stamped at REPLAY_FORMAT_VERSION so the
 * codec stays symmetric — writeOrder emits every field at the current version, and
 * a v3 header tells readOrder to read them all back. Stamping the input's (possibly
 * v2) header while writing current-version order bytes would misalign the reader:
 * writeOrder unconditionally writes the trailing Harvest refineryId i32, but
 * readOrder only consumes it when formatVersion>=3, so a v2 header would leave that
 * i32 in the stream and corrupt every subsequent order (P1-1). v2-origin orders
 * upgrade losslessly because a v2 Harvest decodes to refineryId:-1.
 */
export function toBinary(replay: Replay): Uint8Array {
  const w = new ByteWriter();
  w.u32(MAGIC);
  w.u32(REPLAY_FORMAT_VERSION);
  w.str(replay.header.engineVersion);
  w.u32(replay.header.rulesetHash);
  w.i32(replay.header.seed);
  w.u32(replay.header.mapHash);
  w.u32(replay.batches.length);
  for (const batch of replay.batches) {
    w.u32(batch.length);
    for (const o of batch) writeOrder(w, o);
  }
  return w.finish();
}

/** Parse a Replay from a little-endian binary buffer, validating magic + version. */
export function fromBinary(bytes: Uint8Array): Replay {
  const r = new ByteReader(bytes);
  const magic = r.u32();
  if (magic !== MAGIC) {
    throw new Error(`replay binary: bad magic 0x${magic.toString(16)}`);
  }
  const formatVersion = r.u32();
  // Accept the supported version RANGE (back-compat read path): a v2 replay still loads, its
  // Harvest orders decoding without a refineryId. A future version outside the range is rejected.
  if (formatVersion < MIN_SUPPORTED_FORMAT_VERSION || formatVersion > REPLAY_FORMAT_VERSION) {
    throw new Error(
      `replay binary: unsupported formatVersion ${formatVersion} (supported ${MIN_SUPPORTED_FORMAT_VERSION}..${REPLAY_FORMAT_VERSION})`,
    );
  }
  const engineVersion = r.str();
  const rulesetHash = r.u32();
  const seed = r.i32();
  const mapHash = r.u32();
  const header: ReplayHeader = { formatVersion, engineVersion, rulesetHash, seed, mapHash };
  const batchCount = r.u32();
  const batches: Order[][] = [];
  for (let b = 0; b < batchCount; b++) {
    const orderCount = r.u32();
    const batch: Order[] = [];
    for (let i = 0; i < orderCount; i++) batch.push(readOrder(r, formatVersion));
    batches.push(batch);
  }
  return { header, batches };
}

// ---------------------------------------------------------------------------
// Record + playback
// ---------------------------------------------------------------------------

/**
 * Run a World forward through a sequence of per-tick order batches, hashing the
 * world after each tick. Returns per-tick hashes and the final hash, plus the
 * captured batches so the run can be turned into a Replay. Mutates `world`.
 */
export function record(
  world: World,
  batches: readonly (readonly Order[])[],
): { result: PlaybackResult; batches: Order[][] } {
  const tickHashes: number[] = [];
  const captured: Order[][] = [];
  for (const batch of batches) {
    const copy = batch.map((o) => ({ ...o }) as Order);
    captured.push(copy);
    advance(world, batch);
    tickHashes.push(hashWorld(world));
  }
  const finalHash = tickHashes.length > 0 ? (tickHashes[tickHashes.length - 1] as number) : hashWorld(world);
  return { result: { tickHashes, finalHash }, batches: captured };
}

/**
 * Replay a Replay onto a freshly-constructed World, producing the per-tick and
 * final sync hashes. The caller supplies a factory that builds the initial World
 * from the header's seed (and whatever map/ruleset the header identifies) — the
 * sim is format-agnostic, so map reconstruction is the caller's responsibility.
 */
export function playback(replay: Replay, makeWorld: (header: ReplayHeader) => World): PlaybackResult {
  const world = makeWorld(replay.header);
  const tickHashes: number[] = [];
  for (const batch of replay.batches) {
    advance(world, batch);
    tickHashes.push(hashWorld(world));
  }
  const finalHash =
    tickHashes.length > 0 ? (tickHashes[tickHashes.length - 1] as number) : hashWorld(world);
  return { tickHashes, finalHash };
}

/** Assemble a Replay from a header and captured batches. */
export function makeReplay(header: ReplayHeader, batches: readonly (readonly Order[])[]): Replay {
  return { header, batches: batches.map((b) => b.map((o) => ({ ...o }) as Order)) };
}
