import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { it, expect } from 'vitest';
import { browseFolders } from './folder-browser.js';

it('lists only visible directories and navigates using absolute paths', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'lupin-folder-browser-'));
  try {
    await mkdir(path.join(root, 'my project'));
    await mkdir(path.join(root, '.hidden'));
    await writeFile(path.join(root, 'secret.txt'), 'not exposed');
    const listing = await browseFolders(root);
    expect(listing.folders).toEqual([
      { name: 'my project', path: path.join(listing.path, 'my project') },
    ]);
    const child = await browseFolders(listing.folders[0]?.path);
    expect(child.parent).toBe(listing.path);
    expect(child.folders).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it('rejects relative and unavailable paths without leaking filesystem errors', async () => {
  await expect(browseFolders('../')).rejects.toMatchObject({ code: 'INVALID_REQUEST_BODY' });
  await expect(
    browseFolders(path.join(tmpdir(), 'missing-folder-browser', 'absent')),
  ).rejects.toMatchObject({ code: 'INVALID_REQUEST_BODY' });
});
