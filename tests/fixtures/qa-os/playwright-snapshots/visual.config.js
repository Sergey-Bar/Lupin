const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: '.',
  testMatch: '*.spec.js',
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: '/out/playwright-snapshots.json' }]],
  use: { ...devices['Desktop Chrome'] },
});
