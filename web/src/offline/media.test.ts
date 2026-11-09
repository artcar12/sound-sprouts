import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mediaUrl } from "../api/client";
import { mockApi } from "../test/api";
import { listeningRound, pairsRound, sayItRound } from "../test/fixtures";
import { copiedBytes, keepMediaOffline, MAX_BYTES, mediaKeysOf, releaseMedia } from "./media";

/** In-memory copies of a session's pictures and recordings (SPEC 19.1). */

let made = 0;
// jsdom has no object URLs: stand them in for this file only.
const urls = URL as unknown as Record<string, unknown>;
beforeEach(() => {
  made = 0;
  urls.createObjectURL = vi.fn(() => `blob:copy-${++made}`);
  urls.revokeObjectURL = vi.fn();
});
afterEach(() => {
  releaseMedia();
  delete urls.createObjectURL;
  delete urls.revokeObjectURL;
});

describe("offline media copies (SPEC 19.1)", () => {
  it("finds every uploaded picture and recording a session's rounds name, and no emoji", () => {
    const rounds = [
      sayItRound({
        items: [
          { word_id: "key", label: "key", text: "key", carrier_id: null, picture: { kind: "upload", value: "pic0000000000000001" }, model_recording_key: "rec0000000000000001" },
          { word_id: "cup", label: "cup", text: "cup", carrier_id: null, picture: { kind: "emoji", value: "☕" }, model_recording_key: null },
        ],
      }),
      pairsRound(),
      listeningRound({ items: [{ word_id: "kite", word: "kite", picture: { kind: "upload", value: "pic0000000000000002" }, model_recording_key: "rec0000000000000001" }] }),
    ];
    expect(mediaKeysOf(rounds).sort()).toEqual(["pic0000000000000001", "pic0000000000000002", "rec0000000000000001"]);
  });

  it("copies them into memory, serves the copies through mediaUrl, and releases them", async () => {
    const api = mockApi({ "GET /api/media/{key}": { body: { bytes: "x" } } });
    expect(mediaUrl("rec0000000000000001")).toBe("/api/media/rec0000000000000001");
    await keepMediaOffline(["rec0000000000000001", "pic0000000000000002"]);
    expect(api.calls.map((c) => c.path).sort()).toEqual(["/api/media/pic0000000000000002", "/api/media/rec0000000000000001"]);
    expect(mediaUrl("rec0000000000000001")).toMatch(/^blob:copy-/);
    expect(mediaUrl("other0000000000001")).toBe("/api/media/other0000000000001");
    releaseMedia();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(mediaUrl("rec0000000000000001")).toBe("/api/media/rec0000000000000001");
    expect(copiedBytes()).toBe(0);
  });

  it("skips a file that fails to load, and stops copying at the memory cap", async () => {
    mockApi({
      "GET /api/media/{key}": (c) => (c.params.key === "bad0000000000000001" ? { status: 404, body: {} } : { body: { big: "x".repeat(10) } }),
    });
    await keepMediaOffline(["bad0000000000000001", "ok00000000000000001"]);
    expect(mediaUrl("bad0000000000000001")).toBe("/api/media/bad0000000000000001");
    expect(mediaUrl("ok00000000000000001")).toMatch(/^blob:/);
    expect(MAX_BYTES).toBe(60 * 1024 * 1024);
  });

  it("does not hold up the session start for longer than the wait", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockApi({ "GET /api/media/{key}": () => new Promise(() => undefined) });
      let done = false;
      void keepMediaOffline(["slow000000000000001"], 8_000).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(7_000);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1_500);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks the server past the HTTP cache (cache no-cache), so every copy passes the household check (TASK-37)", async () => {
    mockApi({ "GET /api/media/{key}": { body: { bytes: "x" } } });
    await keepMediaOffline(["rec0000000000000001"]);
    const init = vi.mocked(fetch).mock.calls[0]?.[1];
    expect(init).toMatchObject({ cache: "no-cache", credentials: "same-origin" });
  });

  it("makes no object URL for a copy still in flight when the copies are released (TASK-37)", async () => {
    const replies: Array<() => void> = [];
    mockApi({
      "GET /api/media/{key}": () => new Promise((resolve) => replies.push(() => resolve({ body: { bytes: "x" } }))),
    });
    const keys = ["rec0000000000000001", "rec0000000000000002", "rec0000000000000003", "rec0000000000000004", "rec0000000000000005"];
    const copying = keepMediaOffline(keys, 60_000);
    await vi.waitFor(() => expect(replies.length).toBe(4));
    releaseMedia(); // sign-out, or the next session starting, while four fetches are out
    replies.splice(0).forEach((reply) => reply());
    await copying;
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(copiedBytes()).toBe(0);
    keys.forEach((key) => expect(mediaUrl(key)).toBe(`/api/media/${key}`));
    // The fifth file was never asked for: the released round stops fetching.
    expect(replies.length).toBe(0);

    // The next session's copies work as before.
    mockApi({ "GET /api/media/{key}": { body: { bytes: "x" } } });
    await keepMediaOffline(["pic0000000000000009"]);
    expect(mediaUrl("pic0000000000000009")).toMatch(/^blob:/);
  });
});
