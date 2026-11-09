import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptIn } from "../api/types";
import { mockApi } from "../test/api";
import { sessionSummary } from "../test/fixtures";
import { discardRefused, finishSession, forgetSessions, queueFor, recoverStoredAttempts, resetOutboxForTests, resumeOutbox, retryRefused, syncState } from "./outbox";

/** The end call and refused tries in the outbox (SPEC 10, 19.1). */

type Batch = { attempts: AttemptIn[] };
const ok = (b: Batch) => ({ body: { accepted: b.attempts.map((a) => a.client_id), duplicates: [] } });
const attempt = (word = "key"): Omit<AttemptIn, "client_id" | "created_at"> => ({
  activity_id: "say_it",
  scorer: "parent",
  target_id: 21,
  word_id: word,
  level: "word",
  result: "correct",
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  resetOutboxForTests();
  vi.useRealTimers();
  localStorage.clear();
});

describe("outbox (SPEC 19.1)", () => {
  it("keeps an end that couldn't be sent on the device and sends it on the next app start", async () => {
    let up = false;
    const api = mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => ok(c.body as Batch),
      "POST /api/sessions/{session_id}/end": () => {
        if (!up) throw new TypeError("Failed to fetch");
        return { body: sessionSummary(1) };
      },
    });
    queueFor(31).add(attempt());
    void finishSession(31);
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end").length).toBeGreaterThan(0));
    expect(localStorage.getItem("ss:session-end:31")).toBe("1");
    expect(syncState()).toMatchObject({ queued: 0, ending: 1, retrying: true });

    // The tab is closed while offline; the next page load is online.
    resetOutboxForTests();
    up = true;
    recoverStoredAttempts();
    await vi.waitFor(() => expect(localStorage.getItem("ss:session-end:31")).toBeNull());
    expect(api.callsTo("POST /api/sessions/{session_id}/attempts")).toHaveLength(1);
    expect(syncState()).toMatchObject({ queued: 0, ending: 0, retrying: false });
  });

  it("a 401 on the end pauses it until a parent signs in again", async () => {
    let signedIn = false;
    const api = mockApi({
      "POST /api/sessions/{session_id}/end": () => (signedIn ? { body: sessionSummary(0) } : { status: 401, body: {} }),
    });
    const done = finishSession(32);
    await vi.waitFor(() => expect(syncState().authNeeded).toBe(true));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1);
    signedIn = true;
    resumeOutbox();
    await expect(done).resolves.toMatchObject({ attempt_count: 0 });
    expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(2);
    expect(syncState().authNeeded).toBe(false);
  });

  it("refused tries can be sent again (same client ids) or discarded", async () => {
    let accept = false;
    const api = mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => (accept ? ok(c.body as Batch) : { status: 404, body: { detail: "Not Found", code: "not_found" } }),
      "POST /api/sessions/{session_id}/end": { body: sessionSummary(1) },
    });
    const q = queueFor(33);
    const id = q.add(attempt());
    await q.flush();
    await vi.waitFor(() => expect(syncState().refused).toBe(1));
    expect(syncState().queued).toBe(0);

    accept = true; // e.g. the right household signed in again
    retryRefused();
    await vi.waitFor(() => expect(syncState()).toMatchObject({ refused: 0, queued: 0 }));
    const resent = api.callsTo("POST /api/sessions/{session_id}/attempts").at(-1);
    expect((resent?.body as Batch).attempts.map((a) => a.client_id)).toEqual([id]);

    accept = false;
    q.add(attempt("cup"));
    await q.flush();
    await vi.waitFor(() => expect(syncState().refused).toBe(1));
    discardRefused();
    expect(syncState().refused).toBe(0);
    expect(Object.keys(localStorage).filter((k) => k.startsWith("ss:attempts-refused:"))).toEqual([]);
  });

  it("forgetting a session while a post is out leaves none of its keys when the reply comes (SPEC 18)", async () => {
    for (const reply of [{ status: 404, body: { code: "not_found" } }, { status: 401, body: { code: "not_signed_in" } }]) {
      let answer: () => void = () => {};
      const answered = new Promise<void>((resolve) => (answer = resolve));
      let sent = 0;
      mockApi({
        "POST /api/sessions/{session_id}/attempts": async () => {
          sent += 1;
          await answered; // the household delete succeeds while this post is out
          return reply;
        },
      });
      const q = queueFor(41);
      q.add(attempt());
      void q.flush();
      await vi.waitFor(() => expect(sent).toBe(1));
      forgetSessions([41]);
      expect(Object.keys(localStorage).filter((k) => k.endsWith(":41"))).toEqual([]);
      answer();
      await vi.advanceTimersByTimeAsync(100);
      expect(Object.keys(localStorage).filter((k) => k.endsWith(":41"))).toEqual([]);
      expect(syncState().refused).toBe(0);
      resetOutboxForTests();
    }
  });
});
