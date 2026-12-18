import { describe, it, expect } from 'vitest';
import {
  EASY,
  NORMAL,
  HARD,
  DIFFICULTY_PRESETS,
  difficultyByName,
} from './difficulty.js';

describe('difficulty — presets', () => {
  it('exposes easy/normal/hard by name', () => {
    expect(difficultyByName('easy')).toBe(EASY);
    expect(difficultyByName('normal')).toBe(NORMAL);
    expect(difficultyByName('hard')).toBe(HARD);
    expect(difficultyByName('HARD')).toBe(HARD); // case-insensitive
  });

  it('defaults an unknown profile to NORMAL', () => {
    expect(difficultyByName('impossible')).toBe(NORMAL);
    expect(difficultyByName('')).toBe(NORMAL);
  });

  it('registry maps names to the same bundles', () => {
    expect(DIFFICULTY_PRESETS.easy).toBe(EASY);
    expect(DIFFICULTY_PRESETS.normal).toBe(NORMAL);
    expect(DIFFICULTY_PRESETS.hard).toBe(HARD);
  });

  it('monotonic aggression: harder = more harvesters, less reserve, faster cadence', () => {
    expect(EASY.harvestersPerRefinery).toBeLessThan(NORMAL.harvestersPerRefinery);
    expect(NORMAL.harvestersPerRefinery).toBeLessThan(HARD.harvestersPerRefinery);

    expect(EASY.creditReserve).toBeGreaterThan(NORMAL.creditReserve);
    expect(NORMAL.creditReserve).toBeGreaterThan(HARD.creditReserve);

    // Faster cadence == fewer ticks between decisions.
    expect(HARD.attackCadenceTicks).toBeLessThan(NORMAL.attackCadenceTicks);
    expect(NORMAL.attackCadenceTicks).toBeLessThan(EASY.attackCadenceTicks);

    // Faster think loop (smaller throttle K) on harder.
    expect(HARD.throttleK).toBeLessThan(NORMAL.throttleK);
    expect(NORMAL.throttleK).toBeLessThan(EASY.throttleK);

    // Bigger squads on harder (multiplier num/den).
    const mul = (d: typeof EASY) => d.squadSizeMulNum / d.squadSizeMulDen;
    expect(mul(EASY)).toBeLessThan(mul(NORMAL));
    expect(mul(NORMAL)).toBeLessThan(mul(HARD));

    // Wider defensive perimeter on harder.
    expect(EASY.defenseRadiusCells).toBeLessThan(HARD.defenseRadiusCells);
  });

  it('all knobs are integers (determinism contract)', () => {
    for (const d of [EASY, NORMAL, HARD]) {
      for (const [k, v] of Object.entries(d)) {
        if (typeof v === 'number') {
          expect(Number.isInteger(v), `${d.name}.${k} integer`).toBe(true);
        }
      }
    }
  });
});
