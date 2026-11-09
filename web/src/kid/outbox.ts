import { useSyncExternalStore } from "react";

import { syncApi } from "../api/client";
import type { SessionSummary } from "../api/types";
import {
  AttemptQueue,
  clearRefused,
  dropLease,
  forgetStored,
  idsWithPrefix,
  lastSyncAt,
  LEASE_MS,
  leasedElsewhere,
  readRefused,
  refusedSessionIds,
  safeStorage,
  storeAttempts,
  storedCount,
  storedLeaseIds,
  storedSessionIds,
} from "./attemptQueue";
import { emitSyncChange, onSyncChange } from "./syncEvents";

/**
 * Delivery of practice attempts outside any one screen (SPEC 10, 19.1). One AttemptQueue per
 * session id lives here, not in a component, so leaving kid mode or starting the next session
 * never stops an earlier session's attempts from being sent. `finishSession` records the end
 * on the device (`ss:session-end:<id>`), drains the queue (retrying for as long as the page is
 * open), then posts the end until the server answers it; `recoverStoredAttempts` runs on app
 * start after login and finishes every session whose attempts or end were left in storage by
 * a closed tab, a reload or an offline session, skipping sessions another open tab still holds.
 * A 401 pauses everything until `resumeOutbox()` (after the next sign-in).
 *
 * The sync state (`useSyncState`) is read from storage, so it counts every tab's queues.
 */

const END = "ss:session-end:";
const END_BACKOFF_MS = 1_000;
const END_MAX_BACKOFF_MS = 30_000;

const queues = new Map<number, AttemptQueue>();
const finishing = new Map<number, Promise<SessionSummary | null>>();
const endRetrying = new Set<number>();
let retry: ReturnType<typeof setTimeout> | null = null;
let endPausedForAuth = false;
let generation = 0;
const wakers = new Set<() => void>();
let onlineHooked = false;

function wakeAll(): void {
  [...wakers].forEach((w) => w());
}

/** Sleep up to `ms`, or until woken (online, resume, reset). */
function sleep(ms: number): Promise<void> {
  if (!onlineHooked) {
    onlineHooked = true;
    globalThis.addEventListener?.("online", wakeAll);
  }
  return new Promise((resolve) => {
    const wake = () => {
      clearTimeout(timer);
      wakers.delete(wake);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    wakers.add(wake);
  });
}

function markEnd(sessionId: number): void {
  try {
    safeStorage()?.setItem(END + sessionId, "1");
  } catch {
    // storage blocked: the end is still tried while the page is open
  }
  emitSyncChange();
}

function clearEnd(sessionId: number): void {
  try {
    safeStorage()?.removeItem(END + sessionId);
  } catch {
    // ignore
  }
  emitSyncChange();
}

export function queueFor(sessionId: number): AttemptQueue {
  let q = queues.get(sessionId);
  if (!q || q.isClosed) {
    q = new AttemptQueue(sessionId);
    queues.set(sessionId, q);
  }
  return q;
}

type EndResult = { kind: "done"; data: SessionSummary | null } | { kind: "retry" } | { kind: "auth" };

async function postEnd(sessionId: number): Promise<EndResult> {
  let result;
  try {
    result = await syncApi.POST("/api/sessions/{session_id}/end", { params: { path: { session_id: sessionId } } });
  } catch {
    return { kind: "retry" };
  }
  const { data, response } = result;
  if (response.ok) return { kind: "done", data: data ?? null };
  if (response.status === 401) return { kind: "auth" };
  // Not this login's session, or gone: nothing more to send (its tries, if any, are refused).
  if (response.status === 403 || response.status === 404) return { kind: "done", data: null };
  return { kind: "retry" };
}

/** Deliver every attempt of the session, then end it. Idempotent per session id. */
export function finishSession(sessionId: number): Promise<SessionSummary | null> {
  const running = finishing.get(sessionId);
  if (running) return running;
  markEnd(sessionId);
  const q = queueFor(sessionId);
  const mine = generation;
  const run = (async () => {
    // drain() waits out the backoff between tries, so this loop never spins; it stops only when
    // everything is delivered or the queue is closed (tests, logout).
    while (!(await q.drain(60_000))) {
      if (q.isClosed) return null;
    }
    let failures = 0;
    for (;;) {
      if (generation !== mine || q.isClosed) return null;
      if (endPausedForAuth) {
        await sleep(60_000);
        continue;
      }
      const res = await postEnd(sessionId);
      if (res.kind === "done") {
        endRetrying.delete(sessionId);
        clearEnd(sessionId);
        q.close();
        queues.delete(sessionId);
        return res.data;
      }
      if (res.kind === "auth") {
        endPausedForAuth = true;
        emitSyncChange();
        continue;
      }
      failures += 1;
      endRetrying.add(sessionId);
      emitSyncChange();
      await sleep(Math.min(END_MAX_BACKOFF_MS, END_BACKOFF_MS * 2 ** (failures - 1)));
    }
  })().finally(() => {
    finishing.delete(sessionId);
    endRetrying.delete(sessionId);
  });
  finishing.set(sessionId, run);
  return run;
}

/**
 * On app start: send and end every session left in storage (attempts or an unsent end) that
 * no open tab is using. A session another tab holds is tried again once its lease could have
 * expired (that tab may be gone without having released it). Lease keys no open queue needs
 * any more are removed.
 */
export function recoverStoredAttempts(): void {
  for (const id of storedLeaseIds()) {
    if (!queues.has(id) && !leasedElsewhere(id)) dropLease(id);
  }
  let skipped = false;
  const ids = new Set([...storedSessionIds(), ...idsWithPrefix(END)]);
  for (const id of ids) {
    if (queues.has(id) || finishing.has(id)) continue;
    if (leasedElsewhere(id)) skipped = true;
    else void finishSession(id);
  }
  if (skipped && !retry) {
    retry = setTimeout(() => {
      retry = null;
      recoverStoredAttempts();
    }, LEASE_MS + 1_000);
  }
}

/** A parent has signed in again: every queue and end paused by a 401 carries on. */
export function resumeOutbox(): void {
  endPausedForAuth = false;
  queues.forEach((q) => q.resume());
  wakeAll();
  emitSyncChange();
}

/** Put the refused attempts back in their queues (the parent's Try again). */
export function retryRefused(): void {
  for (const id of refusedSessionIds()) {
    const attempts = readRefused(id).map((r) => r.attempt);
    clearRefused(id);
    if (!attempts.length) continue;
    const open = queues.get(id);
    if (open && !open.isClosed) open.requeue(attempts);
    else {
      storeAttempts(id, attempts);
      void finishSession(id);
    }
  }
}

/** Forget the refused attempts (the parent's Discard). */
export function discardRefused(): void {
  refusedSessionIds().forEach((id) => clearRefused(id));
}

// --- household delete (SPEC 18) ----------------------------------------------------------------

/** Every session id the device holds anything for: queued or refused tries, an unsent end, a lease. */
export function sessionIdsOnDevice(): number[] {
  return [...new Set([...storedSessionIds(), ...refusedSessionIds(), ...idsWithPrefix(END), ...storedLeaseIds()])];
}

/**
 * The sessions on this device that belong to a household, asked before it is deleted (the keys
 * name only a session id). A session another login owns, one already gone, or one the server
 * can't be asked about right now is left alone.
 */
export async function householdSessionsOnDevice(householdId: number): Promise<number[]> {
  const ids = sessionIdsOnDevice();
  if (!ids.length) return [];
  try {
    const { data: children } = await syncApi.GET("/api/children");
    const kids = new Set((children ?? []).filter((c) => c.household_id === householdId).map((c) => c.id));
    if (!kids.size) return [];
    const found = await Promise.all(
      ids.map(async (id) => {
        try {
          const { data } = await syncApi.GET("/api/sessions/{session_id}", { params: { path: { session_id: id } } });
          return data && kids.has(data.child_id) ? id : null;
        } catch {
          return null;
        }
      }),
    );
    return found.filter((id): id is number => id !== null);
  } catch {
    return [];
  }
}

/**
 * Forget these sessions on this device: their household was deleted, so nothing queued for them
 * can ever reach the server (SPEC 18). Stops their queues and removes every key they have.
 */
export function forgetSessions(ids: Iterable<number>): void {
  for (const id of ids) {
    queues.get(id)?.close();
    queues.delete(id);
    endRetrying.delete(id);
    forgetStored(id);
    try {
      safeStorage()?.removeItem(END + id);
    } catch {
      // ignore
    }
  }
  emitSyncChange();
}

// --- sync state for the indicator -------------------------------------------------------------

export type SyncState = {
  /** Attempts waiting to be sent, in every tab's queues. */
  queued: number;
  /** Attempts the server refused, kept for the parent. */
  refused: number;
  /** Sessions whose end is still to be sent. */
  ending: number;
  lastSyncAt: string | null;
  retrying: boolean;
  authNeeded: boolean;
  online: boolean;
};

const IDLE: SyncState = { queued: 0, refused: 0, ending: 0, lastSyncAt: null, retrying: false, authNeeded: false, online: true };

function computeSync(): SyncState {
  const live = [...queues.values()].map((q) => q.status());
  return {
    queued: storedSessionIds().reduce((n, id) => n + storedCount(id), 0),
    refused: refusedSessionIds().reduce((n, id) => n + readRefused(id).length, 0),
    ending: idsWithPrefix(END).length,
    lastSyncAt: lastSyncAt(),
    retrying: live.some((s) => s.retrying) || endRetrying.size > 0,
    authNeeded: endPausedForAuth || live.some((s) => s.authNeeded),
    online: globalThis.navigator?.onLine !== false,
  };
}

let snapshot: SyncState | null = null;
let unhook: (() => void) | null = null;
const syncListeners = new Set<() => void>();

function refresh(): void {
  const next = computeSync();
  if (snapshot && JSON.stringify(next) === JSON.stringify(snapshot)) return;
  snapshot = next;
  syncListeners.forEach((fn) => fn());
}

export function syncState(): SyncState {
  // While something listens the snapshot is kept fresh (and stable for React); otherwise read now.
  if (!unhook || !snapshot) snapshot = computeSync();
  return snapshot;
}

const WINDOW_EVENTS = ["storage", "online", "offline"] as const;

export function subscribeSync(fn: () => void): () => void {
  syncListeners.add(fn);
  if (!unhook) {
    // Hooked while anything listens: this tab's changes, other tabs' (storage) and the network.
    const off = onSyncChange(refresh);
    WINDOW_EVENTS.forEach((e) => globalThis.addEventListener?.(e, refresh));
    unhook = () => {
      off();
      WINDOW_EVENTS.forEach((e) => globalThis.removeEventListener?.(e, refresh));
    };
    refresh();
  }
  return () => {
    syncListeners.delete(fn);
    if (!syncListeners.size) {
      unhook?.();
      unhook = null;
    }
  };
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribeSync, syncState, () => IDLE);
}

/** For tests: stop and forget every queue. Stored attempts stay in storage. */
export function resetOutboxForTests(): void {
  generation += 1;
  if (retry) clearTimeout(retry);
  retry = null;
  endPausedForAuth = false;
  queues.forEach((q) => q.close());
  queues.clear();
  finishing.clear();
  endRetrying.clear();
  wakeAll();
  snapshot = null;
}
