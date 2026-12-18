import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as path from 'node:path';
import type { SimEvent } from '@vanguard/sim';
import {
  filterFeedEvents,
  keepFeedEvent,
  eventsDroppedOf,
  resumeScanIndex,
  eventPlayerIndex,
  isRejectEvent,
  feedVictimId,
  rejectEntityId,
  displayNameOf,
  eventTypeToken,
  feedEventCopy,
  rejectCopy,
  isUnitQueueFullReject,
  inspectedPanelVisible,
  startProductionRejectReason,
  nextShownCredits,
  powerBarFraction,
  powerBarWarn,
  POWER_WARN_THRESHOLD,
  placementHintCopy,
  selectionRankLine,
  selectionPanelHtml,
  selectionPanelSig,
  escapeHtml,
  muteHotkeyAccepts,
  hasNewConstructionOption,
  constructionCueDecision,
  type ProducibleStatusMap,
} from './hud.js';
import type { World } from '@vanguard/sim';
import type { SidebarItemStatus } from './sidebar.js';

/** Terse SimEvent builder. */
function ev(kind: string, detail: string, tick = 0): SimEvent {
  return { tick, kind, detail };
}

describe('displayNameOf', () => {
  it('maps known slice types to player-facing names', () => {
    expect(displayNameOf('NAPOWR')).toBe('Tesla Reactor');
    expect(displayNameOf('HTNK')).toBe('Rhino Heavy Tank');
    expect(displayNameOf('NACNST')).toBe('Construction Yard');
    // Case-insensitive on the canonical id.
    expect(displayNameOf('htnk')).toBe('Rhino Heavy Tank');
  });

  it('title-cases an unmapped id, dropping a faction prefix', () => {
    // Unknown ids fall back to a humanized form rather than a raw code.
    expect(displayNameOf('NAXYZZY')).toBe('Xyzzy');
    expect(displayNameOf('FOOBAR')).toBe('Foobar');
  });
});

describe('eventTypeToken', () => {
  it('extracts the type from player-scoped and location details', () => {
    expect(eventTypeToken('p0 HTNK')).toBe('HTNK');
    expect(eventTypeToken('p1 E1 #7@2,3')).toBe('E1');
    expect(eventTypeToken('NAPOWR@6,3')).toBe('NAPOWR');
    expect(eventTypeToken('NAHAND#4 by #9')).toBe('NAHAND');
  });

  it('returns empty when no type token is present', () => {
    expect(eventTypeToken('#7 by #3')).toBe('');
    expect(eventTypeToken('power restored')).toBe('');
  });

  it('tolerates the sim adding a p<owner> tag to construction/placement details', () => {
    // The sim lane now tags ConstructionComplete/BuildingPlaced as `p<N> <TYPE>@x,y`; the scoped
    // branch must still pull the TYPE out from AFTER the player tag.
    expect(eventTypeToken('p0 NAPOWR@6,3')).toBe('NAPOWR');
    expect(eventTypeToken('p1 NAHAND@2,4')).toBe('NAHAND');
  });
});

describe('feedEventCopy', () => {
  it('maps engine kinds to player copy with display names, no tick prefix', () => {
    // ProductionComplete (READY) is the 'Construction complete' beat; ConstructionComplete
    // (PLACEMENT) is a distinct 'Placed' row — the two are no longer the same copy (the three-
    // identical-rows bug).
    expect(feedEventCopy(ev('ProductionComplete', 'p0 NAPOWR', 412))).toBe('Construction complete — Tesla Reactor');
    expect(feedEventCopy(ev('ConstructionComplete', 'p0 NAPOWR@6,3', 412))).toBe('Placed — Tesla Reactor');
    expect(feedEventCopy(ev('UnitReady', 'p0 HTNK #7@2,3'))).toBe('Unit ready — Rhino Heavy Tank');
    expect(feedEventCopy(ev('ProductionPaused', 'p0 HTNK funds'))).toBe('Production on hold — need funds — Rhino Heavy Tank');
    // Cycle-13 factory-death hold carries a 'factory' suffix — the copy must name the true cause.
    expect(feedEventCopy(ev('ProductionPaused', 'p0 HTNK factory'))).toBe('Production on hold — factory lost — Rhino Heavy Tank');
    expect(feedEventCopy(ev('LowPower', 'p0'))).toBe('Low power');
    expect(feedEventCopy(ev('BuildingDestroyed', 'NAHAND#4 by #9'))).toBe('Building lost — Barracks');
  });

  it('the raw engine string never leaks into the copy', () => {
    const copy = feedEventCopy(ev('ConstructionComplete', 'NAPOWR@6,3', 412));
    expect(copy).not.toMatch(/\[412\]/);
    expect(copy).not.toContain('NAPOWR');
    expect(copy).not.toContain('ConstructionComplete');
  });

  it('falls back to the kind for events with no specific copy', () => {
    expect(feedEventCopy(ev('MysteryBeat', 'x'))).toBe('MysteryBeat');
  });

  it('humanizes reject events — the raw reject kind never leaks into a feed row', () => {
    // The bug: the feed rendered the literal string 'reject:startProduction'.
    const copy = feedEventCopy(ev('reject:startProduction', 'NAPOWR: queue-full'));
    expect(copy).toBe('Finish the current building first');
    expect(copy).not.toContain('reject:');
    expect(feedEventCopy(ev('reject:place', 'NAPOWR@3,4: blocked'))).toBe('Cannot place building here');
    expect(feedEventCopy(ev('reject:move', 'entity 5: no path'))).toBe('Cannot move there');
    // The sim now p-tags entity-less rejects (`p<N> <TYPE>: reason`); the copy humanizer must
    // still resolve the reason past the prefix (the reason is parsed anchored at end-of-string).
    expect(feedEventCopy(ev('reject:startProduction', 'p0 NAPOWR: queue-full')))
      .toBe('Finish the current building first');
    expect(feedEventCopy(ev('reject:place', 'p0 NAPOWR@3,4: blocked'))).toBe('Cannot place building here');
  });
});

// ---------------------------------------------------------------------------
// Round-4 FIX 1: a placed building must print EXACTLY TWO feed rows across its
// lifecycle — one 'Construction complete — X' at READY (ProductionComplete) and one
// 'Placed — X' at PLACEMENT (ConstructionComplete). placeBuilding fires BuildingPlaced +
// ConstructionComplete on the SAME tick; keeping BuildingPlaced printed a THIRD identical
// 'Construction complete — X' row (the live-found bug). This pins the user-visible OUTCOME.
// ---------------------------------------------------------------------------
describe('building lifecycle feed rows (Round-4 FIX 1: no triple Construction-complete)', () => {
  const LOCAL = 0;

  it('a full placement lifecycle yields exactly TWO rows with the two distinct copies', () => {
    // The exact events the sim emits: ProductionComplete at ready (production.ts), then
    // placeBuilding fires BuildingPlaced + ConstructionComplete on the SAME tick (construction.ts).
    const lifecycle: SimEvent[] = [
      ev('ProductionComplete', 'p0 NAPOWR', 400),
      ev('BuildingPlaced', 'p0 NAPOWR@6,3', 412),
      ev('ConstructionComplete', 'p0 NAPOWR@6,3', 412),
    ];
    const rows = filterFeedEvents(lifecycle, LOCAL, 6).map((e) => feedEventCopy(e));
    // BuildingPlaced dropped from the keep-list -> exactly two rows, distinct copies (ready, placed).
    expect(rows).toEqual(['Construction complete — Tesla Reactor', 'Placed — Tesla Reactor']);
  });

  it('an MCV deploy (single ConstructionComplete) yields exactly ONE Placed row', () => {
    // deployEntity emits only ConstructionComplete (no BuildingPlaced) -> one 'Placed' row.
    const rows = filterFeedEvents([ev('ConstructionComplete', 'p0 NACNST@10,10', 5)], LOCAL, 6).map((e) => feedEventCopy(e));
    expect(rows).toEqual(['Placed — Construction Yard']);
  });
});

describe('startProductionRejectReason', () => {
  it('extracts the trailing reason token from the sim detail', () => {
    expect(startProductionRejectReason('HTNK: queue-full')).toBe('queue-full');
    expect(startProductionRejectReason('NAPOWR: no-factory')).toBe('no-factory');
    expect(startProductionRejectReason('HTNK: prereq')).toBe('prereq');
    // The sim p-tags the detail (`p<N> <TYPE>: reason`); the reason is anchored at end so the
    // leading player tag is transparent to the reason parse.
    expect(startProductionRejectReason('p1 HTNK: queue-full')).toBe('queue-full');
  });
  it('is empty when the detail carries no reason suffix', () => {
    expect(startProductionRejectReason('HTNK')).toBe('');
    expect(startProductionRejectReason('bad player 3')).toBe('');
  });
});

describe('rejectCopy', () => {
  it('humanizes each reject kind and strips internals', () => {
    expect(rejectCopy('reject:move')).toBe('Cannot move there');
    expect(rejectCopy('reject:place')).toBe('Cannot place building here');
    expect(rejectCopy('reject:deploy')).toBe('Cannot deploy here');
    // No detail: the generic startProduction copy.
    expect(rejectCopy('reject:startProduction')).toBe('Cannot build that yet');
  });

  it('names the startProduction cause from the detail (queue-busy vs generic)', () => {
    // The bug: a queue-full reject (one-building-at-a-time cap) showed 'Cannot build that yet',
    // implying a tech-tree block. Now it names the real cause.
    expect(rejectCopy('reject:startProduction', 'NAPOWR: queue-full')).toBe('Finish the current building first');
    expect(rejectCopy('reject:startProduction', 'HTNK: no-factory')).toBe('Build the right factory first');
    // An unrecognized reason keeps the generic copy (never leaks the raw token).
    expect(rejectCopy('reject:startProduction', 'HTNK: prereq')).toBe('Cannot build that yet');
    const copy = rejectCopy('reject:startProduction', 'HTNK: queue-full');
    expect(copy).not.toContain('queue-full');
  });

  it('c22 P2 lock: a full UNIT queue reject reads as a queue, not as the building cap', () => {
    // The bug: MAX_QUEUE_LEN=30 unit rejects share the `queue-full` reason with the structure
    // cap, and the copy hard-coded the building wording — a Rhino click at 30 queued surfaced
    // 'Finish the current building first' with no building involved.
    expect(rejectCopy('reject:startProduction', 'p0 HTNK: queue-full', true))
      .toBe('Production queue is full');
    // Structures keep the bespoke cap copy (the caller passes unitQueue=false for them).
    expect(rejectCopy('reject:startProduction', 'p0 NAPOWR: queue-full', false))
      .toBe('Finish the current building first');
  });

  it('c23 P2 lock: a fogged-out inspected enemy must NOT keep its panel (live-HP intel leak)', () => {
    // Stub FogView shapes: cellState per mode over one probed cell.
    const view = (state: number) =>
      ({ enabled: true, width: 8, height: 8, cellState: () => state }) as unknown as
        Parameters<typeof inspectedPanelVisible>[0];
    const VISIBLE = 2, EXPLORED = 1, UNEXPLORED = 0; // FogCellState numeric values
    // FULL fog: an explored-but-not-visible enemy is NOT drawn -> panel must hide.
    expect(inspectedPanelVisible(view(EXPLORED), false, 3, 3)).toBe(false);
    expect(inspectedPanelVisible(view(UNEXPLORED), false, 3, 3)).toBe(false);
    // Currently visible -> panel shows. (In shroud mode the adapter maps explored->Visible,
    // so explored ground passes through this same branch — mode-awareness lives in the view.)
    expect(inspectedPanelVisible(view(VISIBLE), false, 3, 3)).toBe(true);
    // Buildings gate on the footprint (any visible cell shows), same rule as the renderer.
    expect(inspectedPanelVisible(view(EXPLORED), true, 3, 3, 2, 2)).toBe(false);
    expect(inspectedPanelVisible(view(VISIBLE), true, 3, 3, 2, 2)).toBe(true);
    // No view threaded (unit-test Huds): never gate.
    expect(inspectedPanelVisible(undefined, false, 3, 3)).toBe(true);
  });

  it('c23 P2 wiring lock: main.ts threads the renderer FogView into the HUD and updateSelected gates on it', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const mainSrc = readFileSync(path.join(here, 'main.ts'), 'utf8');
    // Anchored at line start so a commented-out call (`// hud.setFogView(fog);`) cannot satisfy it.
    expect(mainSrc, 'main.ts must hand the shared FogView to the HUD').toMatch(/^\s*hud\.setFogView\(\s*fog\s*\)/m);
    const hudSrc = readFileSync(path.join(here, 'hud.ts'), 'utf8');
    expect(hudSrc, 'updateSelected must consult the fog gate for inspected enemies')
      .toMatch(/isInspected\s*&&[\s\S]{0,80}!inspectedPanelVisible\(/);
  });

  it('c22 P2 lock: isUnitQueueFullReject resolves the queue kind from the rejected TYPE', () => {
    // Minimal rules: HTNK is a vehicle, NAPOWR a building (shapes per SimGameRules maps).
    const world = {
      rules: {
        buildings: new Map([['NAPOWR', { buildCat: 'Tech', factoryKind: 'none' }]]),
        units: new Map([['HTNK', { isInfantry: false }]]),
      },
    } as unknown as Parameters<typeof isUnitQueueFullReject>[0];
    // A vehicle queue-full reject resolves TRUE (drives the 'Production queue is full' copy).
    expect(isUnitQueueFullReject(world, 'reject:startProduction', 'p0 HTNK: queue-full')).toBe(true);
    // A structure queue-full reject resolves FALSE (keeps the building-cap copy).
    expect(isUnitQueueFullReject(world, 'reject:startProduction', 'p0 NAPOWR: queue-full')).toBe(false);
    // Non-queue-full reasons and other kinds never resolve true.
    expect(isUnitQueueFullReject(world, 'reject:startProduction', 'p0 HTNK: no-factory')).toBe(false);
    expect(isUnitQueueFullReject(world, 'reject:move', 'entity 4 blocked')).toBe(false);
  });

  it('never echoes an entity id / raw detail', () => {
    // The old banner showed 'move: entity 14 blocked'; the new copy carries no id.
    const copy = rejectCopy('reject:move');
    expect(copy).not.toMatch(/entity|\d/);
  });

  it('falls back to a generic message for unknown reject kinds', () => {
    expect(rejectCopy('reject:teleport')).toBe('Cannot do that');
  });
});

describe('nextShownCredits', () => {
  it('SNAPS to the real value on the first (unseeded) update — no boot count-up', () => {
    expect(nextShownCredits(0, 10000, false)).toBe(10000);
  });

  it('lerps toward the target once seeded', () => {
    // 20% of the gap: 0 + (100-0)*0.2 = 20.
    expect(nextShownCredits(0, 100, true)).toBe(20);
  });

  it('snaps exactly when within 1 of the target', () => {
    expect(nextShownCredits(9999.6, 10000, true)).toBe(10000);
  });
});

describe('powerBarFraction', () => {
  it('is drained/produced, clamped to [0,1]', () => {
    expect(powerBarFraction(100, 50)).toBeCloseTo(0.5);
    expect(powerBarFraction(100, 200)).toBe(1); // over-drained pins full
    expect(powerBarFraction(100, 0)).toBe(0);
  });

  it('reads full iff anything is drained with zero production', () => {
    expect(powerBarFraction(0, 30)).toBe(1);
    expect(powerBarFraction(0, 0)).toBe(0);
  });
});

describe('powerBarWarn (amber warning zone at >=90% draw, not while low power)', () => {
  it('is true at/above the 90% draw threshold when NOT in low power', () => {
    expect(powerBarWarn(100, 90, false)).toBe(true); // exactly 0.9 -> warn
    expect(powerBarWarn(100, 95, false)).toBe(true);
    expect(powerBarWarn(100, 100, false)).toBe(true); // fully drawn but not over -> warn, not low
  });

  it('is false below the threshold', () => {
    expect(powerBarWarn(100, 89, false)).toBe(false);
    expect(powerBarWarn(100, 0, false)).toBe(false);
  });

  it('is false whenever the base is in LOW POWER (the red pulse owns that state)', () => {
    // Even a maxed/over-drawn draw ratio does not warn while low — .low takes precedence.
    expect(powerBarWarn(100, 100, true)).toBe(false);
    expect(powerBarWarn(100, 120, true)).toBe(false);
    expect(powerBarWarn(100, 95, true)).toBe(false);
  });

  it('is false with zero production (that is the low-power case, handled by .low)', () => {
    expect(powerBarWarn(0, 30, false)).toBe(false);
    expect(powerBarWarn(0, 0, false)).toBe(false);
  });

  it('exposes the 0.9 threshold constant', () => {
    expect(POWER_WARN_THRESHOLD).toBe(0.9);
  });
});

describe('placementHintCopy', () => {
  it('prompts a GREEN click when legal', () => {
    expect(placementHintCopy('NAPOWR', true, true)).toBe('Placing Tesla Reactor — click a GREEN cell (right-click cancels)');
  });

  it('says Blocked when cells are bad', () => {
    expect(placementHintCopy('NAPOWR', false, false)).toBe('Placing Tesla Reactor — Blocked (right-click cancels)');
    // cells bad dominates even if adjacency happened to pass.
    expect(placementHintCopy('NAPOWR', false, true)).toBe('Placing Tesla Reactor — Blocked (right-click cancels)');
  });

  it('says Too far from base when cells are fine but out of radius', () => {
    expect(placementHintCopy('NAPOWR', true, false)).toBe('Placing Tesla Reactor — Too far from base (right-click cancels)');
  });
});

describe('eventPlayerIndex', () => {
  it('parses a leading p<N> tag (with trailing content or exact)', () => {
    expect(eventPlayerIndex('p0 +25')).toBe(0);
    expect(eventPlayerIndex('p1 lost3')).toBe(1);
    expect(eventPlayerIndex('p0')).toBe(0);
    expect(eventPlayerIndex('p12 HARV #3@4,5')).toBe(12);
  });

  it('returns -1 for player-agnostic details', () => {
    expect(eventPlayerIndex('NAPOWR@10,12')).toBe(-1);
    expect(eventPlayerIndex('#7 by #3')).toBe(-1);
    expect(eventPlayerIndex('NAPOWR@3,4: blocked')).toBe(-1);
    // 'power' starts with p but is not p<digits>.
    expect(eventPlayerIndex('power restored')).toBe(-1);
  });
});

describe('isRejectEvent', () => {
  it('detects reject:* kinds only', () => {
    expect(isRejectEvent(ev('reject:place', 'x'))).toBe(true);
    expect(isRejectEvent(ev('reject:startProduction', 'HTNK: no-factory'))).toBe(true);
    expect(isRejectEvent(ev('UnitReady', 'p0 E1'))).toBe(false);
  });
});

describe('filterFeedEvents', () => {
  const LOCAL = 0;

  it('drops all CreditsChanged events (top-bar owns credits)', () => {
    const out = filterFeedEvents(
      [ev('CreditsChanged', 'p0 +25'), ev('CreditsChanged', 'p0 +25'), ev('ConstructionComplete', 'NAPOWR@1,2')],
      LOCAL,
      6,
    );
    expect(out.map((e) => e.kind)).toEqual(['ConstructionComplete']);
  });

  it('drops event kinds outside the keep-list and non-reject unknowns', () => {
    const out = filterFeedEvents(
      [ev('ProductionStarted', 'p0 HTNK'), ev('OreDepleted', '3,4'), ev('HarvesterFull', '#5')],
      LOCAL,
      6,
    );
    expect(out).toEqual([]);
  });

  it('keeps the ready-to-place (ProductionComplete) and out-of-funds (ProductionPaused) beats for the local player', () => {
    const out = filterFeedEvents(
      [ev('ProductionComplete', 'p0 HTNK'), ev('ProductionPaused', 'p0 HTNK funds'), ev('ProductionComplete', 'p1 HTNK')],
      LOCAL,
      6,
    );
    // p1's completion is another player's — scoped out.
    expect(out.map((e) => e.detail)).toEqual(['p0 HTNK', 'p0 HTNK funds']);
  });

  it('keeps the documented meaningful kinds', () => {
    // BuildingPlaced is DELIBERATELY not kept: placeBuilding fires it same-tick as
    // ConstructionComplete, and keeping both printed a duplicate placement row.
    const kinds = [
      'ConstructionComplete',
      'UnitReady',
      'UnitKilled',
      'BuildingDestroyed',
      'UnitPromoted',
      'LowPower',
      'PowerRestored',
      'SilosNeeded',
    ];
    // Use player-agnostic or local-player details so none are filtered by scope.
    const events = kinds.map((k) => ev(k, k === 'LowPower' || k === 'PowerRestored' || k === 'SilosNeeded' || k === 'UnitReady' ? 'p0 x' : 'x'));
    const out = filterFeedEvents(events, LOCAL, 20);
    expect(out.map((e) => e.kind)).toEqual(kinds);
  });

  it('keeps all reject:* events for the local player', () => {
    const out = filterFeedEvents(
      [ev('reject:place', 'NAPOWR@3,4: blocked'), ev('reject:startProduction', 'HTNK: no-factory')],
      LOCAL,
      6,
    );
    expect(out.map((e) => e.kind)).toEqual(['reject:place', 'reject:startProduction']);
  });

  it('scope-gates p-tagged entity-less rejects — drops the bots, keeps the local players', () => {
    // The sim now p-tags startProduction/place/cancelProduction rejects (`p<N> ...`) because they
    // carry neither an `entity <id>` nor a tag; without scoping a BOT's reject leaked into the
    // human feed as a phantom banner. keepFeedEvent must drop foreign-tagged rejects.
    const out = filterFeedEvents(
      [
        ev('reject:startProduction', 'p0 HTNK: no-factory'), // local -> kept
        ev('reject:startProduction', 'p1 NAWEAP: prereq'), // BOT -> dropped
        ev('reject:place', 'p1 NAPOWR@3,4: blocked'), // BOT -> dropped
        ev('reject:place', 'p0 NAREFN@5,6: blocked'), // local -> kept
        ev('reject:cancelProduction', 'p1 q0[2]: empty'), // BOT -> dropped
        ev('reject:cancelProduction', 'p0 q0[1]: empty'), // local -> kept
      ],
      LOCAL,
      10,
    );
    expect(out.map((e) => e.detail)).toEqual([
      'p0 HTNK: no-factory',
      'p0 NAREFN@5,6: blocked',
      'p0 q0[1]: empty',
    ]);
  });

  it('drops another players scoped events but keeps the local players', () => {
    const out = filterFeedEvents(
      [ev('LowPower', 'p1'), ev('LowPower', 'p0'), ev('SilosNeeded', 'p1 lost1'), ev('UnitReady', 'p0 E1 #7@1,2')],
      LOCAL,
      6,
    );
    expect(out.map((e) => e.detail)).toEqual(['p0', 'p0 E1 #7@1,2']);
  });

  it('scope-gates NOW-tagged construction/placement events to the local player', () => {
    // The sim lane adds `p<owner>` to ConstructionComplete/BuildingPlaced; parsing must scope them
    // like any other p-tagged event — keep the local player's, drop the opponent's.
    const out = filterFeedEvents(
      [
        ev('ConstructionComplete', 'p0 NAPOWR@1,2'), // local -> kept
        ev('ConstructionComplete', 'p1 NAWEAP@3,4'), // opponent -> scoped out
        ev('ConstructionComplete', 'NAREFN@5,6'), // untagged (legacy) -> kept
      ],
      LOCAL,
      6,
    );
    expect(out.map((e) => e.detail)).toEqual(['p0 NAPOWR@1,2', 'NAREFN@5,6']);
  });

  it('keeps player-agnostic events (no p-tag) regardless of local player', () => {
    const out = filterFeedEvents(
      [ev('UnitKilled', '#3 by #9'), ev('BuildingDestroyed', 'NAHAND#4 by #9'), ev('ConstructionComplete', 'NAPOWR@1,2')],
      1,
      6,
    );
    expect(out).toHaveLength(3);
  });

  it('returns only the last `limit` of the filtered stream (newest last)', () => {
    const events: SimEvent[] = [];
    for (let i = 0; i < 10; i++) events.push(ev('ConstructionComplete', `B${i}@0,0`, i));
    const out = filterFeedEvents(events, LOCAL, 6);
    expect(out).toHaveLength(6);
    expect(out.map((e) => e.detail)).toEqual(['B4@0,0', 'B5@0,0', 'B6@0,0', 'B7@0,0', 'B8@0,0', 'B9@0,0']);
  });

  it('with a local-victim set, keeps only the local players deaths (both unit + building shapes)', () => {
    const localIds = new Set([3, 12]); // 3 = a local unit, 12 = a local building
    const out = filterFeedEvents(
      [
        ev('UnitKilled', '#3 by #9'), // local unit -> kept
        ev('UnitKilled', '#99 by #3'), // enemy unit (killed BY our #3) -> dropped
        ev('BuildingDestroyed', 'NAPOWR#12 by #4'), // local building -> kept (was silently omitted before)
        ev('BuildingDestroyed', 'NAWEAP#77 by #3'), // enemy building -> dropped
      ],
      LOCAL,
      6,
      localIds,
    );
    expect(out.map((e) => e.detail)).toEqual(['#3 by #9', 'NAPOWR#12 by #4']);
  });

  it('with a local-entity set, drops the opponent bots untagged rejects', () => {
    const localIds = new Set([5]); // only entity 5 is ours
    const out = filterFeedEvents(
      [
        ev('reject:move', 'entity 5: no path to 3,4'), // our order -> kept
        ev('reject:attack', 'entity 88 -> 9: out-of-range'), // bot entity -> dropped
        ev('reject:startProduction', 'HTNK: no-factory'), // no entity id -> local (kept)
      ],
      LOCAL,
      6,
      localIds,
    );
    expect(out.map((e) => e.kind)).toEqual(['reject:move', 'reject:startProduction']);
  });

  it('feedVictimId / rejectEntityId parse ids from both event shapes', () => {
    expect(feedVictimId('#7 by #3')).toBe(7);
    expect(feedVictimId('NAPOWR#12 by #4')).toBe(12);
    expect(feedVictimId('no-id')).toBe(-1);
    expect(rejectEntityId('entity 88 -> 9: out-of-range')).toBe(88);
    expect(rejectEntityId('HTNK: no-factory')).toBe(-1);
  });

  it('applies filtering BEFORE the limit (spam does not crowd out real events)', () => {
    // 20 CreditsChanged then 2 real events; last-6 of the FILTERED stream is the 2 real ones.
    const events: SimEvent[] = [];
    for (let i = 0; i < 20; i++) events.push(ev('CreditsChanged', 'p0 +25', i));
    events.push(ev('UnitReady', 'p0 E1 #1@2,3', 20));
    events.push(ev('ConstructionComplete', 'NAPOWR@4,5', 21));
    const out = filterFeedEvents(events, LOCAL, 6);
    expect(out.map((e) => e.kind)).toEqual(['UnitReady', 'ConstructionComplete']);
  });
});

describe('keepFeedEvent (the per-event predicate driving the incremental scan)', () => {
  const LOCAL = 0;

  it('is EXACTLY consistent with filterFeedEvents (folding it per-event == filtering the whole stream)', () => {
    // The incremental feed scan folds keepFeedEvent over new events; that must produce the same
    // kept set as re-filtering the full stream, or the O(new) fast path would drift from the spec.
    const localIds = new Set([3, 5, 12]);
    const stream: SimEvent[] = [
      ev('CreditsChanged', 'p0 +25'),
      ev('BuildingPlaced', 'p0 NAPOWR@1,2'),
      ev('BuildingPlaced', 'p1 NAWEAP@3,4'),
      ev('UnitKilled', '#3 by #9'),
      ev('UnitKilled', '#99 by #3'),
      ev('BuildingDestroyed', 'NAPOWR#12 by #4'),
      ev('reject:move', 'entity 5: no path'),
      ev('reject:attack', 'entity 88 -> 9: out-of-range'),
      ev('reject:startProduction', 'HTNK: no-factory'),
      ev('LowPower', 'p1'),
      ev('LowPower', 'p0'),
      ev('OreDepleted', '3,4'),
    ];
    const foldKept = stream.filter((e) => keepFeedEvent(e, LOCAL, localIds));
    const streamKept = filterFeedEvents(stream, LOCAL, stream.length, localIds);
    expect(foldKept).toEqual(streamKept);
  });

  it('drops CreditsChanged and non-kept unknown kinds', () => {
    expect(keepFeedEvent(ev('CreditsChanged', 'p0 +25'), LOCAL)).toBe(false);
    expect(keepFeedEvent(ev('OreDepleted', '3,4'), LOCAL)).toBe(false);
    // BuildingPlaced is DROPPED (its same-tick ConstructionComplete sibling carries the placement
    // row); ConstructionComplete + ProductionComplete are the kept lifecycle beats.
    expect(keepFeedEvent(ev('BuildingPlaced', 'NAPOWR@1,2'), LOCAL)).toBe(false);
    expect(keepFeedEvent(ev('ConstructionComplete', 'NAPOWR@1,2'), LOCAL)).toBe(true);
    expect(keepFeedEvent(ev('ProductionComplete', 'p0 NAPOWR'), LOCAL)).toBe(true);
  });

  it('with a victim set, gates deaths + untagged rejects to local-owned ids', () => {
    const ids = new Set([5]);
    expect(keepFeedEvent(ev('UnitKilled', '#5 by #9'), LOCAL, ids)).toBe(true);
    expect(keepFeedEvent(ev('UnitKilled', '#99 by #5'), LOCAL, ids)).toBe(false);
    expect(keepFeedEvent(ev('reject:move', 'entity 5: x'), LOCAL, ids)).toBe(true);
    expect(keepFeedEvent(ev('reject:move', 'entity 88: x'), LOCAL, ids)).toBe(false);
  });

  it('scope-gates p-tagged events to the local player', () => {
    expect(keepFeedEvent(ev('LowPower', 'p0'), LOCAL)).toBe(true);
    expect(keepFeedEvent(ev('LowPower', 'p1'), LOCAL)).toBe(false);
  });
});

describe('eventsDroppedOf', () => {
  it('reads a positive eventsDropped off the world', () => {
    expect(eventsDroppedOf({ eventsDropped: 42 } as unknown as World)).toBe(42);
  });

  it('is 0 when the field is absent, zero, negative, or non-numeric (legacy/defensive)', () => {
    expect(eventsDroppedOf({} as unknown as World)).toBe(0);
    expect(eventsDroppedOf({ eventsDropped: 0 } as unknown as World)).toBe(0);
    expect(eventsDroppedOf({ eventsDropped: -5 } as unknown as World)).toBe(0);
    expect(eventsDroppedOf({ eventsDropped: 'x' } as unknown as World)).toBe(0);
  });
});

describe('resumeScanIndex', () => {
  it('resumes at the local index (consumedAbs - dropped) for the un-pruned common case', () => {
    // Consumed 10 absolute events, 3 pruned off the front, log has 20 -> resume at local index 7.
    expect(resumeScanIndex(10, 20, 3)).toBe(7);
  });

  it('with nothing dropped the local index equals the absolute cursor', () => {
    expect(resumeScanIndex(6, 10, 0)).toBe(6);
  });

  it('clamps to 0 when the cursor lags behind the pruned window (its events are gone)', () => {
    // Consumed only 2 absolute, but 5 already pruned -> local index -3 -> clamp to 0 (re-scan front).
    expect(resumeScanIndex(2, 10, 5)).toBe(0);
  });

  it('clamps to eventsLen when the cursor is past the end (nothing new to scan)', () => {
    expect(resumeScanIndex(30, 8, 5)).toBe(8); // local 25 > len 8 -> 8
    expect(resumeScanIndex(10, 10, 0)).toBe(10); // exactly caught up -> len (no scan)
  });

  it('absolute index of events[i] is dropped + i, so the resume index skips exactly what was consumed', () => {
    // Model: 4 total events ever, cursor at absolute 4, 1 pruned, 3 remain -> resume at 3 (end).
    // Then one more arrives (len 4): resume at local 3 -> scans only the new event.
    expect(resumeScanIndex(4, 3, 1)).toBe(3);
    expect(resumeScanIndex(4, 4, 1)).toBe(3);
  });
});

describe('selectionRankLine — no veterancy rank on buildings (P2)', () => {
  it('suppresses the rank line entirely when the primary selection is a BUILDING', () => {
    // Buildings never gain veterancy (sim: veterancy is a unit mechanic), so the panel
    // must render NO rank line — not "Rookie" — under a selected structure. An empty
    // string (rather than an empty div) keeps the panel to two lines exactly.
    expect(selectionRankLine(true, 0)).toBe('');
    // Even a nonsense non-zero veterancy on a building stays suppressed (the gate is
    // isBuilding, not the value — kills a mutant that checks veterancy === 0 instead).
    expect(selectionRankLine(true, 2)).toBe('');
  });

  it('maps unit veterancy 0/1/2 to Rookie/Veteran/Elite', () => {
    expect(selectionRankLine(false, 0)).toBe('<div class="sel-vet">Rookie</div>');
    expect(selectionRankLine(false, 1)).toBe('<div class="sel-vet">Veteran</div>');
    expect(selectionRankLine(false, 2)).toBe('<div class="sel-vet">Elite</div>');
  });

  it('clamps an out-of-range unit veterancy to Rookie', () => {
    expect(selectionRankLine(false, 7)).toBe('<div class="sel-vet">Rookie</div>');
  });
});

describe('selectionPanelHtml — inspected-enemy readout (cycle-4 P2-6)', () => {
  it('an OWN unit selection shows name + HP + veterancy rank', () => {
    const html = selectionPanelHtml({
      typeName: 'HTNK', shownHp: 300, maxHp: 400, isBuilding: false, veterancy: 1, isInspected: false, extraCount: 0,
    });
    expect(html).toContain('<div class="sel-type">Rhino Heavy Tank</div>');
    expect(html).toContain('<div class="sel-hp">HP 300/400</div>');
    expect(html).toContain('<div class="sel-vet">Veteran</div>'); // own unit -> rank shown
  });

  it('an OWN multi-selection shows the "(+N more)" count note', () => {
    const html = selectionPanelHtml({
      typeName: 'HTNK', shownHp: 400, maxHp: 400, isBuilding: false, veterancy: 0, isInspected: false, extraCount: 3,
    });
    expect(html).toContain('<div class="sel-type">Rhino Heavy Tank (+3 more)</div>');
  });

  it('an INSPECTED enemy UNIT shows name + HP but NO veterancy rank and NO count note', () => {
    const html = selectionPanelHtml({
      // Even a veteran enemy with a (nonsense) extraCount must suppress rank + count when inspected.
      typeName: 'HTNK', shownHp: 250, maxHp: 400, isBuilding: false, veterancy: 2, isInspected: true, extraCount: 5,
    });
    expect(html).toContain('<div class="sel-type">Rhino Heavy Tank</div>');
    expect(html).toContain('<div class="sel-hp">HP 250/400</div>');
    expect(html).not.toContain('sel-vet'); // rank suppressed for enemy intel
    expect(html).not.toContain('more'); // no count note
  });

  it('an INSPECTED enemy BUILDING shows name + HP, no rank (building never has one anyway)', () => {
    const html = selectionPanelHtml({
      typeName: 'NAPOWR', shownHp: 500, maxHp: 750, isBuilding: true, veterancy: 0, isInspected: true, extraCount: 0,
    });
    expect(html).toContain('<div class="sel-type">Tesla Reactor</div>');
    expect(html).toContain('<div class="sel-hp">HP 500/750</div>');
    expect(html).not.toContain('sel-vet');
  });
});

// ---------------------------------------------------------------------------
// cycle-20 FIX 2: selection-panel signature guards the 60Hz innerHTML rebuild.
// updateSelected caches selectionPanelSig and only re-writes selectedEl.innerHTML when it changes;
// these pin the invariant that drives that early-return (equal inputs => equal sig => one write;
// any visible change => different sig => rewrite).
// ---------------------------------------------------------------------------
describe('selectionPanelSig — panel-rebuild guard (cycle-20 FIX 2)', () => {
  const base = {
    typeName: 'HTNK', shownHp: 300, maxHp: 400, isBuilding: false, veterancy: 1, isInspected: false, extraCount: 0,
  };

  it('SAME selection two frames => identical signature (so updateSelected writes once, not 60x/s)', () => {
    // Two calls with the same inputs must collapse to one signature: this is exactly the
    // `sig === this.lastSelectedSig` early-return that skips the redundant innerHTML write.
    expect(selectionPanelSig({ ...base })).toBe(selectionPanelSig({ ...base }));
  });

  it('an HP change flips the signature (forces a rewrite)', () => {
    expect(selectionPanelSig({ ...base, shownHp: 250 })).not.toBe(selectionPanelSig(base));
  });

  it('a selection/type change flips the signature (forces a rewrite)', () => {
    expect(selectionPanelSig({ ...base, typeName: 'E1' })).not.toBe(selectionPanelSig(base));
  });

  it('every remaining field that the panel HTML shows is part of the signature (mutation guard)', () => {
    // If any of these were dropped from the signature, a visible panel change would be swallowed by
    // the early-return and the panel would show stale content. maxHp changes the HP readout,
    // veterancy the rank line, isBuilding the rank line, isInspected the rank+count, extraCount the
    // "(+N more)" note.
    expect(selectionPanelSig({ ...base, maxHp: 500 })).not.toBe(selectionPanelSig(base));
    expect(selectionPanelSig({ ...base, veterancy: 2 })).not.toBe(selectionPanelSig(base));
    expect(selectionPanelSig({ ...base, isBuilding: true })).not.toBe(selectionPanelSig(base));
    expect(selectionPanelSig({ ...base, isInspected: true })).not.toBe(selectionPanelSig(base));
    expect(selectionPanelSig({ ...base, extraCount: 2 })).not.toBe(selectionPanelSig(base));
  });

  it('the signature is disjoint from the empty/corpse sentinel (a re-show always writes)', () => {
    // updateSelected uses '' for the hidden empty/corpse state; a real panel signature must never
    // equal '' or the first render after a hide would be skipped.
    expect(selectionPanelSig(base)).not.toBe('');
  });
});

// ---------------------------------------------------------------------------
// cycle-5 P2-6: innerHTML escaping (latent hardening)
// ---------------------------------------------------------------------------
describe('escapeHtml + selectionPanelHtml escaping (cycle-5 P2-6)', () => {
  it('escapes all five HTML-special characters', () => {
    expect(escapeHtml(`<b a="x">&'`)).toBe('&lt;b a=&quot;x&quot;&gt;&amp;&#39;');
  });

  it('leaves a plain name untouched', () => {
    expect(escapeHtml('Rhino Heavy Tank')).toBe('Rhino Heavy Tank');
  });

  it('a type name carrying markup renders ESCAPED in the selection panel (no live HTML)', () => {
    // An unmapped INI id flows through displayNameOf verbatim (title-cased); a hostile
    // rules/map file could therefore inject markup into the selection panel's innerHTML.
    const html = selectionPanelHtml({
      typeName: '<IMG SRC=X ONERROR=1>', shownHp: 1, maxHp: 2,
      isBuilding: false, veterancy: 0, isInspected: false, extraCount: 0,
    });
    expect(html).not.toContain('<IMG'); // the raw tag never reaches the DOM
    expect(html).not.toContain('<img'); // (nor its title-cased form)
    expect(html).toContain('&lt;'); // it renders as escaped text instead
  });
});

// ---------------------------------------------------------------------------
// "New construction options" cue (Feature 3)
// ---------------------------------------------------------------------------

/** Terse producible-status snapshot builder. */
function snap(entries: Record<string, SidebarItemStatus>): ProducibleStatusMap {
  return new Map(Object.entries(entries));
}

describe('hasNewConstructionOption', () => {
  it('fires when an item flips greyed -> available (a prereq/factory unlock)', () => {
    const prev = snap({ NAWEAP: 'greyed', E1: 'available' });
    const next = snap({ NAWEAP: 'available', E1: 'available' });
    expect(hasNewConstructionOption(prev, next)).toBe(true);
  });

  it('does NOT fire when the same items keep their statuses (repeat rebuild)', () => {
    const s = snap({ NAWEAP: 'available', E1: 'greyed' });
    expect(hasNewConstructionOption(s, s)).toBe(false);
  });

  it('does NOT fire for a NEWLY-APPEARING available item (absent from prev)', () => {
    const prev = snap({ E1: 'available' });
    const next = snap({ E1: 'available', RHINO: 'available' }); // RHINO first appearance
    expect(hasNewConstructionOption(prev, next)).toBe(false);
  });

  it('does NOT fire for a producing/ready -> available transition (only greyed counts)', () => {
    expect(hasNewConstructionOption(snap({ X: 'producing' }), snap({ X: 'available' }))).toBe(false);
    expect(hasNewConstructionOption(snap({ X: 'ready' }), snap({ X: 'available' }))).toBe(false);
  });

  it('does NOT fire for an available -> greyed regression (prereq lost)', () => {
    expect(hasNewConstructionOption(snap({ X: 'available' }), snap({ X: 'greyed' }))).toBe(false);
  });
});

describe('constructionCueDecision', () => {
  const CD = 4000;
  const unlock = { prev: snap({ X: 'greyed' }), next: snap({ X: 'available' }) };

  it('the FIRST scan only seeds — never fires (skip the initial base build)', () => {
    const d = constructionCueDecision(new Map(), unlock.next, false, 1000, 0, CD);
    expect(d.fire).toBe(false);
    expect(d.seeded).toBe(true);
    expect(d.nextPrev).toBe(unlock.next);
  });

  it('fires EXACTLY once on a prereq unlock and arms the cooldown', () => {
    const d = constructionCueDecision(unlock.prev, unlock.next, true, 1000, 0, CD);
    expect(d.fire).toBe(true);
    expect(d.readyAt).toBe(1000 + CD);
  });

  it('does NOT fire again within the cooldown even on a fresh unlock', () => {
    // A second unlock at t=2000, cooldown armed until 5000 -> suppressed.
    const d = constructionCueDecision(unlock.prev, unlock.next, true, 2000, 5000, CD);
    expect(d.fire).toBe(false);
    // Snapshot still advances; cooldown untouched.
    expect(d.nextPrev).toBe(unlock.next);
    expect(d.readyAt).toBe(5000);
  });

  it('fires again once the cooldown has elapsed', () => {
    const d = constructionCueDecision(unlock.prev, unlock.next, true, 6000, 5000, CD);
    expect(d.fire).toBe(true);
    expect(d.readyAt).toBe(6000 + CD);
  });

  it('does NOT fire on a non-unlock change (affordability-only / no greyed->available)', () => {
    // Statuses unchanged (affordability is not a status) -> no fire, no cooldown arm.
    const same = snap({ X: 'available' });
    const d = constructionCueDecision(same, same, true, 1000, 0, CD);
    expect(d.fire).toBe(false);
    expect(d.readyAt).toBe(0);
  });
});

describe('muteHotkeyAccepts (cycle-25 P1/P2: chord + help-modal guards)', () => {
  const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...mods,
  });

  it('accepts a plain m/M with the help modal closed', () => {
    expect(muteHotkeyAccepts(key('m'), false)).toBe(true);
    expect(muteHotkeyAccepts(key('M'), false)).toBe(true);
  });

  it('rejects browser/OS chords (Cmd+M minimizes on macOS; Ctrl+M / Alt+M likewise reserved)', () => {
    expect(muteHotkeyAccepts(key('m', { metaKey: true }), false)).toBe(false);
    expect(muteHotkeyAccepts(key('m', { ctrlKey: true }), false)).toBe(false);
    expect(muteHotkeyAccepts(key('m', { altKey: true }), false)).toBe(false);
  });

  it('is swallowed while the ? help modal is open (modal blocks ALL game hotkeys)', () => {
    expect(muteHotkeyAccepts(key('m'), true)).toBe(false);
  });

  it('ignores non-M keys', () => {
    expect(muteHotkeyAccepts(key('n'), false)).toBe(false);
  });

  it('ignores an M typed during IME composition (cycle-28)', () => {
    expect(muteHotkeyAccepts({ ...key('m'), isComposing: true }, false)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// cycle-13 P1: the CSS rule that re-enables pointer events inside the (inert)
// #hud layer must actually MATCH the sidebar element the HUD emits. It used the
// class selector `#hud .sidebar` while hud.ts emits `<div id="sidebar">` and no
// element anywhere carries class="sidebar" — so the whole sidebar subtree
// (including the minimap canvas, whose cursor ADVERTISES click/drag-to-navigate)
// inherited pointer-events:none and its mouse handlers could never fire.
// Static CSS<->DOM consistency lock (tests run in node; no DOM env available).
// ---------------------------------------------------------------------------

describe('HUD pointer-events CSS/DOM consistency (cycle-13 P1: dead minimap navigation)', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const css = readFileSync(path.join(here, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const hudSrc = readFileSync(path.join(here, 'hud.ts'), 'utf8');

  /** Selector list of the single rule that re-enables interaction under #hud. */
  function hudAutoSelectors(): string[] {
    for (const rule of css.match(/[^{}]+\{[^{}]*\}/g) ?? []) {
      const [sel, body] = rule.split('{') as [string, string];
      if (!/pointer-events:\s*auto/.test(body)) continue;
      if (/#hud\s+button/.test(sel)) return sel.split(',').map((s) => s.trim());
    }
    return [];
  }

  it('#hud is inert and exactly one rule re-enables its buttons + sidebar subtree', () => {
    expect(css).toMatch(/#hud\s*\{[^}]*pointer-events:\s*none/);
    expect(hudAutoSelectors().length).toBeGreaterThan(0);
  });

  it('the re-enable rule targets the #sidebar ID the HUD actually emits (not a nonexistent class)', () => {
    // The HUD emits <div id="sidebar"> and nothing in the client carries class="sidebar" —
    // so only an ID selector can match. `.sidebar` (the bug) silently matched nothing and
    // left the minimap canvas (a non-button descendant) unable to receive mousedown/drag.
    expect(hudSrc).toContain('<div id="sidebar">');
    expect(hudSrc).not.toContain('class="sidebar"');
    const sels = hudAutoSelectors();
    expect(sels.some((s) => /^#hud\s+#sidebar$/.test(s)), `selectors: ${sels.join(' | ')}`).toBe(true);
    expect(sels.some((s) => /\.sidebar(\s|$)/.test(s)), 'the unmatched class selector must be gone').toBe(false);
  });

  // cycle-14 P2: every title-tooltip carrier the HUD template emits must be HIT-TESTABLE, or its
  // native tooltip can never render (title tooltips require hover on a pointer-events-receiving
  // element). Buttons are covered by `#hud button`; non-button carriers (the power bar and the
  // BOT tag — topbar SPANS) each need their own pointer-events:auto rule.
  it('every title= carrier in the HUD template is hover-reachable (buttons or an explicit rule)', () => {
    // All id-carrying elements with a title in the hud.ts template string.
    const carriers = [...hudSrc.matchAll(/<(\w+)\s+id="([\w-]+)"[^>]*\btitle="/g)].map((m) => ({
      tag: m[1]!,
      id: m[2]!,
    }));
    expect(carriers.length).toBeGreaterThanOrEqual(3); // power bar, mute, BOT tag
    // Selectors from ANY pointer-events:auto rule scoped under #hud.
    const autoSels: string[] = [];
    for (const rule of css.match(/[^{}]+\{[^{}]*\}/g) ?? []) {
      const [sel, body] = rule.split('{') as [string, string];
      if (!/pointer-events:\s*auto/.test(body)) continue;
      for (const s of sel.split(',')) if (s.includes('#hud')) autoSels.push(s.trim());
    }
    for (const c of carriers) {
      const covered =
        c.tag === 'button' // matched by `#hud button`
        || autoSels.some((s) => s.endsWith(`#${c.id}`)); // explicit per-id re-enable
      expect(covered, `#${c.id} <${c.tag}> carries a title= but no pointer-events:auto path — its tooltip is dead`).toBe(true);
    }
  });

  // cycle-18 P2: the fixed-layer z ladder. The TERMINAL RESULT banner must outrank the transient
  // '?' help modal (with z 220 an open help fully covered the VICTORY!/DEFEAT screen and ate its
  // dismiss button), and the shell menu stays above everything.
  it('surface z-ladder: menu > match-over banner > help modal', () => {
    const zOf = (sel: string): number => {
      for (const rule of css.match(/[^{}]+\{[^{}]*\}/g) ?? []) {
        const [s, body] = rule.split('{') as [string, string];
        if (s.split(',').map((x) => x.trim()).includes(sel)) {
          const m = body.match(/z-index:\s*(\d+)/);
          if (m) return Number(m[1]);
        }
      }
      return NaN;
    };
    const zHelp = zOf('#help-overlay');
    const zBanner = zOf('.match-over');
    const zMenu = zOf('#menu');
    expect(zHelp).toBeGreaterThan(0);
    expect(zBanner).toBeGreaterThan(0);
    expect(zMenu).toBeGreaterThan(0);
    expect(zBanner, 'the VICTORY/DEFEAT banner must cover an open help modal').toBeGreaterThan(zHelp);
    expect(zMenu, 'the shell menu sits above all match surfaces').toBeGreaterThan(zBanner);
  });

});
