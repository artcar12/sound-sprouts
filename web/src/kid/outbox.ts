import { api } from "../api/client";
import type { SessionSummary } from "../api/types";
import { AttemptQueue, leasedElsewhere, storedSessionIds } from "./attemptQueue";

/**
 * Delivery of practice attempts outside any one screen (SPEC 10). One AttemptQueue per session
 * id lives here, not in a component, so leaving kid mode or starting the next session never
 * stops an earlier session's attempts from being sent. `finishSession` drains a queue (retrying
 * for as long as the page is open) and then posts the session's end; `recoverStoredAttempts`
 * runs on app start after login and finishes every session whose attempts were left in
 * localStorage by a closed tab or a reload, skipping sessions another open tab still holds.
 */

const queues = new Map<number, AttemptQueue>();
const finishing = new Map<number, Promise<SessionSummary | null>>();

export function queueFor(sessionId: number): AttemptQueue {
  let q = queues.get(sessionId);
  if (!q || q.isClosed) {
    q = new AttemptQueue(sessionId);
    queues.set(sessionId, q);
  }
  return q;
}

/** Deliver every attempt of the session, then end it. Idempotent per session id. */
export function finishSession(sessionId: number): Promise<SessionSummary | null> {
  const running = finishing.get(sessionId);
  if (running) return running;
  const q = queueFor(sessionId);
  const run = (async () => {
    // drain() waits out the backoff between tries, so this loop never spins; it stops only when
    // everything is delivered or the queue is closed (tests, logout).
    while (!(await q.drain(60_000))) {
      if (q.isClosed) return null;
    }
    const { data } = await api
      .POST("/api/sessions/{session_id}/end", { params: { path: { session_id: sessionId } } })
      .catch(() => ({ data: undefined }));
    q.close();
    queues.delete(sessionId);
    return data ?? null;
  })().finally(() => finishing.delete(sessionId));
  finishing.set(sessionId, run);
  return run;
}

/** On app start: send and end every session left in storage that no open tab is using. */
export function recoverStoredAttempts(): void {
  for (const id of storedSessionIds()) {
    if (queues.has(id) || leasedElsewhere(id)) continue;
    void finishSession(id);
  }
}

/** For tests: stop and forget every queue. Stored attempts stay in storage. */
export function resetOutboxForTests(): void {
  queues.forEach((q) => q.close());
  queues.clear();
  finishing.clear();
}
