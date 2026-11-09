import { syncApi } from "../api/client";
import type { AttemptIn } from "../api/types";
import { emitSyncChange } from "./syncEvents";

/**
 * The attempt queue for one practice session (SPEC 10). Every attempt gets a client UUID when
 * it is scored and is saved to localStorage under the session id at once, so a reload, a closed
 * tab or a dropped connection loses nothing (`outbox.ts` sends what is left on the next app
 * start). Attempts go to POST /sessions/{id}/attempts in batches
 * (when `batchSize` are waiting, or `flushAfterMs` after the oldest unsent one), and a failed
 * post is retried with exponential backoff. The server reports duplicates for client ids it
 * already has; those count as delivered. Stored entries hold ids, scores and timestamps only:
 * never the child's name.
 *
 * Posts go through `syncApi`, which has no global 401 handler: a login that lapses while the
 * child practises never swaps kid mode for the login screen (SPEC 19.1). Responses:
 * - 2xx: accepted and duplicate ids leave the queue; the time is kept as the last sync.
 * - no answer within `timeoutMs`: the post is aborted and retried with the same client ids
 *   (the server answers a resend of a batch it already logged with duplicates).
 * - network error, 5xx, 408, 409 (a write race), 429: kept; retried with backoff.
 * - 401: kept; the queue pauses (no retries) until `resume()`, which the app calls after the
 *   parent signs in again (outbox.resumeOutbox).
 * - 422: the whole batch was refused because one attempt is invalid. The batch is re-sent one
 *   attempt at a time so the valid ones are logged; an attempt refused on its own moves to the
 *   refused store (`ss:attempts-refused:<id>`, with status and code) for the parent to send
 *   again or discard. Nothing is dropped silently.
 * - 403/404: the session is not this login's (or is gone); the whole queue moves to the
 *   refused store the same way.
 *
 * Tabs share localStorage, so an open queue holds a lease (`ss:attempts-owner:<id>`, this tab's
 * id and a heartbeat every 5 s), released on close and on `pagehide`. Recovery in another tab
 * skips sessions with a fresh lease and tries again once it could have expired.
 */

const PREFIX = "ss:attempts:";
const OWNER = "ss:attempts-owner:";
const REFUSED = "ss:attempts-refused:";
export const LAST_SYNC = "ss:sync-last";
export const LEASE_MS = 15_000;
const HEARTBEAT_MS = 5_000;
const TAB_KEY = "ss:tab-id";

/**
 * Identifies this tab among tabs sharing localStorage. Kept in sessionStorage, which survives a
 * reload of the same tab, so a reloaded page recognises its own lease from before the reload
 * instead of mistaking it for another tab's. (A duplicated tab copies sessionStorage and so the
 * id; both tabs may then send the same session, which the server dedupes by client_id.)
 */
export const TAB_ID = tabId();

function tabId(): string {
  const fresh = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()));
  try {
    const store = globalThis.sessionStorage;
    const known = store?.getItem(TAB_KEY);
    if (known) return known;
    const id = fresh();
    store?.setItem(TAB_KEY, id);
    return id;
  } catch {
    return fresh();
  }
}

export type QueueOptions = {
  batchSize?: number;
  flushAfterMs?: number;
  backoffMs?: number;
  maxBackoffMs?: number;
  /** A post with no answer after this long is aborted and retried. */
  timeoutMs?: number;
  storage?: Storage | null;
};

export type QueueStatus = { pending: number; refused: number; retrying: boolean; authNeeded: boolean };

/** An attempt the server refused, kept for the parent (SPEC 19.1). */
export type RefusedAttempt = { attempt: AttemptIn; status: number; code: string | null };

type PostResult =
  | { kind: "ok"; done: string[] }
  | { kind: "retry" }
  | { kind: "auth" }
  | { kind: "invalid"; code: string | null }
  | { kind: "gone"; status: number; code: string | null };

export function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function read(storage: Storage | null, sessionId: number): AttemptIn[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(PREFIX + sessionId);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as AttemptIn[]) : [];
  } catch {
    return [];
  }
}

/** True while another tab's open queue holds this session (its heartbeat is recent). */
export function leasedElsewhere(sessionId: number, storage: Storage | null = safeStorage(), now = Date.now()): boolean {
  if (!storage) return false;
  try {
    const lease = JSON.parse(storage.getItem(OWNER + sessionId) ?? "null") as { tab?: string; at?: number } | null;
    return Boolean(lease && lease.tab !== TAB_ID && typeof lease.at === "number" && now - lease.at < LEASE_MS);
  } catch {
    return false;
  }
}

/** Session ids that have a lease key, fresh or stale. */
export function storedLeaseIds(storage: Storage | null = safeStorage()): number[] {
  if (!storage) return [];
  const ids: number[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(OWNER)) {
      const id = Number(key.slice(OWNER.length));
      if (Number.isInteger(id) && id > 0) ids.push(id);
    }
  }
  return ids;
}

/** Remove a session's lease key (stale, or this tab's with no queue open on it). */
export function dropLease(sessionId: number, storage: Storage | null = safeStorage()): void {
  try {
    storage?.removeItem(OWNER + sessionId);
  } catch {
    // ignore
  }
}

/** Session ids stored under a key prefix ("ss:attempts:", "ss:session-end:", ...). */
export function idsWithPrefix(prefix: string, storage: Storage | null = safeStorage()): number[] {
  if (!storage) return [];
  const ids: number[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) {
      const id = Number(key.slice(prefix.length));
      if (Number.isInteger(id) && id > 0) ids.push(id);
    }
  }
  return ids;
}

/** Session ids with attempts still waiting in storage (from an earlier page load or tab). */
export function storedSessionIds(storage: Storage | null = safeStorage()): number[] {
  return idsWithPrefix(PREFIX, storage);
}

/** How many attempts are waiting in storage for a session (any tab's). */
export function storedCount(sessionId: number, storage: Storage | null = safeStorage()): number {
  return read(storage, sessionId).length;
}

/** Add attempts to a session's stored queue (no queue open on it in this tab). */
export function storeAttempts(sessionId: number, attempts: AttemptIn[], storage: Storage | null = safeStorage()): void {
  try {
    storage?.setItem(PREFIX + sessionId, JSON.stringify([...read(storage, sessionId), ...attempts]));
  } catch {
    // storage full or blocked
  }
  emitSyncChange();
}

export function refusedSessionIds(storage: Storage | null = safeStorage()): number[] {
  return idsWithPrefix(REFUSED, storage);
}

export function readRefused(sessionId: number, storage: Storage | null = safeStorage()): RefusedAttempt[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(REFUSED + sessionId) ?? "[]");
    return Array.isArray(parsed) ? (parsed as RefusedAttempt[]) : [];
  } catch {
    return [];
  }
}

function addRefused(storage: Storage | null, sessionId: number, refused: RefusedAttempt[]): void {
  if (!storage || !refused.length) return;
  try {
    storage.setItem(REFUSED + sessionId, JSON.stringify([...readRefused(sessionId, storage), ...refused]));
  } catch {
    // storage full or blocked: still counted in this queue's status
  }
}

export function clearRefused(sessionId: number, storage: Storage | null = safeStorage()): void {
  try {
    storage?.removeItem(REFUSED + sessionId);
  } catch {
    // ignore
  }
  emitSyncChange();
}

/** Remove every key this device holds for a session: queued tries, refused tries, the lease. */
export function forgetStored(sessionId: number, storage: Storage | null = safeStorage()): void {
  for (const prefix of [PREFIX, REFUSED, OWNER]) {
    try {
      storage?.removeItem(prefix + sessionId);
    } catch {
      // ignore
    }
  }
}

export function lastSyncAt(storage: Storage | null = safeStorage()): string | null {
  try {
    return storage?.getItem(LAST_SYNC) ?? null;
  } catch {
    return null;
  }
}

function codeOf(body: unknown): string | null {
  const code = (body as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? code : null;
}

async function post(sessionId: number, attempts: AttemptIn[], timeoutMs: number): Promise<PostResult> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<PostResult>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve({ kind: "retry" }); // no answer: resend later with the same client ids
    }, timeoutMs);
  });
  const sent = (async (): Promise<PostResult> => {
    let result;
    try {
      result = await syncApi.POST("/api/sessions/{session_id}/attempts", {
        params: { path: { session_id: sessionId } },
        body: { attempts },
        signal: abort.signal,
      });
    } catch {
      return { kind: "retry" }; // offline, server down, aborted
    }
    const { data, error, response } = result;
    if (response.ok && data) return { kind: "ok", done: [...data.accepted, ...data.duplicates] };
    if (response.status === 401) return { kind: "auth" };
    if (response.status === 422) return { kind: "invalid", code: codeOf(error) };
    if (response.status === 403 || response.status === 404) return { kind: "gone", status: response.status, code: codeOf(error) };
    return { kind: "retry" };
  })();
  try {
    return await Promise.race([sent, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

export class AttemptQueue {
  readonly sessionId: number;
  private items: AttemptIn[];
  private refused = 0;
  private readonly batchSize: number;
  private readonly flushAfterMs: number;
  private readonly backoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly timeoutMs: number;
  private readonly storage: Storage | null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private paused = false;
  private inFlight: Promise<void> | null = null;
  private closed = false;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(s: QueueStatus) => void>();
  private wakers = new Set<() => void>();
  private readonly onOnline = () => {
    if (this.paused) return; // waiting for a sign-in, not for the network
    this.failures = 0;
    void this.flush();
  };
  // The page is going away (reload, tab closed, or into the back-forward cache): let go of the
  // lease so the next page load or another tab can send what is left at once.
  private readonly onPageHide = () => {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.release();
  };
  // Back from the back-forward cache: hold the lease again.
  private readonly onPageShow = (e: Event) => {
    if (this.closed || !(e as PageTransitionEvent).persisted) return;
    this.claim();
    this.heartbeat ??= setInterval(() => this.claim(), HEARTBEAT_MS);
    void this.flush();
  };

  constructor(sessionId: number, opts: QueueOptions = {}) {
    this.sessionId = sessionId;
    this.batchSize = opts.batchSize ?? 5;
    this.flushAfterMs = opts.flushAfterMs ?? 10_000;
    this.backoffMs = opts.backoffMs ?? 1_000;
    this.maxBackoffMs = opts.maxBackoffMs ?? 30_000;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.storage = opts.storage === undefined ? safeStorage() : opts.storage;
    this.items = read(this.storage, sessionId);
    this.claim();
    this.heartbeat = setInterval(() => this.claim(), HEARTBEAT_MS);
    globalThis.addEventListener?.("online", this.onOnline);
    globalThis.addEventListener?.("pagehide", this.onPageHide);
    globalThis.addEventListener?.("pageshow", this.onPageShow);
    if (this.items.length) this.schedule(0);
  }

  get isClosed(): boolean {
    return this.closed;
  }

  status(): QueueStatus {
    return { pending: this.items.length, refused: this.refused, retrying: this.failures > 0, authNeeded: this.paused };
  }

  /** After a 401: carry on now that a parent has signed in again. */
  resume(): void {
    if (this.closed) return;
    const was = this.paused;
    this.paused = false;
    this.failures = 0;
    if (was) this.notify();
    if (this.items.length) void this.flush();
    [...this.wakers].forEach((w) => w()); // a drain() asleep for the pause tries again now
  }

  /** Put attempts back at the end of the queue (refused ones the parent sends again). */
  requeue(attempts: AttemptIn[]): void {
    const known = new Set(this.items.map((a) => a.client_id));
    this.items.push(...attempts.filter((a) => !known.has(a.client_id)));
    this.save();
    if (!this.paused) void this.flush();
  }

  subscribe(fn: (s: QueueStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Queue an attempt; it gets its client UUID and timestamp here. Returns the client id. */
  add(attempt: Omit<AttemptIn, "client_id" | "created_at"> & Partial<Pick<AttemptIn, "created_at">>): string {
    const full: AttemptIn = {
      ...attempt,
      client_id: crypto.randomUUID(),
      created_at: attempt.created_at ?? new Date().toISOString(),
    };
    this.items.push(full);
    this.save();
    // While retrying, the backoff timer owns the next post; while paused, the sign-in does.
    if (this.failures > 0 || this.paused) return full.client_id;
    if (this.items.length >= this.batchSize) void this.flush();
    else if (!this.timer) this.schedule(this.flushAfterMs);
    return full.client_id;
  }

  /** Post everything waiting, one batch at a time. Resolves when this round of posts is over. */
  flush(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (this.paused || this.closed) return Promise.resolve();
    this.clearTimer();
    this.inFlight = this.run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * Keep flushing until the queue is empty (session end). Resolves true when everything is
   * delivered, false if it is still offline after `timeoutMs`; the rest stays stored and the
   * queue keeps retrying in the background while it is open.
   */
  async drain(timeoutMs = 15_000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (this.items.length) {
      if (this.closed) return false;
      await this.flush();
      if (!this.items.length) break;
      if (Date.now() >= deadline) return false;
      // Sleep until the next retry (or, while paused for a sign-in, until the deadline), or
      // sooner when the queue empties (an `online` retry delivered everything), is resumed or
      // is closed.
      const left = Math.max(0, deadline - Date.now());
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          this.wakers.delete(wake);
          resolve();
        };
        const timer = setTimeout(wake, this.paused ? left : Math.min(this.delay(), left));
        this.wakers.add(wake);
      });
    }
    return true;
  }

  /** Stop timers and listeners. Stored attempts stay for the next queue on this session. */
  close(): void {
    this.closed = true;
    this.clearTimer();
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.release();
    globalThis.removeEventListener?.("online", this.onOnline);
    globalThis.removeEventListener?.("pagehide", this.onPageHide);
    globalThis.removeEventListener?.("pageshow", this.onPageShow);
    this.listeners.clear();
    [...this.wakers].forEach((w) => w());
  }

  private async run(): Promise<void> {
    while (this.items.length && !this.paused && !this.closed) {
      const batch = this.items.slice(0, 100);
      const res = await post(this.sessionId, batch, this.timeoutMs);
      // Closed while the post was out (the household was deleted and its keys removed, or a
      // logout): the reply must not write this session's keys back (SPEC 18).
      if (this.closed) return;
      if (res.kind === "retry") return this.retryLater();
      if (res.kind === "auth") return this.pause();
      this.failures = 0;
      if (res.kind === "ok") {
        this.delivered();
        this.remove(new Set(batch.map((a) => a.client_id)));
      } else if (res.kind === "gone") {
        this.refuse(this.items.map((attempt) => ({ attempt, status: res.status, code: res.code })));
      } else {
        // 422: find the bad ones by sending each attempt alone.
        for (const one of batch) {
          const single = await post(this.sessionId, [one], this.timeoutMs);
          if (this.closed) return;
          if (single.kind === "retry") return this.retryLater();
          if (single.kind === "auth") return this.pause();
          if (single.kind === "ok") {
            this.delivered();
            this.remove(new Set([one.client_id]));
          } else {
            const status = single.kind === "gone" ? single.status : 422;
            this.refuse([{ attempt: one, status, code: single.code }]);
          }
        }
      }
      this.notify();
    }
  }

  private retryLater(): void {
    this.failures += 1;
    this.notify();
    this.schedule(this.delay());
  }

  private pause(): void {
    this.paused = true;
    this.clearTimer();
    this.notify();
  }

  private delivered(): void {
    try {
      this.storage?.setItem(LAST_SYNC, new Date().toISOString());
    } catch {
      // ignore
    }
  }

  /** Move attempts out of the queue into the refused store, where the parent sees them. */
  private refuse(refused: RefusedAttempt[]): void {
    addRefused(this.storage, this.sessionId, refused);
    this.refused += refused.length;
    this.remove(new Set(refused.map((r) => r.attempt.client_id)));
  }

  private claim(): void {
    try {
      this.storage?.setItem(OWNER + this.sessionId, JSON.stringify({ tab: TAB_ID, at: Date.now() }));
    } catch {
      // storage blocked: no lease, recovery may double-send, which the server dedupes
    }
  }

  /** Remove the lease key if it is still this tab's. */
  private release(): void {
    try {
      const lease = JSON.parse(this.storage?.getItem(OWNER + this.sessionId) ?? "null") as { tab?: string } | null;
      if (lease?.tab === TAB_ID) this.storage?.removeItem(OWNER + this.sessionId);
    } catch {
      // ignore
    }
  }

  private delay(): number {
    return Math.min(this.maxBackoffMs, this.backoffMs * 2 ** Math.max(0, this.failures - 1));
  }

  private remove(ids: Set<string>): void {
    this.items = this.items.filter((a) => !ids.has(a.client_id));
    this.save();
  }

  private save(): void {
    if (!this.storage) return;
    try {
      if (this.items.length) this.storage.setItem(PREFIX + this.sessionId, JSON.stringify(this.items));
      else this.storage.removeItem(PREFIX + this.sessionId);
    } catch {
      // storage full or blocked (private mode): the in-memory queue still works
    }
    this.notify();
  }

  private schedule(ms: number): void {
    if (this.closed) return;
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private notify(): void {
    const s = this.status();
    this.listeners.forEach((fn) => fn(s));
    emitSyncChange();
    // Wake a sleeping drain() only when it is finished; a failure must keep its backoff.
    if (!this.items.length) [...this.wakers].forEach((w) => w());
  }
}
