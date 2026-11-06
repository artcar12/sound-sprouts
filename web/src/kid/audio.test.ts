import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockMediaPlay, mockSpeech, noSpeech } from "../test/media";
import { playModel, primeAudio, resetAudioForTests, splitCarrier } from "./audio";

beforeEach(() => resetAudioForTests());
afterEach(() => vi.restoreAllMocks());

describe("audio (SPEC 17)", () => {
  it("primes speech with a silent utterance and unlocks the audio element", () => {
    const speech = mockSpeech();
    const media = mockMediaPlay();
    primeAudio();
    expect(speech.synth.speak).toHaveBeenCalledTimes(1);
    expect(speech.spoken[0]?.volume).toBe(0);
    expect(speech.spoken[0]?.text.trim()).toBe("");
    expect(media.played).toHaveLength(1);
    expect(media.played[0]).toMatch(/^data:audio\/wav;base64,/);
  });

  it("plays the parent recording in preference to TTS", async () => {
    const speech = mockSpeech();
    const media = mockMediaPlay();
    await expect(playModel({ text: "key", label: "key", recordingKey: "rec0000000000000001" })).resolves.toBe("recording");
    expect(media.recordings()).toEqual(["/api/media/rec0000000000000001"]);
    expect(speech.synth.speak).not.toHaveBeenCalled();
  });

  it("uses TTS for the text when there is no recording", async () => {
    const speech = mockSpeech();
    const media = mockMediaPlay();
    await expect(playModel({ text: "I see a cup.", label: "cup" })).resolves.toBe("tts");
    expect(speech.texts()).toEqual(["I see a cup."]);
    expect(speech.spoken[0]?.lang).toBe("en-US");
    expect(media.played).toEqual([]);
  });

  it("puts the recorded word inside a TTS carrier phrase", async () => {
    const speech = mockSpeech();
    const media = mockMediaPlay();
    await expect(
      playModel({ text: "I see a key on the table", label: "key", recordingKey: "rec0000000000000001" }),
    ).resolves.toBe("recording");
    expect(speech.texts()).toEqual(["I see a", "on the table"]);
    expect(media.recordings()).toEqual(["/api/media/rec0000000000000001"]);
    expect(splitCarrier("I see a key.", "key")).toEqual(["I see a", ""]);
    expect(splitCarrier("key", "key")).toBeNull();
  });

  it("falls back to TTS when the recording can't play, and reports no speech at all", async () => {
    const speech = mockSpeech();
    mockMediaPlay({ fail: true });
    await expect(playModel({ text: "key", label: "key", recordingKey: "rec0000000000000001" })).resolves.toBe("tts");
    expect(speech.texts()).toEqual(["key"]);

    noSpeech();
    await expect(playModel({ text: "cup", label: "cup" })).resolves.toBe("unavailable");
  });

  it("a second tap replaces the first without falling back to TTS (double tap)", async () => {
    const speech = mockSpeech();
    // The first play() is still loading when the second tap pauses the element: browsers then
    // reject it (AbortError). The second play goes through.
    const rejects: ((e: Error) => void)[] = [];
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
      if (play.mock.calls.length === 1) return new Promise<void>((_, reject) => rejects.push(reject));
      setTimeout(() => this.dispatchEvent(new Event("ended")), 0);
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {
      rejects.shift()?.(new Error("AbortError"));
    });
    const model = { text: "key", label: "key", recordingKey: "rec0000000000000001" };
    const first = playModel(model);
    await Promise.resolve();
    const second = playModel(model);
    await expect(first).resolves.toBe("stopped");
    await expect(second).resolves.toBe("recording");
    expect(play).toHaveBeenCalledTimes(2);
    expect(speech.synth.speak).not.toHaveBeenCalled();
  });
});
