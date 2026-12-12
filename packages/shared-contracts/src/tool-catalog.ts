import { ToolRecipeSchema, type ToolRecipe } from './schemas/tool-recipe.js';

/**
 * The starter catalog (plan task 3.3).
 *
 * Three recipes on three real, digest-pinned images already used by this repository: k6, ZAP
 * and Alpine. They are here because a recipe has to be a row the executor can read, not a
 * schema in search of an example; the Wave 4 matrix adds the rest as rows. A row that does not
 * parse cannot be imported at all, so a malformed catalog fails before a runner starts.
 */
/** The one browser image the browser and JavaScript unit recipes share. */
const PLAYWRIGHT_IMAGE =
  'mcr.microsoft.com/playwright:v1.55.0-noble@sha256:b27e719ecbfef153e13fd24e8341736733bf2658b229677eb21ff57ff5d7fb29';

const rows: readonly unknown[] = [
  {
    id: 'playwright',
    category: 'browser',
    backend: 'container',
    image: PLAYWRIGHT_IMAGE,
    argv: [
      'sh',
      '-c',
      'npm_config_cache=/work/.npm-cache npm install --no-save --prefix /work @playwright/test@1.55.0 >/tmp/npm.log 2>&1 && /work/node_modules/.bin/playwright test',
    ],
    env: ['PLAYWRIGHT_JSON_OUTPUT_NAME', 'BASE_URL', 'CI'],
    mounts: [
      { source: 'workspace', target: '/work', readOnly: false },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/playwright.json'],
    reportFormat: 'playwright-json',
    timeoutSec: 1800,
    network: 'egress-allowlist',
    healthcheck: 'npx playwright --version',
    version: '1.55.0',
    support: 'execute',
    evidence: 'quality.browser',
  },
  {
    id: 'cypress',
    category: 'browser',
    backend: 'container',
    image:
      'cypress/included:14.5.4@sha256:848fb0d361178e695aa3ebd0f9632f2966232907c0fc02fbd6432e07d4d08d8b',
    argv: ['run', '--reporter', 'junit', '--reporter-options', 'mochaFile=/out/junit.xml'],
    env: ['CYPRESS_baseUrl', 'CYPRESS_RECORD_KEY', 'CI'],
    mounts: [
      { source: 'workspace', target: '/work', readOnly: false },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/junit.xml'],
    reportFormat: 'junit-xml',
    timeoutSec: 1800,
    network: 'egress-allowlist',
    healthcheck: 'cypress version',
    version: '14.5.4',
    support: 'execute',
    evidence: 'quality.browser',
  },
  {
    id: 'vitest',
    category: 'unit',
    backend: 'container',
    image: PLAYWRIGHT_IMAGE,
    argv: [
      'sh',
      '-c',
      'npm_config_cache=/work/.npm-cache npm install --no-save --prefix /work vitest@3.2.4 && /work/node_modules/.bin/vitest run vitest --reporter=json --outputFile=/out/vitest.json',
    ],
    env: ['CI'],
    mounts: [
      { source: 'workspace', target: '/work', readOnly: false },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/vitest.json'],
    reportFormat: 'vitest-json',
    timeoutSec: 900,
    network: 'egress-allowlist',
    healthcheck: '/work/node_modules/.bin/vitest --version',
    version: '3.2.4',
    support: 'execute',
    evidence: 'packages/reporter/src/adapters/vitest-json.ts',
  },
  {
    id: 'jest',
    category: 'unit',
    backend: 'container',
    image: PLAYWRIGHT_IMAGE,
    argv: [
      'sh',
      '-c',
      'npm_config_cache=/work/.npm-cache npm install --no-save --prefix /work jest@30.0.5 && /work/node_modules/.bin/jest jest --json --outputFile=/out/jest.json',
    ],
    env: ['CI'],
    mounts: [
      { source: 'workspace', target: '/work', readOnly: false },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/jest.json'],
    reportFormat: 'jest-json',
    timeoutSec: 900,
    network: 'egress-allowlist',
    healthcheck: '/work/node_modules/.bin/jest --version',
    version: '30.0.5',
    support: 'execute',
    evidence: 'packages/reporter/src/adapters/jest-json.ts',
  },
  {
    id: 'mocha',
    category: 'unit',
    backend: 'container',
    image: PLAYWRIGHT_IMAGE,
    argv: [
      'sh',
      '-c',
      'npm_config_cache=/work/.npm-cache npm install --no-save --prefix /work mocha@11.7.5 mocha-junit-reporter@2.2.1 && /work/node_modules/.bin/mocha mocha --reporter mocha-junit-reporter --reporter-options mochaFile=/out/mocha.xml',
    ],
    env: ['CI'],
    mounts: [
      { source: 'workspace', target: '/work', readOnly: false },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/mocha.xml'],
    reportFormat: 'junit-xml',
    timeoutSec: 900,
    network: 'egress-allowlist',
    healthcheck: '/work/node_modules/.bin/mocha --version',
    version: '11.7.5',
    support: 'execute',
    evidence: 'packages/reporter/src/adapters/junit-xml.ts',
  },
  {
    id: 'k6-load',
    category: 'performance',
    backend: 'container',
    image:
      'grafana/k6:2.4.0@sha256:d41bb79cd8de5a7ad619b53570e3712633e8bff0937010a5c6c57a4747e7a276',
    argv: ['run', '/work/script.js'],
    env: ['K6_CLOUD_TOKEN', 'K6_VUS', 'K6_DURATION'],
    mounts: [
      { source: 'workspace', target: '/work', readOnly: false },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/k6.json'],
    reportFormat: 'k6-json',
    timeoutSec: 3600,
    network: 'egress-allowlist',
    healthcheck: 'k6 version',
    version: '2.4.0',
    support: 'execute',
    evidence: 'tool.k6',
  },
  {
    id: 'zap-baseline',
    category: 'security',
    backend: 'container',
    image:
      'ghcr.io/zaproxy/zaproxy:2.17.0@sha256:9624669db72f54d86c4b46a7064518bd9bf79d8c61a4c31befa9923489f328af',
    argv: ['-t', 'http://localhost:3000', '-x', '/out/zap.xml'],
    env: [],
    mounts: [{ source: 'artifacts', target: '/out', readOnly: false }],
    reportGlobs: ['/out/zap.xml'],
    reportFormat: 'zap-xml',
    timeoutSec: 1800,
    network: 'egress-allowlist',
    healthcheck: 'zap.sh -version',
    version: '2.17.0',
    support: 'execute',
    evidence: 'BK-2',
  },
  {
    id: 'alpine-smoke',
    category: 'health',
    backend: 'container',
    image: 'alpine@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc',
    argv: ['sh', '-c', 'id -u; echo ok'],
    env: [],
    mounts: [],
    reportGlobs: [],
    reportFormat: null,
    timeoutSec: 60,
    network: 'none',
    healthcheck: null,
    support: 'execute',
    evidence: 'runner.job-isolation',
  },
];

/** The catalog, parsed once. An invalid row throws at import, before any job can select it. */
export const TOOL_RECIPES: readonly ToolRecipe[] = rows.map((row) => ToolRecipeSchema.parse(row));

/** The recipe a job names, or `undefined` so the caller can answer 501 with what is missing. */
export function recipeById(id: string): ToolRecipe | undefined {
  return TOOL_RECIPES.find((recipe) => recipe.id === id);
}
