// matchEndReal.integration.test.ts — HARD beats EASY on REAL Dustbowl (RA2_DIR-gated).
// ============================================================================
// The real-data sibling of matchEnd.decisive.test.ts, added with the WAVE PROGRESS KEEPALIVE
// fix (squadManager.ts): attack waves used to dissolve after a FIXED WAVE_LIFETIME_TICKS=600
// regardless of progress, and on real maps a base-to-base crossing takes well over 600 ticks —
// so every wave dissolved mid-march and a hard bot could never finish an outmatched opponent.
// The synthetic matchEnd.decisive map is small enough (64x64, ~38-cell crossing) that it never
// tripped the fixed lifetime; THIS test proves decisiveness where the bug actually bit: real
// Dustbowl terrain (real passability, tree-blocked routes, real ore), real rules, real aimd
// task forces, HARD (P0) vs EASY (P1).
//
// Setup mirrors selfPlayReal.integration.test.ts (same extraction pipeline, same tree-clear
// spawn column and BuildSpeed tuning — see that file's header for the spawn-choice rationale);
// the assertion mirrors matchEnd.decisive.test.ts (MatchOver latches, the HARD bot wins). It
// runs a single match (no determinism double-run — the synthetic decisive test owns that
// guard) and skips cleanly when RA2_DIR is unset.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni, MixFile, Vfs, RulesDb, AiDb, MapFile } from '@vanguard/formats';
import {
  createWorld,
  advance,
  OrderKind,
  Terrain,
  deployAnchorFor,
  withOrderIndices,
  type World,
  type SimGameRules,
} from '@vanguard/sim';

import { toSimRules } from '../toSimRules.js';
import { toSimMap, type SimMapResult } from '../toSimMap.js';
import { createBot, type Bot } from './bot.js';

const RA2_DIR = process.env.RA2_DIR;

/**
 * Upper bound on match length. A HARD-vs-EASY match on real Dustbowl decides around tick
 * ~8000-12000 with the wave keepalive in place (the crossing alone is ~1300-1400 ticks, so a
 * couple of waves plus base demolition dominate the budget); 25000 leaves ample headroom while
 * still failing loudly if waves ever lose the ability to reach and finish the enemy base again.
 */
const MAX_TICKS = 25000;
const STARTING_CREDITS = 30000;
/** Faster-than-retail BuildSpeed so the build-out completes in-window (as selfPlayReal). */
const BUILD_SPEED_FX = Math.round(0.12 * 65536);
/** The proven tree-clear spawn column from selfPlayReal (see its header note). */
const P0_SPAWN = { x: 57, y: 26 }; // HARD (expected winner)
const P1_SPAWN = { x: 57, y: 58 }; // EASY (expected loser)
const P0_SEED = 0x51501;
const P1_SEED = 0x51502;

function loadFile(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** Mount ra2md.mix → localmd.mix and open a packaged INI (rulesmd/artmd/aimd). */
function openIni(name: string): ReturnType<typeof parseIni> {
  const ra2md = MixFile.parse(loadFile('ra2md.mix'));
  const vfs = new Vfs();
  vfs.mount(ra2md);
  vfs.mountNested(ra2md, 'localmd.mix');
  const bytes = vfs.openFile(name);
  expect(bytes, `missing ${name}`).toBeDefined();
  return parseIni(bytes!);
}

function realRules(): SimGameRules {
  const rules = openIni('rulesmd.ini');
  const art = openIni('artmd.ini');
  const db = RulesDb.build(rules, art);
  const sim = toSimRules(db, rules);
  return { ...sim, general: { ...sim.general, buildSpeedFx: BUILD_SPEED_FX } };
}

function realAiDb(): AiDb {
  return AiDb.build(openIni('aimd.ini'));
}

function realMap(): SimMapResult {
  return toSimMap(MapFile.fromPackage(loadFile('Dustbowl.mmx'), 'dustbowl'));
}

/** Nearest cell to (cx,cy) whose Con-Yard deploy footprint is Clear (as selfPlayReal). */
function deployableCell(map: SimMapResult, rules: SimGameRules, cx: number, cy: number): { x: number; y: number } {
  const fnd = rules.buildings.get('NACNST')?.foundation ?? { w: 4, h: 4 };
  const clearFoot = (ax: number, ay: number): boolean => {
    for (let dy = 0; dy < fnd.h; dy++) {
      for (let dx = 0; dx < fnd.w; dx++) {
        const x = ax + dx;
        const y = ay + dy;
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
        if (map.map.cells[y * map.width + x] !== Terrain.Clear) return false;
      }
    }
    return true;
  };
  const fits = (mx: number, my: number): boolean => {
    const a = deployAnchorFor(mx, my, fnd.w, fnd.h);
    return clearFoot(a.x, a.y);
  };
  if (fits(cx, cy)) return { x: cx, y: cy };
  for (let d = 1; d < 40; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        if (fits(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
      }
    }
  }
  return { x: cx, y: cy };
}

describe.skipIf(!RA2_DIR)('match end (real RA2/YR install): HARD vs EASY on Dustbowl decides', () => {
  it(`the HARD bot beats the EASY bot on real Dustbowl within ${MAX_TICKS} ticks`, () => {
    const rules = realRules();
    const aiDb = realAiDb();
    const map = realMap();
    const s0 = deployableCell(map, rules, P0_SPAWN.x, P0_SPAWN.y);
    const s1 = deployableCell(map, rules, P1_SPAWN.x, P1_SPAWN.y);

    const world: World = createWorld({
      map: map.map,
      seed: 0x5150,
      playerCount: 2,
      startingCredits: STARTING_CREDITS,
      rules,
      oreByCell: map.oreByCell,
    });
    const mcvHp = rules.units.get('SMCV')?.strength ?? 1000;
    advance(
      world,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: s0.x, cellY: s0.y, facing: 0, hp: mcvHp },
        { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: s1.x, cellY: s1.y, facing: 32768, hp: mcvHp },
      ]),
    );

    const b0: Bot = createBot({ playerIndex: 0, seed: P0_SEED, rules, aiDb, aiProfile: 'hard' });
    const b1: Bot = createBot({ playerIndex: 1, seed: P1_SEED, rules, aiDb, aiProfile: 'easy' });

    let endTick = -1;
    for (let t = 0; t < MAX_TICKS && endTick < 0; t++) {
      const o0 = b0.onTick(world);
      const o1 = b1.onTick(world);
      advance(world, [...o0, ...o1]);
      if (world.game.global.matchOver) endTick = t;
    }
    console.log(`MATCHEND_REAL: endTick=${endTick} winner=${world.game.global.winner}`);

    // The match must actually DECIDE on the real map. Pre-keepalive, waves dissolved mid-march
    // (crossing > WAVE_LIFETIME_TICKS), the hard bot never broke the easy base, and this timed
    // out with matchOver=false.
    expect(world.game.global.matchOver, `match decided within ${MAX_TICKS} ticks (endTick=${endTick})`).toBe(true);
    // And the stronger side wins it.
    expect(world.game.global.winner, 'the HARD bot (P0) is the winner').toBe(0);
  });
});
