# Contributing to Vanguard Engine

Thanks for your interest! Two things make this project unusual to contribute to: a hard
clean-room policy (the project's legality depends on it) and a hard determinism policy
(the sim's multiplayer-readiness depends on it). Read both before opening a PR.

## The clean-room policy (non-negotiable)

- **Never commit EA/Westwood game data** — no MIX/SHP/VXL/TMP/PAL/CSF/AUD/map files, no
  extracted images or audio, no bulk-copied `rulesmd.ini`/`aimd.ini` values, in any form
  (including base64 in tests). `.gitignore` blocks the formats; don't work around it.
  Tests that need real game data must gate on the `RA2_DIR` env var and skip when unset.
- **No decompiled or leaked source.** Reference code may only come from officially
  released GPL sources: [XCC](https://github.com/OlafvdSpek/xcc), EA's GPL release of the
  [FinalSun/FinalAlert 2 editor](https://github.com/electronicarts/CNC_TS_and_RA2_Mission_Editor),
  and other GPL-compatible projects. Gameplay behavior may additionally be verified
  against public documentation (ModEnc) and black-box observation of the retail game.
- **Attribute ports accurately.** Any file that ports or adapts external code carries a
  header naming the upstream project, author, file, and license — and it must be the
  *right* upstream (the INI tokeniser is FinalAlert2/Matthias Wagner, not XCC, for
  example). PRs with missing or wrong attribution will be asked to fix it.
- **Original assets only.** New committed art/audio must be original to the project with
  its generation method documented in [docs/ASSETS.md](docs/ASSETS.md).

## The determinism policy

`@vanguard/sim` is bitwise-deterministic. Inside it:

- No floats, no `Math.random`, no `Date`/`performance.now` — fixed-point Q16.16 math and
  the seeded `SimRng` only (lint enforces this).
- Every mutable field that affects gameplay must be folded into the world SyncHash
  (`hashWorld.ts`) — there is a reflection-completeness test that will fail if you add a
  field and forget.
- Golden-master hashes are regenerated only via the documented `REGEN_GOLDEN=1` procedure
  and every regeneration must explain itself in the test file's HISTORY comment.

## Practical bits

```sh
npm install
npm test                      # portable suite — must pass with no game files present
RA2_DIR=~/ra2 npm test        # integration suites against your own install (optional)
npm run lint
npm run typecheck
```

- Keep the portable suite green without `RA2_DIR`; CI has no game install.
- New behavior needs a test that fails without your change (we routinely mutation-test
  locks; a test that passes with the fix reverted will be flagged).
- One logical change per PR; match the surrounding code style.

## Legal note for contributors

By contributing you agree your contribution is licensed under GPL-3.0-or-later and that
you wrote it yourself or have the right to submit it under that license.
