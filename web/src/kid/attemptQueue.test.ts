import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptIn } from "../api/types";
import { mockApi } from "../test/api";
import { AttemptQueue, storedSessionIds } from "./attemptQueue";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function attempt(word = "key"): Omit<AttemptIn, "client_id" | "created_at"> {
  return { activity_id: "say_it", scorer: "parent", target_id: 21, word_id: word, level: "word", result: "correct" };
}

type Batch = { attempts: AttemptIn[] };
const ok = (b: Batch) => ({ body: { accepted: b.attempts.map((a) => a.client_id), duplicates: [] } });

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  sessionStorage.clear();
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
    await vi.waitFor(() => expect(q.status()).toEqual({ pending: 0, dropped: 0, retrying: false }));
    expect(sessionStorage.getItem("ss:attempts:99")).toBeNull();
    q.close();
  });

  it("on a 422 sends attempts one by one and drops only the invalid one", async () => {
    let bad = "";
    const api = mockApi({
      "POST /api/sessions/{session_id}/attempts": (c) => {
        const b = c.body as Batch;
        if (b.attempts.some((a) => a.word_id === bad)) return { status: 422, body: { detail: ["attempt 1: unknown word"] } };
        return ok(b);
      },
    });
    bad = "zzz";
    const q = new AttemptQueue(99, { batchSize: 3 });
    q.add(attempt());
    q.add(attempt("zzz"));
    q.add(attempt("cup"));
    await vi.waitFor(() => expect(q.status().pending).toBe(0));
    expect(q.status().dropped).toBe(1);
    expect(api.calls.map((c) => (c.body as Batch).attempts.length)).toEqual([3, 1, 1, 1]);
    q.close();
  });

  it("keeps the queue in sessionStorage by session id, with ids and scores only, across a reload", async () => {
    mockApi({ "POST /api/sessions/{session_id}/attempts": { status: 503 } });
    const q = new AttemptQueue(42, { batchSize: 1, backoffMs: 60_000 });
    const id = q.add(attempt());
    await vi.waitFor(() => expect(q.status().retrying).toBe(true));
    q.close();

    const raw = sessionStorage.getItem("ss:attempts:42") ?? "";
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
});
