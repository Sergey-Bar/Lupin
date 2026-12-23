import { createHash, createPublicKey } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { canonicalJson, catalogDigest, validateCatalog, verifyCatalog } from './catalog.mjs';

/**
 * OCI image-layout distribution for the signed plugin catalog (plan 11.0 P2).
 *
 * The layout is the OCI Image Layout 1.0.0 directory shape: `oci-layout`, an `index.json` with
 * one manifest descriptor, and content-addressed blobs under `blobs/sha256/`. The manifest is an
 * OCI artifact manifest whose single layer is a JSON bundle of the catalog, its Ed25519 signature
 * and the public key that verifies it. Every descriptor digest and size is checked on read, and
 * the signature is verified after the layer bytes are read, so a tampered layer, manifest or
 * index is refused before any recipe can be installed.
 */
export const OCI_LAYOUT_VERSION = '1.0.0';
export const OCI_INDEX_MEDIA_TYPE = 'application/vnd.oci.image.index.v1+json';
export const OCI_MANIFEST_MEDIA_TYPE = 'application/vnd.oci.image.manifest.v1+json';
export const OCI_EMPTY_CONFIG_MEDIA_TYPE = 'application/vnd.oci.empty.v1+json';
export const LUPIN_CATALOG_ARTIFACT_TYPE = 'application/vnd.lupin.catalog.v1';
export const LUPIN_CATALOG_LAYER_MEDIA_TYPE = 'application/vnd.lupin.catalog.bundle.v1+json';

const DIGEST = /^sha256:[a-f0-9]{64}$/u;
const EMPTY_CONFIG = Buffer.from('{}', 'utf8');
const CATALOG_TITLE = 'lupin-plugin-catalog';

/** @param {Buffer | string} bytes */
export function sha256Digest(bytes) {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

/** @param {unknown} value */
function jsonBytes(value) {
  return Buffer.from(canonicalJson(value), 'utf8');
}

/**
 * @param {string} layoutDirectory
 * @param {unknown} digest
 */
function blobPath(layoutDirectory, digest) {
  if (typeof digest !== 'string' || !DIGEST.test(digest)) {
    throw new Error(`invalid OCI digest: ${String(digest)}`);
  }
  return path.join(layoutDirectory, 'blobs', 'sha256', digest.slice('sha256:'.length));
}

/**
 * @param {string} mediaType
 * @param {Buffer} bytes
 */
function descriptor(mediaType, bytes) {
  return { mediaType, digest: sha256Digest(bytes), size: bytes.length };
}

/** @param {Buffer} bytes @param {string} what */
function parseJson(bytes, what) {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error(`the OCI ${what} is not valid JSON`);
  }
}

/**
 * @param {string} layoutDirectory
 * @param {string} name
 */
async function readLayoutJson(layoutDirectory, name) {
  return parseJson(await readFile(path.join(layoutDirectory, name)), name);
}

/**
 * @param {string} layoutDirectory
 * @param {string} name
 * @param {unknown} value
 */
async function writeLayoutJson(layoutDirectory, name, value) {
  await writeFile(path.join(layoutDirectory, name), jsonBytes(value));
}

/**
 * Read one blob and hold it to its descriptor's digest and size.
 *
 * @param {string} layoutDirectory
 * @param {Record<string, unknown>} entry
 * @param {string} what
 */
async function readBlob(layoutDirectory, entry, what) {
  const bytes = await readFile(blobPath(layoutDirectory, entry['digest']));
  if (sha256Digest(bytes) !== entry['digest']) {
    throw new Error(`the OCI ${what} digest does not match its descriptor`);
  }
  if (bytes.length !== entry['size']) {
    throw new Error(`the OCI ${what} size does not match its descriptor`);
  }
  return bytes;
}

/**
 * @param {string} layoutDirectory
 * @param {Buffer} bytes
 */
async function writeBlob(layoutDirectory, bytes) {
  await writeFile(blobPath(layoutDirectory, sha256Digest(bytes)), bytes);
}

/**
 * Drop an OCI image layout containing the catalog, its signature and its public key.
 *
 * @param {string} catalogDirectory directory holding catalog.json, catalog.sig and public-key.pem
 * @param {string} layoutDirectory directory to write (created when absent)
 */
export async function writeCatalogLayout(catalogDirectory, layoutDirectory) {
  const [catalogRaw, signature, publicKeyPem] = await Promise.all([
    readFile(path.join(catalogDirectory, 'catalog.json'), 'utf8'),
    readFile(path.join(catalogDirectory, 'catalog.sig'), 'utf8'),
    readFile(path.join(catalogDirectory, 'public-key.pem'), 'utf8'),
  ]);
  const catalog = parseJson(Buffer.from(catalogRaw), 'catalog');
  if (!verifyCatalog(catalog, signature, publicKeyPem)) {
    throw new Error('plugin catalog signature did not verify');
  }
  validateCatalog(catalog);
  await mkdir(path.join(layoutDirectory, 'blobs', 'sha256'), { recursive: true });
  const layer = descriptor(
    LUPIN_CATALOG_LAYER_MEDIA_TYPE,
    jsonBytes({ catalog, signature, publicKeyPem }),
  );
  const config = descriptor(OCI_EMPTY_CONFIG_MEDIA_TYPE, EMPTY_CONFIG);
  const manifest = jsonBytes({
    schemaVersion: 2,
    mediaType: OCI_MANIFEST_MEDIA_TYPE,
    artifactType: LUPIN_CATALOG_ARTIFACT_TYPE,
    config,
    layers: [layer],
    annotations: {
      'org.opencontainers.image.title': CATALOG_TITLE,
      'dev.lupin.catalog.version': String(catalog.version),
    },
  });
  const manifestDescriptor = {
    ...descriptor(OCI_MANIFEST_MEDIA_TYPE, manifest),
    artifactType: LUPIN_CATALOG_ARTIFACT_TYPE,
    annotations: {
      'org.opencontainers.image.title': CATALOG_TITLE,
      'org.opencontainers.image.ref.name': 'catalog',
    },
  };
  await writeBlob(layoutDirectory, jsonBytes({ catalog, signature, publicKeyPem }));
  await writeBlob(layoutDirectory, EMPTY_CONFIG);
  await writeBlob(layoutDirectory, manifest);
  await writeLayoutJson(layoutDirectory, 'index.json', {
    schemaVersion: 2,
    mediaType: OCI_INDEX_MEDIA_TYPE,
    manifests: [manifestDescriptor],
  });
  await writeLayoutJson(layoutDirectory, 'oci-layout', {
    imageLayoutVersion: OCI_LAYOUT_VERSION,
  });
  return {
    layout: layoutDirectory,
    manifestDigest: manifestDescriptor.digest,
    layerDigest: layer.digest,
  };
}

/**
 * The one manifest descriptor of a catalog index.
 *
 * @param {Record<string, unknown>} index
 */
function catalogManifestOf(index) {
  if (index?.['schemaVersion'] !== 2 || !Array.isArray(index['manifests'])) {
    throw new Error('the OCI index must be schemaVersion 2 with a manifests array');
  }
  const manifests = index['manifests'];
  const manifest =
    manifests.find((entry) => entry?.['artifactType'] === LUPIN_CATALOG_ARTIFACT_TYPE) ??
    manifests.find((entry) => entry?.['mediaType'] === OCI_MANIFEST_MEDIA_TYPE);
  if (manifest === undefined) throw new Error('the OCI index carries no catalog manifest');
  return manifest;
}

/**
 * @param {string} layoutDirectory
 * @param {Record<string, unknown>} entry
 */
async function readManifest(layoutDirectory, entry) {
  if (entry['mediaType'] !== OCI_MANIFEST_MEDIA_TYPE) {
    throw new Error('the catalog manifest has an unexpected media type');
  }
  const manifest = parseJson(await readBlob(layoutDirectory, entry, 'manifest'), 'manifest');
  if (manifest?.['schemaVersion'] !== 2 || !Array.isArray(manifest['layers'])) {
    throw new Error('the OCI catalog manifest must be schemaVersion 2 with layers');
  }
  return manifest;
}

/**
 * @param {string} layoutDirectory
 * @param {Record<string, unknown>} manifest
 */
async function readBundle(layoutDirectory, manifest) {
  if (manifest['config'] !== undefined)
    await readBlob(layoutDirectory, manifest['config'], 'config');
  const layer = manifest['layers'].find(
    (entry) => entry?.['mediaType'] === LUPIN_CATALOG_LAYER_MEDIA_TYPE,
  );
  if (layer === undefined) throw new Error('the OCI manifest has no catalog layer');
  const bundle = parseJson(
    await readBlob(layoutDirectory, layer, 'catalog layer'),
    'catalog layer',
  );
  if (
    typeof bundle !== 'object' ||
    bundle === null ||
    typeof bundle['signature'] !== 'string' ||
    typeof bundle['publicKeyPem'] !== 'string'
  ) {
    throw new Error('the catalog layer needs a catalog, a signature and a public key');
  }
  return {
    catalog: bundle['catalog'],
    signature: bundle['signature'],
    publicKeyPem: bundle['publicKeyPem'],
  };
}

/**
 * A stable identifier for a public key, so two spellings of the same PEM compare equal.
 *
 * @param {string} publicKeyPem
 */
function keyFingerprint(publicKeyPem) {
  const der = createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  return sha256Digest(der);
}

/**
 * Read, verify and validate a catalog from an OCI image layout.
 *
 * The public key is a **trust anchor** and must come from the caller, not from the layout:
 * bytes in the layout prove integrity (digests match their descriptors) and nothing about
 * who signed them. A layout built around an attacker keypair is self-consistent, so the
 * signature is verified only against `options.publicKeyPem`, and a layout whose embedded key
 * is not that key is refused.
 *
 * @param {string} layoutDirectory
 * @param {{ publicKeyPem: string }} options the trusted key, from outside the layout
 */
export async function readCatalogLayout(layoutDirectory, options) {
  if (typeof options?.publicKeyPem !== 'string' || options.publicKeyPem.trim() === '') {
    throw new Error('readCatalogLayout needs a trusted publicKeyPem from outside the layout');
  }
  const layout = await readLayoutJson(layoutDirectory, 'oci-layout');
  if (layout?.['imageLayoutVersion'] !== OCI_LAYOUT_VERSION) {
    throw new Error('unsupported OCI layout version');
  }
  const index = await readLayoutJson(layoutDirectory, 'index.json');
  const manifestDescriptor = catalogManifestOf(index);
  const manifest = await readManifest(layoutDirectory, manifestDescriptor);
  const bundle = await readBundle(layoutDirectory, manifest);
  if (keyFingerprint(bundle.publicKeyPem) !== keyFingerprint(options.publicKeyPem)) {
    throw new Error('the layout public key does not match the trusted public key');
  }
  if (!verifyCatalog(bundle.catalog, bundle.signature, options.publicKeyPem)) {
    throw new Error('plugin catalog signature did not verify');
  }
  validateCatalog(bundle.catalog);
  return {
    catalog: bundle.catalog,
    manifestDigest: manifestDescriptor['digest'],
    catalogDigest: catalogDigest(bundle.catalog),
  };
}
