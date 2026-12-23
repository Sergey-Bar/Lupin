/**
 * Plugin SDK surface. A plugin exports `activate(context)` and declares only the
 * permissions listed in the signed catalog.
 */
export type PluginPermission =
  | 'artifact:read'
  | 'artifact:write'
  | 'github:checks:read'
  | 'github:checks:write'
  | 'metrics:write';

export interface PluginContext {
  readonly pluginId: string;
  readonly permissions: readonly PluginPermission[];
  readonly input: Readonly<Record<string, unknown>>;
}

export interface PluginModule {
  activate(context: PluginContext): Promise<unknown> | unknown;
}

export interface SignedCatalog {
  version: number;
  plugins: Array<{
    id: string;
    name: string;
    version: string;
    permissions: PluginPermission[];
    entry: string;
  }>;
  recipes: Array<{
    id: string;
    name?: string;
    steps: Array<{ plugin: string; action?: string }>;
  }>;
}

export const ALLOWED_PERMISSIONS: ReadonlySet<string>;
export const OCI_LAYOUT_VERSION: string;
export const LUPIN_CATALOG_ARTIFACT_TYPE: string;
export const LUPIN_CATALOG_LAYER_MEDIA_TYPE: string;

export function canonicalJson(value: unknown): string;
export function catalogDigest(catalog: SignedCatalog): string;
export function signCatalog(catalog: SignedCatalog, privateKeyPem: string): string;
export function validateCatalog(catalog: unknown): SignedCatalog;
export function loadCatalog(directory?: string): SignedCatalog;
export function verifyCatalog(
  catalog: SignedCatalog,
  signature: string,
  publicKeyPem: string,
): boolean;
export function writeCatalogLayout(
  catalogDirectory: string,
  layoutDirectory: string,
): Promise<{
  layout: string;
  manifestDigest: string;
  layerDigest: string;
}>;
export function readCatalogLayout(
  layoutDirectory: string,
  options: { publicKeyPem: string },
): Promise<{
  catalog: SignedCatalog;
  manifestDigest: string;
  catalogDigest: string;
}>;
export function runSandboxed(
  source: string,
  input: unknown,
  options?: {
    grant?: PluginPermission[];
    required?: PluginPermission[];
    timeoutMs?: number;
  },
): unknown;
