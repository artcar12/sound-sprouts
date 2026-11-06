import { api } from "../api/client";
import type { AttemptIn } from "../api/types";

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
 * Responses:
 * - 2xx: accepted and duplicate ids leave the queue.
 * - network error, 5xx, 408, 409 (a write race), 429: kept; retried with backoff.
 * - 401: kept; the app shows the login screen and the queue is retried after it.
 * - 422: the whole batch was refused because one attempt is invalid. The batch is re-sent one
 *   attempt at a time so the valid ones are logged; an attempt refused on its own is dropped
 *   (retrying it can never succeed) and counted in `dropped`.
 * - 403/404: the session is not this login's (or is gone); the queue is dropped and counted.
 *
 * Tabs share localStorage, so an open queue holds a lease (`ss:attempts-owner:<id>`, this tab's
 * id and a heartbeat every 5 s), released on close and on `pagehide`. Recovery in another tab
 * skips sessions with a fresh lease and tries again once it could have expired.
 */

const PREFIX = "ss:attempts:";
const OWNER = "ss:attempts-owner:";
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
  storage?: Storage | null;
};

export type QueueStatus = { pending: number; dropped: number; retrying: boolean };

type PostResult =
  | { kind: "ok"; done: string[] }
  | { kind: "retry" }
  | { kind: "invalid" }
  | { kind: "gone" };

function safeStorage(): Storage | null {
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

/** Session ids with attempts still waiting in storage (from an earlier page load or tab). */
export function storedSessionIds(storage: Storage | null = safeStorage()): number[] {
  if (!storage) return [];
  const ids: number[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(PREFIX)) {
      const id = Number(key.slice(PREFIX.length));
      if (Number.isInteger(id) && id > 0) ids.push(id);
    }
  }
  return ids;
}

async function post(sessionId: number, attempts: AttemptIn[]): Promise<PostResult> {
  let result;
  try {
    result = await api.POST("/api/sessions/{session_id}/attempts", {
      params: { path: { session_id: sessionId } },
      body: { attempts },
    });
  } catch {
    return { kind: "retry" }; // offline, server down
  }
  const { data, response } = result;
  if (response.ok && data) return { kind: "ok", done: [...data.accepted, ...data.duplicates] };
  if (response.status === 422) return { kind: "invalid" };
  if (response.status === 403 || response.status === 404) return { kind: "gone" };
  return { kind: "retry" };
}

export class AttemptQueue {
  readonly sessionId: number;
  private items: AttemptIn[];
  private dropped = 0;
  private readonly batchSize: number;
  private readonly flushAfterMs: number;
  private readonly backoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly storage: Storage | null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private inFlight: Promise<void> | null = null;
  private closed = false;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(s: QueueStatus) => void>();
  private wakers = new Set<() => void>();
  private readonly onOnline = () => {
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
    return { pending: this.items.length, dropped: this.dropped, retrying: this.failures > 0 };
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
    // While retrying, the backoff timer owns the next post.
    if (this.failures > 0) return full.client_id;
    if (this.items.length >= this.batchSize) void this.flush();
    else if (!this.timer) this.schedule(this.flushAfterMs);
    return full.client_id;
  }

  /** Post everything waiting, one batch at a time. Resolves when this round of posts is over. */
  flush(): Promise<void> {
    if (this.inFlight) return this.inFlight;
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
      // Sleep until the next retry, or sooner when the queue empties (an `online` retry
      // delivered everything) or is closed.
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(t);
          this.wakers.delete(wake);
          resolve();
        };
        const t = setTimeout(wake, Math.min(this.delay(), Math.max(0, deadline - Date.now())));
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
    while (this.items.length) {
      const batch = this.items.slice(0, 100);
      const res = await post(this.sessionId, batch);
      if (res.kind === "retry") {
        this.failures += 1;
        this.notify();
        this.schedule(this.delay());
        return;
      }
      this.failures = 0;
      if (res.kind === "ok") {
        this.remove(new Set(batch.map((a) => a.client_id)));
      } else if (res.kind === "gone") {
        this.dropped += this.items.length;
        this.items = [];
        this.save();
      } else {
        // 422: find the bad ones by sending each attempt alone.
        for (const one of batch) {
          const single = await post(this.sessionId, [one]);
          if (single.kind === "retry") {
            this.failures += 1;
            this.notify();
            this.schedule(this.delay());
            return;
          }
          if (single.kind !== "ok") this.dropped += 1;
          this.remove(new Set([one.client_id]));
        }
      }
      this.notify();
    }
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
    // Wake a sleeping drain() only when it is finished; a failure must keep its backoff.
    if (!this.items.length) [...this.wakers].forEach((w) => w());
  }
}
