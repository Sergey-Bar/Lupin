import { generateKeyPairSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { catalogDigest, loadCatalog, signCatalog } from './catalog.mjs';
import { readCatalogLayout, sha256Digest, writeCatalogLayout } from './oci-layout.mjs';

const catalogDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'catalog',
);
const shippedKey = async () => readFile(path.join(catalogDirectory, 'public-key.pem'), 'utf8');
const temporary = [];

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempLayout() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lupin-oci-'));
  temporary.push(dir);
  return dir;
}

function blobFile(layout, digest) {
  return path.join(layout, 'blobs', 'sha256', digest.slice('sha256:'.length));
}

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

async function layerDigestOf(layout, manifestDigest) {
  const manifest = await readJson(blobFile(layout, manifestDigest));
  return manifest.layers[0].digest;
}

async function rewriteBundle(layout, manifestDigest, bundle) {
  const indexFile = path.join(layout, 'index.json');
  const index = await readJson(indexFile);
  const manifest = await readJson(blobFile(layout, manifestDigest));
  const bytes = Buffer.from(JSON.stringify(bundle), 'utf8');
  const layerDigest = sha256Digest(bytes);
  await writeFile(blobFile(layout, layerDigest), bytes);
  manifest.layers = [{ ...manifest.layers[0], digest: layerDigest, size: bytes.length }];
  const manifestBytes = Buffer.from(JSON.stringify(manifest), 'utf8');
  const nextManifestDigest = sha256Digest(manifestBytes);
  await writeFile(blobFile(layout, nextManifestDigest), manifestBytes);
  index.manifests[0].digest = nextManifestDigest;
  index.manifests[0].size = manifestBytes.length;
  await writeFile(indexFile, JSON.stringify(index));
}

test('the shipped catalog round-trips through an OCI image layout', async () => {
  const layout = await tempLayout();
  const written = await writeCatalogLayout(catalogDirectory, layout);
  const loaded = await readCatalogLayout(layout, { publicKeyPem: await shippedKey() });
  assert.equal(
    written.manifestDigest,
    'sha256:fe9359920302dfc3fc22ea8ef29136d89edfd6b1dcc645bb8d93dddd1870da34',
  );
  assert.equal(
    written.layerDigest,
    'sha256:cafcf93f98cd0244da6c5e30b6d1d6886519fc3e701c70c6645d6f6a071c3dc8',
  );
  assert.deepEqual(loaded.catalog, loadCatalog());
  assert.equal(loaded.manifestDigest, written.manifestDigest);
  assert.equal(catalogDigest(loaded.catalog), catalogDigest(loadCatalog()));
  const layoutFile = await readJson(path.join(layout, 'oci-layout'));
  assert.equal(layoutFile.imageLayoutVersion, '1.0.0');
  const index = await readJson(path.join(layout, 'index.json'));
  assert.equal(index.manifests.length, 1);
  assert.equal(index.manifests[0].artifactType, 'application/vnd.lupin.catalog.v1');
  assert.equal(index.manifests[0].digest, written.manifestDigest);
  assert.match(await layerDigestOf(layout, written.manifestDigest), /^sha256:[a-f0-9]{64}$/u);
});

test('a tampered layer is refused by its descriptor digest', async () => {
  const layout = await tempLayout();
  const written = await writeCatalogLayout(catalogDirectory, layout);
  const layerDigest = await layerDigestOf(layout, written.manifestDigest);
  const file = blobFile(layout, layerDigest);
  await writeFile(file, Buffer.concat([await readFile(file), Buffer.from(' ')]));
  await assert.rejects(
    readCatalogLayout(layout, { publicKeyPem: await shippedKey() }),
    /digest does not match/u,
  );
});

test('a layer re-digested with a tampered catalog is refused by the signature', async () => {
  const layout = await tempLayout();
  const written = await writeCatalogLayout(catalogDirectory, layout);
  const layerDigest = await layerDigestOf(layout, written.manifestDigest);
  const bundle = await readJson(blobFile(layout, layerDigest));
  bundle.catalog.plugins[0].permissions.push('artifact:read');
  await rewriteBundle(layout, written.manifestDigest, bundle);
  await assert.rejects(
    readCatalogLayout(layout, { publicKeyPem: await shippedKey() }),
    /signature did not verify/u,
  );
});

test('an index descriptor whose size disagrees with its blob is refused', async () => {
  const layout = await tempLayout();
  const written = await writeCatalogLayout(catalogDirectory, layout);
  const indexFile = path.join(layout, 'index.json');
  const index = await readJson(indexFile);
  index.manifests[0].size += 1;
  await writeFile(indexFile, JSON.stringify(index));
  await assert.rejects(
    readCatalogLayout(layout, { publicKeyPem: await shippedKey() }),
    /size does not match/u,
  );
  assert.equal(typeof written.layerDigest, 'string');
});

test('a self-consistent layout signed by another keypair is refused unless that key is the trust anchor', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const attackerKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const catalog = { version: 1, plugins: [], recipes: [] };
  const attackerCatalog = await tempLayout();
  await writeFile(path.join(attackerCatalog, 'catalog.json'), JSON.stringify(catalog));
  await writeFile(path.join(attackerCatalog, 'catalog.sig'), signCatalog(catalog, privateKey));
  await writeFile(path.join(attackerCatalog, 'public-key.pem'), attackerKey);
  const layout = await tempLayout();
  await writeCatalogLayout(attackerCatalog, layout);
  await assert.rejects(
    readCatalogLayout(layout, { publicKeyPem: await shippedKey() }),
    /does not match the trusted public key/u,
  );
  const accepted = await readCatalogLayout(layout, { publicKeyPem: attackerKey });
  assert.deepEqual(accepted.catalog, catalog);
  await assert.rejects(readCatalogLayout(layout, {}), /needs a trusted publicKeyPem/u);
});
