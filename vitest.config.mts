import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // The tests that lay out whole flats take over Vitest's five seconds under coverage in CI.
    testTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      LOG_FILE: 'false',
      LOG_STDOUT: 'false',
      AUTH_SECRET: 'test-secret-that-is-at-least-32-characters-long',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html', 'lcov'],
      // The modules that produce money figures or guard the API. Everything else is covered by
      // the parser/solver scripts, the Playwright flows, or is presentation.
      include: [
        'lib/calculator/**/*.ts',
        'lib/design/plan/boardCounts.ts',
        'lib/design/plan/planSync.ts',
        'lib/design/finishes/roomFinishes.ts',
        'lib/design/budget/pricing.ts',
        'lib/design/products/matcher.ts',
        'lib/design/products/matching/**/*.ts',
        'lib/finance/money.ts',
        'lib/finance/orderFlow.ts',
        'lib/payments/flitt.ts',
        'lib/payments/service.ts',
        'lib/account/contact.ts',
        'lib/storage/uploadKeys.ts',
        'lib/api/**/*.ts',
        'lib/auth/**/*.ts',
        'app/api/projects/route.ts',
        'app/api/design/projects/route.ts',
      ],
      // Database and mail glue: covered by the Playwright reset flow, not unit tests.
      exclude: ['lib/calculator/constants.ts', 'lib/api/designCatalog.ts', 'lib/api/rateBook.ts', 'lib/auth/tokens.ts'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 65,
        statements: 80,
      },
    },
  },
});
