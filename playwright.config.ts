import { defineConfig } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const iniciarServeRestLocal = !process.env.BASE_URL && !process.env.CI;

if (process.env.CI && !process.env.BASE_URL) {
  throw new Error('Defina BASE_URL na CI para usar a ServeRest isolada do job.');
}

export default defineConfig({
  testDir: './tests',

  ...(iniciarServeRestLocal
    ? {
        webServer: {
          command: 'npm exec -- serverest --nodoc',
          url: `${baseURL}/usuarios`,
          reuseExistingServer: false,
          timeout: 30_000,
        },
      }
    : {}),

  // Each test creates its own data (user, products, and cart),
  // so tests can run in parallel without interfering with one another.
  fullyParallel: true,

  // Limits local concurrency; CI jobs set the worker count based on the suite.
  workers: 2,

  // Prevents an accidentally committed `test.only` from reaching the pipeline.
  forbidOnly: !!process.env.CI,

  // CI should fail on the first attempt so retries do not mask instability.
  // Outside CI, one retry helps during development and marks the test as flaky.
  retries: process.env.CI ? 0 : 1,

  // In GitHub Actions, the "github" reporter also annotates failures
  // on the Pull Request, next to the line where the test failed.
  reporter: process.env.CI
    ? [['github'], ['list'], ['blob']]
    : [['list'], ['html', { open: 'never' }]],

  use: {
    baseURL,
    extraHTTPHeaders: { Accept: 'application/json' },
    // On failure, records each request and response (URL, headers, and body)
    // in the report. Open the report and select the trace to investigate.
    trace: 'retain-on-failure',
  },
});
