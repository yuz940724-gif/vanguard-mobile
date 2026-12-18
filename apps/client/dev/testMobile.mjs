// Exercise the exact original-mode pack served on Pages, with no game installation or network.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { loadField } from '../src/pack.ts';
import { fetchRules, fetchMap, fetchAiDb } from '../src/net.ts';
import { buildSandbox, withOrderIndices } from '../src/sim.ts';
import { createBot } from '@vanguard/game';
import { advance, OrderKind } from '@vanguard/sim';
globalThis.window = globalThis;
globalThis.fetch = async (url) => {
  assert.equal(url, './field.bin');
  return new Response(readFileSync(new URL('../dist/field.bin', import.meta.url)));
};
await loadField();
const rules = await fetchRules(),
  aiDb = await fetchAiDb();
for (const [arena, aiProfile] of [
  ['provinggrounds', 'normal'],
  ['plains', 'easy'],
  ['straits', 'hard'],
]) {
  const map = await fetchMap(arena);
  const { world } = buildSandbox(map, rules);
  const bot = createBot({ playerIndex: 1, seed: 42, rules, aiDb, aiProfile });
  const known = new Set();
  const mcv = [...world.entities.valuesInOrder()].find((e) => e.owner === 0);
  assert.ok(mcv);
  for (let t = 0; t < 35000 && !world.game.global.matchOver; t++) {
    const deploy = t === 0 ? [{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id }] : [];
    advance(world, withOrderIndices([...deploy, ...bot.onTick(world)]));
    for (const ent of world.entities.valuesInOrder()) {
      if (ent.owner === 1) known.add(world.types.nameOf(ent.typeId));
    }
  }
  const { winner, matchOver } = world.game.global;
  console.log(arena, aiProfile, world.tick, Array.from(known).join(' '), { winner, matchOver });
  assert.ok(known.has('NACNST') && known.has('HARV'));
  assert.ok(known.has('E2') || known.has('HTNK'));
  assert.ok(matchOver && winner === 1);
}
