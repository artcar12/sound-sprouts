import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RoundOf } from "../api/types";
import { resetAudioForTests } from "../kid/audio";
import { allFeedback, FEEDBACK_BANNED } from "../kid/feedback";
import { listeningRound, pairsRound, sayItRound } from "../test/fixtures";
import { TextProvider } from "../text";
import { mockMediaPlay, mockSpeech, noSpeech } from "../test/media";
import { Listening } from "./Listening";
import { MinimalPairs } from "./MinimalPairs";
import { SayIt } from "./SayIt";
import { SECOND_TAP_MS } from "./shared";
import type { ActivityEnv, AttemptEvent } from "./types";

const env: ActivityEnv = {
  showText: false,
  errorChoices: [
    { id: "fronting", label: "Velar fronting" },
    { id: "distortion", label: "Distortion" },
    { id: "other", label: "Something else" },
  ],
  processNames: { fronting: "Velar fronting", stopping: "Stopping" },
  secondTapMs: 3000,
  feedbackMs: 1000,
};

const say = (r = sayItRound()) => r as RoundOf<"say_it">;
const pairs = (r = pairsRound()) => r as RoundOf<"minimal_pairs">;
const listen = (r = listeningRound()) => r as RoundOf<"listening">;

function banned(text: string): string | undefined {
  const lower = ` ${text.toLowerCase().replace(/[^a-z' ]/g, " ")} `;
  return FEEDBACK_BANNED.find((w) => lower.includes(` ${w} `));
}

beforeEach(() => {
  resetAudioForTests();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("child-facing feedback (SPEC 10)", () => {
  it("is only praise or neutral encouragement", () => {
    for (const text of allFeedback()) expect(banned(text), text).toBeUndefined();
    expect(banned("That's wrong")).toBe("wrong");
    expect(banned("No, try again")).toBe("no");
  });
});

describe("say it (SPEC 9.2)", () => {
  it("plays a model only on tap, preferring the parent recording", async () => {
    const speech = mockSpeech();
    const media = mockMediaPlay();
    render(<SayIt round={say()} env={env} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />);
    expect(screen.getByRole("img", { name: "key" }).textContent).toBe("🔑");
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(media.play).not.toHaveBeenCalled();
    expect(speech.synth.speak).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Hear it" }));
    await vi.waitFor(() => expect(media.recordings()).toEqual(["/api/media/rec0000000000000001"]));
    expect(speech.synth.speak).not.toHaveBeenCalled();
  });

  it("renders each level: word text for the parent, carrier phrase spoken by TTS, sounds without pictures", async () => {
    const speech = mockSpeech();
    mockMediaPlay();
    const phrase = say(
      sayItRound({
        level: "phrase",
        items: [{ word_id: "cup", label: "cup", text: "my cup", carrier_id: "phrase_my", picture: { kind: "emoji", value: "☕" }, model_recording_key: null }],
      }),
    );
    const { unmount } = render(<SayIt round={phrase} env={env} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />);
    expect(screen.getByRole("img", { name: "cup" })).toBeTruthy();
    expect(screen.getByText("my cup", { selector: "q" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hear it" }));
    await vi.waitFor(() => expect(speech.texts()).toEqual(["my cup"]));
    unmount();

    const shown = render(<SayIt round={phrase} env={{ ...env, showText: true }} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />);
    expect(shown.container.querySelector(".kid-text")?.textContent).toBe("my cup");
    shown.unmount();

    const iso = say(
      sayItRound({
        level: "isolation",
        items: [{ word_id: "model:isolation:k:kkk", label: "kkk", text: "kkk", carrier_id: null, picture: null, model_recording_key: "rec0000000000000002" }],
      }),
    );
    render(<SayIt round={iso} env={env} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />);
    expect(screen.getByRole("img", { name: "Sound: kkk" }).textContent).toBe("kkk");
  });

  it("shows that speech is unavailable when there is no TTS and no recording", () => {
    noSpeech();
    render(<SayIt round={say()} env={env} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />);
    expect(screen.queryByRole("status")).toBeNull(); // key has a recording
    fireEvent.click(screen.getAllByRole("button", { name: "Correct" })[0]!);
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByRole("status").textContent).toMatch(/speech isn't available/i);
  });

  it("scores with three bottom buttons and an optional error-type second tap (pick, skip, timeout)", async () => {
    mockSpeech();
    const events: AttemptEvent[] = [];
    const onDone = vi.fn();
    const round = say(
      sayItRound({
        items: ["key", "cup", "kite", "cake"].map((w) => ({ word_id: w, label: w, text: w, carrier_id: null, picture: { kind: "emoji", value: "🔑" }, model_recording_key: null })),
      }),
    );
    render(<SayIt round={round} env={env} onAttempt={(e) => events.push(e)} onItemEnd={() => undefined} onDone={onDone} />);
    const bar = screen.getByRole("group", { name: /score/i });
    expect(within(bar).getAllByRole("button").map((b) => b.textContent?.replace(/^\W+/, ""))).toEqual(["Correct", "Close", "Not yet"]);

    fireEvent.click(within(bar).getByRole("button", { name: "Correct" }));
    expect(screen.queryByRole("group", { name: /what did you hear/i })).toBeNull();
    const praise = screen.getByRole("status");
    expect(banned(praise.textContent ?? "")).toBeUndefined();
    await act(() => vi.advanceTimersByTimeAsync(1000));

    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    const second = screen.getByRole("group", { name: /what did you hear/i });
    fireEvent.click(within(second).getByRole("button", { name: "Velar fronting" }));
    const encourage = screen.getByRole("status").textContent ?? "";
    expect(encourage).toMatch(/good try/i);
    expect(banned(encourage)).toBeUndefined();
    await act(() => vi.advanceTimersByTimeAsync(1000));

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await act(() => vi.advanceTimersByTimeAsync(1000));

    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    await act(() => vi.advanceTimersByTimeAsync(3000)); // second tap times out
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(events).toEqual([
      { target_id: 21, word_id: "key", level: "word", result: "correct", error_process_id: null },
      { target_id: 21, word_id: "cup", level: "word", result: "not_yet", error_process_id: "fronting" },
      { target_id: 21, word_id: "kite", level: "word", result: "close", error_process_id: null },
      { target_id: 21, word_id: "cake", level: "word", result: "not_yet", error_process_id: null },
    ]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("minimal pairs (SPEC 9.1)", () => {
  it("shows both pictures with the intended one marked; Correct logs the intended word as heard", async () => {
    mockSpeech();
    const events: AttemptEvent[] = [];
    const onDone = vi.fn();
    render(<MinimalPairs round={pairs()} env={env} onAttempt={(e) => events.push(e)} onItemEnd={() => undefined} onDone={onDone} />);
    expect(screen.getByRole("img", { name: "tea" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "key (say this one)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Correct" }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(events).toEqual([
      { target_id: 22, word_id: "key", level: "word", heard_word_id: "key", result: "correct", error_process_id: null },
    ]);
    expect(onDone).toHaveBeenCalled();
  });

  it("plays the intended word's model on tap", async () => {
    const speech = mockSpeech();
    render(<MinimalPairs round={pairs()} env={env} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />);
    expect(speech.synth.speak).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Hear “key”" }));
    await vi.waitFor(() => expect(speech.texts()).toEqual(["key"]));
  });

  it("mismatch: shows the picture the child asked for, logs the pair's process, then retries once", async () => {
    mockSpeech();
    const events: AttemptEvent[] = [];
    const onDone = vi.fn();
    // A sound target's list without the pair's process: the pair's own process still comes first.
    const stopping = pairsRound();
    const item = (stopping as RoundOf<"minimal_pairs">).items[0]!;
    item.process_id = "stopping";
    // Clinical terms name the pair's process on the heard option; everyday words don't (below).
    render(
      <TextProvider terms="clinical">
        <MinimalPairs
          round={pairs(stopping)}
          env={{ ...env, errorChoices: env.errorChoices.slice(1) }}
          onAttempt={(e) => events.push(e)}
          onItemEnd={() => undefined} onDone={onDone}
        />
      </TextProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    const second = screen.getByRole("group", { name: /what did you hear/i });
    const options = within(second).getAllByRole("button").map((b) => b.textContent);
    expect(options).toEqual(["Heard “tea” (Stopping)", "Stopping", "Distortion", "Something else", "Skip"]);
    fireEvent.click(within(second).getByRole("button", { name: "Heard “tea” (Stopping)" }));

    const shown = screen.getByRole("status");
    expect(within(shown).getByRole("img", { name: "tea" })).toBeTruthy();
    expect(shown.textContent).toMatch(/You said “tea”!/);
    expect(banned(shown.textContent ?? "")).toBeUndefined();
    expect(events).toEqual([
      { target_id: 22, word_id: "key", level: "word", heard_word_id: "tea", result: "not_yet", error_process_id: "stopping" },
    ]);

    await act(() => vi.advanceTimersByTimeAsync(2000)); // back to the same pair: one retry
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("img", { name: "key (say this one)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    fireEvent.click(screen.getByRole("button", { name: "Heard “tea” (Stopping)" }));
    await act(() => vi.advanceTimersByTimeAsync(2000)); // no second retry
    expect(events).toHaveLength(2);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("neither word: Close or Not yet without a heard word", async () => {
    mockSpeech();
    const events: AttemptEvent[] = [];
    render(<MinimalPairs round={pairs()} env={env} onAttempt={(e) => events.push(e)} onItemEnd={() => undefined} onDone={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const second = screen.getByRole("group", { name: /what did you hear/i });
    expect(within(second).queryByRole("button", { name: /heard/i })).toBeNull();
    fireEvent.click(within(second).getByRole("button", { name: "Distortion" }));
    expect(events).toEqual([
      { target_id: 22, word_id: "key", level: "word", heard_word_id: null, result: "close", error_process_id: "distortion" },
    ]);
  });

  it("the pictures are not buttons: only the parent scores, and the item ends after the mismatch picture", async () => {
    mockSpeech();
    const events: AttemptEvent[] = [];
    const ends: number[] = [];
    const onItemEnd = () => ends.push(events.length);
    render(<MinimalPairs round={pairs()} env={env} onAttempt={(e) => events.push(e)} onItemEnd={onItemEnd} onDone={() => undefined} />);

    // A child pointing at (tapping) a picture logs nothing.
    for (const name of ["key (say this one)", "tea"]) {
      const picture = screen.getByRole("img", { name });
      expect(picture.closest("button")).toBeNull();
      fireEvent.click(picture);
    }
    expect(screen.queryByRole("button", { name: /^Heard/ })).toBeNull();
    expect(events).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    // Everyday words (the default): the heard option leaves the process out, since what you
    // would hear for it is the next button (TASK-34.3).
    const options = within(screen.getByRole("group", { name: /what did you hear/i })).getAllByRole("button");
    expect(options[0]?.textContent).toBe("Heard “tea”");
    fireEvent.click(screen.getByRole("button", { name: "Heard “tea”" }));
    expect(screen.getByRole("status").textContent).toMatch(/You said “tea”!/);
    expect(events).toEqual([
      { target_id: 22, word_id: "key", level: "word", heard_word_id: "tea", result: "not_yet", error_process_id: "fronting" },
    ]);
    // The item only ends (and a session at its goal may end) after the mismatch picture has shown.
    expect(ends).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(ends).toEqual([1]);

    fireEvent.click(screen.getByRole("button", { name: "Correct" }));
    expect(ends).toEqual([1]);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(ends).toEqual([1, 2]);
  });
});

describe("first-session second-tap hint (SPEC 10, TASK-32.2)", () => {
  const HINT = /optional: tap what you heard, or skip/i;

  /** Kid mode's part: the hint is armed for the session and let go once a panel has shown it. */
  function Harness({ events, shown }: { events: AttemptEvent[]; shown: () => void }) {
    const [tip, setTip] = useState(true);
    const round = say(
      sayItRound({
        items: ["key", "cup", "kite"].map((w) => ({ word_id: w, label: w, text: w, carrier_id: null, picture: { kind: "emoji", value: "🔑" }, model_recording_key: null })),
      }),
    );
    return (
      <SayIt
        round={round}
        env={{ ...env, secondTapTip: tip, onSecondTapTip: () => { shown(); setTip(false); } }}
        onAttempt={(e) => events.push(e)}
        onItemEnd={() => undefined}
        onDone={() => undefined}
      />
    );
  }

  it("the first panel shows the optional hint and waits; the next one closes by itself", async () => {
    mockSpeech();
    const events: AttemptEvent[] = [];
    const shown = vi.fn();
    render(<Harness events={events} shown={shown} />);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const first = screen.getByRole("group", { name: /what did you hear/i });
    expect(within(first).getByText(HINT)).toBeTruthy();
    expect(first.querySelector(".second-tap-timer")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(20_000)); // well past the timeout: still waiting
    expect(screen.getByRole("group", { name: /what did you hear/i })).toBe(first);
    expect(within(first).getByText(HINT)).toBeTruthy();
    expect(events).toEqual([]);
    expect(shown).toHaveBeenCalled();
    fireEvent.click(within(first).getByRole("button", { name: "Skip" }));
    await act(() => vi.advanceTimersByTimeAsync(1000));

    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    const second = screen.getByRole("group", { name: /what did you hear/i });
    expect(within(second).queryByText(HINT)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3000)); // env.secondTapMs: closes by itself
    expect(screen.queryByRole("group", { name: /what did you hear/i })).toBeNull();
    expect(events.map((e) => [e.word_id, e.result, e.error_process_id])).toEqual([
      ["key", "close", null],
      ["cup", "not_yet", null],
    ]);
  });

  it("shows on a minimal pair's panel too, and never without the hint armed", async () => {
    mockSpeech();
    const shown = vi.fn();
    const { unmount } = render(
      <MinimalPairs round={pairs()} env={{ ...env, secondTapTip: true, onSecondTapTip: shown }} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    expect(within(screen.getByRole("group", { name: /what did you hear/i })).getByText(HINT)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByRole("group", { name: /what did you hear/i })).toBeTruthy();
    expect(shown).toHaveBeenCalled();
    unmount();

    render(<MinimalPairs round={pairs()} env={env} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    expect(screen.queryByText(HINT)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.queryByRole("group", { name: /what did you hear/i })).toBeNull();
  });
});

describe("second-tap panel timeout (SPEC 10, TASK-62)", () => {
  const PANEL = /what did you hear/i;
  const panel = () => screen.queryByRole("group", { name: PANEL });

  function open(events: AttemptEvent[], panelEnv: ActivityEnv = env) {
    mockSpeech();
    render(<SayIt round={say()} env={panelEnv} onAttempt={(e) => events.push(e)} onItemEnd={() => undefined} onDone={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    const g = panel();
    if (!g) throw new Error("no panel");
    return g;
  }

  it("defaults to 12 seconds, long enough to read", async () => {
    expect(SECOND_TAP_MS).toBe(12_000);
    const events: AttemptEvent[] = [];
    const { secondTapMs: _ms, ...rest } = env;
    open(events, rest);
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(panel()).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    expect(panel()).toBeNull();
    expect(events.map((e) => [e.result, e.error_process_id])).toEqual([["not_yet", null]]);
  });

  it("pauses while touched, then gives the full time again after the finger lifts", async () => {
    const events: AttemptEvent[] = [];
    const g = open(events);
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    fireEvent.pointerDown(g);
    const bar = g.querySelector<HTMLElement>(".second-tap-timer");
    expect(bar?.style.animationPlayState).toBe("paused");
    await act(() => vi.advanceTimersByTimeAsync(20_000)); // well past the timeout: still there
    expect(panel()).toBe(g);
    fireEvent.pointerUp(window);
    expect(g.querySelector<HTMLElement>(".second-tap-timer")?.style.animationPlayState).toBe("running");
    await act(() => vi.advanceTimersByTimeAsync(2_500)); // more than what was left before the touch
    expect(panel()).toBe(g);
    await act(() => vi.advanceTimersByTimeAsync(1_000)); // env.secondTapMs from the release
    expect(panel()).toBeNull();
    expect(events).toHaveLength(1);
  });

  it("pauses while focus is inside it and resumes when focus leaves", async () => {
    const events: AttemptEvent[] = [];
    const g = open(events);
    const skip = within(g).getByRole("button", { name: "Skip" });
    act(() => skip.focus());
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(panel()).toBe(g);
    act(() => skip.blur());
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(panel()).toBeNull();
    expect(events).toHaveLength(1);
  });

  it("Skip still closes it at once, paused or not", () => {
    const events: AttemptEvent[] = [];
    const g = open(events);
    fireEvent.pointerDown(g);
    fireEvent.click(within(g).getByRole("button", { name: "Skip" }));
    expect(panel()).toBeNull();
    expect(events.map((e) => [e.result, e.error_process_id])).toEqual([["not_yet", null]]);
  });
});

describe("listening (SPEC 9.3)", () => {
  const listenEnv: ActivityEnv = { ...env, listenGapMs: 500 };

  it("plays nothing until Listen is tapped, then plays every word in turn and logs one exposure each", async () => {
    const speech = mockSpeech();
    const media = mockMediaPlay();
    const events: AttemptEvent[] = [];
    const onItemEnd = vi.fn();
    const onDone = vi.fn();
    render(<Listening round={listen()} env={listenEnv} onAttempt={(e) => events.push(e)} onItemEnd={onItemEnd} onDone={onDone} />);
    expect(screen.getByRole("img", { name: "key" })).toBeTruthy();
    // No production and no scoring: no score bar, no feedback.
    expect(screen.queryByRole("group", { name: /score/i })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(media.play).not.toHaveBeenCalled();
    expect(speech.synth.speak).not.toHaveBeenCalled();
    expect(events).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: /listen/i }));
    // Async timer steps only: the fake clip's "ended" must fire after playback is listening for it.
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(media.recordings()).toEqual(["/api/media/rec0000000000000001"]);
    expect(events).toEqual([]); // logged once the word has played and its pause is over
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(screen.getByRole("img", { name: "cup" })).toBeTruthy();
    expect(speech.texts()).toEqual(["cup"]);
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(speech.texts()).toEqual(["cup", "car"]);
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(onDone).toHaveBeenCalledTimes(1);

    expect(events).toEqual(
      ["key", "cup", "car"].map((w) => ({ target_id: 21, word_id: w, level: "word", result: null, error_process_id: null })),
    );
    expect(onItemEnd).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("still moves on, and tells the grown-up, when no speech can play", async () => {
    noSpeech();
    const events: AttemptEvent[] = [];
    const onDone = vi.fn();
    const round = listen(listeningRound({ items: [{ word_id: "cup", word: "cup", picture: { kind: "emoji", value: "☕" }, model_recording_key: null }] }));
    render(<Listening round={round} env={listenEnv} onAttempt={(e) => events.push(e)} onItemEnd={() => undefined} onDone={onDone} />);
    expect(screen.getByRole("status").textContent).toMatch(/speech isn't available/i);
    fireEvent.click(screen.getByRole("button", { name: /listen/i }));
    await act(() => vi.advanceTimersByTimeAsync(2500));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(events.map((e) => [e.word_id, e.result])).toEqual([["cup", null]]);
  });

  it("stops when it unmounts mid-list (the session ended)", async () => {
    mockSpeech();
    mockMediaPlay();
    const events: AttemptEvent[] = [];
    const { unmount } = render(<Listening round={listen()} env={listenEnv} onAttempt={(e) => events.push(e)} onItemEnd={() => undefined} onDone={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /listen/i }));
    await act(() => vi.advanceTimersByTimeAsync(100));
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(events.length).toBeLessThanOrEqual(1);
  });

  it("shows the parent line in both term sets and names the activity in each", () => {
    mockSpeech();
    const { unmount } = render(<Listening round={listen()} env={listenEnv} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />);
    expect(screen.getByRole("region", { name: "Listening" })).toBeTruthy();
    expect(screen.getByText(/doesn't need to say these words/)).toBeTruthy();
    unmount();
    render(
      <TextProvider terms="clinical">
        <Listening round={listen()} env={listenEnv} onAttempt={() => undefined} onItemEnd={() => undefined} onDone={() => undefined} />
      </TextProvider>,
    );
    expect(screen.getByRole("region", { name: "Auditory bombardment" })).toBeTruthy();
  });
});
