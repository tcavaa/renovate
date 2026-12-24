import { defineConfig, globalIgnores } from 'eslint/config';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import reactHooks from 'eslint-plugin-react-hooks';

/**
 * ESLint flat config. `next lint` was removed in Next 16, so `pnpm lint` runs `eslint .`
 * directly with the same Next rule set as before.
 */
export default defineConfig([
  ...nextCoreWebVitals,
  {
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // Product photos come from partner stores at arbitrary sizes; the few remaining <img>
      // uses are deliberate and reviewed.
      '@next/next/no-img-element': 'off',
      // React Compiler rules (new in eslint-config-next 16). Advisory until the flagged
      // patterns — refs read during render in the 3D viewer, setState inside effects — are
      // reworked one by one; none of them is a runtime bug today.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'import/no-anonymous-default-export': 'off',
    },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
  },
  {
    // Where Next's config registers the TypeScript plugin.
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      // Unused imports and locals are dead code (the audit found a dozen). A name kept on
      // purpose — a destructured field set aside, an argument a signature needs — starts with `_`.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
    },
  },
  {
    // lib/ is what the stores and the components are built on: it knows neither. Code that reads a
    // store lives in store/, code that draws in components/.
    files: ['lib/**/*.ts', 'lib/**/*.tsx'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@/store/*', '@/components/*', '@/app/*', '@/hooks/*'], message: 'lib/ does not import stores, components, hooks or routes.' }] }],
    },
  },
  {
    // The studio is built on the calculator (it prices the same phases), never the other way round.
    files: ['lib/calculator/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@/store/*', '@/components/*', '@/app/*', '@/hooks/*', '@/lib/design/*'], message: 'lib/calculator does not import lib/design, stores, components, hooks or routes.' }] }],
    },
  },
  globalIgnores([
    '.next/**',
    '.next-build/**',
    // Other checkouts of this repo (a background session's worktree, with its own build
    // output) are not this project's source: linting them is slow and reports their state.
    '.claude/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'node_modules/**',
    'public/**',
    'lib/db/migrations/**',
  ]),
]);
