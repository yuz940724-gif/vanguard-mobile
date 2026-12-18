# `@vanguard/game/bot` — the modular skirmish bot

A **computer player** for the Vanguard slice. It is a *player*, not a system: each tick it
reads a read-only view of the `World` and returns the **same typed `Order`s a human submits**;
the caller collects them and feeds them into the next `advance()`. It never mutates
world / entity / game state, and it runs **outside** the sim tick. This mirrors, byte for
byte, how a human's input is collected and applied — which is what makes bot-vs-bot self-play
a faithful proof that the whole game loop works (`selfPlay.test.ts`).

```ts
const bot = createBot({ playerIndex, seed, rules, aiDb, aiProfile });
// each tick, OUTSIDE advance():
const orders = bot.onTick(world);        // read-only; returns Order[]
advance(world, [...humanOrders, ...orders]);
```

---

## Module contracts

The facade (`bot.ts`) instantiates the modules **once** (they hold per-bot memory across
ticks) and runs them every tick in a **fixed order**, concatenating their `OrderDraft`s and
stamping sequential `orderIndex` values (`withOrderIndices`) into one valid submission. The
fixed order is macro-before-micro; the sim applies every order in `(playerIndex, orderIndex)`
order regardless, but a fixed module order keeps the emitted stream byte-stable (the
determinism tests pin it).

| # | Module | Responsibility | Throttle |
|---|--------|----------------|----------|
| 1 | `baseBuilder` | Deploy the MCV → Con Yard; drive the `BUILD_ORDER` table (power / refinery / barracks / war factory / radar); place finished (`Ready`) buildings at a deterministic outward ring anchor; rebuild lost essentials. | Deploy + placement **every tick** (cheap, must be prompt). Build-order **decision** every `throttleK` ticks. |
| 2 | `unitBuilder` | Keep `harvestersPerRefinery` harvesters per refinery (bypasses the credit reserve — a starved economy must recover harvesters), then produce toward the army-composition target above the `creditReserve` headroom. One `StartProduction` per decision tick (queues charge pay-as-you-build; flooding gains nothing). | Every `throttleK` ticks. |
| 3 | `squadManager` | Choose a **seeded** army composition from the `aimd` task forces usable in the slice (weighted by referencing `TeamType` `Priority`); expose it as the army target `unitBuilder` reads; form + launch attack **waves** (`AttackMove` the members toward a reachable staging cell beside the enemy base); manage retreat + wave lifetime. | Composition chosen when no squad is out; launch / retreat / lifetime checks every `attackCadenceTicks` ticks. |
| 4 | `defender` | Pull the nearest idle combat units to `AttackEntity` any hostile inside `defenseRadiusCells` of an owned building. | **Every tick** (reactive; O(buildings·enemies) over small counts). |
| 5 | `scout` | v1 **no-op** (fog of war is not modelled, so there is nothing to reveal). Slot reserved for when shroud lands. | — |

`types.ts` holds the `BotModule` interface, the shared `BotContext`, and the read-only world
query helpers (`ownedEntities`, `ownedBuildings`, `conYardOf`, `baseCentroid`, …) every module
builds on. All helpers iterate only over deterministic structures (entity insertion order, or
arrays we sort explicitly).

### squad lifecycle (why waves recur)

A launched squad `AttackMove`s toward a **reachable** cell beside the enemy's con-yard (found
via `firstFreeRingCell`) — aiming at the raw base *centroid* lands inside a footprint (occupied
/ impassable), the attack-move silently fails to path, and the wave never departs. A squad
dissolves — freeing a fresh composition + wave to form — when it is **wiped out**, when it
**retreats** (surviving strength drops below `retreatStrengthPct` of launch strength), or when
its **wave lifetime** (`WAVE_LIFETIME_TICKS`) elapses. The lifetime timeout is what keeps the
bot attacking in repeated waves instead of pinning a partially-successful wave's survivors
forever; it is tick-based (the hashed global `world.tick`), so it stays deterministic, and its
grace period keeps a just-launched squad from dissolving before its units have started moving.

---

## Difficulty levers (`difficulty.ts`)

Difficulty is **data, not branching**: each module reads its slice of a frozen
`DifficultyParams` bundle (`EASY` / `NORMAL` / `HARD`, selected by name or passed whole). All
values are integers or integer ratios (the determinism contract forbids floats). Each lever
maps to a vanilla RA2 `[AI]`/`[General]` behaviour (documented inline in `difficulty.ts`):

| Lever | Module | Meaning |
|-------|--------|---------|
| `harvestersPerRefinery` | unitBuilder | Target harvesters kept per refinery (economy expansion rate). |
| `powerMargin` | baseBuilder | Spare `produced − drained` kept before building another reactor. |
| `creditReserve` | unitBuilder | Credits banked before committing to army production. |
| `squadSizeMulNum/Den` | squadManager | Multiplier on the aimd task-force member counts. |
| `attackCadenceTicks` | squadManager | Ticks between attack-wave re-evaluations. |
| `retreatStrengthPct` | squadManager | Retreat a wave below this % of its launch strength. |
| `defenseRadiusCells` | defender | Base-defense perimeter radius. |
| `throttleK` | baseBuilder / unitBuilder | Shared decision-throttle period (the AI "think" interval). |

To add a difficulty: add a frozen bundle and register it in `DIFFICULTY_PRESETS` /
`difficultyByName`. To retune a lever: change the bundle value — no module code changes.

---

## Determinism rules (hard invariants — a verifier greps for these)

1. **The bot never mutates the world.** No assignment to `world.*`, `entity.*`, or `.game.*`
   anywhere under `bot/`. Every state change flows through the returned `Order`s.
2. **The bot owns its own rng.** `createBot` seeds a private `SimRng` (`createRng(seed,
   playerIndex)`); modules consume from it and **never** touch `world.rng`. Only `squadManager`
   draws randomness (one value per composition choice). Given `(world sequence, seed)` the
   emitted `Order[]` stream is **byte-identical** run to run (`bot.test.ts`, `selfPlay.test.ts`).
3. **No wall-clock / unseeded randomness.** No `Date`, no `Math.random`. (Bot code lives in
   `@vanguard/game`, outside the sim lint config — the discipline is enforced by review + grep.)
4. **Ordered iteration only.** Modules iterate entity insertion order (`valuesInOrder`) or
   arrays they sort explicitly — never raw `Map`/`Set` iteration whose order could vary. Every
   selection (target, member, placement anchor) has a documented deterministic tie-break.

---

## Tests

- **Per-module unit tests** (`baseBuilder.test.ts`, `unitBuilder.test.ts`,
  `squadManager.test.ts`, `defender.test.ts`, `scout.test.ts`, `difficulty.test.ts`) against
  synthetic fixture rules + a synthetic `aimd` (`testSupport.ts`) — fully offline.
- **`bot.test.ts`** — the facade: byte-identical stream over 500 ticks from the same seed,
  divergence on a different seed, and the "does not consume `world.rng`" guard.
- **`selfPlay.test.ts`** — THE Stage-3 milestone proof: bot-vs-bot, 6000 ticks on a synthetic
  flat map. Asserts every strategic beat for **both** players (deploy → economy → war factory →
  attack wave → combat deaths → end census), plus a **frozen** golden final + per-1000-tick
  checkpoint hash stream and a two-run determinism check. Regenerate goldens only via
  `REGEN_GOLDEN=1` per the file header (an unexplained shift is a red flag).
- **`selfPlayReal.integration.test.ts`** — the `RA2_DIR`-gated sibling: the same milestone
  beats but on **real** `toSimRules` + real `aimd` task forces + `toSimMap(Dustbowl)`. No frozen
  hash (real-data goldens are too brittle); skips cleanly when `RA2_DIR` is unset.
