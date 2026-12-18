import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, type SimMapData } from '../world/world.js';
import { OrderKind, withOrderIndices, type Order } from '../orders/orders.js';
import {
  REPLAY_FORMAT_VERSION,
  toDoc,
  fromDoc,
  toBinary,
  fromBinary,
  record,
  playback,
  makeReplay,
  type Replay,
  type ReplayHeader,
} from './replay.js';

function flatMap(width: number, height: number): SimMapData {
  return { width, height, cells: new Uint8Array(width * height).fill(Terrain.Clear) };
}

const HEADER: ReplayHeader = {
  formatVersion: REPLAY_FORMAT_VERSION,
  engineVersion: 'vanguard-0.0.1',
  rulesetHash: 0xdeadbeef,
  seed: 424242,
  mapHash: 0x0badf00d,
};

function makeWorld(): World {
  return createWorld({ map: flatMap(16, 16), seed: HEADER.seed, playerCount: 2, startingCredits: 1000 });
}

function sampleBatches(): Order[][] {
  return [
    withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'GGI', cellX: 1, cellY: 1, facing: 0, hp: 100 },
      { kind: OrderKind.SetCredits, playerIndex: 1, credits: 5000 },
    ]),
    withOrderIndices([{ kind: OrderKind.MoveEntity, playerIndex: 0, entityId: 0, targetX: 1000, targetY: 800 }]),
    [],
    withOrderIndices([{ kind: OrderKind.SetCredits, playerIndex: 0, credits: 2222 }]),
    // Every game-order tag must survive the binary codec: a round-trip drop or
    // field transposition here would corrupt replays silently.
    withOrderIndices([
      { kind: OrderKind.DeployEntity, playerIndex: 0, entityId: 7 },
      { kind: OrderKind.PlaceBuilding, playerIndex: 1, typeName: 'NAPOWR', cellX: 3, cellY: 9 },
      { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' },
      { kind: OrderKind.CancelProduction, playerIndex: 1, queueKind: 2, itemIndex: 1 },
      { kind: OrderKind.SetRallyPoint, playerIndex: 0, queueKind: 2, leptonX: 2048, leptonY: 1792 },
      { kind: OrderKind.SetPrimary, playerIndex: 1, entityId: 12 },
      { kind: OrderKind.Harvest, playerIndex: 0, entityId: 5, cellX: 11, cellY: 4, refineryId: -1 },
      // Stage 2 combat orders.
      { kind: OrderKind.AttackEntity, playerIndex: 0, entityId: 5, targetId: 9 },
      { kind: OrderKind.AttackMove, playerIndex: 1, entityId: 8, targetX: 14, targetY: 22 },
      { kind: OrderKind.Stop, playerIndex: 0, entityId: 5 },
    ]),
  ];
}

describe('replay JSON-safe serialization', () => {
  it('toDoc/fromDoc round-trips a replay', () => {
    const replay = makeReplay(HEADER, sampleBatches());
    const doc = toDoc(replay);
    const round = fromDoc(doc);
    expect(round).toEqual(replay);
    // Confirm it is genuinely JSON-safe.
    expect(fromDoc(JSON.parse(JSON.stringify(doc)) as typeof doc)).toEqual(replay);
  });

  it('fromDoc rejects an unsupported format version', () => {
    // fromDoc validates the doc's header directly. toDoc upgrades-on-write (see below),
    // so we hand fromDoc a hand-built out-of-range doc rather than routing through toDoc.
    const badDoc = { header: { ...HEADER, formatVersion: 999 }, batches: [] };
    expect(() => fromDoc(badDoc)).toThrow(/formatVersion/);
  });

  it('toDoc upgrades the header to the current format version (upgrade-on-write)', () => {
    // A v2-origin replay: its in-memory orders are already current-shape (a v2 Harvest
    // decoded to refineryId:-1), so re-emitting them at the current version is lossless.
    const replay = makeReplay({ ...HEADER, formatVersion: 2 }, sampleBatches());
    const doc = toDoc(replay);
    expect(doc.header.formatVersion).toBe(REPLAY_FORMAT_VERSION);
    // And it still round-trips: fromDoc accepts the upgraded header.
    const round = fromDoc(doc);
    expect(round.header.formatVersion).toBe(REPLAY_FORMAT_VERSION);
    expect(round.batches).toEqual(replay.batches);
  });
});

describe('replay binary codec', () => {
  it('toBinary/fromBinary round-trips a replay exactly', () => {
    const replay = makeReplay(HEADER, sampleBatches());
    const bytes = toBinary(replay);
    expect(bytes).toBeInstanceOf(Uint8Array);
    const round = fromBinary(bytes);
    expect(round).toEqual(replay);
  });

  it('binary playback reproduces the same hashes as the original run', () => {
    const batches = sampleBatches();
    const original = record(makeWorld(), batches);
    const replay: Replay = makeReplay(HEADER, original.batches);

    const bytes = toBinary(replay);
    const decoded = fromBinary(bytes);
    const result = playback(decoded, makeWorld);
    expect(result.tickHashes).toEqual(original.result.tickHashes);
    expect(result.finalHash).toBe(original.result.finalHash);
  });

  it('rejects bad magic and truncated buffers', () => {
    const bytes = toBinary(makeReplay(HEADER, sampleBatches()));
    const corrupt = bytes.slice();
    corrupt[0] = corrupt[0]! ^ 0xff;
    expect(() => fromBinary(corrupt)).toThrow(/magic/);
    expect(() => fromBinary(bytes.slice(0, 8))).toThrow(/truncated/);
  });

  it('v3 Harvest round-trips a SET refineryId and an UNSET (-1) one', () => {
    const batches = [
      withOrderIndices([
        // Dock-at-a-specific-refinery: refineryId set.
        { kind: OrderKind.Harvest, playerIndex: 0, entityId: 5, cellX: 11, cellY: 4, refineryId: 42 },
        // Plain ore-cell harvest: refineryId unset (-1).
        { kind: OrderKind.Harvest, playerIndex: 1, entityId: 9, cellX: 3, cellY: 8, refineryId: -1 },
      ]),
    ];
    const replay = makeReplay(HEADER, batches);
    const round = fromBinary(toBinary(replay));
    expect(round).toEqual(replay);
    const decoded = round.batches[0]!;
    expect((decoded[0] as { refineryId: number }).refineryId).toBe(42);
    expect((decoded[1] as { refineryId: number }).refineryId).toBe(-1);
  });

  it('decodes a v2 binary (no trailing Harvest refineryId) via the back-compat read path', () => {
    // Build a v3 binary whose ONLY order is a single Harvest, then downgrade it to the v2 wire form:
    // set the version field (u32 right after the 4-byte magic) to 2 and DROP the trailing i32
    // refineryId (the Harvest body's last field, and — being the only order — the final 4 bytes of
    // the buffer). A genuine v2 encoder would have produced exactly these bytes.
    const v3 = toBinary(makeReplay(HEADER, [
      withOrderIndices([{ kind: OrderKind.Harvest, playerIndex: 0, entityId: 5, cellX: 11, cellY: 4, refineryId: 7 }]),
    ]));
    const v2 = v3.slice(0, v3.length - 4); // drop the trailing refineryId i32
    // Rewrite the version u32 (little-endian) at byte offset 4 to 2.
    v2[4] = 2; v2[5] = 0; v2[6] = 0; v2[7] = 0;

    const decoded = fromBinary(v2);
    expect(decoded.header.formatVersion).toBe(2);
    const order = decoded.batches[0]![0] as { kind: OrderKind; entityId: number; cellX: number; cellY: number; refineryId: number };
    expect(order.kind).toBe(OrderKind.Harvest);
    expect(order.entityId).toBe(5);
    expect(order.cellX).toBe(11);
    expect(order.cellY).toBe(4);
    // A v2 Harvest has no refineryId on the wire -> decodes as absent (-1), i.e. plain ore-harvest.
    expect(order.refineryId).toBe(-1);
  });

  it('toBinary upgrades a v2-header replay so a Harvest + following order round-trip losslessly (P1-1)', () => {
    // REGRESSION (cycle-4 P1-1): writeOrder unconditionally emits the trailing Harvest refineryId
    // i32, but readOrder only consumes it when formatVersion>=3. Stamping the input's v2 header while
    // writing v3 order bytes left that i32 in the stream and corrupted EVERY order after a Harvest.
    // Upgrade-on-write stamps REPLAY_FORMAT_VERSION so the codec stays symmetric.
    const v2Replay = makeReplay({ ...HEADER, formatVersion: 2 }, [
      withOrderIndices([
        { kind: OrderKind.Harvest, playerIndex: 0, entityId: 5, cellX: 3, cellY: 4, refineryId: -1 },
        // Would previously be misdecoded (stream misaligned by the stray refineryId i32).
        { kind: OrderKind.SetCredits, playerIndex: 0, credits: 999 },
        { kind: OrderKind.SetPrimary, playerIndex: 0, entityId: 12 },
      ]),
    ]);
    const decoded = fromBinary(toBinary(v2Replay));
    expect(decoded.header.formatVersion).toBe(REPLAY_FORMAT_VERSION);
    const batch = decoded.batches[0]!;
    expect(batch[1]!.kind).toBe(OrderKind.SetCredits);
    expect((batch[1] as { credits: number }).credits).toBe(999);
    expect(batch[2]!.kind).toBe(OrderKind.SetPrimary);
    expect((batch[2] as { entityId: number }).entityId).toBe(12);
    // Orders survive intact; only the header version was upgraded.
    expect(decoded.batches).toEqual(v2Replay.batches);
  });

  it('toBinary(fromBinary(x)) is stable for both v2-origin and v3 replays', () => {
    // v3-origin: encode is already idempotent.
    const v3 = toBinary(makeReplay(HEADER, sampleBatches()));
    expect(toBinary(fromBinary(v3))).toEqual(v3);

    // v2-origin: a genuine v2 binary (version byte 2, no trailing Harvest i32) is upgraded on the
    // first re-encode; from then on it is stable at the current version.
    const single = toBinary(makeReplay(HEADER, [
      withOrderIndices([{ kind: OrderKind.Harvest, playerIndex: 0, entityId: 5, cellX: 11, cellY: 4, refineryId: 7 }]),
    ]));
    const v2 = single.slice(0, single.length - 4); // drop the trailing refineryId i32
    v2[4] = 2; v2[5] = 0; v2[6] = 0; v2[7] = 0; // version u32 -> 2
    const upgraded = toBinary(fromBinary(v2));
    expect(upgraded[4]).toBe(REPLAY_FORMAT_VERSION); // header now stamped v3
    // Second re-encode is a no-op (fixed point reached).
    expect(toBinary(fromBinary(upgraded))).toEqual(upgraded);
  });
});

describe('record vs playback equivalence', () => {
  it('record and playback of the same batches produce identical hashes', () => {
    const batches = sampleBatches();
    const recorded = record(makeWorld(), batches);
    const replay = makeReplay(HEADER, recorded.batches);
    const played = playback(replay, makeWorld);
    expect(played.tickHashes).toEqual(recorded.result.tickHashes);
  });
});
