// Combat-VFX BRIDGE: turns the sim's UNHASHED combat events into render effects.
//
// Each render frame the client calls {@link EffectsBridge.pump}, which scans the
// sim's `world.events` from where it last stopped (the same incremental-cursor
// pattern the HUD uses for order rejections) and, for every NEW combat event,
// spawns the matching effect on the renderer's pooled {@link EffectSystem}:
//
//   ShotFired         -> a muzzle flash at the shooter's barrel (oriented by turret
//                        facing) + a tracer streak from muzzle to the target's pos.
//   ProjectileImpact  -> an impact effect at (x,y), sized by the warhead.
//   UnitKilled        -> a death effect at the last impact point (the killing shot's
//                        impact immediately precedes the kill in the batch), SIZED BY the
//                        victim class from the detail's TYPE token: infantry -> small piff,
//                        vehicle -> medium fireball.
//   BuildingDestroyed -> the BIGGEST explosion at the last impact point.
//
// READ-ONLY over the sim: this module only READS world.events (an observability
// side-channel that is not hashed) and spawns render effects. It never mutates the
// sim, so it cannot affect determinism or the goldens.
//
// The event->spawn CLASSIFICATION (which effect + scale for a warhead, whether a
// weapon draws a tracer) is factored into PURE exported helpers so it is unit-tested
// without a renderer or a live sim.

import { getUnitDef, isCellVisible, isCellExplored, LEPTONS_PER_CELL, vfxImpactCenter, type World } from '@vanguard/sim';
import type { EffectSystem, EffectArtBundle, EffectArt } from '@vanguard/render';
import { type FogMode } from './menuParams.js';

/**
 * Fog gating for the VFX bridge. When `fogEnabled` is true, a combat effect only spawns if the
 * cell it belongs to (attacker cell for a muzzle/tracer origin; impact cell for impacts/deaths)
 * passes the mode's visibility test for `localPlayer` — so an enemy fight the player cannot see
 * never leaks its flashes and explosions through fog. When `fogEnabled` is false (the `?fog=0`
 * debug reveal) the gate is skipped and every event spawns. Omitting the config entirely (the
 * default) also skips the gate, so a bridge constructed without fog info behaves exactly as before
 * (used by the pure unit tests).
 *
 * MODE (matches the render adapter): in `shroud` (retail default) the gate is on EXPLORED ground —
 * an event in an explored-not-currently-visible cell CUES, because that terrain is drawn full-bright
 * with enemies on it, so its combat must be seen/heard too. In `full` the gate is on CURRENT
 * VISIBILITY (explored-not-visible is suppressed), matching the classic explored-memory fog. `mode`
 * is optional and defaults to `full` so existing callers/tests that pass only `fogEnabled` are
 * unchanged.
 */
export interface VfxFogConfig {
  readonly localPlayer: number;
  readonly fogEnabled: boolean;
  /** Fog render mode; absent => `full` (gate on current visibility, the pre-mode behaviour). */
  readonly mode?: FogMode;
}

/**
 * True iff the effect for a lepton position (x,y) should be shown, given the fog config. No config
 * or fog disabled => always shown. Otherwise the lepton point's CELL must pass the mode test: in
 * `shroud` the cell must be EXPLORED (isCellExplored); in `full` (the default) it must be currently
 * VISIBLE (isCellVisible). Pure over (world, cfg, x, y). Exported for a focused unit test.
 */
export function vfxCellVisible(
  world: World,
  cfg: VfxFogConfig | undefined,
  leptonX: number,
  leptonY: number,
): boolean {
  if (!cfg || !cfg.fogEnabled) return true;
  const cx = Math.floor(leptonX / LEPTONS_PER_CELL);
  const cy = Math.floor(leptonY / LEPTONS_PER_CELL);
  if (cfg.mode === 'shroud') return isCellExplored(world, cfg.localPlayer, cx, cy);
  return isCellVisible(world, cfg.localPlayer, cx, cy);
}

/** Kinds this bridge reacts to (mirrors sim COMBAT_EVENTS — duplicated to avoid a sim import churn). */
export const VFX_EVENT = {
  ShotFired: 'ShotFired',
  ProjectileImpact: 'ProjectileImpact',
  UnitKilled: 'UnitKilled',
  BuildingDestroyed: 'BuildingDestroyed',
} as const;

/**
 * Parse a combat event's `key=value` space-separated detail into a lookup. Values
 * stay strings; callers Number() the numeric ones. Tolerant of empty values
 * (`wh=` for a missing warhead) and ignores malformed tokens. Pure.
 */
export function parseEventDetail(detail: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tok of detail.split(' ')) {
    const eq = tok.indexOf('=');
    if (eq > 0) out[tok.slice(0, eq)] = tok.slice(eq + 1);
  }
  return out;
}

/**
 * Warheads whose impact is a SMALL bullet puff (piff) rather than an explosion —
 * the ZERO-SPLASH BULLET-STREAM set. Everything else (AP, HE, cannon warheads) uses
 * the medium explosion. Uppercase canonical warhead names (matches the sim rules keys).
 *
 * The principled key here is `cellSpread == 0`: these are point-impact bullet streams
 * (small-arms + the 20mm harvester/HARV MG HARVWH — a zero-splash INVISIBLELOW bullet,
 * the same projectile family as the SA weapons), so they get a piff, never a fireball.
 * (HARVWH was absent before, so a harvester's defensive MG wrongly drew the medium
 * explosion on every hit.)
 */
const SMALL_ARMS_WARHEADS = new Set(['SA', 'SA2', 'SAPML', 'SMALLARMS', 'HARVWH']);

/**
 * Classify a ProjectileImpact warhead to its effect art + draw scale.
 *   * An EMPTY / unresolvable warhead ('') draws the small piff at 1x — the sim contract
 *     (combat.ts encodeProjectileImpact: "'' when the weapon has no resolvable warhead —
 *     the renderer then uses a default small impact"). Previously this fell through to the
 *     medium explosion at 0.6x, contradicting that contract.
 *   * Small-arms warheads pick the small piff at 1x.
 *   * Other (AP/HE/cannon) warheads pick the medium explosion, scaled DOWN a little (0.6x)
 *     so a per-shot impact reads smaller than a unit death.
 * Returns undefined art when the chosen kind is absent from the bundle (skip).
 */
export function impactEffectFor(
  bundle: EffectArtBundle,
  warhead: string,
): { art: EffectArt | undefined; scale: number } {
  const wh = warhead.trim().toUpperCase();
  if (wh === '' || SMALL_ARMS_WARHEADS.has(wh)) {
    return { art: bundle.impactSmall, scale: 1 };
  }
  return { art: bundle.impactLarge, scale: 0.6 };
}

/**
 * The victim TYPE name leading a UnitKilled detail (`TYPE#id by #killer`), or '' when the detail
 * carries no leading type token (a pre-type sim emitting the old `#id by #killer` shape). Matches
 * the same `TYPE` before the FIRST `#` that hud/soundBridge parse for BuildingDestroyed. Pure.
 */
export function unitKilledType(detail: string): string {
  const m = /^([A-Za-z][A-Za-z0-9]*)#/.exec(detail);
  return m ? m[1]! : '';
}

/** Small unit-death scale (infantry piff) — noticeably smaller than the vehicle fireball. */
export const DEATH_INFANTRY_SCALE = 0.7;

/**
 * Classify a UnitKilled victim (by its TYPE name) to a death effect + scale, using the unit def:
 *   * INFANTRY (def.isInfantry) -> the small piff (impactSmall) at {@link DEATH_INFANTRY_SCALE} — a
 *     rifle-killed rifleman must not erupt like a tank.
 *   * Everything else (vehicles: HTNK/HARV/…) -> the medium fireball (impactLarge) at
 *     {@link DEATH_UNIT_SCALE}.
 * An UNKNOWN type ('' from a pre-type sim, or a def-less name) falls back to the vehicle fireball,
 * preserving the old behaviour for any death the type can't be resolved for. Pure over the rules.
 */
export function unitDeathEffect(
  world: World,
  bundle: EffectArtBundle,
  victimType: string,
): { art: EffectArt | undefined; scale: number } {
  // Guard the rules lookup: a bare/ill-formed detail (no TYPE token) or a rules table without a
  // `units` map (pure-fake worlds) resolves to no def -> the vehicle fireball fallback.
  const hasUnits = !!(world.rules as { units?: unknown } | undefined)?.units;
  const def = victimType && hasUnits ? getUnitDef(world.rules, victimType.toUpperCase()) : undefined;
  if (def?.isInfantry) return { art: bundle.impactSmall, scale: DEATH_INFANTRY_SCALE };
  return { art: bundle.impactLarge, scale: DEATH_UNIT_SCALE };
}

/**
 * True iff a weapon should draw a bright TRACER streak (cannon / ballistic shots).
 * v1 draws a tracer for EVERY shot (a short additive streak reads fine for both
 * bullets and shells and keeps the classifier trivial), so this is currently a
 * constant. It is kept as a function (not inlined) as the EXTENSION POINT: a later
 * pass can gate tracers on the weapon/projectile once ShotFired carries the
 * projectile's inviso flag (hitscan/inviso weapons would then return false).
 */
export function weaponDrawsTracer(): boolean {
  return true;
}

/**
 * The cumulative count of events the sim pruned off the FRONT of `world.events`, or 0 when the
 * running sim exposes no such field. The sim lane is adding `world.eventsDropped`; this reads it
 * defensively so the absolute cursor in {@link EffectsBridge.pump} stays correct whether the
 * field is present or absent (older unbounded-log builds keep working).
 */
export function eventsDroppedOf(world: World): number {
  const n = (world as { eventsDropped?: number }).eventsDropped;
  return typeof n === 'number' && n > 0 ? n : 0;
}

/** Tracer streak lifetime in render-ms (a fast ~4-frame travel at 60fps). */
export const TRACER_LIFE_MS = 90;
/** Tracer colour (warm tracer yellow). */
export const TRACER_COLOR = 0xffdd66;
/** Unit-death explosion scale (medium explosion, full size). */
export const DEATH_UNIT_SCALE = 1;
/** Building-destruction explosion scale (big explosion, over-sized). */
export const DEATH_BUILDING_SCALE = 1.4;

/**
 * The render-frame bridge from sim combat events to pooled effects. Constructed
 * once with the renderer's effect system + art bundle; {@link pump} is called each
 * render frame with the current world + render-ms clock.
 */
export class EffectsBridge {
  private readonly effects: EffectSystem;
  private readonly art: EffectArtBundle;
  /**
   * ABSOLUTE count of events already turned into effects (counts events since pruned from the
   * front too), so pruning the log never re-spawns or skips an effect. Local resume index is
   * `lastScan - eventsDropped`.
   */
  private lastScan = 0;
  /**
   * The most-recent ProjectileImpact position seen WHILE scanning the current batch,
   * so a UnitKilled/BuildingDestroyed that immediately follows can place its bigger
   * explosion at the killing shot's impact point (the sim appends impact-then-kill
   * in the same fireAt). Reset per pump so a stale position never leaks across frames.
   */
  private lastImpact: { x: number; y: number } | undefined;

  /**
   * Fog gating (or undefined => never gate). When present + enabled, each combat effect only
   * spawns when its cell is visible to the local player, so an enemy fight in the shroud does not
   * leak muzzle flashes / tracers / explosions through fog. `?fog=0` passes {fogEnabled:false}.
   */
  private readonly fog: VfxFogConfig | undefined;

  constructor(effects: EffectSystem, art: EffectArtBundle, fog?: VfxFogConfig) {
    this.effects = effects;
    this.art = art;
    this.fog = fog;
  }

  /**
   * Scan events appended since the last pump and spawn effects for each combat one.
   * `nowMs` is the render-time clock the effect system animates on. Idempotent per
   * event (the cursor advances to the end each call), so an event fires exactly once.
   */
  pump(world: World, nowMs: number): void {
    const events = world.events;
    const dropped = eventsDroppedOf(world);
    // If the log was reset/shrank (new match), rewind the cursor so we don't skip. Detect via the
    // total-events-ever count (dropped + length) falling below our absolute cursor.
    if (dropped + events.length < this.lastScan) this.lastScan = 0;
    this.lastImpact = undefined;
    // Resume at the local index for our absolute cursor (clamped: front-pruned events we never
    // saw are gone, so start at 0 if the cursor lags behind the pruned window).
    const start = Math.max(0, Math.min(this.lastScan - dropped, events.length));
    for (let i = start; i < events.length; i++) {
      const ev = events[i]!;
      switch (ev.kind) {
        case VFX_EVENT.ShotFired:
          this.onShotFired(world, ev.detail, nowMs);
          break;
        case VFX_EVENT.ProjectileImpact:
          this.onImpact(world, ev.detail, nowMs);
          break;
        case VFX_EVENT.UnitKilled: {
          // Size the death by the victim's CLASS (from the detail's leading TYPE token — the entity
          // is already deleted): infantry get a small piff, vehicles the medium fireball.
          const { art, scale } = unitDeathEffect(world, this.art, unitKilledType(ev.detail));
          this.onDeath(world, scale, art, nowMs);
          break;
        }
        case VFX_EVENT.BuildingDestroyed:
          this.onDeath(world, DEATH_BUILDING_SCALE, this.art.explosionBig ?? this.art.impactLarge, nowMs);
          break;
        default:
          break;
      }
    }
    this.lastScan = dropped + events.length;
  }

  /** Muzzle flash + tracer for a ShotFired event. */
  private onShotFired(world: World, detail: string, nowMs: number): void {
    const d = parseEventDetail(detail);
    const x = Number(d['x']);
    const y = Number(d['y']);
    const f = Number(d['f']);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // FOG GATE: the muzzle + its tracer originate at the ATTACKER cell; if that cell is fogged for
    // the local player, an enemy's shot must not leak its flash/tracer through the shroud.
    if (!vfxCellVisible(world, this.fog, x, y)) return;
    // Muzzle flash at the barrel, oriented by the turret facing.
    this.effects.spawnFlash(this.art.flash, x, y, Number.isFinite(f) ? f : 0, nowMs);
    // Tracer to the target's CURRENT position (the sim's same-tick model means the
    // target is still where the impact records; look it up so a moving target's tracer
    // still points true). Fall back to skipping the tracer if the target is gone.
    const targetId = Number(d['t']);
    if (weaponDrawsTracer() && Number.isFinite(targetId)) {
      const target = world.entities.get(targetId);
      if (target !== undefined) {
        // Aim the tracer at the target's VISUAL center — for a building that is the footprint
        // center, not its top-left anchor cell, so tracers land on the body like the impact VFX.
        const end = vfxImpactCenter(world, target);
        this.effects.spawnTracer(
          x, y, end.x, end.y,
          Number.isFinite(f) ? f : 0, TRACER_LIFE_MS, TRACER_COLOR, nowMs,
        );
      }
    }
  }

  /** Impact effect (piff / explosion) for a ProjectileImpact event. */
  private onImpact(world: World, detail: string, nowMs: number): void {
    const d = parseEventDetail(detail);
    const x = Number(d['x']);
    const y = Number(d['y']);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.lastImpact = { x, y }; // remember for a following death event (recorded even if fogged)
    // FOG GATE: an impact in a fogged cell (an enemy fight in the shroud) spawns nothing. The
    // impact position is still recorded above so a following death re-gates by that same cell.
    if (!vfxCellVisible(world, this.fog, x, y)) return;
    const { art, scale } = impactEffectFor(this.art, d['wh'] ?? '');
    this.effects.spawnExplosion('impact', art, x, y, scale, nowMs);
  }

  /** A bigger death explosion at the last impact point (the killing shot's impact). */
  private onDeath(world: World, scale: number, art: EffectArt | undefined, nowMs: number): void {
    const at = this.lastImpact;
    if (at === undefined) return; // no attributable impact (e.g. self-destruct) — skip
    // FOG GATE: a death whose killing-shot impact landed in a fogged cell (an enemy dying in the
    // shroud) spawns no explosion — the same cell the impact was gated on.
    if (!vfxCellVisible(world, this.fog, at.x, at.y)) return;
    this.effects.spawnExplosion('death', art, at.x, at.y, scale, nowMs);
  }

  /** Reset the scan cursor + pool (e.g. on a hard match restart). */
  reset(): void {
    this.lastScan = 0;
    this.lastImpact = undefined;
    this.effects.clear();
  }
}
