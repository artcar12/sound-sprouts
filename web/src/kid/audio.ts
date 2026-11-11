import { mediaUrl } from "../api/client";

/**
 * Model playback for kid mode (SPEC 17). Nothing here ever plays on its own: every call starts
 * from a tap. iOS Safari speaks only after a user gesture and loads voices asynchronously, so
 * the session start tap calls `primeAudio()`, which speaks a silent utterance and plays a
 * silent clip on the shared audio element in that same gesture. The element stays unlocked, so
 * a carrier phrase can play its recorded word after the TTS part ends (no gesture by then).
 */

/** What a play control needs: the text to say and the parent's recording of the word, if any. */
export type Model = {
  /** What is spoken: the word, or the word in its carrier phrase. */
  text: string;
  /** The word itself, so a recording can be placed inside a carrier phrase. */
  label: string;
  /** Parent recording (WORD_RECORDING media key). Preferred over TTS. */
  recordingKey?: string | null | undefined;
};

/** "stopped": a later tap or stopAudio() replaced this play; nothing else happens for it. */
export type PlayResult = "recording" | "tts" | "unavailable" | "stopped";

// A 0.05 s silent 8 kHz mono WAV (header + 400 zero bytes), built once.
function silentWav(): string {
  const samples = 400;
  const buf = new Uint8Array(44 + samples);
  const view = new DataView(buf.buffer);
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  ascii(36, "data");
  view.setUint32(40, samples, true);
  buf.fill(128, 44); // 8-bit PCM silence is 128
  let bin = "";
  buf.forEach((b) => (bin += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(bin)}`;
}

let element: HTMLAudioElement | null = null;
// Bumped by every play and stop: a play whose token is no longer current was superseded and
// must not go on to its TTS fallback (a double tap would otherwise play both).
let playToken = 0;

function audioElement(): HTMLAudioElement | null {
  if (typeof Audio === "undefined") return null;
  element ??= new Audio();
  return element;
}

/** For tests: forget the shared element so each test sees a fresh one. */
export function resetAudioForTests(): void {
  element = null;
  held = null;
  waiting = [];
}

export function speechAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

function voice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices?.() ?? [];
  return (
    voices.find((v) => v.lang === "en-US" && v.localService) ??
    voices.find((v) => v.lang === "en-US") ??
    voices.find((v) => v.lang?.startsWith("en")) ??
    null
  );
}

/**
 * Call synchronously inside the session start tap, before any await. Speaks a silent utterance
 * (unlocks speechSynthesis on iOS) and plays a silent clip on the shared element (unlocks it).
 */
export function primeAudio(): void {
  if (speechAvailable()) {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    u.lang = "en-US";
    synth.speak(u);
    synth.getVoices?.(); // starts the async voice load on Safari
  }
  const el = audioElement();
  if (el) {
    el.src = silentWav();
    el.play()?.catch(() => undefined);
  }
}

function speak(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = 0.85; // a little slower for a young listener
    const v = voice();
    if (v) u.voice = v;
    u.onend = () => resolve();
    u.onerror = (e) => {
      // "interrupted"/"canceled" is another tap replacing this one, not a failure.
      if (e.error === "interrupted" || e.error === "canceled") resolve();
      else reject(new Error(e.error));
    };
    synth.speak(u);
  });
}

async function playRecording(key: string): Promise<void> {
  const el = audioElement();
  if (!el) throw new Error("no audio");
  el.pause();
  el.src = mediaUrl(key);
  await el.play();
  await new Promise<void>((resolve) => {
    const done = () => {
      el.removeEventListener("ended", done);
      el.removeEventListener("error", done);
      resolve();
    };
    el.addEventListener("ended", done);
    el.addEventListener("error", done);
  });
}

/** Split a carrier phrase around its word: "I see a key." -> ["I see a", "."]. */
export function splitCarrier(text: string, label: string): [string, string] | null {
  if (text === label) return null;
  const at = text.toLowerCase().indexOf(label.toLowerCase());
  if (at < 0) return null;
  return [text.slice(0, at).trim(), text.slice(at + label.length).replace(/^[\s.,!?]+$/, "").trim()];
}

// What pauseAudio() held, so resumeAudio() restarts only that and nothing a stop ended.
let held: { element: boolean; speech: boolean } | null = null;
// Plays waiting at a step boundary for the hold to end (resume or stop).
let waiting: (() => void)[] = [];

function release(): void {
  const w = waiting;
  waiting = [];
  w.forEach((go) => go());
}

/** Resolves at once unless audio is held, else when it is resumed or stopped. */
function unheld(): Promise<void> {
  if (!held) return Promise.resolve();
  return new Promise((resolve) => waiting.push(resolve));
}

/** Stop anything playing (a new tap, leaving the item). A held pause is forgotten. */
export function stopAudio(): void {
  playToken += 1;
  held = null;
  release();
  if (speechAvailable()) window.speechSynthesis.cancel();
  element?.pause();
}

/**
 * Hold whatever is playing where it is (the Grown-ups gate or menu opened, TASK-70). The play
 * in progress stays current: its promise settles only once it is resumed and finishes, or is
 * stopped. A second call while held changes nothing.
 */
export function pauseAudio(): void {
  if (held) return;
  const el = element;
  const speech = speechAvailable() && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
  held = { element: Boolean(el && !el.paused && !el.ended), speech };
  if (held.element) el?.pause();
  if (speech) window.speechSynthesis.pause?.();
}

/** Go on from where `pauseAudio()` held; nothing if a stop or a new play came in between. */
export function resumeAudio(): void {
  const was = held;
  held = null;
  release();
  if (!was) return;
  if (was.element) element?.play()?.catch(() => undefined);
  if (was.speech && speechAvailable()) window.speechSynthesis.resume?.();
}

/**
 * Play a model on a tap. A parent recording wins over TTS (SPEC 17). At phrase and sentence
 * level the recording is the word only, so the carrier around it is spoken with TTS and the
 * recording plays in the blank. A recording that fails to load falls back to TTS of the text.
 */
export async function playModel(model: Model): Promise<PlayResult> {
  stopAudio();
  const mine = playToken;
  const superseded = () => mine !== playToken;
  const tts = speechAvailable();
  if (model.recordingKey) {
    const parts = splitCarrier(model.text, model.label);
    try {
      if (parts && tts && parts[0]) await speak(parts[0]);
      await unheld(); // a browser whose speech ignores pause() must not start the recording
      if (superseded()) return "stopped";
      await playRecording(model.recordingKey);
      await unheld();
      if (superseded()) return "stopped";
      if (parts && tts && parts[1]) await speak(parts[1]);
      return superseded() ? "stopped" : "recording";
    } catch {
      // A rejected play() after another tap paused the element is that tap's doing, not a
      // broken recording: stop here. Otherwise fall through to TTS of the whole text.
      if (superseded()) return "stopped";
    }
  }
  if (!tts) return "unavailable";
  try {
    await speak(model.text);
    return superseded() ? "stopped" : "tts";
  } catch {
    return superseded() ? "stopped" : "unavailable";
  }
}
