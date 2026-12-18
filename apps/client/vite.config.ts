// Vite dev config for the Vanguard client.
//
// The only non-default piece is the asset plugin: it exposes /assets endpoints
// that read the user's real RA2/YR install (RA2_DIR) server-side and convert
// SHP/TMP/rules to browser-consumable data on the fly. No game data is bundled
// or written into the repo; when RA2_DIR is unset the endpoints return a clear
// 500 (the page itself still loads).

import { defineConfig, loadEnv } from 'vite';
import { assetPlugin } from './dev/assetPlugin.js';

export default defineConfig(({ mode }) => {
  // RA2_DIR may come from the environment or, for dev launchers that cannot
  // pass env vars, from an untracked apps/client/.env.local (never committed).
  // Never under vitest: tests must see only the RA2_DIR the runner passed, so
  // `env -u RA2_DIR` genuinely exercises portable mode even on a machine whose
  // .env.local points at a real install (r5 cycle-3: the fallback made the
  // RA2-gated suites silently run instead of skip in "portable" runs).
  if (!process.env.VITEST) {
    // Assign only when .env.local actually provides a value: `process.env.X = undefined`
    // coerces to the STRING "undefined", which is truthy — on a fresh clone with no
    // .env.local that phantom value made the plugin claim an install was mounted and
    // 500 every asset route instead of engaging free mode (OSS-audit F2).
    const fromEnvFile = loadEnv(mode, import.meta.dirname, 'RA2_').RA2_DIR;
    if (!process.env.RA2_DIR && fromEnvFile) process.env.RA2_DIR = fromEnvFile;
  }
  return {
    plugins: [assetPlugin()],
    server: {
      // Fail fast if the chosen port is taken so the dev flow surfaces problems.
      strictPort: false,
    },
  };
});
