// AI chrome generator for the Vanguard sandbox (DEV/BUILD TOOL — never bundled).
//
// Calls the OpenAI Images API (model gpt-image-1) to generate the HUD chrome:
//   (a) a title/loading screen (1536x1024) — dark Soviet-constructivist
//       propaganda-poster aesthetic, NO text/logos (trademark-safe).
//   (b) a dark riveted-metal UI skin texture set (tileable panels) for the
//       sidebar + top bar (9-slice friendly).
//   (c) four faction-neutral emblem badges.
//
// The GENERATED PNGs are original AI art and ARE committed under
// apps/client/public/chrome/. This SCRIPT reads the OpenAI key from
// apps/client/.env.local at runtime (never hard-coded, never printed, never
// committed — the file is gitignored). Run it yourself:
//
//   node apps/client/dev/genChrome.mjs [asset]
//
// where [asset] is one of: title | skin | emblems | all (default all). Each asset
// is generated as up to 3 CANDIDATES saved as <name>.cand<N>.png; curate by eye
// and copy the best to the final <name>.png the client loads. A --pick step is
// provided to promote a chosen candidate.
//
// NOTE: this file is .mjs (not compiled) and lives outside the TS build, matching
// selftest.mjs. It has no repo imports beyond node builtins.

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const OUT_DIR = join(CLIENT_DIR, 'public', 'chrome');
const ENV_FILE = join(CLIENT_DIR, '.env.local');

/** Parse KEY=VALUE lines from .env.local (minimal; no external dep). */
function loadEnv(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

const env = { ...loadEnv(ENV_FILE), ...process.env };
const KEY = env.OPENAI_API_KEY;
if (!KEY) {
  console.error(`No OPENAI_API_KEY found (looked in ${ENV_FILE} and process.env).`);
  process.exit(1);
}

/** One image generation request against gpt-image-1. Returns a Buffer (PNG). */
async function generate(prompt, size, opts = {}) {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: 'gpt-image-1',
      prompt,
      size,
      n: 1,
      // gpt-image-1 returns b64_json by default; be explicit.
      output_format: 'png',
      // Transparent alpha for decal sheets (scorch/smoke marks over buildings).
      ...(opts.transparent ? { background: 'transparent' } : {}),
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI images ${res.status}: ${text.slice(0, 400)}`);
  }
  const json = await res.json();
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new Error(`OpenAI response missing b64_json: ${JSON.stringify(json).slice(0, 200)}`);
  return Buffer.from(b64, 'base64');
}

/** Generate up to `attempts` candidates for one asset; save each as a PNG. */
async function generateCandidates(name, prompt, size, attempts = 3) {
  mkdirSync(OUT_DIR, { recursive: true });
  const transparent = name === 'damage';
  for (let i = 1; i <= attempts; i++) {
    try {
      console.log(`  [${name}] candidate ${i}/${attempts} (${size}) …`);
      const png = await generate(prompt, size, { transparent });
      const file = join(OUT_DIR, `${name}.cand${i}.png`);
      writeFileSync(file, png);
      console.log(`  [${name}] saved ${file} (${png.length} bytes)`);
    } catch (err) {
      console.error(`  [${name}] candidate ${i} FAILED: ${err.message}`);
    }
  }
}

// --- Prompts (coined project identity only; NO real trademarks / no text) -----

const PROMPTS = {
  title:
    'A dark Soviet-constructivist propaganda poster illustration for a fictional retro real-time strategy game. ' +
    'Heavy industrial war-machine aesthetic: a colossal armored tank and radar dish silhouetted against a crimson and charcoal sky, ' +
    'angular geometric constructivist shapes, bold diagonal composition, dramatic searchlight beams, hammer-and-gear industrial motifs, ' +
    'muted red / oxblood / gunmetal / concrete-grey palette, heavy film grain and screen-print texture, painterly gouache poster style. ' +
    'Ominous, monumental, cinematic. Absolutely NO text, NO letters, NO words, NO logos, NO signatures, NO watermarks anywhere in the image.',
  skin:
    'A seamless tileable dark riveted metal panel texture for a sci-fi military user interface. ' +
    'Brushed gunmetal steel with rows of rivets and bolts, subtle scratches, faint rust streaks, weld seams, and a bevelled raised edge, ' +
    'lit from top-left with soft rim highlights and deep shadow in the recesses. Very dark charcoal-to-black steel palette with cool blue-grey highlights. ' +
    'Flat orthographic top-down view, evenly lit, high detail, photorealistic PBR material. NO text, NO letters, NO logos, NO symbols, NO screws arranged as characters.',
  emblems:
    'A set of four faction emblem badges for a fictional retro strategy game, arranged in a 2x2 grid on a plain flat black background. ' +
    'Each badge is a circular metal insignia with a bold heraldic industrial symbol: a stylized red star gear, a hammer-and-wrench cog, ' +
    'an armored fist, and a winged rivet shield. Enameled metal, crisp vector-like heraldry, oxblood-red / brass / gunmetal / steel palette, ' +
    'subtle bevel and specular highlight, centered, generous spacing between badges. NO text, NO letters, NO words, NO real-world national symbols, NO logos.',
  damage:
    'A 2x2 grid of four separate battle-damage decals on a fully TRANSPARENT background, for stamping over damaged buildings in a video game. ' +
    'Each of the four marks is distinct: (1) a black charred scorch burn mark, (2) a smoldering soot smudge with a wisp of grey smoke, ' +
    '(3) a cracked blast scorch with orange ember glow at its core, (4) a dark oily smoke stain. ' +
    'Painterly, semi-transparent soft edges that fade to nothing, no hard border, no panel, no frame. ' +
    'Charcoal-black / soot-grey / ember-orange palette. Each mark centered in its quadrant with empty transparent space around it. ' +
    'Top-down flat orthographic view. NO text, NO letters, NO logos, NO background color — pure transparent alpha outside the marks.',
};

const SIZES = {
  title: '1536x1024',
  skin: '1024x1024',
  emblems: '1024x1024',
  // The damage-decal sheet: one 1024px sheet (downscaled to 512 on commit) of 4 marks.
  damage: '1024x1024',
};

async function main() {
  const arg = (process.argv[2] ?? 'all').toLowerCase();

  // --pick <name> <candIndex>: promote a curated candidate to the final file.
  if (arg === '--pick') {
    const name = process.argv[3];
    const idx = process.argv[4];
    if (!name || !idx) { console.error('usage: --pick <name> <candIndex>'); process.exit(1); }
    const from = join(OUT_DIR, `${name}.cand${idx}.png`);
    const to = join(OUT_DIR, `${name}.png`);
    if (!existsSync(from)) { console.error(`no such candidate: ${from}`); process.exit(1); }
    copyFileSync(from, to);
    console.log(`promoted ${from} -> ${to}`);
    return;
  }

  const which = arg === 'all' ? ['title', 'skin', 'emblems', 'damage'] : [arg];
  for (const name of which) {
    if (!PROMPTS[name]) { console.error(`unknown asset '${name}' (title|skin|emblems|all)`); process.exit(1); }
    console.log(`Generating '${name}' …`);
    await generateCandidates(name, PROMPTS[name], SIZES[name], 3);
  }
  console.log('Done. Curate the .candN.png files and promote with: node genChrome.mjs --pick <name> <N>');
}

main().catch((err) => { console.error(`genChrome ERROR: ${err.message}`); process.exit(2); });
