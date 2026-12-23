import { createHash, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Canonical JSON: sorted object keys, array order kept, no whitespace. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export const ALLOWED_PERMISSIONS = new Set([
  'artifact:read',
  'artifact:write',
  'github:checks:read',
  'github:checks:write',
  'metrics:write',
]);

export function catalogDigest(catalog) {
  return `sha256:${createHash('sha256').update(canonicalJson(catalog), 'utf8').digest('hex')}`;
}

export function signCatalog(catalog, privateKeyPem) {
  return sign(null, Buffer.from(canonicalJson(catalog), 'utf8'), privateKeyPem).toString('base64');
}

export function verifyCatalog(catalog, signature, publicKeyPem) {
  const key = createPublicKey(publicKeyPem);
  return verify(
    null,
    Buffer.from(canonicalJson(catalog), 'utf8'),
    key,
    Buffer.from(String(signature).trim(), 'base64'),
  );
}

function validatePluginPermissions(permissions) {
  for (const permission of permissions) {
    if (!ALLOWED_PERMISSIONS.has(permission)) {
      throw new Error(`unknown plugin permission: ${permission}`);
    }
  }
}

function validatePlugins(catalog) {
  const pluginIds = new Set();
  for (const plugin of catalog.plugins ?? []) {
    if (pluginIds.has(plugin.id)) throw new Error(`duplicate plugin id: ${plugin.id}`);
    pluginIds.add(plugin.id);
    validatePluginPermissions(plugin.permissions ?? []);
  }
  return pluginIds;
}

function validateRecipes(catalog, pluginIds) {
  for (const recipe of catalog.recipes ?? []) {
    for (const step of recipe.steps ?? []) {
      if (!pluginIds.has(step.plugin)) {
        throw new Error(`recipe ${recipe.id} names unknown plugin ${step.plugin}`);
      }
    }
  }
}

export function validateCatalog(catalog) {
  const pluginIds = validatePlugins(catalog);
  validateRecipes(catalog, pluginIds);
  return catalog;
}

export function loadCatalog(directory = path.join(here, '..', 'catalog')) {
  const catalog = JSON.parse(readFileSync(path.join(directory, 'catalog.json'), 'utf8'));
  const signature = readFileSync(path.join(directory, 'catalog.sig'), 'utf8');
  const publicKey = readFileSync(path.join(directory, 'public-key.pem'), 'utf8');
  if (!verifyCatalog(catalog, signature, publicKey)) {
    throw new Error('plugin catalog signature did not verify');
  }
  return validateCatalog(catalog);
}
