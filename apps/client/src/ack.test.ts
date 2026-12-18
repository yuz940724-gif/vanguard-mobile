import { describe, expect, it } from 'vitest';
import { OrderKind, type Order, type World } from '@vanguard/sim';
import { AckController } from './ack.js';
import type { SoundManager } from './sound.js';
import type { AudioManifest } from './net.js';

/** A SoundManager stub that records every SFX name it is asked to play. */
class FakeSound {
  readonly sfx: string[] = [];
  playSfx(name: string): void { this.sfx.push(name); }
}

/** A minimal World whose entities.get/types.nameOf resolve a fixed id->typeName map. */
function fakeWorld(entities: Record<number, string>): World {
  const typeIds: Record<string, number> = {};
  let next = 1;
  const idOf = (name: string): number => (typeIds[name] ??= next++);
  const store = new Map<number, { id: number; typeId: number }>();
  for (const [id, name] of Object.entries(entities)) {
    store.set(Number(id), { id: Number(id), typeId: idOf(name.toUpperCase()) });
  }
  const nameById = new Map<number, string>();
  for (const [name, tid] of Object.entries(typeIds)) nameById.set(tid, name);
  return {
    entities: { get: (id: number) => store.get(id) },
    types: { nameOf: (tid: number) => nameById.get(tid) },
  } as unknown as World;
}

function manifest(
  units: Record<string, { select?: string; move?: string; attack?: string }>,
): AudioManifest {
  return { eva: {}, units, weapons: {}, effects: {}, music: '' } as unknown as AudioManifest;
}

function ack(sound: FakeSound, m: AudioManifest, local = 0): AckController {
  return new AckController(sound as unknown as SoundManager, m, local);
}

describe('AckController variant rotation', () => {
  it('does NOT re-ack when the selection merely SHRINKS (groupmate died and was pruned)', () => {
    // Regression (QA cycle 25): the sig-only keying re-played the select voice every time the
    // sim deleted a dead groupmate and pruneDeadSelection shrank the set. A pure subset of the
    // prior selection is deaths, not a re-select — RA2 acks once per selection.
    const sound = new FakeSound();
    const world = fakeWorld({ 1: 'E2', 2: 'E2', 3: 'E2' });
    const a = ack(sound, manifest({ E2: { select: 'sel1' } }));
    a.onFrame(world, new Set([1, 2, 3])); // fresh selection: one ack
    a.onFrame(world, new Set([1, 2]));    // groupmate 3 died: NO ack
    a.onFrame(world, new Set([1]));       // groupmate 2 died: NO ack
    expect(sound.sfx).toEqual(['sel1']);
    // A genuinely new id joining DOES ack again (mutation guard vs never-ack-again).
    a.onFrame(world, new Set([1, 3]));
    expect(sound.sfx).toEqual(['sel1', 'sel1']);
  });

  it('rotates through a comma-separated variant list across repeated selects (distinct names)', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 1: 'E2' });
    const a = ack(sound, manifest({ E2: { select: 'sea1,sea2,sea3' } }));
    // Four DISTINCT selections (toggle the set so each counts as new): sea1, sea2, sea3, sea1.
    for (let i = 0; i < 4; i++) {
      a.onFrame(world, new Set()); // clear -> next non-empty set is "new"
      a.onFrame(world, new Set([1]));
    }
    expect(sound.sfx).toEqual(['sea1', 'sea2', 'sea3', 'sea1']);
    // The variants are genuinely distinct (mutation guard: a stuck rotate() would repeat 'sea1').
    expect(new Set(sound.sfx.slice(0, 3)).size).toBe(3);
  });

  it('a single (non-comma) voice name plays that same name every time', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 1: 'HTNK' });
    const a = ack(sound, manifest({ HTNK: { select: 'onlySel' } }));
    a.onFrame(world, new Set([1]));
    a.onFrame(world, new Set());
    a.onFrame(world, new Set([1]));
    expect(sound.sfx).toEqual(['onlySel', 'onlySel']);
  });

  it('rotates move acks over their own variant list too', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 5: 'E2' });
    const a = ack(sound, manifest({ E2: { move: 'mov1,mov2' } }));
    const moveOrder = (entityId: number): Order =>
      ({ kind: OrderKind.MoveEntity, playerIndex: 0, entityId } as unknown as Order);
    a.onOrders(world, [moveOrder(5)]);
    a.onOrders(world, [moveOrder(5)]);
    a.onOrders(world, [moveOrder(5)]);
    expect(sound.sfx).toEqual(['mov1', 'mov2', 'mov1']);
  });

  it('plays nothing when the techno has no voice entry', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 1: 'HARV' });
    ack(sound, manifest({})).onFrame(world, new Set([1]));
    expect(sound.sfx).toEqual([]);
  });
});

describe('AckController move/attack voice split (VoiceAttack)', () => {
  const moveOrder = (entityId: number): Order =>
    ({ kind: OrderKind.MoveEntity, playerIndex: 0, entityId } as unknown as Order);
  const attackMoveOrder = (entityId: number): Order =>
    ({ kind: OrderKind.AttackMove, playerIndex: 0, entityId } as unknown as Order);
  const attackOrder = (entityId: number): Order =>
    ({ kind: OrderKind.AttackEntity, playerIndex: 0, entityId } as unknown as Order);

  it('a direct AttackEntity order plays the ATTACK voice, not move', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 5: 'E2' });
    const a = ack(sound, manifest({ E2: { move: 'mov', attack: 'atk' } }));
    a.onOrders(world, [attackOrder(5)]);
    expect(sound.sfx).toEqual(['atk']);
  });

  it('MoveEntity and AttackMove both play the MOVE voice (not attack)', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 5: 'E2' });
    const a = ack(sound, manifest({ E2: { move: 'mov', attack: 'atk' } }));
    a.onOrders(world, [moveOrder(5)]);
    a.onOrders(world, [attackMoveOrder(5)]);
    // Mutation guard: neither move-family order leaks the attack voice.
    expect(sound.sfx).toEqual(['mov', 'mov']);
  });

  it('AttackEntity FALLS BACK to the move voice when no attack line exists', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 5: 'E2' });
    // Manifest carries move but no attack (older manifest / unit with no VoiceAttack).
    const a = ack(sound, manifest({ E2: { move: 'mov' } }));
    a.onOrders(world, [attackOrder(5)]);
    expect(sound.sfx).toEqual(['mov']);
  });

  it('rotates the attack voice over its own variant list', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 5: 'E2' });
    const a = ack(sound, manifest({ E2: { attack: 'atk1,atk2' } }));
    a.onOrders(world, [attackOrder(5)]);
    a.onOrders(world, [attackOrder(5)]);
    a.onOrders(world, [attackOrder(5)]);
    expect(sound.sfx).toEqual(['atk1', 'atk2', 'atk1']);
  });

  it('a Harvest order plays the MOVE voice (harvester acknowledges on a harvest order)', () => {
    const sound = new FakeSound();
    const world = fakeWorld({ 7: 'HARV' });
    const harvestOrder = (entityId: number): Order =>
      ({ kind: OrderKind.Harvest, playerIndex: 0, entityId, cellX: 3, cellY: 4 } as unknown as Order);
    const a = ack(sound, manifest({ HARV: { move: 'harv-mov', attack: 'atk' } }));
    a.onOrders(world, [harvestOrder(7)]);
    // Mutation guard: Harvest is a MOVE-family order — it must NOT leak the attack voice, and it
    // must voice something (dropping Harvest from MOVE_ORDER_KINDS leaves this empty).
    expect(sound.sfx).toEqual(['harv-mov']);
  });
});
