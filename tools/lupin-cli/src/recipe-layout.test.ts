import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readRecipeLayout, writeRecipeLayout } from './recipe-layout.js';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lupin-layout-'));
  temporary.push(dir);
  return dir;
}

async function baseLayout(): Promise<string> {
  const dir = await tempDir();
  await writeRecipeLayout(dir, {
    catalog: { version: 1, plugins: [], recipes: [] },
    signature: 'sig',
    publicKeyPem: 'key',
  });
  return dir;
}

interface IndexShape {
  schemaVersion: number;
  manifests: Array<{
    digest: string;
    size: number;
    mediaType: string;
    artifactType?: string;
  }>;
}

interface ManifestShape {
  schemaVersion: number;
  mediaType: string;
  config?: { mediaType: string; digest: string; size: number };
  layers: Array<{ mediaType: string; digest: string; size: number }>;
}

function sha(bytes: Buffer): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

function blobPath(dir: string, digest: string): string {
  return path.join(dir, 'blobs', 'sha256', digest.slice('sha256:'.length));
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T;
}

async function indexOf(dir: string): Promise<IndexShape> {
  return readJson<IndexShape>(path.join(dir, 'index.json'));
}

async function writeIndex(dir: string, index: IndexShape): Promise<void> {
  await writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
}

async function manifestOf(dir: string): Promise<ManifestShape> {
  const index = await indexOf(dir);
  return readJson<ManifestShape>(blobPath(dir, index.manifests[0]!.digest));
}

async function writeManifest(dir: string, manifest: ManifestShape): Promise<void> {
  const bytes = Buffer.from(JSON.stringify(manifest));
  const digest = sha(bytes);
  await writeFile(blobPath(dir, digest), bytes);
  const index = await indexOf(dir);
  index.manifests[0]!.digest = digest;
  index.manifests[0]!.size = bytes.length;
  await writeIndex(dir, index);
}

async function writeLayer(dir: string, bytes: Buffer): Promise<void> {
  const digest = sha(bytes);
  await writeFile(blobPath(dir, digest), bytes);
  const manifest = await manifestOf(dir);
  manifest.layers[0] = { ...manifest.layers[0]!, digest, size: bytes.length };
  await writeManifest(dir, manifest);
}

describe('OCI recipe layout reader guards', () => {
  it('round-trips a bundle and returns the manifest digest', async () => {
    const dir = await baseLayout();
    const loaded = await readRecipeLayout(dir);
    expect(loaded).toMatchObject({ signature: 'sig', publicKeyPem: 'key' });
    expect(loaded.manifestDigest).toBe((await indexOf(dir)).manifests[0]!.digest);
  });

  it('refuses a missing, invalid or wrong-version oci-layout file', async () => {
    const missing = await tempDir();
    await expect(readRecipeLayout(missing)).rejects.toThrow(/Could not read oci-layout/u);

    const badJson = await tempDir();
    await writeFile(path.join(badJson, 'oci-layout'), '{');
    await expect(readRecipeLayout(badJson)).rejects.toThrow(/oci-layout is not valid JSON/u);

    const wrong = await baseLayout();
    await writeFile(
      path.join(wrong, 'oci-layout'),
      JSON.stringify({ imageLayoutVersion: '2.0.0' }),
    );
    await expect(readRecipeLayout(wrong)).rejects.toThrow(/Unsupported OCI layout version/u);

    const array = await baseLayout();
    await writeFile(path.join(array, 'oci-layout'), '[]');
    await expect(readRecipeLayout(array)).rejects.toThrow(/oci-layout must be a JSON object/u);
  });

  it('refuses an index that is invalid JSON, not schemaVersion 2, or carries no catalog manifest', async () => {
    const badJson = await baseLayout();
    await writeFile(path.join(badJson, 'index.json'), 'not json');
    await expect(readRecipeLayout(badJson)).rejects.toThrow(/index\.json is not valid JSON/u);

    const schema = await baseLayout();
    await writeFile(
      path.join(schema, 'index.json'),
      JSON.stringify({ schemaVersion: 3, manifests: [] }),
    );
    await expect(readRecipeLayout(schema)).rejects.toThrow(/not schemaVersion 2/u);

    const array = await baseLayout();
    await writeFile(path.join(array, 'index.json'), '[]');
    await expect(readRecipeLayout(array)).rejects.toThrow(/index\.json must be a JSON object/u);

    const none = await baseLayout();
    const noneIndex = await indexOf(none);
    noneIndex.manifests[0] = {
      ...noneIndex.manifests[0]!,
      artifactType: 'application/other',
      mediaType: 'application/other',
    };
    await writeIndex(none, noneIndex);
    await expect(readRecipeLayout(none)).rejects.toThrow(/carries no catalog manifest/u);
  });

  it('refuses a manifest with a wrong media type, a missing blob, a wrong digest or a wrong size', async () => {
    const wrongMedia = await baseLayout();
    const index = await indexOf(wrongMedia);
    index.manifests[0]!.mediaType = 'application/other';
    await writeIndex(wrongMedia, index);
    await expect(readRecipeLayout(wrongMedia)).rejects.toThrow(/unexpected media type/u);

    const missingBlob = await baseLayout();
    const missingIndex = await indexOf(missingBlob);
    await unlink(blobPath(missingBlob, missingIndex.manifests[0]!.digest));
    await expect(readRecipeLayout(missingBlob)).rejects.toThrow(/Could not read OCI manifest/u);

    const badSize = await baseLayout();
    const sizeIndex = await indexOf(badSize);
    sizeIndex.manifests[0]!.size += 1;
    await writeIndex(badSize, sizeIndex);
    await expect(readRecipeLayout(badSize)).rejects.toThrow(/size does not match/u);

    const badDigest = await baseLayout();
    const digestIndex = await indexOf(badDigest);
    const manifestPath = blobPath(badDigest, digestIndex.manifests[0]!.digest);
    await writeFile(manifestPath, Buffer.concat([await readFile(manifestPath), Buffer.from(' ')]));
    await expect(readRecipeLayout(badDigest)).rejects.toThrow(/digest does not match/u);

    const badBlobPath = await baseLayout();
    const pathIndex = await indexOf(badBlobPath);
    pathIndex.manifests[0]!.digest = '../outside';
    await writeIndex(badBlobPath, pathIndex);
    await expect(readRecipeLayout(badBlobPath)).rejects.toThrow(/Invalid OCI digest/u);
  });

  it('refuses a manifest that is not JSON, lacks layers, or has no catalog layer', async () => {
    const notJson = await baseLayout();
    const notJsonIndex = await indexOf(notJson);
    const badBytes = Buffer.from('{');
    const badDigest = sha(badBytes);
    await writeFile(blobPath(notJson, badDigest), badBytes);
    notJsonIndex.manifests[0]!.digest = badDigest;
    notJsonIndex.manifests[0]!.size = badBytes.length;
    await writeIndex(notJson, notJsonIndex);
    await expect(readRecipeLayout(notJson)).rejects.toThrow(/manifest is not valid JSON/u);

    const noLayersProperty = await baseLayout();
    await writeManifest(noLayersProperty, {
      schemaVersion: 2,
      mediaType: 'application/vnd.oci.image.manifest.v1+json',
      layers: [],
    });
    const noLayersManifest = await manifestOf(noLayersProperty);
    delete (noLayersManifest as unknown as Record<string, unknown>)['layers'];
    await writeManifest(noLayersProperty, noLayersManifest);
    await expect(readRecipeLayout(noLayersProperty)).rejects.toThrow(
      /schemaVersion 2 with layers/u,
    );

    const noLayer = await baseLayout();
    const manifest = await manifestOf(noLayer);
    manifest.layers = [];
    await writeManifest(noLayer, manifest);
    await expect(readRecipeLayout(noLayer)).rejects.toThrow(/has no catalog layer/u);

    const config = await baseLayout();
    const configManifest = await manifestOf(config);
    delete configManifest.config;
    await writeManifest(config, configManifest);
    expect((await readRecipeLayout(config)).signature).toBe('sig');
  });

  it('refuses config or layer blobs that fail their digest and layer that is not JSON or incomplete', async () => {
    const configTamper = await baseLayout();
    const configManifest = await manifestOf(configTamper);
    const configPath = blobPath(configTamper, configManifest.config!.digest);
    await writeFile(configPath, Buffer.from('{"x":1}'));
    await expect(readRecipeLayout(configTamper)).rejects.toThrow(/config digest does not match/u);

    const layerNotJson = await baseLayout();
    await writeLayer(layerNotJson, Buffer.from('{'));
    await expect(readRecipeLayout(layerNotJson)).rejects.toThrow(
      /catalog layer is not valid JSON/u,
    );

    const layerArray = await baseLayout();
    await writeLayer(layerArray, Buffer.from('[]'));
    await expect(readRecipeLayout(layerArray)).rejects.toThrow(/must be a JSON object/u);

    const incomplete = await baseLayout();
    await writeLayer(incomplete, Buffer.from(JSON.stringify({ catalog: {}, publicKeyPem: 'k' })));
    await expect(readRecipeLayout(incomplete)).rejects.toThrow(/needs a signature/u);
  });

  it('writes a layout when the catalog has no version', async () => {
    const dir = await tempDir();
    const result = await writeRecipeLayout(dir, {
      catalog: {},
      signature: 's',
      publicKeyPem: 'k',
    });
    expect(result.manifestDigest).toMatch(/^sha256:/u);
    const index = await indexOf(dir);
    const manifest = await readJson<{ annotations: { 'dev.lupin.catalog.version': string } }>(
      blobPath(dir, index.manifests[0]!.digest),
    );
    expect(manifest.annotations['dev.lupin.catalog.version']).toBe('');
    expect((await readRecipeLayout(dir)).signature).toBe('s');
  });
});
