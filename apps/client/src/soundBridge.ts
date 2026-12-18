// SOUND BRIDGE: turns the sim's (unhashed) world events into EVA speech + SFX, using
// the same incremental-cursor scan the EffectsBridge/HUD use. READ-ONLY over the sim
// (reads world.events + entity ownership only) so it can never affect determinism.
//
// Event -> sound mapping (local player only):
//   ProductionComplete (p<local>)   -> EVA "Construction complete"   (fires at READY, when the
//                                       item finishes producing — retail speaks the line then, NOT
//                                       at placement. ConstructionComplete/BuildingPlaced — the
//                                       placement + MCV-deploy beats — stay SILENT, faithful to RA2).
//   UnitReady        (p<local>)     -> EVA "Unit ready"
//   LowPower         (p<local>)     -> EVA "Low power"
//   UnitKilled       (own victim)   -> EVA "Unit lost"
//   BuildingDestroyed/UnitKilled    -> EVA "Our base is under attack" when the victim
//                                       was a local-owned entity (throttled).
//   ShotFired        (own shooter)  -> the weapon's Report SFX.
//   ProjectileImpact                -> a small/large impact SFX (by warhead class),
//                                       FOG-GATED: only when the impact cell is visible
//                                       to the local player (no audio intel through fog).
//   BuildingDestroyed               -> a bigger explosion SFX; own buildings always,
//                                       enemy buildings only when their cell is visible.
//
// Owner attribution for deaths: the sim deletes a victim entity the tick it dies, so
// the event detail alone can't tell us who owned it. We keep a per-frame snapshot of
// the LOCAL player's entity ids; a death naming an id that was local last scan is the
// local player's loss. This is pure observation — no sim mutation.

import { LEPTONS_PER_CELL, QueueKind, queueKindForType, type World } from '@vanguard/sim';
import type { SoundManager } from './sound.js';
import type { AudioManifest } from './net.js';
import { parseEventDetail, vfxCellVisible, type VfxFogConfig } from './effects.js';
import { eventCell } from './controls.js';
import type { AttackPingQueue } from './attackPing.js';

/** Event kinds the sound bridge reacts to (string-valued to avoid a sim import churn). */
export const SOUND_EVENT = {
  ProductionComplete: 'ProductionComplete',
  UnitReady: 'UnitReady',
  LowPower: 'LowPower',
  UnitKilled: 'UnitKilled',
  BuildingDestroyed: 'BuildingDestroyed',
  ShotFired: 'ShotFired',
  ProjectileImpact: 'ProjectileImpact',
  UnitPromoted: 'UnitPromoted',
  CannotDeploy: 'CannotDeploy',
  SilosNeeded: 'SilosNeeded',
  ProductionStarted: 'ProductionStarted',
  ProductionPaused: 'ProductionPaused',
} as const;

/**
 * Warheads that map to the SMALL impact sound (the zero-splash bullet-stream set,
 * principled key `cellSpread == 0`). Mirrors EffectsBridge SMALL_ARMS_WARHEADS,
 * including the 20mm harvester MG HARVWH so its hit clicks like small-arms, not a boom.
 */
const SMALL_ARMS_WARHEADS = new Set(['SA', 'SA2', 'SAPML', 'SMALLARMS', 'HARVWH']);

/**
 * ms between repeats of the "base under attack" EVA line (it must not spam). Set to the retail
 * [AudioVisual] SpeakDelay of 2 minutes — RA2 rate-limits the EVA speaker to one line per this
 * window, so a sustained siege announces once and stays quiet. cycle-5 P2-10: the minimap ping
 * no longer shares this gate — it runs on {@link ATTACK_PING_COOLDOWN_MS} (see baseUnderAttack).
 */
export const BASE_ATTACK_COOLDOWN_MS = 120000;

/** ms between repeats of the funds-stall ("insufficient funds") EVA line, so it doesn't nag. */
export const FUNDS_STALL_COOLDOWN_MS = 5000;

/**
 * cycle-5 P1-2: ms between repeats of the "silos needed" EVA line. One full-cargo unload can lose
 * a bail per tick and emit ~40 SilosNeeded events in a single window; without a throttle each
 * queued the same line into the (previously unbounded) EVA FIFO. Reuse the funds-stall cadence.
 */
export const SILOS_NEEDED_COOLDOWN_MS = FUNDS_STALL_COOLDOWN_MS;

/**
 * cycle-5 P1-3: ms between repeats of the LOCAL player's own "cannot deploy" EVA line. A human
 * mashing deploy against a blocked footprint retries every tick; throttle so it speaks once per
 * window (bot failures are gated out entirely by the owner tag — see the handler).
 */
export const CANNOT_DEPLOY_COOLDOWN_MS = 2000;

/**
 * cycle-5 P2-10: ms between radar PINGs for a sustained attack. The 120s EVA SpeakDelay
 * ({@link BASE_ATTACK_COOLDOWN_MS}) is far too long for the visual ping — CD flashes the radar per
 * attack burst — so the ping runs on its OWN short cooldown while the spoken line keeps the 120s
 * gate. A burst still coalesces (no per-projectile flood) but a fresh burst re-pings promptly.
 */
export const ATTACK_PING_COOLDOWN_MS = 8000;

/**
 * The leading player index in a detail encoded `p<N> ...` / `p<N>`, or -1 when the
 * detail is not player-scoped. Same convention as the HUD's eventPlayerIndex.
 */
export function detailPlayerIndex(detail: string): number {
  const m = /^p(\d+)(?:\s|$)/.exec(detail);
  return m ? Number.parseInt(m[1]!, 10) : -1;
}

/**
 * Parse the victim id out of a death detail, or -1. Handles BOTH shapes:
 *   * UnitKilled        — `#<id> by #<killer>`             (leading `#id`)
 *   * BuildingDestroyed — `<TYPE>#<id>@x,y by #<killer>`   (type name, then `#id`)
 * Takes the FIRST `#<id>` token — the victim in both shapes (the killer's `#id`
 * only appears after ` by `). WITHOUT this, a destroyed local BUILDING parsed to -1
 * and never triggered the "base under attack" EVA line.
 */
export function victimIdOf(detail: string): number {
  const m = /#(\d+)/.exec(detail);
  return m ? Number.parseInt(m[1]!, 10) : -1;
}

/** Which impact effect key a warhead maps to. Pure. */
export function impactSoundKey(warhead: string): 'impactSmall' | 'impactLarge' {
  return SMALL_ARMS_WARHEADS.has(warhead.toUpperCase()) ? 'impactSmall' : 'impactLarge';
}

/**
 * The techno TYPE token out of a ProductionStarted detail `p<owner> <TYPE>`, or ''.
 * Skips the leading `p<N>` player tag (an untagged detail returns its first token so a
 * pre-tag sim still classifies). Used to pick the Training/Building EVA line.
 */
export function productionTypeOf(detail: string): string {
  const toks = detail.trim().split(/\s+/).filter(Boolean);
  const rest = toks[0] !== undefined && /^p\d+$/.test(toks[0]) ? toks.slice(1) : toks;
  return rest[0] ?? '';
}

/**
 * The pause REASON suffix of a ProductionPaused detail `p<owner> <TYPE> <reason>`, or ''.
 * The sim emits `funds` (credit exhaustion) or `factory` (no live factory); only `funds`
 * speaks. Takes the LAST whitespace token so a multi-word type never shadows the reason.
 */
export function productionPauseReason(detail: string): string {
  const toks = detail.trim().split(/\s+/).filter(Boolean);
  return toks[toks.length - 1] ?? '';
}

/**
 * The cumulative count of events the sim pruned off the FRONT of `world.events`, or 0 when the
 * running sim exposes no such field. The sim lane is adding `world.eventsDropped`; this reads it
 * defensively so the absolute cursor below stays correct whether the field is present or not.
 */
export function eventsDroppedOf(world: World): number {
  const n = (world as { eventsDropped?: number }).eventsDropped;
  return typeof n === 'number' && n > 0 ? n : 0;
}

/**
 * The render-frame bridge from sim events to sound. Constructed with the SoundManager
 * + the resolved audio manifest + the local player index; {@link pump} is called each
 * render frame with the current world.
 */
export class SoundBridge {
  /**
   * ABSOLUTE count of events already handled (counts events since pruned from the front too), so
   * pruning the log never re-plays or skips a sound. Local resume index is `lastScan - dropped`.
   */
  private lastScan = 0;
  /** Local player's entity ids as of the previous scan (for death ownership). */
  private localIds = new Set<number>();
  /** Wall-clock ms the "base under attack" line may next play. */
  private baseAttackReadyAt = 0;
  /** Wall-clock ms the funds-stall ("insufficient funds") line may next play (throttle). */
  private fundsStallReadyAt = 0;
  /** cycle-5 P1-2: wall-clock ms the "silos needed" line may next play (throttle). */
  private silosNeededReadyAt = 0;
  /** cycle-5 P1-3: wall-clock ms the local "cannot deploy" line may next play (throttle). */
  private cannotDeployReadyAt = 0;
  /** cycle-5 P2-10: wall-clock ms the radar ping may next fire (separate from the EVA line). */
  private pingReadyAt = 0;

  /**
   * `fog` mirrors the EffectsBridge wiring (main.ts passes the same config to both): when
   * present + enabled, positional SFX (projectile impacts, enemy building explosions) only
   * play if their cell is visible to the local player — the audio must not leak intel the
   * fogged VFX already hides. Omitted / `?fog=0` ({fogEnabled:false}) skips the gate.
   */
  constructor(
    private readonly sound: SoundManager,
    private readonly manifest: AudioManifest,
    private readonly localPlayer: number,
    private readonly fog?: VfxFogConfig,
    /**
     * Optional radar-ping sink: when present, a base-under-attack edge that CARRIES a cell (a
     * destroyed local building — see combat.ts `@x,y`) enqueues a decaying red minimap ping.
     * cycle-5 P2-10: throttled by its OWN short {@link ATTACK_PING_COOLDOWN_MS} (not the 120s EVA
     * SpeakDelay) so the radar flashes per attack burst while the announcer stays rate-limited.
     * Omitted (tests / no minimap) leaves ping behaviour off. Read-only over the sim.
     */
    private readonly pings?: AttackPingQueue,
  ) {}

  /**
   * Scan events appended since the last pump and play the matching sound for each,
   * then refresh the local-entity snapshot for the next frame's death attribution.
   * `nowMs` is the render-time wall clock (throttle timing).
   */
  pump(world: World, nowMs: number): void {
    const events = world.events;
    const dropped = eventsDroppedOf(world);
    // Match restart: total-events-ever (dropped + length) fell below our absolute cursor — rewind.
    if (dropped + events.length < this.lastScan) this.lastScan = 0;
    // Resume at the local index for our absolute cursor; if events we never saw were already
    // pruned (cursor lags far behind), start from the front (clamp to 0).
    const start = Math.max(0, Math.min(this.lastScan - dropped, events.length));
    for (let i = start; i < events.length; i++) {
      const ev = events[i]!;
      this.handle(ev.kind, ev.detail, world, nowMs);
    }
    this.lastScan = dropped + events.length;
    this.snapshotLocalIds(world);
  }

  private handle(kind: string, detail: string, world: World, nowMs: number): void {
    switch (kind) {
      case SOUND_EVENT.ProductionComplete:
        // EVA "Construction complete" fires at READY (the item finished producing / is ready to
        // place), NOT at placement — retail speaks the line when the building is ready. The
        // placement + MCV-deploy events (ConstructionComplete / BuildingPlaced) are intentionally
        // NOT handled here, so both stay silent. Detail is `p<N> TYPE`; only the LOCAL player's
        // completion voices (isLocalScoped stays true for an untagged detail — backward compatible).
        if (this.isLocalScoped(detail)) this.eva('ConstructionComplete');
        break;
      case SOUND_EVENT.UnitReady:
        if (this.isLocalScoped(detail)) this.eva('UnitReady');
        break;
      case SOUND_EVENT.LowPower:
        if (this.isLocalScoped(detail)) this.eva('LowPower');
        break;
      case SOUND_EVENT.UnitKilled:
        if (this.wasLocal(victimIdOf(detail))) {
          this.eva('UnitLost');
          // UnitKilled details carry NO `@x,y` (the unit is deleted this tick), so eventCell is
          // null here and no ping is enqueued — the EVA line still plays. Only a destroyed local
          // BUILDING (which carries `@x,y`) produces a placeable radar ping (below).
          this.baseUnderAttack(nowMs, eventCell(detail));
        }
        break;
      case SOUND_EVENT.BuildingDestroyed: {
        // FOG GATE: an OWN building's death is always audible; an enemy/unknown one only
        // when its `@x,y` anchor cell (see sim combat.ts detail format) is visible to the
        // local player. A detail with NO parseable cell falls back to own=AUDIBLE (handled
        // by the `local ||` short-circuit) and others=SILENT — no positional intel leaks.
        const local = this.wasLocal(victimIdOf(detail));
        if (local || this.cellAudible(world, eventCell(detail))) {
          this.sfx(this.manifest.effects['explosionBig'] ?? this.manifest.effects['impactLarge']);
        }
        // A destroyed local BUILDING carries `@x,y` (combat.ts), so eventCell resolves the ping
        // cell — the radar flashes exactly where the base was hit.
        if (local) this.baseUnderAttack(nowMs, eventCell(detail));
        break;
      }
      case SOUND_EVENT.ShotFired:
        this.onShot(detail, world);
        break;
      case SOUND_EVENT.ProjectileImpact: {
        const d = parseEventDetail(detail);
        // FOG GATE: the identical event is fog-gated for VFX (effects.ts onImpact); the SFX
        // must gate on the SAME impact cell or the audio leaks the fight through the shroud.
        // Impacts carry no ownership, so a detail with no parseable position stays silent.
        if (this.impactAudible(world, d)) {
          this.sfx(this.manifest.effects[impactSoundKey(d['wh'] ?? '')]);
        }
        break;
      }
      case SOUND_EVENT.UnitPromoted:
        // Detail `#<id> -> rank` (no player tag). The promoted unit is the killer; attribute
        // via the local-id snapshot so only OUR promotions cue the "unit promoted" line.
        if (this.wasLocal(victimIdOf(detail))) this.eva('UnitPromoted');
        break;
      case SOUND_EVENT.CannotDeploy:
        // cycle-5 P1-3: the sim now player-tags this detail (`p<owner> <reason>`). Gate on the
        // local player — a BOT re-trying a blocked MCV footprint every tick must NOT voice on the
        // human's speakers — and throttle the local player's own rapid deploy-mashing retries.
        if (this.isLocalScoped(detail)) this.cannotDeploy(nowMs);
        break;
      case SOUND_EVENT.SilosNeeded:
        // Detail `p<owner> lost<n>`: credits are actively overflowing/being lost — warn the owner.
        // cycle-5 P1-2: throttled — one full unload can emit ~40 of these in one window.
        if (this.isLocalScoped(detail)) this.silosNeeded(nowMs);
        break;
      case SOUND_EVENT.ProductionStarted:
        // Detail `p<owner> <TYPE>`: the local player's queue START voices the production line.
        // Classify the type: infantry -> "Training", building/defense -> "Building", vehicle ->
        // SILENT (retail queues vehicles without a spoken line).
        if (this.isLocalScoped(detail)) this.onProductionStarted(detail, world);
        break;
      case SOUND_EVENT.ProductionPaused:
        // Detail `p<owner> <TYPE> <reason>`: only the FUNDS stall speaks (the factory-loss stall
        // — reason `factory` — stays silent; it is a transient re-route, not a player error).
        // Local player only; throttled so a build oscillating at the credit edge doesn't nag.
        if (this.isLocalScoped(detail) && productionPauseReason(detail) === 'funds') {
          this.fundsStall(nowMs);
        }
        break;
      default:
        break;
    }
  }

  /** ProductionStarted (local): voice Training for infantry, Building for structures (Building AND Defense queues), silent for vehicles. */
  private onProductionStarted(detail: string, world: World): void {
    const type = productionTypeOf(detail);
    if (!type) return;
    const kind = queueKindForType(world.rules, type);
    if (kind === QueueKind.Infantry) this.eva('Training');
    // Both structure queues voice 'Building': the Building queue (con-yard structures) AND the
    // concurrent Defense queue (static defenses like NALASR). Defenses ARE structures — retail
    // speaks "Building" when one starts. cycle-4 P1-4: Defense previously fell through silent.
    else if (kind === QueueKind.Building || kind === QueueKind.Defense) this.eva('Building');
    // QueueKind.Vehicle (and an unknown type) queue silently — no EVA line.
  }

  /** Funds-stall EVA ("insufficient funds"), throttled so a credit-edge oscillation doesn't nag. */
  private fundsStall(nowMs: number): void {
    if (nowMs < this.fundsStallReadyAt) return;
    this.fundsStallReadyAt = nowMs + FUNDS_STALL_COOLDOWN_MS;
    this.eva('InsufficientFunds');
  }

  /**
   * cycle-5 P1-2: silos-needed EVA, throttled. A full-cargo unload into an over-capacity bank
   * loses one bail per tick — ~40 SilosNeeded events in one burst; without this gate every one
   * queued the same spoken line into the EVA FIFO.
   */
  private silosNeeded(nowMs: number): void {
    if (nowMs < this.silosNeededReadyAt) return;
    this.silosNeededReadyAt = nowMs + SILOS_NEEDED_COOLDOWN_MS;
    this.eva('SilosNeeded');
  }

  /** cycle-5 P1-3: local cannot-deploy EVA, throttled so deploy-mashing speaks once per window. */
  private cannotDeploy(nowMs: number): void {
    if (nowMs < this.cannotDeployReadyAt) return;
    this.cannotDeployReadyAt = nowMs + CANNOT_DEPLOY_COOLDOWN_MS;
    this.eva('CannotDeploy');
  }

  /** ShotFired: play the shooter's weapon Report. The local player's OWN shots are always
   * audible; any other shot is fog-gated on the ATTACKER cell so an enemy weapon report cannot
   * leak from a fogged, off-screen engagement the VFX (effects.ts onShotFired) correctly hides. */
  private onShot(detail: string, world: World): void {
    const d = parseEventDetail(detail);
    const shooterId = Number(d['a']);
    // OWN-SHOOTER FAST-PATH: a live local-owned shooter is always audible. This does NOT gate on
    // enemy ownership (the shooter can be deleted the same tick by a mutual kill, so the owner
    // check would FAIL OPEN); the fog gate below is what silences enemy/unknown fire.
    let ownShot = false;
    if (Number.isFinite(shooterId)) {
      const shooter = world.entities.get(shooterId);
      if (shooter && shooter.owner === this.localPlayer) ownShot = true;
    }
    // FOG GATE: mirror the VFX gate — a non-own shot plays only when its attacker `x=,y=` lepton
    // cell is visible to the local player. A dead shooter with a fogged cell (or no parseable
    // position) stays SILENT; a dead shooter on a VISIBLE cell is still audible.
    if (!ownShot && !this.shotAudible(world, d)) return;
    // The sim emits `w=<WEAPON>` in canonical (upper) form while the manifest keys reports
    // UPPERCASE too (audioManifest.buildWeaponReports); normalize here so the lookup agrees
    // regardless of the case the detail carried (the verified missing-report bug).
    const weapon = (d['w'] ?? '').toUpperCase();
    const report = this.manifest.weapons[weapon];
    if (report) this.sfx(report);
  }

  /** True when the fog gate is inactive (no config, or `?fog=0`): every positional SFX plays. */
  private fogGateOff(): boolean {
    return this.fog === undefined || !this.fog.fogEnabled;
  }

  /**
   * True iff a positional SFX anchored at CELL (x,y) should play: gate off, or the cell is
   * visible to the local player (reuses the exported VFX fog helper so audio + visuals gate
   * identically). A null cell (detail carried no parseable location) is SILENT — the caller
   * short-circuits own-player events to audible BEFORE consulting this.
   */
  private cellAudible(world: World, cell: { x: number; y: number } | null): boolean {
    if (this.fogGateOff()) return true;
    if (cell === null) return false;
    return vfxCellVisible(world, this.fog, cell.x * LEPTONS_PER_CELL, cell.y * LEPTONS_PER_CELL);
  }

  /** True iff a ProjectileImpact at LEPTON (x,y) (parsed detail) should play. */
  private impactAudible(world: World, d: Record<string, string>): boolean {
    return this.leptonAudible(world, d);
  }

  /** True iff a non-own ShotFired anchored at the attacker's LEPTON (x,y) should play. */
  private shotAudible(world: World, d: Record<string, string>): boolean {
    return this.leptonAudible(world, d);
  }

  /**
   * True iff a positional SFX anchored at the detail's `x=,y=` LEPTON coords should play: gate
   * off, or that lepton cell is visible to the local player (same helper the VFX layer uses). A
   * detail with no parseable position is SILENT — the caller short-circuits own-player events first.
   */
  private leptonAudible(world: World, d: Record<string, string>): boolean {
    if (this.fogGateOff()) return true;
    const x = Number(d['x']);
    const y = Number(d['y']);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false; // no position, no owner -> silent
    return vfxCellVisible(world, this.fog, x, y);
  }

  /**
   * Play the "base under attack" EVA line, respecting the 120s SpeakDelay cooldown, and (when a
   * ping sink is wired and `cell` is non-null) enqueue a decaying radar ping at that cell.
   *
   * cycle-5 P2-10: the ping runs on its OWN short cooldown ({@link ATTACK_PING_COOLDOWN_MS}),
   * DECOUPLED from the 120s EVA line gate — CD flashes the radar per attack burst, so a fresh
   * loss inside the speak window must still ping even though the announcer stays quiet. Each gate
   * is evaluated independently; neither suppresses the other.
   * A null `cell` (a UnitKilled detail with no `@x,y`) can fire the EVA line but never a ping.
   */
  private baseUnderAttack(nowMs: number, cell: { x: number; y: number } | null = null): void {
    if (cell !== null && nowMs >= this.pingReadyAt) {
      this.pingReadyAt = nowMs + ATTACK_PING_COOLDOWN_MS;
      this.pings?.push(cell, nowMs);
    }
    if (nowMs < this.baseAttackReadyAt) return;
    this.baseAttackReadyAt = nowMs + BASE_ATTACK_COOLDOWN_MS;
    this.eva('BaseUnderAttack');
  }

  /** Play an EVA line by logical event if the manifest maps it. */
  private eva(event: string): void {
    const name = this.manifest.eva[event];
    if (name) this.sound.playEva(name);
  }

  /** Play an SFX by resolved sound name (no-op for undefined/empty). */
  private sfx(name: string | undefined): void {
    if (name) this.sound.playSfx(name);
  }

  /** True if a `p<N>` detail is scoped to the local player. */
  private isLocalScoped(detail: string): boolean {
    const p = detailPlayerIndex(detail);
    return p < 0 || p === this.localPlayer;
  }

  /** True if `id` was a local-owned entity as of the previous scan. */
  private wasLocal(id: number): boolean {
    return id >= 0 && this.localIds.has(id);
  }

  /** Refresh the local-entity id snapshot used for death ownership next frame. */
  private snapshotLocalIds(world: World): void {
    const next = new Set<number>();
    for (const e of world.entities.valuesInOrder()) {
      if (e.owner === this.localPlayer) next.add(e.id);
    }
    this.localIds = next;
  }

  /** Reset the scan cursor + snapshots (e.g. on a hard match restart). */
  reset(): void {
    this.lastScan = 0;
    this.localIds = new Set();
    this.baseAttackReadyAt = 0;
    this.fundsStallReadyAt = 0;
    this.silosNeededReadyAt = 0;
    this.cannotDeployReadyAt = 0;
    this.pingReadyAt = 0;
    // Drop any EVA lines queued/playing from the previous match so they don't carry across
    // (CD-parity cycle-6 P2: SoundManager had no queue-clear, leaving the reset contract incomplete).
    this.sound.clearEva();
  }
}
