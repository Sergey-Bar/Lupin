import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  OfflineApprovalQueue,
  registerMobileShell,
  subscribeToPush,
} from '../../apps/mobile/src/shell.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function memoryStorage() {
  /** @type {Map<string, string>} */
  const values = new Map();
  return {
    /** @param {string} key */
    getItem: (key) => values.get(key) ?? null,
    /** @param {string} key @param {string} value */
    setItem: (key, value) => values.set(key, value),
  };
}

test('the mobile package ships an installable manifest and service worker', () => {
  const manifest = JSON.parse(
    readFileSync(path.join(root, 'apps/mobile/public/manifest.webmanifest'), 'utf8'),
  );
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.start_url);
  assert.ok(manifest.icons.length >= 1);
  const worker = readFileSync(path.join(root, 'apps/mobile/public/sw.js'), 'utf8');
  assert.match(worker, /addEventListener\('push'/u);
  assert.match(worker, /showNotification/u);
  assert.ok(existsSync(path.join(root, 'apps/mobile/package.json')));
});

test('offline approvals queue, survive a failed sync, and flush once online', async () => {
  const storage = memoryStorage();
  /** @type {Array<{ url: string; init: RequestInit }>} */
  const calls = [];
  let online = false;
  /** @param {string} url @param {RequestInit} init */
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (!online) throw new Error('offline');
    return { ok: true, status: 200 };
  };
  const queue = new OfflineApprovalQueue({ storage, baseUrl: 'https://lupin.example', fetchImpl });
  queue.enqueue({
    caseId: 'case 1',
    approvalId: 'approval/2',
    decision: 'approved',
    note: 'Ship it',
  });
  assert.equal(queue.list().length, 1);
  assert.deepEqual(await queue.flush(), { sent: 0, kept: 1 });
  assert.equal(queue.list().length, 1);
  online = true;
  assert.deepEqual(await queue.flush(), { sent: 1, kept: 0 });
  assert.equal(queue.list().length, 0);
  const last = calls.at(-1);
  assert.ok(last);
  assert.equal(
    last.url,
    'https://lupin.example/api/v1/cases/case%201/approvals/approval%2F2/decision',
  );
  assert.deepEqual(JSON.parse(String(last.init.body)), {
    status: 'approved',
    note: 'Ship it',
  });
});

test('push subscription requires support and a VAPID key', async () => {
  const registration = {
    pushManager: {
      /** @param {{ userVisibleOnly: boolean; applicationServerKey: string }} options */
      subscribe: async (options) => {
        assert.equal(options.userVisibleOnly, true);
        assert.equal(options.applicationServerKey, 'vapid-key');
        return { endpoint: 'https://push.example/sub' };
      },
    },
  };
  assert.equal(
    await subscribeToPush({ registration, applicationServerKey: 'vapid-key' }),
    'https://push.example/sub',
  );
  await assert.rejects(() => subscribeToPush({ registration, applicationServerKey: '' }));
  await assert.rejects(() => subscribeToPush({ registration: {}, applicationServerKey: 'k' }));
  const container = {
    serviceWorker: {
      /** @param {string} url */
      register: async (url) => ({ url }),
    },
  };
  assert.deepEqual(await registerMobileShell(container), { url: '/sw.js' });
});
