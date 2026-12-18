import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni } from '../ini/iniFile.js';
import { MixFile } from '../mix/mixFile.js';
import { Vfs } from '../mix/vfs.js';
import { RulesDb } from './rulesDb.js';
import type { BuildingType } from './types.js';

const RA2_DIR = process.env.RA2_DIR;

function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Build the full typed database from the real retail rulesmd.ini + artmd.ini,
 * extracted purely in-memory from ra2md.mix -> localmd.mix (never copied into
 * the repo). All asserted values are stable facts of the vanilla YR game data,
 * verified by extracting-then-logging the parsed output before hard-coding.
 */
function buildRealDb(): RulesDb {
  const ra2md = MixFile.parse(loadMix('ra2md.mix'));
  const vfs = new Vfs();
  vfs.mount(ra2md);
  vfs.mountNested(ra2md, 'localmd.mix');
  const rulesBytes = vfs.openFile('rulesmd.ini');
  const artBytes = vfs.openFile('artmd.ini');
  expect(rulesBytes).toBeDefined();
  expect(artBytes).toBeDefined();
  return RulesDb.build(parseIni(rulesBytes!), parseIni(artBytes!));
}

describe.skipIf(!RA2_DIR)('RulesDb integration (real RA2/YR install)', () => {
  it('parses TypeList registries with plausible counts', () => {
    const db = buildRealDb();
    // Golden counts observed from retail YR data.
    expect(db.typeLists.vehicles.length).toBe(80);
    expect(db.typeLists.infantry.length).toBe(65);
    expect(db.typeLists.buildings.length).toBe(402);
    expect(db.typeLists.aircraft.length).toBe(12);
    expect(db.typeLists.superWeapons.length).toBe(12);
    expect(db.typeLists.countries.length).toBe(14);
    expect(db.typeLists.sides.length).toBe(5);
    // Loose lower bounds so the test survives minor data variants.
    expect(db.typeLists.vehicles.length).toBeGreaterThan(50);
    expect(db.typeLists.buildings.length).toBeGreaterThan(100);
  });

  it('parses the full weapon/warhead/projectile graph with plausible counts', () => {
    const db = buildRealDb();
    expect(db.technoCount).toBe(553);
    expect(db.weaponCount).toBe(115);
    expect(db.warheadCount).toBe(71);
    expect(db.projectileCount).toBe(35);
    // Bounds.
    expect(db.technoCount).toBeGreaterThan(400);
    expect(db.warheadCount).toBeGreaterThan(50);
    expect(db.projectileCount).toBeGreaterThan(20);
  });

  it('[VehicleTypes] contains HTNK with its golden stats', () => {
    const db = buildRealDb();
    expect(db.typeLists.vehicles).toContain('HTNK');
    const htnk = db.getTechno('HTNK')!;
    expect(htnk.kind).toBe('vehicle');
    expect(htnk.cost).toBe(900);
    expect(htnk.strength).toBe(400);
    expect(htnk.armor).toBe('heavy');
    expect(htnk.techLevel).toBe(2);
    expect(htnk.speed).toBe(6);
    expect(htnk.primary).toBe('120mm');
  });

  it('E2 (Conscript) has golden stats', () => {
    const db = buildRealDb();
    const e2 = db.getTechno('E2')!;
    expect(e2.kind).toBe('infantry');
    expect(e2.cost).toBe(100);
    expect(e2.strength).toBe(125);
    expect(e2.armor).toBe('flak');
    expect(e2.primary).toBe('M1Carbine');
  });

  it('resolves HTNK primary chain weapon -> warhead -> projectile', () => {
    const db = buildRealDb();
    const chain = db.resolveTechno('HTNK')!;
    expect(chain.weapon!.id).toBe('120mm');
    expect(chain.warhead!.id).toBe('AP');
    expect(chain.projectile!.id).toBe('Cannon');
    // 120mm has a fractional cell Range (5.75) -> 1472 leptons.
    expect(chain.weapon!.range).toBe(1472);
    expect(chain.weapon!.damage).toBe(90);
  });

  it('reads building Power and artmd Foundation footprints', () => {
    const db = buildRealDb();
    const napowr = db.getTechno('NAPOWR') as BuildingType;
    expect(napowr.kind).toBe('building');
    expect(napowr.power).toBe(150);
    // Tesla Reactor footprint is 3x2.
    expect(napowr.foundationWidth).toBe(3);
    expect(napowr.foundationHeight).toBe(2);

    const cnst = db.getTechno('GACNST') as BuildingType;
    expect(cnst.cost).toBe(3000);
    // Construction Yard is 4x4.
    expect(cnst.foundationWidth).toBe(4);
    expect(cnst.foundationHeight).toBe(4);
  });

  it('parses [General] constants as exact fixed-point / typed values', () => {
    const db = buildRealDb();
    // BuildSpeed=.7 -> floor(0.7 * 65536) = 45875, no float involved.
    expect(db.general.buildSpeed).toBe(45875);
    // RefundPercent=50% -> 50.
    expect(db.general.refundPercent).toBe(50);
    expect(db.general.tiberiumGrows).toBe(true);
    expect(db.general.baseUnit).toBe('AMCV');
    expect(db.general.harvesterUnit).toBe('HARV');
    // Prerequisite alias groups exist and expand real ids.
    expect(db.general.prerequisiteAliases.has('power')).toBe(true);
    expect(db.general.prerequisiteAliases.get('power')!.length).toBeGreaterThan(0);
  });

  it('tolerates dangling references, recording them below a sane bound', () => {
    const db = buildRealDb();
    // Vanilla registers a few type-list ids that have no section (leftover
    // data). We record, never throw. Observed: 6 diagnostics, all unknown-type.
    expect(db.diagnostics.length).toBeGreaterThan(0);
    expect(db.diagnostics.length).toBeLessThan(50);
    // Every diagnostic is a recognised, non-fatal category.
    for (const d of db.diagnostics) {
      expect([
        'unknown-weapon',
        'unknown-warhead',
        'unknown-projectile',
        'unknown-type',
        'malformed-verses',
        'missing-section',
      ]).toContain(d.kind);
    }
    // `none`/`<none>` weapon slots must NOT be reported as dangling.
    expect(db.diagnostics.some((d) => d.ref.trim().toLowerCase() === 'none')).toBe(false);
  });
});
