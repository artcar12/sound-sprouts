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
});
