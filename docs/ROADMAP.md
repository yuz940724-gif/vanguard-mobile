# Roadmap

Locked decisions (2026-07-02): **GPLv3** · **faithful vanilla RA2 clone** consuming real
`rulesmd.ini` (bring-your-own-assets, never redistributed) · **v1 = Soviets-only skirmish
slice** · **single-player + replays first** (sim is bitwise-deterministic from day one;
netcode is a later milestone).

Working model: orchestrator (Claude Fable) decomposes milestones into multi-agent
workflows; Opus subagents build; independent Opus verifiers adversarially review each
lane (re-run tests, diff ported logic against reference C++) before anything lands.

## Milestones

- [x] **M0 — Scaffold.** Monorepo (`@vanguard/formats`, `@vanguard/sim`), strict TS,
  vitest, ESLint determinism rules for sim code, GPLv3.
- [x] **M1 — Foundation.** MIX archive VFS (CRC ids, Blowfish/Westwood-RSA encrypted
  headers, YR shadowing precedence); Westwood INI parser; deterministic sim primitives
  (Q16.16 fixed-point, PCG32 `SimRng`, FNV-1a SyncHash, order-stable collections).
- [x] **M2 — Remaining format loaders.** PAL palettes; SHP(TS) sprites; CSF string
  tables; TMP(TS) iso terrain tiles; MAP parser (IsoMapPack5/LZO, OverlayPack/LCW,
  .mmx/.yro packaging). All integration-tested against a real install via `RA2_DIR`.
- [x] **M3 — Rules database + world skeleton.** Typed game database parsed from real
  `rulesmd.ini`/`artmd.ini` (TypeLists → unit/building/weapon/warhead/projectile,
  prerequisites, cost/speed formulas); sim world model (entities, map grid from the MAP
  loader, tick loop, order queue, per-tick SyncHash); replay format (seed + ordered
  order stream) with golden-master determinism tests.
- [x] **M4 — The four load-bearing systems** (what makes it read as RA2):
  MCV → Construction Yard + build-radius placement validity; ore → miner → refinery
  credits loop; power meter gating production/radar/defenses; sidebar tabbed production
  with queues, rally points, primary building. Headless-tested via scripted orders +
  replay golden masters.
- [x] **M5 — Combat + movement.** Deterministic pathfinding (hierarchical/flow-field,
  fixed-point costs, deterministic tie-breaks), weapons/warheads/`Verses=` armor table,
  veterancy accrual, the Soviet slice roster (Conscript, Rhino, Tesla-line).
- [x] **M6 — Render package.** Three.js isometric terrain from TMP tiles, SHP sprite
  animation with team-color palette remap, sidebar UI (React), EVA event bus.
  First point where a human visually accepts the result.
- [x] **M7 — Skirmish slice.** Bot API + modular baseline bot (base-build, harvest,
  attack waves from real `aimd.ini` TaskForces); playable Soviets-vs-bot skirmish. The bot
  is a *player* — it reads the World, submits the same typed orders a human does, is
  deterministic from its own seed, and never mutates sim state (`packages/game/src/bot/`,
  see its README). Proven by bot-vs-bot self-play (`selfPlay.test.ts`: frozen golden +
  milestone beats; `selfPlayReal.integration.test.ts`: same beats on real
  rules/aimd/Dustbowl) and wired into the sandbox (`?bot=1`, seed from `?seed=`, a `BOT`
  HUD tag on the enemy).
- [x] **M8 — Visual fidelity.** VXL/HVA voxel vehicles (32-facing atlases prerendered
  server-side), SHP shadows + infantry walk anims + buildup animations, real cameo
  sidebar, radar-gated minimap, fog of war (retail shroud-only default, `?fog=full`
  opt-in), full audio (EVA, voice acks, weapon reports, music), main menu.
  Hardened by five adversarial QA campaigns (125 cycles, 141 verified fixes) run to a
  3-consecutive-clean-cycles stop rule each.
- [x] **M9 — Original asset mode.** A second, fully-original asset slice committed to
  the repo (AI-generated buildings/props/cameos/effects/terrain, parametric 32-facing
  unit sprites, TTS voice pack, synthesized SFX + music, original ruleset/bot data and
  3 original maps — see ASSETS.md). The menu's ASSETS selector is the single switch:
  Classic serves 100% retail install assets, Original serves 100% committed assets,
  and the slice never mixes (mutation-locked). Playable with zero game files.
- [ ] **Later.** Allies (two-faction MVP), replay UI (the sim-level replay format is
  proven bit-identical), netplay (WebRTC lockstep), superweapons, naval, garrisons;
  Yuri explicitly deferred until mind-control owner-transfer is clean.

## Invariants (every milestone)

1. No EA asset ever enters the repo, releases, or CI (integration tests are
   `RA2_DIR`-gated and skip cleanly).
2. Sim determinism: no floats, no wall-clock, no unordered iteration in
   `@vanguard/sim` (lint-enforced); identical seed + orders ⇒ identical SyncHash.
3. Every XCC/FinalAlert2 port carries an accurate GPLv3 attribution header.
4. `npm test`, `tsc -b`, `eslint` green before any commit.
