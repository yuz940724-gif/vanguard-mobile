# Asset provenance

Every binary asset committed to this repository is original to the project. Nothing under
version control is extracted from, converted from, or derived from any EA/Westwood game
file. This document records how each class was made, so the provenance is auditable.

## Where the assets live

| Path | Class | How it was made |
|---|---|---|
| `apps/client/public/hd/buildings/` | 8 building portraits | Generated with OpenAI `gpt-image-1` from original text prompts (`apps/client/dev/genHdBuildings.mjs`) |
| `apps/client/public/hd/props/` | 44 terrain props (trees, rocks, signs) | Generated with `gpt-image-1` (`genProps.mjs`), post-processed by `fixPropGrounding.mjs` |
| `apps/client/public/hd/cameos/` | Sidebar cameo icons | Generated with `gpt-image-1` (`genUnitCameos.mjs`), composed onto an original bevel panel |
| `apps/client/public/hd/effects/` | Combat effect sheets | Generated with `gpt-image-1` (`genEffects.mjs`) |
| `apps/client/public/hd/ground/`, water + shores | Terrain tile sets | `gpt-image-1` ground textures (`genGround.mjs`); water and 8-direction shorelines procedurally composited (no image model) |
| `apps/client/public/hd/units-preview/` + in-game unit sprites | Vehicle/infantry sprites | Parametric renderer (`apps/client/dev/paramUnits.ts`): flat-shaded 3D primitives drawn by project code — no image model, no game art |
| `apps/client/public/hd/audio/` | 26 voice clips | Original scripts (written for this project, not retail phrasings) synthesized with OpenAI `gpt-4o-mini-tts` (`genVoices.mjs`) |
| `apps/client/public/hd/audio/` (fx_*, mus_*) | 6 combat SFX, 2 music tracks | Procedurally synthesized by project code (`genWeaponSfx.mjs`, `genMusic.mjs`) — deterministic sequencers, no samples |
| `apps/client/public/chrome/` | Menu/loading art, HUD skin, emblems | Generated with `gpt-image-1` (`genChrome.mjs`) |
| `apps/client/public/free/` | `rules.json`, `ai.ini`, 3 maps | Authored for this project (`genFreeContent.mjs`); values deliberately differ from the retail balance database (verified by diff during the open-source audit) |

The generator scripts are committed alongside the assets, so every asset can be traced to
the exact code and prompt that produced it. No EA art, audio, or data was used as model
input at any step.

## Naming

Some files reuse retail *identifiers* (`NACNST`, `E2`, `csof048`, `TREE01`) because those
short IDs are the compatibility keys the engine looks up in both modes. The identifiers
are names, not content; the bytes behind them are original (committed props do not even
share pixel dimensions with their retail namesakes).

## Licensing

Purely AI-generated images may have no copyright owner under some jurisdictions' current
guidance (e.g. the US Copyright Office's human-authorship requirement). To the extent any
committed asset is copyrightable, it is licensed under the project license
(GPL-3.0-or-later). Provenance questions are welcome — open an issue.
