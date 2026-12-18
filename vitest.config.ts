import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Several suites are deliberate long soaks (bot self-play to 60k ticks, sprite
    // determinism double-renders); they are synchronous, so vitest 2 could never
    // time them out mid-run and no per-test timeouts were declared. Vitest 3 fails
    // a sync test that EXCEEDED the timeout once it returns, so the real budget is
    // declared here instead of the 5s default.
    testTimeout: 120_000,
    // Replaces the default exclude list, so restate it, plus: never collect suites
    // from agent worktrees parked under .claude/.
    exclude: ['**/node_modules/**', '**/dist/**', '**/.claude/**'],
  },
});
