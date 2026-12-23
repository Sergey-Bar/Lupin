/**
 * Mobile shell primitives: an offline approval queue and push subscription.
 *
 * Both take their browser dependencies as parameters so the shell logic can be tested
 * without a DOM and hosted inside the installable PWA (`public/manifest.webmanifest`).
 */
export const APPROVAL_QUEUE_KEY = 'lupin.mobile.pending-approvals';

/**
 * @typedef {object} StorageLike
 * @property {(key: string) => string | null} getItem
 * @property {(key: string, value: string) => void} setItem
 */

/**
 * @typedef {object} ApprovalItem
 * @property {string} caseId
 * @property {string} approvalId
 * @property {'approved' | 'rejected'} decision
 * @property {string | null} [note]
 * @property {string} [queuedAt]
 */

/**
 * @typedef {object} ApprovalQueueOptions
 * @property {StorageLike} [storage]
 * @property {string} [storageKey]
 * @property {string} [baseUrl]
 * @property {(url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>} [fetchImpl]
 */

/**
 * @param {string} value
 * @returns {string}
 */
function withoutTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return value.slice(0, end);
}

export class OfflineApprovalQueue {
  /** @param {ApprovalQueueOptions} [options] */
  constructor(options = {}) {
    /** @type {StorageLike | undefined} */
    this.storage = options.storage ?? globalThis.localStorage;
    this.storageKey = options.storageKey ?? APPROVAL_QUEUE_KEY;
    this.baseUrl = withoutTrailingSlashes(options.baseUrl ?? '');
    /** @type {(url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>} */
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  /** @returns {ApprovalItem[]} */
  list() {
    try {
      const parsed = JSON.parse(this.storage?.getItem(this.storageKey) ?? '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /** @param {ApprovalItem[]} items */
  save(items) {
    this.storage?.setItem(this.storageKey, JSON.stringify(items));
  }

  /**
   * @param {Partial<ApprovalItem> & {
   *   caseId: string;
   *   approvalId: string;
   *   decision: 'approved' | 'rejected';
   * }} item
   * @returns {ApprovalItem}
   */
  enqueue(item) {
    const entry = {
      caseId: item.caseId,
      approvalId: item.approvalId,
      decision: item.decision,
      note: item.note ?? null,
      queuedAt: item.queuedAt ?? new Date().toISOString(),
    };
    const items = [...this.list(), entry];
    this.save(items);
    return entry;
  }

  /** @returns {Promise<{ sent: number; kept: number }>} */
  async flush() {
    const pending = this.list();
    /** @type {ApprovalItem[]} */
    const kept = [];
    let sent = 0;
    for (const item of pending) {
      const path = `${this.baseUrl}/api/v1/cases/${encodeURIComponent(item.caseId)}/approvals/${encodeURIComponent(item.approvalId)}/decision`;
      try {
        const response = await this.fetchImpl(path, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status: item.decision, note: item.note }),
        });
        if (response.ok || response.status === 404 || response.status === 409) {
          sent += 1;
          continue;
        }
      } catch {
        // Offline or unreachable: keep the approval for the next flush.
      }
      kept.push(item);
    }
    this.save(kept);
    return { sent, kept: kept.length };
  }
}

/**
 * @typedef {object} PushRegistration
 * @property {{
 *   subscribe: (options: {
 *     userVisibleOnly: boolean;
 *     applicationServerKey: string;
 *   }) => Promise<{ endpoint: string }>;
 * }} [pushManager]
 */

/**
 * @param {{ registration: PushRegistration; applicationServerKey: string }} options
 * @returns {Promise<string>}
 */
export async function subscribeToPush({ registration, applicationServerKey }) {
  if (registration?.pushManager === undefined) {
    throw new Error('Push is not supported by this registration');
  }
  if (!applicationServerKey || applicationServerKey.length === 0) {
    throw new Error('A VAPID application server key is required');
  }
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });
  return subscription.endpoint;
}

/**
 * @param {{ serviceWorker?: { register: (url: string) => Promise<unknown> } }} container
 * @param {string} [serviceWorkerUrl]
 * @returns {Promise<unknown>}
 */
export async function registerMobileShell(container, serviceWorkerUrl = '/sw.js') {
  if (container?.serviceWorker === undefined) {
    throw new Error('Service workers are not available');
  }
  return container.serviceWorker.register(serviceWorkerUrl);
}
