import tseslint from 'typescript-eslint';

// Determinism guardrails. The sim package must be bitwise-deterministic across
// machines, browsers, and architectures — any float, wall-clock read, or
// nondeterministic RNG in sim code is a future multiplayer desync.
const simDeterminismRules = {
  'no-restricted-properties': [
    'error',
    { object: 'Math', property: 'random', message: 'Sim code must use the seeded deterministic PRNG (@vanguard/sim/prng).' },
    { object: 'Date', property: 'now', message: 'No wall-clock in sim code — time is the tick counter.' },
    { object: 'performance', property: 'now', message: 'No wall-clock in sim code — time is the tick counter.' },
    { object: 'crypto', property: 'getRandomValues', message: 'Sim code must use the seeded deterministic PRNG.' },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: "NewExpression[callee.name='Date']",
      message: 'No wall-clock in sim code — time is the tick counter.',
    },
    {
      selector: "Literal[raw=/^\\d*\\.\\d+$/]",
      message: 'No float literals in sim code — use fixed-point Q16.16/Q32.32 (@vanguard/sim/fixed).',
    },
    {
      selector: "CallExpression[callee.object.name='Math'][callee.property.name=/^(sin|cos|tan|atan2|sqrt|pow|exp|log|hypot|cbrt|asin|acos|atan)$/]",
      message: 'No float math in sim code — use fixed-point equivalents (@vanguard/sim/fixed).',
    },
  ],
};

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**'] },
  ...tseslint.configs.recommended,
  {
    // Round-4 c9: the idiomatic rest-destructure "strip these keys" pattern
    // (`const { a: _a, ...rest } = obj`) names its discards with a leading underscore.
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', {
        varsIgnorePattern: '^_',
        argsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
        ignoreRestSiblings: true,
      }],
    },
  },
  {
    // Round-4 c9: guardrails apply to PRODUCT sim source. Test files may use float literals /
    // Math.* to express ground-truth ASSERTIONS about the fixed-point code (e.g.
    // `expect(fx).toBe(Math.round(567 * 0.8))`) — they never run inside the sim, so they cannot
    // desync anything, and integer-contorted assertions would obscure the spec being checked.
    files: ['packages/sim/src/**/*.ts'],
    ignores: ['packages/sim/src/**/*.test.ts'],
    rules: simDeterminismRules,
  },
);
