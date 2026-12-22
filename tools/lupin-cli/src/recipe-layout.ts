import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { canonicalJson } from './canonical-json.js';
import { CliError, EXIT } from './errors.js';

/**
 * OCI image-layout distribution for the signed plugin catalog, without a dependency.
 *
 * Mirrors `packages/plugin-sdk/src/oci-layout.mjs`: an OCI Image Layout 1.0.0 directory with one
 * artifact-manifest descriptor whose single layer is a canonical-JSON bundle of the catalog, its
 * signature and its public key. Every blob is held to its descriptor's digest and size before
 * the caller verifies the signature.
 */
export const OCI_LAYOUT_VERSION = '1.0.0';
export const OCI_INDEX_MEDIA_TYPE = 'application/vnd.oci.image.index.v1+json';
export const OCI_MANIFEST_MEDIA_TYPE = 'application/vnd.oci.image.manifest.v1+json';
export const OCI_EMPTY_CONFIG_MEDIA_TYPE = 'application/vnd.oci.empty.v1+json';
export const LUPIN_CATALOG_ARTIFACT_TYPE = 'application/vnd.lupin.catalog.v1';
export const LUPIN_CATALOG_LAYER_MEDIA_TYPE = 'application/vnd.lupin.catalog.bundle.v1+json';

const CATALOG_TITLE = 'lupin-plugin-catalog';
const DIGEST = /^sha256:[a-f0-9]{64}$/u;

export interface CatalogBundle {
  catalog: unknown;
  signature: string;
  publicKeyPem: string;
}

export interface LayoutReadResult extends CatalogBundle {
  manifestDigest: string;
}

export interface LayoutWriteResult {
  manifestDigest: string;
  layerDigest: string;
}

interface Entry {
  mediaType: string;
  digest: string;
  size: number;
}

function refuse(message: string): never {
  throw new CliError(message, EXIT.gateFailed);
}

function digestOf(bytes: Buffer | string): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

function jsonBytes(value: unknown): Buffer {
  return Buffer.from(canonicalJson(value), 'utf8');
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

function recordOf(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse(`${what} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function textOf(record: Record<string, unknown>, key: string, what: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) refuse(`${what} needs a ${key}`);
  return value;
}

function countOf(record: Record<string, unknown>, key: string, what: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    refuse(`${what} needs an integer ${key}`);
  }
  return value;
}

function entryOf(value: unknown, what: string): Entry {
  const record = recordOf(value, what);
  return {
    mediaType: textOf(record, 'mediaType', what),
    digest: textOf(record, 'digest', what),
    size: countOf(record, 'size', what),
  };
}

function blobPath(layoutDirectory: string, digest: string): string {
  if (!DIGEST.test(digest)) refuse(`Invalid OCI digest: ${digest}`);
  return path.join(layoutDirectory, 'blobs', 'sha256', digest.slice('sha256:'.length));
}

function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readBlob(layoutDirectory: string, entry: Entry, what: string): Promise<Buffer> {
  let bytes: Buffer;
  try {
    bytes = await readFile(blobPath(layoutDirectory, entry.digest));
  } catch (error) {
    refuse(`Could not read OCI ${what}: ${detailOf(error)}`);
  }
  if (digestOf(bytes) !== entry.digest) {
    refuse(`The OCI ${what} digest does not match its descriptor`);
  }
  if (bytes.length !== entry.size) {
    refuse(`The OCI ${what} size does not match its descriptor`);
  }
  return bytes;
}

async function readJsonFile(layoutDirectory: string, name: string): Promise<unknown> {
  let raw: Buffer;
  try {
    raw = await readFile(path.join(layoutDirectory, name));
  } catch (error) {
    refuse(`Could not read ${name}: ${detailOf(error)}`);
  }
  try {
    return JSON.parse(raw.toString('utf8')) as unknown;
  } catch {
    refuse(`${name} is not valid JSON`);
  }
}

function manifestDescriptorOf(index: Record<string, unknown>): unknown {
  if (index['schemaVersion'] !== 2 || !Array.isArray(index['manifests'])) {
    refuse('The OCI index is not schemaVersion 2 with a manifests array');
  }
  const manifests = index['manifests'] as unknown[];
  const byArtifact = manifests.find(
    (value) => field(value, 'artifactType') === LUPIN_CATALOG_ARTIFACT_TYPE,
  );
  const byMediaType = manifests.find(
    (value) => field(value, 'mediaType') === OCI_MANIFEST_MEDIA_TYPE,
  );
  const descriptor = byArtifact ?? byMediaType;
  if (descriptor === undefined) refuse('The OCI index carries no catalog manifest');
  return descriptor;
}

function catalogLayerOf(manifest: Record<string, unknown>): unknown {
  if (manifest['schemaVersion'] !== 2 || !Array.isArray(manifest['layers'])) {
    refuse('The OCI catalog manifest must be schemaVersion 2 with layers');
  }
  const layer = (manifest['layers'] as unknown[]).find(
    (value) => field(value, 'mediaType') === LUPIN_CATALOG_LAYER_MEDIA_TYPE,
  );
  if (layer === undefined) refuse('The OCI manifest has no catalog layer');
  return layer;
}

export async function readRecipeLayout(layoutDirectory: string): Promise<LayoutReadResult> {
  const layout = recordOf(await readJsonFile(layoutDirectory, 'oci-layout'), 'oci-layout');
  if (layout['imageLayoutVersion'] !== OCI_LAYOUT_VERSION) {
    refuse('Unsupported OCI layout version');
  }
  const index = recordOf(await readJsonFile(layoutDirectory, 'index.json'), 'index.json');
  const manifestEntry = entryOf(manifestDescriptorOf(index), 'manifest descriptor');
  if (manifestEntry.mediaType !== OCI_MANIFEST_MEDIA_TYPE) {
    refuse('The catalog manifest has an unexpected media type');
  }
  const manifestBytes = await readBlob(layoutDirectory, manifestEntry, 'manifest');
  const manifest = recordOf(
    (() => {
      try {
        return JSON.parse(manifestBytes.toString('utf8')) as unknown;
      } catch {
        refuse('The OCI manifest is not valid JSON');
      }
    })(),
    'manifest',
  );
  const layerRaw = catalogLayerOf(manifest);
  if (manifest['config'] !== undefined) {
    await readBlob(layoutDirectory, entryOf(manifest['config'], 'config descriptor'), 'config');
  }
  const layerBytes = await readBlob(
    layoutDirectory,
    entryOf(layerRaw, 'catalog layer descriptor'),
    'catalog layer',
  );
  const bundle = recordOf(
    (() => {
      try {
        return JSON.parse(layerBytes.toString('utf8')) as unknown;
      } catch {
        refuse('The catalog layer is not valid JSON');
      }
    })(),
    'catalog layer',
  );
  return {
    catalog: bundle['catalog'],
    signature: textOf(bundle, 'signature', 'The catalog layer'),
    publicKeyPem: textOf(bundle, 'publicKeyPem', 'The catalog layer'),
    manifestDigest: manifestEntry.digest,
  };
}

export async function writeRecipeLayout(
  layoutDirectory: string,
  bundle: CatalogBundle,
): Promise<LayoutWriteResult> {
  const bundleBytes = jsonBytes(bundle);
  const layer: Entry = {
    mediaType: LUPIN_CATALOG_LAYER_MEDIA_TYPE,
    digest: digestOf(bundleBytes),
    size: bundleBytes.length,
  };
  const configBytes = Buffer.from('{}', 'utf8');
  const config: Entry = {
    mediaType: OCI_EMPTY_CONFIG_MEDIA_TYPE,
    digest: digestOf(configBytes),
    size: configBytes.length,
  };
  const annotations = {
    'org.opencontainers.image.title': CATALOG_TITLE,
    'dev.lupin.catalog.version': String(field(bundle.catalog, 'version') ?? ''),
  };
  const manifestBytes = jsonBytes({
    schemaVersion: 2,
    mediaType: OCI_MANIFEST_MEDIA_TYPE,
    artifactType: LUPIN_CATALOG_ARTIFACT_TYPE,
    config,
    layers: [layer],
    annotations,
  });
  const manifestDigest = digestOf(manifestBytes);
  const index = {
    schemaVersion: 2,
    mediaType: OCI_INDEX_MEDIA_TYPE,
    manifests: [
      {
        mediaType: OCI_MANIFEST_MEDIA_TYPE,
        digest: manifestDigest,
        size: manifestBytes.length,
        artifactType: LUPIN_CATALOG_ARTIFACT_TYPE,
        annotations: {
          'org.opencontainers.image.title': CATALOG_TITLE,
          'org.opencontainers.image.ref.name': 'catalog',
        },
      },
    ],
  };
  await mkdir(path.join(layoutDirectory, 'blobs', 'sha256'), { recursive: true });
  await Promise.all([
    writeFile(blobPath(layoutDirectory, layer.digest), bundleBytes),
    writeFile(blobPath(layoutDirectory, config.digest), configBytes),
    writeFile(blobPath(layoutDirectory, manifestDigest), manifestBytes),
  ]);
  await writeFile(path.join(layoutDirectory, 'index.json'), jsonBytes(index));
  await writeFile(
    path.join(layoutDirectory, 'oci-layout'),
    jsonBytes({ imageLayoutVersion: OCI_LAYOUT_VERSION }),
  );
  return { manifestDigest, layerDigest: layer.digest };
}
