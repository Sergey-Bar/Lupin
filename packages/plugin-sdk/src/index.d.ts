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
    name: string;
    steps: Array<{ plugin: string; action: string }>;
  }>;
}

export function loadCatalog(directory?: string): SignedCatalog;
export function verifyCatalog(
  catalog: SignedCatalog,
  signature: string,
  publicKeyPem: string,
): boolean;
export function runSandboxed(
  source: string,
  input: unknown,
  options?: {
    grant?: PluginPermission[];
    required?: PluginPermission[];
    timeoutMs?: number;
  },
): unknown;
