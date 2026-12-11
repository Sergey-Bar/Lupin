import { ToolRecipeSchema, type ToolRecipe } from './schemas/tool-recipe.js';

/**
 * The starter catalog (plan task 3.3).
 *
 * Three recipes on three real, digest-pinned images already used by this repository: k6, ZAP
 * and Alpine. They are here because a recipe has to be a row the executor can read, not a
 * schema in search of an example; the Wave 4 matrix adds the rest as rows. A row that does not
 * parse cannot be imported at all, so a malformed catalog fails before a runner starts.
 */
const rows: readonly unknown[] = [
  {
    id: 'playwright',
    category: 'browser',
    backend: 'container',
    image:
      'mcr.microsoft.com/playwright:v1.55.0-noble@sha256:b27e719ecbfef153e13fd24e8341736733bf2658b229677eb21ff57ff5d7fb29',
    argv: ['npx', 'playwright', 'test', '--reporter=json'],
    env: ['PLAYWRIGHT_JSON_OUTPUT_NAME', 'BASE_URL', 'CI'],
    mounts: [
      { source: 'workspace', target: '/work', readOnly: true },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/playwright.json'],
    reportFormat: 'playwright-json',
    timeoutSec: 1800,
    network: 'egress-allowlist',
    healthcheck: 'npx playwright --version',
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
      { source: 'workspace', target: '/work', readOnly: true },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/junit.xml'],
    reportFormat: 'junit-xml',
    timeoutSec: 1800,
    network: 'egress-allowlist',
    healthcheck: 'cypress version',
    support: 'execute',
    evidence: 'quality.browser',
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
      { source: 'workspace', target: '/work', readOnly: true },
      { source: 'artifacts', target: '/out', readOnly: false },
    ],
    reportGlobs: ['/out/k6.json'],
    reportFormat: 'k6-json',
    timeoutSec: 3600,
    network: 'egress-allowlist',
    healthcheck: 'k6 version',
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
