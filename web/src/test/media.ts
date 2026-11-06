import { vi } from "vitest";

/**
 * Stand-ins for browser speech and audio (jsdom has neither). `mockSpeech` records every
 * utterance and ends it on the next tick; `mockMediaPlay` records every HTMLMediaElement.play()
 * with the element's src and fires `ended` on the next tick.
 */

export type FakeUtterance = {
  text: string;
  volume: number;
  lang: string;
  rate: number;
  voice: unknown;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

export function mockSpeech({ fail = false }: { fail?: boolean } = {}) {
  const spoken: FakeUtterance[] = [];
  class Utterance implements FakeUtterance {
    text: string;
    volume = 1;
    lang = "";
    rate = 1;
    voice: unknown = null;
    onend: (() => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    constructor(text: string) {
      this.text = text;
    }
  }
  const synth = {
    speak: vi.fn((u: FakeUtterance) => {
      spoken.push(u);
      setTimeout(() => (fail ? u.onerror?.({ error: "synthesis-failed" }) : u.onend?.()), 0);
    }),
    cancel: vi.fn(),
    getVoices: vi.fn(() => []),
  };
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  vi.stubGlobal("speechSynthesis", synth);
  return { synth, spoken, texts: () => spoken.map((u) => u.text) };
}

/** Remove speech entirely (a browser without speechSynthesis). */
export function noSpeech() {
  vi.stubGlobal("speechSynthesis", undefined);
  vi.stubGlobal("SpeechSynthesisUtterance", undefined);
  // `"speechSynthesis" in window` must be false
  delete (window as { speechSynthesis?: unknown }).speechSynthesis;
}

export function mockMediaPlay({ fail = false }: { fail?: boolean } = {}) {
  const played: string[] = [];
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    played.push(this.getAttribute("src") ?? this.src);
    if (fail) return Promise.reject(new Error("NotSupportedError"));
    setTimeout(() => this.dispatchEvent(new Event("ended")), 0);
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  return { play, played, recordings: () => played.filter((s) => s.startsWith("/api/media/")) };
}
