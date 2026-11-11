import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockMediaPlay, mockSpeech, noSpeech } from "../test/media";
import { pauseAudio, playModel, primeAudio, resetAudioForTests, resumeAudio, splitCarrier, stopAudio } from "./audio";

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

/** An audio element that plays until `end()`, with a real `paused` state. */
function heldMedia() {
  let playing = false;
  const els: HTMLMediaElement[] = [];
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    playing = true;
    els.push(this);
    return Promise.resolve();
  });
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {
    playing = false;
  });
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => !playing);
  const end = () => {
    playing = false;
    els.at(-1)?.dispatchEvent(new Event("ended"));
  };
  return { play, pause, end, playing: () => playing };
}

/** Speech that ends only when told to, and reports `speaking` until then. */
function heldSpeech() {
  const speech = mockSpeech();
  const synth = Object.assign(speech.synth, { speaking: false, pending: false, pause: vi.fn(), resume: vi.fn() });
  synth.speak.mockImplementation((u) => {
    speech.spoken.push(u);
    synth.speaking = true;
  });
  const end = () => {
    synth.speaking = false;
    speech.spoken.at(-1)?.onend?.();
  };
  return { ...speech, synth, end };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("holding playback behind the Grown-ups gate (TASK-70)", () => {
  it("pauses the recording playing and resumes it where it was; the play finishes after that", async () => {
    mockSpeech();
    const media = heldMedia();
    let result: string | null = null;
    void playModel({ text: "key", label: "key", recordingKey: "rec0000000000000001" }).then((r) => (result = r));
    await flush();
    expect(media.playing()).toBe(true);

    pauseAudio();
    expect(media.playing()).toBe(false);
    pauseAudio(); // a second hold changes nothing
    await flush();
    expect(result).toBeNull();

    resumeAudio();
    expect(media.playing()).toBe(true);
    expect(media.play).toHaveBeenCalledTimes(2);
    media.end();
    await flush();
    expect(result).toBe("recording");
  });

  it("pauses and resumes speech in progress", () => {
    const speech = heldSpeech();
    void playModel({ text: "cup", label: "cup" });
    pauseAudio();
    expect(speech.synth.pause).toHaveBeenCalledTimes(1);
    resumeAudio();
    expect(speech.synth.resume).toHaveBeenCalledTimes(1);
  });

  it("a stop while held (End now, leaving) means closing the gate resumes nothing", async () => {
    const speech = heldSpeech();
    const media = heldMedia();
    void playModel({ text: "key", label: "key", recordingKey: "rec0000000000000001" });
    await flush();
    speech.synth.speaking = true;
    pauseAudio();
    stopAudio();
    resumeAudio();
    expect(media.play).toHaveBeenCalledTimes(1);
    expect(media.playing()).toBe(false);
    expect(speech.synth.resume).not.toHaveBeenCalled();
  });

  it("nothing playing: resume after a pause starts nothing", () => {
    heldSpeech();
    const media = heldMedia();
    pauseAudio();
    resumeAudio();
    expect(media.play).not.toHaveBeenCalled();
  });

  it("a carrier phrase whose speech ends anyway while held waits to play the recorded word until resumed", async () => {
    const speech = heldSpeech();
    const media = heldMedia();
    void playModel({ text: "I see a key on the table", label: "key", recordingKey: "rec0000000000000001" });
    await flush();
    expect(speech.texts()).toEqual(["I see a"]);
    pauseAudio();
    speech.end(); // a browser whose speechSynthesis ignores pause()
    await flush();
    expect(media.play).not.toHaveBeenCalled();
    resumeAudio();
    await flush();
    expect(media.play).toHaveBeenCalledTimes(1);
  });
});
