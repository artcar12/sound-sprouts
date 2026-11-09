import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptIn } from "../api/types";
import { mockApi } from "../test/api";
import { AttemptQueue, lastSyncAt, LEASE_MS, leasedElsewhere, readRefused, refusedSessionIds, storedSessionIds, TAB_ID } from "./attemptQueue";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function attempt(word = "key"): Omit<AttemptIn, "client_id" | "created_at"> {
  return { activity_id: "say_it", scorer: "parent", target_id: 21, word_id: word, level: "word", result: "correct" };
}

type Batch = { attempts: AttemptIn[] };
const ok = (b: Batch) => ({ body: { accepted: b.attempts.map((a) => a.client_id), duplicates: [] } });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe("attempt queue (SPEC 10)", () => {
  it("batches attempts with client UUIDs: a full batch at once, the rest on the timer", async () => {
    const api = mockApi({ "POST /api/sessions/{session_id}/attempts": (c) => ok(c.body as Batch) });
    const q = new AttemptQueue(99, { batchSize: 3, flushAfterMs: 5000 });
    const ids = [q.add(attempt()), q.add(attempt("cup"))];
    expect(api.calls).toHaveLength(0);
    ids.push(q.add(attempt("kite")));
    await vi.waitFor(() => expect(q.status().pending).toBe(0));
    const posts = api.callsTo("POST /api/sessions/{session_id}/attempts");
    expect(posts).toHaveLength(1);
    expect(posts[0]!.params.session_id).toBe("99");
    const sent = (posts[0]!.body as Batch).attempts;
    expect(sent.map((a) => a.client_id)).toEqual(ids);
    expect(new Set(ids).size).toBe(3);
    sent.forEach((a) => {
      expect(a.client_id).toMatch(UUID);
      expect(Date.parse(a.created_at ?? "")).not.toBeNaN();
    });

    q.add(attempt());
    await vi.advanceTimersByTimeAsync(3000);
    expect(api.callsTo("POST /api/sessions/{session_id}/attempts")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2500);
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/attempts")).toHaveLength(2));
    q.close();
  });

  it("retries a failed post with backoff, keeping the same client ids, then drains", async () => {
    let fails = 2;
    const api = mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => {
        if (fails-- > 0) return { status: 503, body: { detail: "down" } };
        return ok(c.body as Batch);
      },
    });
    const q = new AttemptQueue(99, { batchSize: 1, backoffMs: 1000 });
    const id = q.add(attempt());
    await vi.waitFor(() => expect(api.calls).toHaveLength(1));
    expect(q.status()).toMatchObject({ pending: 1, retrying: true });
    await vi.advanceTimersByTimeAsync(1000); // 2nd try fails, next in 2 s
    await vi.waitFor(() => expect(api.calls).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(1500); // backoff doubled: not yet
    expect(api.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(600);
    await vi.waitFor(() => expect(q.status().pending).toBe(0));
    const sent = api.calls.map((c) => (c.body as Batch).attempts.map((a) => a.client_id));
    expect(sent).toEqual([[id], [id], [id]]);
    q.close();
  });

  it("retries when the network is down (fetch rejects) and drain waits for it", async () => {
    let offline = true;
    const api = mockApi({ "POST /api/sessions/{session_id}/attempts": (c) => ok(c.body as Batch) });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (...args: Parameters<typeof fetch>) => (offline ? Promise.reject(new TypeError("Failed to fetch")) : real(...args)));
    const q = new AttemptQueue(99, { batchSize: 10, backoffMs: 500 });
    q.add(attempt());
    q.add(attempt("cup"));
    const drained = q.drain(10_000);
    await vi.advanceTimersByTimeAsync(1500);
    expect(q.status().pending).toBe(2);
    offline = false;
    await expect(drained).resolves.toBe(true);
    expect(api.calls.flatMap((c) => (c.body as Batch).attempts)).toHaveLength(2);
    q.close();
  });

  it("treats duplicates reported by the server as delivered", async () => {
    mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => ({
        body: { accepted: [], duplicates: (c.body as Batch).attempts.map((a) => a.client_id) },
      }),
    });
    const q = new AttemptQueue(99, { batchSize: 2 });
    q.add(attempt());
    q.add(attempt());
    await vi.waitFor(() => expect(q.status()).toEqual({ pending: 0, refused: 0, retrying: false, authNeeded: false }));
    expect(localStorage.getItem("ss:attempts:99")).toBeNull();
    q.close();
  });

  it("on a 422 sends attempts one by one and keeps only the invalid one, refused, for the parent (SPEC 19.1)", async () => {
    let bad = "";
    const api = mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => {
        const b = c.body as Batch;
        if (b.attempts.some((a) => a.word_id === bad)) {
          return { status: 422, body: { detail: ["attempt 1: unknown word"], code: "invalid_attempts", params: {} } };
        }
        return ok(b);
      },
    });
    bad = "zzz";
    const q = new AttemptQueue(99, { batchSize: 3 });
    q.add(attempt());
    const badId = q.add(attempt("zzz"));
    q.add(attempt("cup"));
    await vi.waitFor(() => expect(q.status().pending).toBe(0));
    expect(q.status()).toEqual({ pending: 0, refused: 1, retrying: false, authNeeded: false });
    expect(api.calls.map((c) => (c.body as Batch).attempts.length)).toEqual([3, 1, 1, 1]);
    // Not lost: stored with its status and code until the parent sends it again or discards it.
    const refused = readRefused(99);
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ status: 422, code: "invalid_attempts", attempt: { client_id: badId, word_id: "zzz" } });
    expect(refusedSessionIds()).toEqual([99]);
    expect(localStorage.getItem("ss:attempts:99")).toBeNull();
    q.close();
  });

  it("a 404 (not this login's session) keeps the whole queue as refused, nothing dropped", async () => {
    mockApi({ "POST /api/sessions/{session_id}/attempts": { status: 404, body: { detail: "Not Found", code: "not_found", params: {} } } });
    const q = new AttemptQueue(77, { batchSize: 2 });
    const ids = [q.add(attempt()), q.add(attempt("cup"))];
    await vi.waitFor(() => expect(q.status().refused).toBe(2));
    expect(readRefused(77).map((r) => [r.attempt.client_id, r.status, r.code])).toEqual(ids.map((id) => [id, 404, "not_found"]));
    q.close();
  });

  it("replays in order, batch by batch, from storage after a reload", async () => {
    const order: string[][] = [];
    mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => {
        const b = c.body as Batch;
        order.push(b.attempts.map((a) => a.word_id));
        return ok(b);
      },
    });
    // 205 attempts left by an earlier page load: three batches of at most 100, oldest first.
    const stored: AttemptIn[] = Array.from({ length: 205 }, (_, i) => ({
      ...attempt(`w${i}`),
      client_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      created_at: new Date(Date.UTC(2026, 10, 5, 10, 0, i)).toISOString(),
    }));
    localStorage.setItem("ss:attempts:55", JSON.stringify(stored));
    const q = new AttemptQueue(55);
    await vi.waitFor(() => expect(q.status().pending).toBe(0));
    expect(order.map((b) => b.length)).toEqual([100, 100, 5]);
    expect(order.flat()).toEqual(stored.map((a) => a.word_id));
    expect(lastSyncAt()).not.toBeNull();
    q.close();
  });

  it("aborts a post with no answer and resends the same client ids; the server's duplicates count as delivered", async () => {
    const seen = new Set<string>();
    const posts: string[][] = [];
    let hang = true;
    mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => {
        const b = c.body as Batch;
        const ids = b.attempts.map((a) => a.client_id);
        posts.push(ids);
        // The server logs the batch, but the reply never arrives (a dropped connection).
        const fresh = ids.filter((id) => !seen.has(id));
        ids.forEach((id) => seen.add(id));
        if (hang) {
          hang = false;
          return new Promise(() => undefined);
        }
        return { body: { accepted: fresh, duplicates: ids.filter((id) => !fresh.includes(id)) } };
      },
    });
    const q = new AttemptQueue(88, { batchSize: 2, timeoutMs: 5_000, backoffMs: 1_000 });
    const ids = [q.add(attempt()), q.add(attempt("cup"))];
    await vi.advanceTimersByTimeAsync(4_000);
    expect(q.status()).toMatchObject({ pending: 2, retrying: false });
    await vi.advanceTimersByTimeAsync(1_500); // timed out: kept, retrying
    expect(q.status()).toMatchObject({ pending: 2, retrying: true });
    await vi.advanceTimersByTimeAsync(1_500);
    await vi.waitFor(() => expect(q.status().pending).toBe(0));
    expect(posts).toEqual([ids, ids]);
    expect(q.status().refused).toBe(0);
    q.close();
  });

  it("a 401 pauses the queue without retrying, keeps everything, and resumes after sign-in", async () => {
    let signedIn = false;
    const api = mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) =>
        signedIn ? ok(c.body as Batch) : { status: 401, body: { detail: "Not signed in", code: "not_signed_in", params: {} } },
    });
    const q = new AttemptQueue(66, { batchSize: 1, backoffMs: 1_000 });
    const first = q.add(attempt());
    await vi.waitFor(() => expect(q.status().authNeeded).toBe(true));
    const second = q.add(attempt("cup"));
    await vi.advanceTimersByTimeAsync(120_000);
    window.dispatchEvent(new Event("online")); // the network is not what it waits for
    await vi.advanceTimersByTimeAsync(1_000);
    expect(api.callsTo("POST /api/sessions/{session_id}/attempts")).toHaveLength(1);
    expect(q.status()).toEqual({ pending: 2, refused: 0, retrying: false, authNeeded: true });
    expect((JSON.parse(localStorage.getItem("ss:attempts:66") ?? "[]") as AttemptIn[]).map((a) => a.client_id)).toEqual([first, second]);

    signedIn = true;
    q.resume();
    await vi.waitFor(() => expect(q.status()).toEqual({ pending: 0, refused: 0, retrying: false, authNeeded: false }));
    const sent = api.callsTo("POST /api/sessions/{session_id}/attempts").slice(1).flatMap((c) => (c.body as Batch).attempts.map((a) => a.client_id));
    expect(sent).toEqual([first, second]);
    q.close();
  });

  it("drain() sleeps through a 401 pause and finishes once resumed", async () => {
    let signedIn = false;
    mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => (signedIn ? ok(c.body as Batch) : { status: 401, body: {} }),
    });
    const q = new AttemptQueue(65, { batchSize: 1 });
    q.add(attempt());
    let done: boolean | null = null;
    void q.drain(60_000).then((d) => (done = d));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(done).toBeNull();
    signedIn = true;
    q.resume();
    await vi.waitFor(() => expect(done).toBe(true));
    q.close();
  });

  it("keeps the queue in localStorage by session id, with ids and scores only, across a reload", async () => {
    mockApi({ "POST /api/sessions/{session_id}/attempts": { status: 503 } });
    const q = new AttemptQueue(42, { batchSize: 1, backoffMs: 60_000 });
    const id = q.add(attempt());
    await vi.waitFor(() => expect(q.status().retrying).toBe(true));
    q.close();

    const raw = localStorage.getItem("ss:attempts:42") ?? "";
    const stored = JSON.parse(raw) as AttemptIn[];
    expect(stored.map((a) => a.client_id)).toEqual([id]);
    expect(Object.keys(stored[0]!).sort()).toEqual(
      ["activity_id", "client_id", "created_at", "level", "result", "scorer", "target_id", "word_id"].sort(),
    );
    expect(raw).not.toMatch(/Testy/);
    expect(storedSessionIds()).toEqual([42]);

    // "Reload": a new queue for the same session picks the attempt up and sends it.
    const api = mockApi({ "POST /api/sessions/{session_id}/attempts": (c) => ok(c.body as Batch) });
    const again = new AttemptQueue(42);
    await vi.waitFor(() => expect(again.status().pending).toBe(0));
    expect((api.calls[0]!.body as Batch).attempts[0]!.client_id).toBe(id);
    expect(storedSessionIds()).toEqual([]);
    again.close();
  });

  it("retries at once when the browser comes back online, without waiting out the backoff", async () => {
    let down = true;
    const api = mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => (down ? { status: 503 } : ok(c.body as Batch)),
    });
    const q = new AttemptQueue(99, { batchSize: 1, backoffMs: 60_000 });
    q.add(attempt());
    await vi.waitFor(() => expect(q.status().retrying).toBe(true));
    expect(api.calls).toHaveLength(1);
    down = false;
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(q.status()).toEqual({ pending: 0, refused: 0, retrying: false, authNeeded: false }));
    expect(api.calls).toHaveLength(2);
    q.close();
  });

  it("holds a lease while open so other tabs leave its session alone", () => {
    mockApi({});
    const q = new AttemptQueue(7, { flushAfterMs: 60_000 });
    const lease = JSON.parse(localStorage.getItem("ss:attempts-owner:7") ?? "{}") as { tab: string; at: number };
    expect(lease.tab).toBe(TAB_ID);
    expect(leasedElsewhere(7)).toBe(false); // this tab's own lease

    localStorage.setItem("ss:attempts-owner:8", JSON.stringify({ tab: "other-tab", at: Date.now() }));
    expect(leasedElsewhere(8)).toBe(true);
    expect(leasedElsewhere(8, localStorage, Date.now() + LEASE_MS + 1)).toBe(false); // stale: tab gone
    q.close();
    expect(localStorage.getItem("ss:attempts-owner:7")).toBeNull();
  });

  it("keeps the tab id across reloads and lets go of the lease when the page goes away", () => {
    mockApi({});
    expect(sessionStorage.getItem("ss:tab-id")).toBe(TAB_ID);
    const q = new AttemptQueue(9, { flushAfterMs: 60_000 });
    expect(localStorage.getItem("ss:attempts-owner:9")).not.toBeNull();
    window.dispatchEvent(new Event("pagehide"));
    expect(localStorage.getItem("ss:attempts-owner:9")).toBeNull();
    // Back from the back-forward cache: the lease is taken again.
    const show = Object.assign(new Event("pageshow"), { persisted: true });
    window.dispatchEvent(show);
    expect(JSON.parse(localStorage.getItem("ss:attempts-owner:9") ?? "{}").tab).toBe(TAB_ID);
    // Another tab's lease is never removed by this one.
    localStorage.setItem("ss:attempts-owner:9", JSON.stringify({ tab: "other-tab", at: Date.now() }));
    q.close();
    expect(localStorage.getItem("ss:attempts-owner:9")).not.toBeNull();
  });
});
