import { describe, expect, it } from 'vitest';
import { QueueKind, ProductionItemState } from '@vanguard/sim';
import {
  displayNameOf,
  firstUnmetPrereq,
  resolveSidebarItem,
  clampPct,
  buildProgressPct,
  factoryLabelFor,
  tabLabelFor,
  compareSidebarItems,
  countByType,
  isUnaffordable,
  cameoDimsForFunds,
  SIDEBAR_TABS,
  type SidebarCandidate,
  type SidebarItem,
} from './sidebar.js';

const cand = (over: Partial<SidebarCandidate> = {}): SidebarCandidate => ({
  typeName: 'NAPOWR',
  cost: 800,
  kind: QueueKind.Building,
  isBuilding: true,
  prerequisites: [],
  ...over,
});

describe('DISPLAY_NAMES retail infantry ids (regression: E2 mislabeled Flak Trooper)', () => {
  it('names E2 Conscript and E1 GI per retail rulesmd ids', () => {
    expect(displayNameOf('E2')).toBe('Conscript');
    expect(displayNameOf('E1')).toBe('GI');
  });
});

describe('firstUnmetPrereq', () => {
  it('returns undefined when all AND-terms are satisfied', () => {
    expect(firstUnmetPrereq([['NACNST']], new Set(['NACNST']))).toBeUndefined();
    expect(firstUnmetPrereq([], new Set())).toBeUndefined();
  });

  it('names the first unmet term as its OR-alternatives joined by " or " (friendly names)', () => {
    // term1 satisfied, term2 (NAPOWR or NAAPWR) not owned. NAPOWR maps to 'Tesla Reactor'; NAAPWR
    // has no slice display name and is dropped, so the tooltip collapses to just the known one.
    const out = firstUnmetPrereq([['NACNST'], ['NAPOWR', 'NAAPWR']], new Set(['NACNST']));
    expect(out).toBe('Tesla Reactor');
  });

  it('is case-insensitive against the owned set', () => {
    expect(firstUnmetPrereq([['nacnst']], new Set(['NACNST']))).toBeUndefined();
  });

  it('maps raw INI tokens to friendly display names (no code leak in the tooltip)', () => {
    // The bug: the tooltip joined RAW tokens ('Requires GAPOWR or NAPOWR or NANRCT or YAPOWR').
    // Alias tokens with no display name in the slice are DROPPED; the known one collapses to copy.
    const out = firstUnmetPrereq([['GAPOWR', 'NAPOWR', 'NANRCT', 'YAPOWR']], new Set());
    expect(out).toBe('Tesla Reactor or Nuclear Reactor');
    expect(out).not.toContain('NAPOWR');
    expect(out).not.toContain('GAPOWR');
  });

  it('collapses a single known power-plant alias to just its name', () => {
    expect(firstUnmetPrereq([['GAPOWR', 'NAPOWR']], new Set())).toBe('Tesla Reactor');
  });

  it('falls back to raw codes only when NO alternative is a known type (never blank)', () => {
    // An unmet term whose every alias is unknown keeps the uppercased codes so the tooltip
    // is never empty — but a known token would have replaced them.
    expect(firstUnmetPrereq([['FOOBAR', 'BAZQUX']], new Set())).toBe('FOOBAR or BAZQUX');
  });
});

describe('resolveSidebarItem', () => {
  const owned = new Set(['NACNST']);

  it('marks a fully-buildable item available', () => {
    const item = resolveSidebarItem(cand(), owned, true, {}, 'a Construction Yard');
    expect(item.status).toBe('available');
    expect(item.disabledReason).toBeUndefined();
    expect(item.progress).toBe(0);
  });

  it('greys an item with an unmet prereq and names it', () => {
    const item = resolveSidebarItem(
      cand({ typeName: 'NAWEAP', prerequisites: [['NAREFN']] }),
      owned,
      true,
      {},
      'a Construction Yard',
    );
    expect(item.status).toBe('greyed');
    expect(item.disabledReason).toBe('Requires Ore Refinery');
  });

  it('greys an item with prereqs met but no factory, naming the factory', () => {
    const item = resolveSidebarItem(
      cand({ typeName: 'HTNK', kind: QueueKind.Vehicle, isBuilding: false }),
      owned,
      false,
      {},
      'a War Factory',
    );
    expect(item.status).toBe('greyed');
    expect(item.disabledReason).toBe('Needs a War Factory');
  });

  it('prefers prereq reason over factory reason when both fail', () => {
    const item = resolveSidebarItem(
      cand({ typeName: 'HTNK', prerequisites: [['NAWEAP']] }),
      owned,
      false,
      {},
      'a War Factory',
    );
    expect(item.disabledReason).toBe('Requires War Factory');
  });

  it('reports producing with progress when the item is the charging queue front', () => {
    const item = resolveSidebarItem(
      cand(),
      owned,
      true,
      { typeName: 'NAPOWR', state: ProductionItemState.Building, pct: 42 },
      'a Construction Yard',
    );
    expect(item.status).toBe('producing');
    expect(item.progress).toBe(42);
  });

  it('reports ready (100%) when the queue front for this BUILDING type is Ready (click-to-place cue)', () => {
    const item = resolveSidebarItem(
      cand(),
      owned,
      true,
      { typeName: 'NAPOWR', state: ProductionItemState.Ready, pct: 100 },
      'a Construction Yard',
    );
    expect(item.status).toBe('ready');
    expect(item.progress).toBe(100);
  });

  it('a Ready UNIT (blocked exit) reports producing@100, NOT the building-only ready cue', () => {
    // A finished unit sits in Ready when its factory exit is blocked/destroyed. It has no placement
    // affordance, so it must NOT show the green "READY / click-to-place" cue — it stays producing.
    const item = resolveSidebarItem(
      cand({ typeName: 'HTNK', kind: QueueKind.Vehicle, isBuilding: false }),
      owned,
      true,
      { typeName: 'HTNK', state: ProductionItemState.Ready, pct: 100 },
      'a War Factory',
    );
    expect(item.status).toBe('producing'); // not 'ready'
    expect(item.progress).toBe(100);
  });

  it('reports ONHOLD with FROZEN progress when the front for this type is OnHold (paused build)', () => {
    // A funds/power/factory stall pauses the front (state OnHold). The cameo reads 'onhold' — NOT
    // producing — carrying its frozen charged pct so the clock shows a static partial sweep.
    const item = resolveSidebarItem(
      cand(),
      owned,
      true,
      { typeName: 'NAPOWR', state: ProductionItemState.OnHold, pct: 37 },
      'a Construction Yard',
    );
    expect(item.status).toBe('onhold');
    expect(item.progress).toBe(37);
  });

  it('queue-front state wins even if a prereq later became unmet', () => {
    const item = resolveSidebarItem(
      cand({ prerequisites: [['NACNST']] }),
      new Set(), // prereq no longer owned
      true,
      { typeName: 'NAPOWR', state: ProductionItemState.Building, pct: 10 },
      'a Construction Yard',
    );
    expect(item.status).toBe('producing');
  });

  it('does not match a different front item (only the front of THIS type produces)', () => {
    const item = resolveSidebarItem(
      cand(),
      owned,
      true,
      { typeName: 'NAREFN', state: ProductionItemState.Building, pct: 50 },
      'a Construction Yard',
    );
    expect(item.status).toBe('available');
  });

  it('greys OTHER building cameos "Busy" while the structure queue is occupied (cap 1)', () => {
    // A different building is already in the structure queue (front = NAREFN). This candidate
    // (NAPOWR) is not the front, prereqs met, factory live — but the one-building-at-a-time cap
    // greys it: a StartProduction would be rejected queue-full.
    const item = resolveSidebarItem(
      cand({ typeName: 'NAPOWR' }),
      owned,
      true,
      { typeName: 'NAREFN', state: ProductionItemState.Building, pct: 50 },
      'a Construction Yard',
      { structureQueueBusy: true },
    );
    expect(item.status).toBe('greyed');
    expect(item.disabledReason).toBe('Busy');
  });

  it('does not grey the structure that IS building (front wins over the busy cap)', () => {
    const item = resolveSidebarItem(
      cand({ typeName: 'NAPOWR' }),
      owned,
      true,
      { typeName: 'NAPOWR', state: ProductionItemState.Building, pct: 30 },
      'a Construction Yard',
      { structureQueueBusy: true },
    );
    expect(item.status).toBe('producing');
    expect(item.progress).toBe(30);
  });

  it('does not apply the busy cap to UNIT cameos (only structures cap at 1)', () => {
    const item = resolveSidebarItem(
      cand({ typeName: 'HTNK', kind: QueueKind.Vehicle, isBuilding: false }),
      owned,
      true,
      {},
      'a War Factory',
      { structureQueueBusy: true },
    );
    expect(item.status).toBe('available');
  });
});

describe('countByType', () => {
  it('counts queued type names case-insensitively (badge source)', () => {
    const m = countByType(['HTNK', 'HTNK', 'htnk', 'E1']);
    expect(m.get('HTNK')).toBe(3);
    expect(m.get('E1')).toBe(1);
  });

  it('is empty for an empty queue', () => {
    expect(countByType([]).size).toBe(0);
  });
});

describe('isUnaffordable', () => {
  it('is true only when cost exceeds credits', () => {
    expect(isUnaffordable(900, 500)).toBe(true);
    expect(isUnaffordable(900, 900)).toBe(false); // exactly affordable
    expect(isUnaffordable(900, 1000)).toBe(false);
  });
});

describe('cameoDimsForFunds (unaffordable dim applies ONLY to an available cameo)', () => {
  it('dims an AVAILABLE cameo you cannot afford', () => {
    expect(cameoDimsForFunds('available', 900, 500)).toBe(true);
    expect(cameoDimsForFunds('available', 900, 900)).toBe(false); // affordable
  });
  it('never dims an already-PAID cameo (producing/onhold/ready) even when short on cash', () => {
    // Cost far exceeds credits, but these are already paid — dimming would fight their own cues.
    for (const s of ['producing', 'onhold', 'ready'] as const) {
      expect(cameoDimsForFunds(s, 2000, 0), `${s} must not dim for funds`).toBe(false);
    }
  });
  it('never dims a greyed cameo (its own prereq/factory reason dominates)', () => {
    expect(cameoDimsForFunds('greyed', 2000, 0)).toBe(false);
  });
});

describe('clampPct', () => {
  it('clamps and rounds into 0..100', () => {
    expect(clampPct(-5)).toBe(0);
    expect(clampPct(0)).toBe(0);
    expect(clampPct(42.6)).toBe(43);
    expect(clampPct(150)).toBe(100);
    expect(clampPct(NaN)).toBe(0);
  });
});

describe('buildProgressPct (TIME-based build clock, P1-2)', () => {
  it('is charged / (charged + ticksRemaining)', () => {
    // Half done: 45 of 90 build ticks.
    expect(buildProgressPct(45, 45)).toBe(50);
    // A quarter done.
    expect(buildProgressPct(25, 75)).toBe(25);
    // Just started.
    expect(buildProgressPct(0, 90)).toBe(0);
  });

  it('does NOT pin at 100 while build ticks remain (the factory-death overpay case)', () => {
    // Repro of the credits-clock bug: after a same-kind factory dies mid-build the overpay-clamped
    // completion charge zeroes remainingCost early. With a credits clock the cameo would read 100
    // while ~15 build ticks are still owed. The TIME clock stays < 100 until ticksRemaining hits 0.
    expect(buildProgressPct(100, 15)).toBeLessThan(100);
    expect(buildProgressPct(100, 15)).toBe(86); // 100/115 -> 86.9 -> floor 86 (never rounds up to 100)
    expect(buildProgressPct(100, 1)).toBe(99); // one tick left is still not done
  });

  it('reaches 100 only when time-complete (ticksRemaining 0)', () => {
    expect(buildProgressPct(90, 0)).toBe(100);
    expect(buildProgressPct(1, 0)).toBe(100);
  });

  it('never rounds a near-done build UP to 100 while a tick remains (would falsely imply Ready)', () => {
    // 453/454 = 99.78 — round() would say 100 (Ready), floor keeps it at 99.
    expect(buildProgressPct(453, 1)).toBe(99);
  });

  it('returns 0 for a 0/0 item (Ready is special-cased upstream) — never divides by zero', () => {
    expect(buildProgressPct(0, 0)).toBe(0);
  });

  it('treats negative fields as 0 (defensive)', () => {
    expect(buildProgressPct(-5, 90)).toBe(0);
    expect(buildProgressPct(45, -5)).toBe(100); // ticksRemaining floored to 0 -> time-complete
  });
});

describe('labels + tabs', () => {
  it('names factories per queue kind', () => {
    expect(factoryLabelFor(QueueKind.Building)).toMatch(/Construction Yard/);
    // Defenses are con-yard gated too, so they name the Construction Yard as the missing factory.
    expect(factoryLabelFor(QueueKind.Defense)).toMatch(/Construction Yard/);
    expect(factoryLabelFor(QueueKind.Infantry)).toMatch(/Barracks/);
    expect(factoryLabelFor(QueueKind.Vehicle)).toMatch(/War Factory/);
  });

  it('names tabs per queue kind (retail Buildings/Defense/Infantry/Units)', () => {
    expect(tabLabelFor(QueueKind.Building)).toBe('Build');
    expect(tabLabelFor(QueueKind.Defense)).toBe('Defense');
    expect(tabLabelFor(QueueKind.Infantry)).toBe('Infantry');
    expect(tabLabelFor(QueueKind.Vehicle)).toBe('Units');
  });

  it('exposes the FOUR tabs in Buildings/Defense/Infantry/Units order', () => {
    expect(SIDEBAR_TABS).toEqual([
      QueueKind.Building,
      QueueKind.Defense,
      QueueKind.Infantry,
      QueueKind.Vehicle,
    ]);
  });
});

describe('compareSidebarItems (TechLevel asc, then INI declaration order)', () => {
  const mk = (over: Partial<SidebarItem>): SidebarItem => ({
    typeName: 'X', cost: 100, kind: QueueKind.Building, isBuilding: true, status: 'available',
    progress: 0, techLevel: 1, iniIndex: 0, ...over,
  });

  it('orders by techLevel ascending FIRST (a low-tech item sorts above a high-tech one)', () => {
    const lowTech = mk({ typeName: 'A', techLevel: 1, iniIndex: 9, cost: 2000 });
    const highTech = mk({ typeName: 'B', techLevel: 5, iniIndex: 0, cost: 100 });
    // Tech dominates: cheaper/earlier-INI does NOT override a lower tech level.
    expect(compareSidebarItems(lowTech, highTech)).toBeLessThan(0);
  });

  it('breaks a techLevel tie by INI declaration order (iniIndex), NOT cost or name', () => {
    const earlier = mk({ typeName: 'Z', techLevel: 2, iniIndex: 1, cost: 2000 });
    const later = mk({ typeName: 'A', techLevel: 2, iniIndex: 4, cost: 100 });
    expect(compareSidebarItems(earlier, later)).toBeLessThan(0);
  });

  it('order is STABLE — never keyed on status (a status change must not reshuffle)', () => {
    // Same tech + INI ordering regardless of status. Flip status on either side: sign unchanged.
    const a = mk({ typeName: 'A', techLevel: 1, iniIndex: 0, status: 'available' });
    const b = mk({ typeName: 'B', techLevel: 1, iniIndex: 1, status: 'greyed' });
    expect(compareSidebarItems(a, b)).toBeLessThan(0);
    const aProducing = mk({ typeName: 'A', techLevel: 1, iniIndex: 0, status: 'producing' });
    const bReady = mk({ typeName: 'B', techLevel: 1, iniIndex: 1, status: 'ready' });
    expect(compareSidebarItems(aProducing, bReady)).toBeLessThan(0);
    // onhold status must not reshuffle either.
    const aOnhold = mk({ typeName: 'A', techLevel: 1, iniIndex: 0, status: 'onhold' });
    expect(compareSidebarItems(aOnhold, b)).toBeLessThan(0);
  });

  it('defaults a missing techLevel/iniIndex to 0 (never NaN-sorts)', () => {
    const noKeys = mk({ typeName: 'A' }); // techLevel/iniIndex OMITTED (exactOptionalPropertyTypes)
    const tech1 = mk({ typeName: 'B', techLevel: 1, iniIndex: 0 });
    // techLevel undefined -> 0, sorts above tech1.
    expect(compareSidebarItems(noKeys, tech1)).toBeLessThan(0);
  });

  it('produces the retail BUILD-tab order NAPOWR, NAREFN, NAWEAP, NAHAND, NARADR', () => {
    // All BuildLevel-1 structures declared in this INI order; iniIndex reflects declaration.
    const build = [
      mk({ typeName: 'NAPOWR', techLevel: 1, iniIndex: 0 }),
      mk({ typeName: 'NARADR', techLevel: 1, iniIndex: 4 }),
      mk({ typeName: 'NAWEAP', techLevel: 1, iniIndex: 2 }),
      mk({ typeName: 'NAREFN', techLevel: 1, iniIndex: 1 }),
      mk({ typeName: 'NAHAND', techLevel: 1, iniIndex: 3 }),
    ];
    build.sort(compareSidebarItems);
    expect(build.map((i) => i.typeName)).toEqual(['NAPOWR', 'NAREFN', 'NAWEAP', 'NAHAND', 'NARADR']);
  });

  it('produces the retail UNITS-tab order HARV, HTNK', () => {
    const units = [
      mk({ typeName: 'HTNK', isBuilding: false, techLevel: 1, iniIndex: 3 }),
      mk({ typeName: 'HARV', isBuilding: false, techLevel: 1, iniIndex: 1 }),
    ];
    units.sort(compareSidebarItems);
    expect(units.map((i) => i.typeName)).toEqual(['HARV', 'HTNK']);
  });
});
