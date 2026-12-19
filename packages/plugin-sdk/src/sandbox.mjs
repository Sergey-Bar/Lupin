import vm from 'node:vm';

function freeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const child of Object.values(value)) freeze(child);
  return Object.freeze(value);
}

/**
 * Run a plugin script in an isolated V8 context with no host capabilities.
 *
 * The plugin must declare its permissions; every one must be in the installed grant.
 * The context exposes only JSON/Math, a frozen input, and no process, require, fetch,
 * timers or dynamic code generation. `timeoutMs` bounds a runaway loop.
 */
export function runSandboxed(source, input, options = {}) {
  const { grant = [], required = [], timeoutMs = 100 } = options;
  const granted = new Set(grant);
  for (const permission of required) {
    if (!granted.has(permission)) {
      throw new Error(`plugin permission not granted: ${permission}`);
    }
  }
  const context = vm.createContext(
    { input: freeze(JSON.parse(JSON.stringify(input ?? null))) },
    { codeGeneration: { strings: false, wasm: false } },
  );
  const script = new vm.Script(`"use strict"; (function () { ${String(source)} })()`, {
    filename: 'plugin-sandbox.js',
  });
  return script.runInContext(context, { timeout: timeoutMs });
}
