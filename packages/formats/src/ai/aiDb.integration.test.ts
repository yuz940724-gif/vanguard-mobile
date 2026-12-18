import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni } from '../ini/iniFile.js';
import { MixFile } from '../mix/mixFile.js';
import { Vfs } from '../mix/vfs.js';
import { AiDb, resolveTaskForcesFor } from './aiDb.js';

const RA2_DIR = process.env.RA2_DIR;

function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Build the AI database from the real retail aimd.ini, extracted purely
 * in-memory from ra2md.mix -> localmd.mix (never copied into the repo), exactly
 * as the rules integration test extracts rulesmd.ini/artmd.ini. All asserted
 * values are stable facts of the vanilla YR AI data, verified by
 * extract-then-log before hard-coding.
 */
function buildRealAiDb(): AiDb {
  const ra2md = MixFile.parse(loadMix('ra2md.mix'));
  const vfs = new Vfs();
  vfs.mount(ra2md);
  vfs.mountNested(ra2md, 'localmd.mix');
  const aiBytes = vfs.openFile('aimd.ini');
  expect(aiBytes).toBeDefined();
  return AiDb.build(parseIni(aiBytes!));
}

/**
 * The Soviet v1 skirmish slice's UNIT set (mirrors @vanguard/game SOVIET_SLICE
 * units; formats must not depend on the game package, so the ids are inlined).
 * TaskForces are compositions of units, so only unit ids gate usability.
 */
const SOVIET_SLICE_UNITS = new Set(['SMCV', 'HARV', 'HTNK', 'E2']);

describe.skipIf(!RA2_DIR)('AiDb integration (real RA2/YR install)', () => {
  it('parses the three registries with plausible retail counts', () => {
    const db = buildRealAiDb();
    // Golden counts observed from retail YR aimd.ini.
    expect(db.taskForceCount).toBe(132);
    expect(db.scriptCount).toBe(88);
    expect(db.teamTypeCount).toBe(163);
    // Hundreds of TaskForces across the whole registry surface (loose bounds so
    // the test survives minor data variants).
    expect(db.taskForceCount).toBeGreaterThan(100);
    expect(db.scriptCount).toBeGreaterThan(50);
    expect(db.teamTypeCount).toBeGreaterThan(100);
  });

  it('freezes real Soviet TaskForces containing HTNK / E2', () => {
    const db = buildRealAiDb();

    // "6 Rhino Tanks" — a pure-HTNK Soviet armor force.
    const sixRhino = db.getTaskForce('0ACDADEC-G')!;
    expect(sixRhino.name).toBe('6 Rhino Tanks');
    expect(sixRhino.units).toEqual([{ count: 6, typeId: 'HTNK' }]);

    // "2 Rhino" — the small Soviet armor team force.
    const twoRhino = db.getTaskForce('0C1510CC-G')!;
    expect(twoRhino.name).toBe('2 Rhino');
    expect(twoRhino.units).toEqual([{ count: 2, typeId: 'HTNK' }]);

    // "8 Conscripts" — a pure-E2 Soviet infantry force.
    const eightConscript = db.getTaskForce('0CD9CF1C-G')!;
    expect(eightConscript.name).toBe('8 Conscripts');
    expect(eightConscript.units).toEqual([{ count: 8, typeId: 'E2' }]);

    // "10 Conscripts".
    const tenConscript = db.getTaskForce('0D081B0C-G')!;
    expect(tenConscript.name).toBe('10 Conscripts');
    expect(tenConscript.units).toEqual([{ count: 10, typeId: 'E2' }]);
  });

  it('resolves a real Soviet TeamType to its TaskForce + Script', () => {
    const db = buildRealAiDb();
    // "Soviet Armor Hard" -> "5 Rhino, 2 Flak" TaskForce, general-attack script.
    const armorHard = [...db.allTeamTypes()].find((t) => t.name === 'Soviet Armor Hard');
    expect(armorHard).toBeDefined();
    const resolved = db.resolveTeam(armorHard!.id)!;
    expect(resolved.taskForce).toBeDefined();
    expect(resolved.script).toBeDefined();
    // Its TaskForce includes Rhino tanks.
    expect(resolved.taskForce!.units.some((u) => u.typeId === 'HTNK')).toBe(true);
  });

  it('resolveTaskForcesFor(SOVIET_SLICE units) yields a non-empty usable list of real compositions', () => {
    const db = buildRealAiDb();
    const { usable, dropped } = resolveTaskForcesFor(db, SOVIET_SLICE_UNITS);

    // A real, non-empty set of buildable vanilla Soviet compositions.
    expect(usable.length).toBeGreaterThan(0);

    // Every usable force is buildable purely from the slice's units.
    for (const tf of usable) {
      for (const u of tf.units) {
        expect(SOVIET_SLICE_UNITS.has(u.typeId.toUpperCase())).toBe(true);
      }
    }

    // The frozen pure-HTNK / pure-E2 forces are among the usable results.
    const usableIds = new Set(usable.map((t) => t.id));
    expect(usableIds.has('0ACDADEC-G')).toBe(true); // 6 Rhino Tanks
    expect(usableIds.has('0CD9CF1C-G')).toBe(true); // 8 Conscripts

    // The vast majority of retail forces reference units outside the tiny slice,
    // so most are dropped — each with a reason.
    expect(dropped.length).toBeGreaterThan(usable.length);
    for (const d of dropped) expect(d.kind).toBe('dropped-taskforce');
    // A mixed force needing a non-slice unit is dropped, named by the first such
    // unit. "5 Rhino, 2 Flak" is `0=2,HTK` (Flak Track) then `1=5,HTNK`; HTK is
    // outside the slice, so it is the reported blocker.
    const armorHardTf = dropped.find((d) => d.from === '0ACDC72C-G'); // "5 Rhino, 2 Flak"
    expect(armorHardTf).toBeDefined();
    expect(armorHardTf!.ref).toBe('HTK');
  });

  it('tolerates dangling references across the real file, recording them non-fatally', () => {
    const db = buildRealAiDb();
    // Whatever aimd.ini's internal ref hygiene, we never throw and only record
    // recognised, non-fatal categories.
    for (const d of db.diagnostics) {
      expect([
        'unknown-taskforce',
        'unknown-script',
        'missing-section',
        'malformed-entry',
        'dropped-taskforce',
      ]).toContain(d.kind);
    }
  });
});
