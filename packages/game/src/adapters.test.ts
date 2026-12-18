import { describe, it, expect } from 'vitest';
import { parseIni, RulesDb } from '@vanguard/formats';
import { getBuildingDef, getUnitDef } from '@vanguard/sim';
import { toSimRules } from './toSimRules.js';

// Synthetic (no install) coverage: a tiny rulesmd fixture exercising the field
// mapping, factory-kind classification, refinery detection, and DNF prerequisite
// reconstruction without needing RA2_DIR. The integration tests assert the same
// paths against real retail data.

const RULES = `
[General]
BuildSpeed=.75
RefundPercent=40%
GrowthRate=4
TiberiumGrows=yes
BaseUnit=AMCV
HarvesterUnit=HARV
PrerequisitePower=NAPOWR,GAPOWR
PrerequisiteProc=NAREFN

[BuildingTypes]
0=NACNST
1=NAPOWR
2=NAREFN
3=NAWEAP
4=NAHAND

[VehicleTypes]
0=HARV
1=HTNK

[InfantryTypes]
0=E2

[NACNST]
Cost=3600
Strength=1150
Power=0
Factory=BuildingType
Owner=Russians
BaseNormal=yes

[NAPOWR]
Cost=750
Strength=850
Power=180
BuildCat=Power
Prerequisite=NACNST
Owner=Russians

[NAREFN]
Cost=2600
Strength=1200
Power=-60
Storage=240
BuildCat=Resource
Prerequisite=POWER,NACNST
Owner=Russians

[NAWEAP]
Cost=2400
Strength=1100
Power=-30
Factory=UnitType
WeaponsFactory=yes
Prerequisite=PROC,NACNST
Owner=Russians

[NAHAND]
Cost=550
Strength=450
Power=-10
Factory=InfantryType
Prerequisite=POWER,NACNST
Owner=Russians

[HARV]
Cost=1750
Strength=1300
Speed=5
Harvester=yes
Storage=30
Prerequisite=NAWEAP,PROC
Owner=Russians

[HTNK]
Cost=1150
Strength=450
Speed=7
Prerequisite=NAWEAP
Owner=Russians

[E2]
Cost=140
Strength=160
Speed=5
Prerequisite=NAHAND
Owner=Russians
`;

function build() {
  const ini = parseIni(RULES);
  const db = RulesDb.build(ini);
  return { ini, sim: toSimRules(db, ini, { include: ['NACNST', 'NAPOWR', 'NAREFN', 'NAWEAP', 'NAHAND', 'HARV', 'HTNK', 'E2'] }) };
}

describe('toSimRules (synthetic fixture)', () => {
  it('maps building fields and classifies factory kinds', () => {
    const { sim } = build();
    const conYard = sim.buildings.get('NACNST')!;
    expect(conYard.factoryKind).toBe('building');
    expect(conYard.isConYard).toBe(true);

    const powr = sim.buildings.get('NAPOWR')!;
    expect(powr.power).toBe(180);
    expect(powr.buildCat).toBe('Power');
    expect(powr.factoryKind).toBe('none');

    expect(sim.buildings.get('NAWEAP')!.factoryKind).toBe('vehicle');
    expect(sim.buildings.get('NAHAND')!.factoryKind).toBe('infantry');
  });

  it('flags the refinery via Storage>0 + Resource buildCat', () => {
    const { sim } = build();
    const refn = sim.buildings.get('NAREFN')!;
    expect(refn.isRefinery).toBe(true);
    expect(refn.storage).toBe(240);
    // Non-refinery buildings are not flagged.
    expect(sim.buildings.get('NAPOWR')!.isRefinery).toBe(false);
  });

  it('maps harvester capacity from unit Storage', () => {
    const { sim } = build();
    const harv = getUnitDef(sim, 'harv')!; // case-insensitive lookup helper
    expect(harv.isHarvester).toBe(true);
    expect(harv.harvesterCapacity).toBe(30);
    // Non-harvester has no capacity field.
    expect(getUnitDef(sim, 'HTNK')!.harvesterCapacity).toBeUndefined();
  });

  it('reconstructs DNF prerequisites (alias -> OR group, literal -> single term)', () => {
    const { sim } = build();
    // NAREFN: Prerequisite=POWER,NACNST -> [ [NAPOWR,GAPOWR], [NACNST] ]
    const refn = getBuildingDef(sim, 'NAREFN')!;
    expect(refn.prerequisites).toEqual([['NAPOWR', 'GAPOWR'], ['NACNST']]);
    // NAWEAP: Prerequisite=PROC,NACNST ; PrerequisiteProc=NAREFN -> [ [NAREFN], [NACNST] ]
    expect(getBuildingDef(sim, 'NAWEAP')!.prerequisites).toEqual([['NAREFN'], ['NACNST']]);
    // HTNK: single literal term.
    expect(getUnitDef(sim, 'HTNK')!.prerequisites).toEqual([['NAWEAP']]);
    // NACNST: no Prerequisite -> empty DNF (always available).
    expect(getBuildingDef(sim, 'NACNST')!.prerequisites).toEqual([]);
  });

  it('maps general economy constants to sim shapes', () => {
    const { sim } = build();
    expect(sim.general.buildSpeedFx).toBe(49152);
    expect(sim.general.refundPercent).toBe(40);
    expect(sim.general.growthRateFx).toBe(4 * 65536);
    expect(sim.general.tiberiumGrows).toBe(true);
    expect(sim.general.harvesterUnit).toBe('HARV');
    // Custom include (not SOVIET_SLICE) leaves baseUnit as the RulesDb value.
    expect(sim.general.baseUnit).toBe('AMCV');
  });

  it('skips ids absent from the RulesDb', () => {
    const { ini } = build();
    const db = RulesDb.build(ini);
    const sim = toSimRules(db, ini, { include: ['NACNST', 'DOESNOTEXIST'] });
    expect(sim.buildings.has('NACNST')).toBe(true);
    expect(sim.buildings.size).toBe(1);
  });
});
