// UNIT ACKNOWLEDGEMENTS: plays a unit's VoiceSelect on selection and VoiceMove when a
// move/attack order is issued to it, mapping the primary selected techno to the sound
// NAMES the audio manifest carries (E2/HTNK/SMCV/HARV -> their rules VoiceSelect/Move).
//
// The random pick among a voice's candidate variants uses a PLAIN CLIENT-SIDE COUNTER
// (not world.rng) — voice selection is a cosmetic, render-side choice and must never
// touch the deterministic sim RNG.
//
// READ-ONLY over the sim: reads the selection set + entity types only; plays sound.

import { OrderKind, type Order, type World } from '@vanguard/sim';
import type { SoundManager } from './sound.js';
import type { AudioManifest } from './net.js';

/**
 * Order kinds that ack with the MOVE voice: a plain move and an attack-move both voice
 * "moving out". A DIRECT attack order (AttackEntity) instead voices the ATTACK line — see
 * {@link ATTACK_ORDER_KINDS} — matching RA2's "acknowledged / attacking" split.
 */
const MOVE_ORDER_KINDS = new Set<OrderKind>([
  OrderKind.MoveEntity,
  OrderKind.AttackMove,
  // A Harvest order (right-click ore / dock at a refinery) is a movement command — it voices the
  // same "moving out" ack as a plain move (RA2 harvesters acknowledge on a harvest order).
  OrderKind.Harvest,
]);

/** Order kinds that ack with the ATTACK voice (a direct target order). */
const ATTACK_ORDER_KINDS = new Set<OrderKind>([OrderKind.AttackEntity]);

/**
 * Plays select/move acknowledgements. Construct with the SoundManager + manifest +
 * local player; call {@link onFrame} each frame with the world + current selection, and
 * {@link onOrders} with the orders issued that tick.
 */
export class AckController {
  /** The selection signature last seen, so we only ack on a genuine new selection. */
  private lastSelectionSig = '';
  /** Plain render-side counter for variant rotation (NEVER world.rng). */
  private pickCounter = 0;

  constructor(
    private readonly sound: SoundManager,
    private readonly manifest: AudioManifest,
    private readonly localPlayer: number,
  ) {}

  /**
   * Detect a NEW selection and play the primary selected unit's select voice. A
   * selection is "new" when the set of ids differs from the previous frame; re-selecting
   * the exact same set does not re-ack (matches RA2's one-ack-per-selection feel).
   *
   * A PURE SHRINK of the previous selection (groupmates died and were pruned; no id was
   * ADDED) is not a new selection — the sim deleting a dead unit must not make the
   * survivor re-announce itself mid-battle. Only a set with at least one fresh id acks.
   */
  onFrame(world: World, selected: ReadonlySet<number>): void {
    const ids = [...selected].sort((a, b) => a - b);
    const sig = ids.join(',');
    if (sig === this.lastSelectionSig) return;
    const prev = new Set(this.lastSelectionSig === '' ? [] : this.lastSelectionSig.split(',').map(Number));
    this.lastSelectionSig = sig;
    if (selected.size === 0) return;
    const grewOrChanged = ids.some((id) => !prev.has(id));
    if (!grewOrChanged) return; // subset of the prior selection: deaths/pruning, not a re-select
    const primary = this.primaryType(world, selected);
    if (primary) this.play(primary, 'select');
  }

  /**
   * On a batch of issued orders, play ONE move ack for the primary ordered unit if any
   * order in the batch is a move/attack command from the local player.
   */
  onOrders(world: World, orders: readonly Order[]): void {
    let orderedId = -1;
    let attack = false;
    for (const o of orders) {
      if (o.playerIndex !== this.localPlayer) continue;
      const isMove = MOVE_ORDER_KINDS.has(o.kind);
      const isAttack = ATTACK_ORDER_KINDS.has(o.kind);
      if (!isMove && !isAttack) continue;
      // Order shapes carry entityId for unit orders; capture the first move/attack order.
      const id = (o as { entityId?: number }).entityId;
      if (typeof id === 'number') {
        orderedId = id;
        attack = isAttack;
        break;
      }
    }
    if (orderedId < 0) return;
    const type = this.typeOf(world, orderedId);
    if (type) this.play(type, attack ? 'attack' : 'move');
  }

  /** The techno type name of the primary (lowest-id) selected local entity. */
  private primaryType(world: World, selected: ReadonlySet<number>): string | undefined {
    let bestId = Infinity;
    for (const id of selected) if (id < bestId) bestId = id;
    return Number.isFinite(bestId) ? this.typeOf(world, bestId) : undefined;
  }

  /** The uppercase techno type name of an entity, or undefined. */
  private typeOf(world: World, id: number): string | undefined {
    const e = world.entities.get(id);
    if (!e) return undefined;
    return world.types.nameOf(e.typeId)?.toUpperCase();
  }

  /**
   * Play a techno's select/move/attack voice by resolving the manifest, then the sound.
   * The `attack` voice (a direct AttackEntity order) FALLS BACK to the `move` voice when the
   * manifest carries no attack line for this unit (an older manifest, or a unit with no
   * VoiceAttack in the rules) — so a direct attack order still acknowledges audibly.
   */
  private play(type: string, kind: 'select' | 'move' | 'attack'): void {
    // `attack` is an optional field the served manifest may omit (net.ts type is the older
    // {select,move} shape); read it defensively without widening the imported type.
    const rec = this.manifest.units[type] as
      | { select?: string; move?: string; attack?: string }
      | undefined;
    if (!rec) return;
    const name = kind === 'attack' ? (rec.attack ?? rec.move) : rec[kind];
    if (name) this.sound.playSfx(this.rotate(name));
  }

  /**
   * Rotate through a comma-separated variant list using the plain counter, so repeated
   * acks vary without touching the sim RNG. A single (non-comma) name passes through.
   */
  private rotate(name: string): string {
    if (!name.includes(',')) return name;
    const parts = name.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return name;
    return parts[this.pickCounter++ % parts.length]!;
  }
}
