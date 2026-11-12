import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptIn, DisplaySettings, Round, RoundOf } from "../api/types";
import { activityRegistry } from "../activities/registry";
import { SECOND_TAP_MS } from "../activities/shared";
import type { Handler, Reply, RouteKey } from "../test/api";
import { child, listeningRound, pairsRound, sayItRound, sessionStart, sessionSummary, suggestion, target } from "../test/fixtures";
import { mockMediaPlay, mockSpeech } from "../test/media";
import { navigate } from "../router";
import { DEFAULT_DISPLAY, displaySettings, renderAt, signedInRoutes, storedSettings } from "../test/render";
import { resetAudioForTests } from "./audio";
import { FEEDBACK_BANNED } from "./feedback";
import { LEASE_MS, TAB_ID } from "./attemptQueue";
import { resetOutboxForTests } from "./outbox";

// Stickers land on a random try in each block of reward_every (TASK-47); these tests pin the
// draw to the block's last try, the fixed every-Nth schedule, so sticker positions are known.
// stickerSchedule.test.ts covers the random schedule itself.
vi.mock("./stickerSchedule", async (importOriginal) => {
  const real = await importOriginal<typeof import("./stickerSchedule")>();
  return { ...real, stickerSchedule: (every: number) => real.stickerSchedule(every, () => 0.999) };
});

type Batch = { attempts: AttemptIn[] };

const PATCH = "PATCH /api/households/{household_id}/display-settings" as const;

function words(n: number): Round {
  const all = ["key", "cup", "kite", "cake", "car", "cow"];
  return sayItRound({
    items: all.slice(0, n).map((w) => ({ word_id: w, label: w, text: w, carrier_id: null, picture: { kind: "emoji", value: "🔑" }, model_recording_key: null })),
  });
}

function kidRoutes(
  rounds: Round[],
  plan: { attempt_goal?: number; time_limit_minutes?: number } = {},
  extra: Partial<Record<RouteKey, Handler | Reply>> = {},
) {
  const logged: AttemptIn[] = [];
  const routes: Partial<Record<RouteKey, Handler | Reply>> = {
    ...signedInRoutes(),
    "GET /api/children/{child_id}": { body: child({ settings: { session_minutes: [3, 5], attempt_goal: [3, 4], show_text: false, reward_every: 2, visual_complexity: "game", listening_items: 8 } }) },
    "GET /api/children/{child_id}/targets": { body: [target(), target({ id: 22, kind: "pattern", phoneme: null, process: { id: "fronting", name: "Velar fronting", plain_name: "Front sounds for back sounds (t for k)", review_status: "unreviewed" } })] },
    "POST /api/children/{child_id}/sessions": { status: 201, body: sessionStart(rounds, plan) },
    "POST /api/sessions/{session_id}/attempts": (c) => {
      const b = c.body as Batch;
      const seen = new Set(logged.map((a) => a.client_id));
      const fresh = b.attempts.filter((a) => !seen.has(a.client_id));
      logged.push(...fresh);
      return { body: { accepted: fresh.map((a) => a.client_id), duplicates: b.attempts.filter((a) => seen.has(a.client_id)).map((a) => a.client_id) } };
    },
    "POST /api/sessions/{session_id}/end": () => ({ body: sessionSummary(logged.length) }),
    [PATCH]: storedSettings(),
    ...extra,
  };
  return { routes, logged };
}

async function startSession() {
  fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
  await screen.findByRole("group", { name: /score/i });
}

async function score(label: "Correct" | "Close" | "Not yet") {
  fireEvent.click(screen.getByRole("button", { name: label }));
  if (label !== "Correct") fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await act(() => vi.advanceTimersByTimeAsync(1500)); // feedback, then the next item
}

const finger = { pointerId: 7, pointerType: "touch", button: 0, isPrimary: true };

/** Three quick taps on a gate button, each with its following browser click (SPEC 10). */
function tapThrice(button: HTMLElement) {
  for (let i = 0; i < 3; i++) {
    fireEvent.pointerDown(button, finger);
    fireEvent.pointerUp(button, finger);
    fireEvent.click(button, { detail: 1 });
  }
}

async function passGate(tapped = true) {
  if (tapped) tapThrice(screen.getByRole("button", { name: "Grown-ups" }));
  const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
  const label = within(dialog).getByText(/What is \d+ \+ \d+\?/);
  const [, a, b] = /(\d+) \+ (\d+)/.exec(label.textContent ?? "") ?? [];
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: String(Number(a) + Number(b)) } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
  return screen.getByRole("dialog", { name: "Parent menu" });
}

beforeEach(() => {
  localStorage.clear();
  resetAudioForTests();
  mockMediaPlay();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  resetOutboxForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("kid mode session flow (SPEC 10)", () => {
  it("primes speechSynthesis in the start tap, before the session is requested, and never autoplays", async () => {
    const speech = mockSpeech();
    const media = mockMediaPlay();
    let spokenBeforePost = -1;
    const { routes } = kidRoutes([words(2)]);
    renderAt("/kid/3", {
      ...routes,
      "POST /api/children/{child_id}/sessions": () => {
        spokenBeforePost = speech.synth.speak.mock.calls.length;
        return { status: 201, body: sessionStart([words(2)]) };
      },
    });
    expect(speech.synth.speak).not.toHaveBeenCalled();
    await startSession();
    expect(spokenBeforePost).toBe(1);
    expect(speech.spoken[0]?.volume).toBe(0);
    expect(media.recordings()).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(speech.synth.speak).toHaveBeenCalledTimes(1); // only the priming utterance
  });

  it("explains a 409 (nothing to practise) and leaves through the gate", async () => {
    mockSpeech();
    const { routes } = kidRoutes([], {}, {
      "POST /api/children/{child_id}/sessions": {
        status: 409,
        body: { detail: { message: "nothing to practice", skipped: [{ activity_id: "*", target_id: null, reason: "no active targets" }] } },
      },
    });
    renderAt("/kid/3", routes);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    expect(await screen.findByText("Nothing to practise yet!")).toBeTruthy();
    expect(screen.getByText("no active targets")).toBeTruthy();
    const menu = await passGate();
    fireEvent.click(within(menu).getByRole("button", { name: "Back to the parent area" }));
    await vi.waitFor(() => expect(window.location.pathname).toBe("/parent/children/3"));
  });

  it("explains a target that needs a recording in plain words, without activity ids (TASK-30)", async () => {
    mockSpeech();
    const reason = "Isolation level for /s/ needs your own recording of /s/ said on its own. Record one in Words & pictures, under Sounds on their own, or choose the word level.";
    const { routes } = kidRoutes([], {}, {
      "POST /api/children/{child_id}/sessions": {
        status: 409,
        body: { detail: { message: "nothing to practice", skipped: [{ activity_id: "say_it", target_id: "21", reason }] } },
      },
    });
    renderAt("/kid/3", routes);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    expect(await screen.findByText("Nothing to practise yet!")).toBeTruthy();
    const why = screen.getByText(/needs your own recording/);
    expect(why.textContent).toBe(`Say it: ${reason}`);
    expect(document.body.textContent).not.toMatch(/say_it|can't run/);
  });

  it("batches attempts, rewards every reward_every with an interest sticker, ends at the attempt goal", async () => {
    mockSpeech();
    let failFirst = true;
    const { routes, logged } = kidRoutes([words(2), pairsRound()], { attempt_goal: 3 });
    const post = routes["POST /api/sessions/{session_id}/attempts"] as Handler;
    const { api } = renderAt("/kid/3", {
      ...routes,
      "POST /api/sessions/{session_id}/attempts": (c) => {
        if (failFirst) {
          failFirst = false;
          return { status: 503, body: { detail: "down" } };
        }
        return post(c);
      },
    });
    await startSession();
    await score("Correct");
    expect(screen.queryByRole("button", { name: /sticker/i })).toBeNull();
    await score("Not yet");
    // reward_every = 2: a dinosaur sticker (interests: dinosaurs)
    const reward = screen.getByRole("button", { name: "Sticker! Tap to keep going" });
    expect(reward.textContent).toMatch(/🦕/);
    // The sticker, caption and a visible prompt sit together on the reward's card (TASK-87).
    const card = reward.querySelector(".reward-card") as HTMLElement;
    expect(card.querySelector(".reward-sticker")?.textContent).toMatch(/🦕/);
    expect(within(card).getByText("Sticker!")).toBeTruthy();
    expect(within(card).getByText("Tap to keep going")).toBeTruthy();
    fireEvent.click(reward);
    expect(screen.queryByRole("button", { name: /sticker/i })).toBeNull();

    // Round two is minimal pairs; its third attempt is the goal.
    expect(screen.getByRole("img", { name: "key (say this one)" })).toBeTruthy();
    await score("Correct");
    expect(await screen.findByRole("region", { name: "All done" })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(5000)); // the failed post's retry
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));

    expect(logged.map((a) => [a.activity_id, a.word_id, a.result, a.heard_word_id ?? null])).toEqual([
      ["say_it", "key", "correct", null],
      ["say_it", "cup", "not_yet", null],
      ["minimal_pairs", "key", "correct", "key"],
    ]);
    expect(new Set(logged.map((a) => a.client_id)).size).toBe(3);
    // The end comes after every attempt is delivered.
    const order = api.calls.map((c) => c.path).filter((p) => p.startsWith("/api/sessions/"));
    expect(order.at(-1)).toBe("/api/sessions/99/end");

    const text = screen.getByRole("region", { name: "All done" }).textContent ?? "";
    expect(FEEDBACK_BANNED.some((w) => new RegExp(`\\b${w}\\b`, "i").test(text))).toBe(false);
    // TASK-60: the done screen tells the grown-up how to reach the parent area, and the button says where it goes.
    expect(text).toContain("Grown-ups: tap “Grown-ups” in the corner three times to see how it went.");
    expect(screen.queryByRole("button", { name: "Finish" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to the start" }));
    expect(await screen.findByRole("button", { name: /let's play/i })).toBeTruthy();
  });

  it("ends at the time limit after the item in progress", async () => {
    mockSpeech();
    const { routes, logged } = kidRoutes([words(6)], { attempt_goal: 40, time_limit_minutes: 1 });
    const { api } = renderAt("/kid/3", routes);
    await startSession();
    await score("Correct");
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByText("Last one!")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "All done" })).toBeNull();
    await score("Close");
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    expect(logged).toHaveLength(2);
  });

  it("ends when every round is done before the goal", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(1)], { attempt_goal: 40 });
    const { api } = renderAt("/kid/3", routes);
    await startSession();
    await score("Correct");
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
  });
});

describe("auto-assist never reaches kid mode (SPEC 15, TASK-20 AC #2)", () => {
  it("renders no suggestion, loads no agreement and sends nothing auto-assist for an opted-in child", async () => {
    mockSpeech();
    const { routes, logged } = kidRoutes([words(2)], { attempt_goal: 2 });
    const { api } = renderAt("/kid/3", {
      ...routes,
      "GET /api/children/{child_id}": { body: child({ auto_assist: true }) },
    });
    await startSession();
    await score("Not yet");
    await score("Correct");
    expect(await screen.findByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    const menu = await passGate();
    const shown = (document.body.textContent ?? "") + (menu.textContent ?? "");
    for (const words of [/scoring helper/i, /auto-assist/i, /suggested/i, /agrees with you/i, /kappa/i]) {
      expect(shown).not.toMatch(words);
    }
    expect(api.callsTo("GET /api/children/{child_id}/auto-assist/agreement")).toHaveLength(0);
    expect(api.calls.some((c) => c.path.includes("auto-assist"))).toBe(false);
    for (const a of logged) {
      expect(Object.keys(a).some((k) => k.includes("auto"))).toBe(false);
      expect(a.scorer).toBe("parent");
    }
  });

  it("has no auto-assist code in kid mode or the activities", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    for (const dir of ["src/kid", "src/activities"]) {
      for (const name of readdirSync(dir)) {
        if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) continue;
        const src = readFileSync(join(dir, name), "utf8");
        expect(src, `${dir}/${name}`).not.toMatch(/auto_assist|auto_suggestion|autoAssist|AutoAssist|auto-assist/);
      }
    }
  });
});

describe("listening in a session (SPEC 9.3)", () => {
  // The planner's order for cycles' [listening, say_it, listening] with two targets: target by
  // target, so the second target's opening bombardment follows the first one's closing one.
  function cycles() {
    const all = (listeningRound() as RoundOf<"listening">).items;
    const closing = listeningRound({ items: all.slice(0, 2) });
    const later = listeningRound({ target_id: "22" });
    return [listeningRound(), words(6), closing, later, sayItRound({ target_id: "22" }), later];
  }
  // The planner's order for minimal_pairs' [listening, minimal_pairs] with two targets.
  function minimalPairs() {
    return [listeningRound({ target_id: "22" }), pairsRound(), listeningRound(), pairsRound({ target_id: "21" })];
  }
  const endWithCounts = (logged: AttemptIn[]) => () => ({
    body: sessionSummary(logged.filter((a) => a.result !== null).length, logged.filter((a) => a.result === null).length),
  });

  async function listenThrough(words: number) {
    fireEvent.click(await screen.findByRole("button", { name: /listen/i }));
    for (let i = 0; i < words; i++) await act(() => vi.advanceTimersByTimeAsync(1300));
  }

  it("logs exposures with no result that count toward neither the goal nor the stickers, then plays the closing bombardment", async () => {
    mockSpeech();
    const { routes, logged } = kidRoutes(cycles(), { attempt_goal: 3 });
    routes["POST /api/sessions/{session_id}/end"] = endWithCounts(logged);
    const { api } = renderAt("/kid/3", routes);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));

    // Opening bombardment: three words heard, no score bar, no sticker (reward_every = 2).
    expect(await screen.findByRole("region", { name: "Listening" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: /score/i })).toBeNull();
    await listenThrough(3);
    expect(screen.queryByRole("button", { name: /sticker/i })).toBeNull();
    expect(screen.getByLabelText("0 of 3 tries")).toBeTruthy();

    // Say it: the second scored try earns the first sticker, the third reaches the goal.
    await screen.findByRole("group", { name: /score/i });
    await score("Correct");
    expect(screen.queryByRole("button", { name: /sticker/i })).toBeNull();
    await score("Correct");
    fireEvent.click(screen.getByRole("button", { name: /sticker/i }));
    await score("Correct");

    // The goal is reached: the closing bombardment still plays, then the session ends without
    // the later target's rounds.
    expect(screen.queryByRole("region", { name: "All done" })).toBeNull();
    await listenThrough(2);
    expect(await screen.findByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));

    expect(logged.map((a) => [a.activity_id, a.word_id, a.result, a.scorer])).toEqual([
      ["listening", "key", null, null],
      ["listening", "cup", null, null],
      ["listening", "car", null, null],
      ["say_it", "key", "correct", "parent"],
      ["say_it", "cup", "correct", "parent"],
      ["say_it", "kite", "correct", "parent"],
      ["listening", "key", null, null],
      ["listening", "cup", null, null],
    ]);
    expect(logged.every((a) => a.target_id === 21)).toBe(true);

    // The parent's summary keeps exposures apart from tries.
    const menu = await passGate();
    expect(within(menu).getByText(/3 tries: 3 correct/).textContent).toMatch(/Heard 5 words in listening\./);
  });

  it("at the time limit an opening listening round stops after the word playing", async () => {
    mockSpeech();
    const { routes, logged } = kidRoutes(cycles(), { attempt_goal: 40, time_limit_minutes: 1 });
    const { api } = renderAt("/kid/3", routes);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    const listen = await screen.findByRole("button", { name: /listen/i });
    await act(() => vi.advanceTimersByTimeAsync(60_000)); // time is up before Listen is tapped
    fireEvent.click(listen);
    await act(() => vi.advanceTimersByTimeAsync(1300));
    expect(await screen.findByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    expect(logged.map((a) => [a.activity_id, a.word_id, a.result])).toEqual([["listening", "key", null]]);
  });

  it("at the time limit in cycles the target's closing bombardment plays in full, then the session ends before the next target's opening one", async () => {
    mockSpeech();
    const { routes, logged } = kidRoutes(cycles(), { attempt_goal: 40, time_limit_minutes: 1 });
    const { api } = renderAt("/kid/3", routes);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    await listenThrough(3);
    await screen.findByRole("group", { name: /score/i });
    await act(() => vi.advanceTimersByTimeAsync(60_000)); // time is up during say it
    await score("Correct");
    expect(screen.queryByRole("region", { name: "All done" })).toBeNull();
    await listenThrough(2);
    expect(await screen.findByRole("region", { name: "All done" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /listen/i })).toBeNull();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    expect(logged.map((a) => [a.activity_id, a.target_id, a.word_id])).toEqual([
      ["listening", 21, "key"],
      ["listening", 21, "cup"],
      ["listening", 21, "car"],
      ["say_it", 21, "key"],
      ["listening", 21, "key"],
      ["listening", 21, "cup"],
    ]);
  });

  it("in minimal pairs the next target's opening bombardment never plays after the goal or time limit", async () => {
    mockSpeech();
    const { routes, logged } = kidRoutes(minimalPairs(), { attempt_goal: 40, time_limit_minutes: 1 });
    const { api } = renderAt("/kid/3", routes);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    await listenThrough(3);
    await screen.findByRole("group", { name: /score/i });
    await act(() => vi.advanceTimersByTimeAsync(60_000)); // time is up during minimal pairs
    await score("Correct");
    expect(await screen.findByRole("region", { name: "All done" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /listen/i })).toBeNull();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    expect(logged.map((a) => [a.activity_id, a.target_id])).toEqual([
      ["listening", 22],
      ["listening", 22],
      ["listening", 22],
      ["minimal_pairs", 22],
    ]);
  });

  it("in minimal pairs reaching the goal ends the session before the next target's opening bombardment", async () => {
    mockSpeech();
    const { routes, logged } = kidRoutes(minimalPairs(), { attempt_goal: 1 });
    renderAt("/kid/3", routes);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    await listenThrough(3);
    await screen.findByRole("group", { name: /score/i });
    await score("Correct");
    expect(await screen.findByRole("region", { name: "All done" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /listen/i })).toBeNull();
    expect(logged.filter((a) => a.result === null)).toHaveLength(3);
  });
});

describe("parent gate (SPEC 10)", () => {
  it("needs three quick taps, then the adult question; then a parent can end the session", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    const { api } = renderAt("/kid/3", routes);
    await startSession();
    await score("Correct");

    const corner = screen.getByRole("button", { name: "Grown-ups" });
    fireEvent.pointerDown(corner, finger);
    fireEvent.pointerUp(corner, finger);
    fireEvent.pointerDown(corner, finger);
    fireEvent.pointerUp(corner, finger);
    await act(() => vi.advanceTimersByTimeAsync(1000)); // too long a pause: the count starts again
    fireEvent.pointerDown(corner, finger);
    fireEvent.pointerUp(corner, finger);
    expect(screen.queryByRole("dialog")).toBeNull();

    tapThrice(corner);
    const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(screen.queryByRole("dialog", { name: "Parent menu" })).toBeNull();
    expect(within(dialog).getByText(/another one/)).toBeTruthy();

    const menu = await passGate(false);
    fireEvent.click(within(menu).getByRole("button", { name: "Finish and save practice" }));
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    expect(api.callsTo("POST /api/sessions/{session_id}/attempts")).toHaveLength(1);
  });

  it("refuses an empty answer and repeated wrong answers, with a new question each time", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    renderAt("/kid/3", routes);
    await startSession();
    tapThrice(screen.getByRole("button", { name: "Grown-ups" }));
    const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
    const input = within(dialog).getByRole("textbox") as HTMLInputElement;
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(screen.queryByRole("dialog", { name: "Parent menu" })).toBeNull();
    expect(within(dialog).getByText(/another one/)).toBeTruthy();
    for (const wrong of ["1", "1"]) {
      fireEvent.change(input, { target: { value: wrong } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
      expect(screen.queryByRole("dialog", { name: "Parent menu" })).toBeNull();
      expect(input.value).toBe("");
    }
    expect(screen.getByRole("group", { name: /score/i })).toBeTruthy();
    expect(await passGate(false)).toBeTruthy();
  });

  it("puts finishing first in the parent menu during play, and Keep practicing last (TASK-89)", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    renderAt("/kid/3", routes);
    await startSession();
    const menu = await passGate();
    const buttons = within(menu).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Finish and save practice", "Save and go to the parent area", "Keep practicing"]);
    expect(buttons.map((b) => b.className)).toEqual(["primary", "secondary", "secondary"]);
    // While leaving is saving, finishing here can't start a second end.
    fireEvent.click(buttons[1]!);
    expect(within(menu).getByRole("button", { name: "Saving…" })).toHaveProperty("disabled", true);
    expect(within(menu).getByRole("button", { name: "Finish and save practice" })).toHaveProperty("disabled", true);
    expect(within(menu).queryByRole("button", { name: "Back to the parent area" })).toBeNull();
  });

  it("after the session ended, the menu offers Back to the parent area and Close (TASK-89)", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    renderAt("/kid/3", routes);
    await startSession();
    fireEvent.click(within(await passGate()).getByRole("button", { name: "Finish and save practice" }));
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    const menu = await passGate();
    const buttons = within(menu).getAllByRole("button").filter((b) => b.closest(".menu-suggestions") === null);
    expect(buttons.map((b) => b.textContent)).toEqual(["Back to the parent area", "Close"]);
    expect(within(menu).queryByRole("button", { name: "Finish and save practice" })).toBeNull();
  });

  it("leaving through the gate replaces kid mode in history: Back from the parent area doesn't return to it", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    window.history.replaceState(null, "", "/parent");
    window.history.pushState(null, "", "/kid/3");
    const { api } = renderAt("/kid/3", routes);
    await startSession();
    const menu = await passGate();
    fireEvent.click(within(menu).getByRole("button", { name: "Save and go to the parent area" }));
    await vi.waitFor(() => expect(window.location.pathname).toBe("/parent/children/3"));
    expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1); // leaving ends it too (TASK-89)
    expect(screen.queryByRole("group", { name: /score/i })).toBeNull();

    await act(async () => {
      window.history.back();
      await vi.waitFor(() => expect(window.location.pathname).toBe("/parent"));
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /let's play/i })).toBeNull();
  });

  it("keeps the back button inside kid mode and opens the gate at the tap step", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    window.history.replaceState(null, "", "/parent/children/3");
    window.history.pushState(null, "", "/kid/3");
    renderAt("/kid/3", routes);
    await startSession();

    await act(async () => {
      window.history.back();
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeTruthy());
    });
    expect(window.location.pathname).toBe("/kid/3");
    expect(screen.getByRole("group", { name: /score/i })).toBeTruthy();
    const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    tapThrice(within(dialog).getByRole("button", { name: "Tap here" }));
    expect(within(dialog).getByRole("textbox")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Back to practice" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // And again: the guard entry was put back.
    await act(async () => {
      window.history.back();
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeTruthy());
    });
    expect(window.location.pathname).toBe("/kid/3");
  });
});

describe("activity registry in kid mode", () => {
  it("has a component for every round kind the session can return", () => {
    for (const r of [sayItRound(), pairsRound(), listeningRound()]) expect(activityRegistry[r.activity_id]).toBeTypeOf("function");
  });
});

describe("attempt delivery across sessions and page loads (SPEC 10)", () => {
  it("offline at the end, Back to the start, play again, back online: both sessions are delivered and ended", async () => {
    mockSpeech();
    let down = true;
    let nextId = 99;
    const { routes, logged } = kidRoutes([words(2)], { attempt_goal: 1 });
    const post = routes["POST /api/sessions/{session_id}/attempts"] as Handler;
    const { api } = renderAt("/kid/3", {
      ...routes,
      "POST /api/children/{child_id}/sessions": () => ({ status: 201, body: { ...sessionStart([words(2)], { attempt_goal: 1 }), id: nextId++ } }),
      "POST /api/sessions/{session_id}/attempts": (c) => (down ? { status: 503, body: { detail: "down" } } : post(c)),
    });

    await startSession();
    await score("Correct");
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to the start" }));
    await startSession();
    await score("Not yet");
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(10_000)); // still offline: retries, no end yet
    expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(0);

    down = false;
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(2));
    const ended = api.callsTo("POST /api/sessions/{session_id}/end").map((c) => c.params.session_id);
    expect(ended.sort()).toEqual(["100", "99"]);
    expect(logged.map((a) => a.result)).toEqual(["correct", "not_yet"]);
    expect(Object.keys(localStorage).filter((k) => k.startsWith("ss:attempts:"))).toEqual([]);

    // Still responsive: no loop left spinning.
    const before = api.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(api.calls.length).toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "Back to the start" }));
    expect(await screen.findByRole("button", { name: /let's play/i })).toBeTruthy();
  });

  it("after a reload, sends this tab's attempts at once despite its old lease; another tab's after the lease expires", async () => {
    mockSpeech();
    const stored: AttemptIn = {
      client_id: "11111111-1111-4111-8111-111111111111",
      created_at: "2026-11-05T10:01:00Z",
      activity_id: "say_it",
      scorer: "parent",
      target_id: 21,
      word_id: "key",
      level: "word",
      result: "close",
    };
    const other = { ...stored, client_id: "22222222-2222-4222-8222-222222222222" };
    // Left by the page load before the reload: same tab id (sessionStorage survives a reload),
    // lease still fresh because nothing released it.
    localStorage.setItem("ss:attempts:42", JSON.stringify([stored]));
    localStorage.setItem("ss:attempts-owner:42", JSON.stringify({ tab: TAB_ID, at: Date.now() - 1000 }));
    // Held by another tab, which then goes away without releasing it.
    localStorage.setItem("ss:attempts:43", JSON.stringify([other]));
    localStorage.setItem("ss:attempts-owner:43", JSON.stringify({ tab: "another-tab", at: Date.now() }));
    // An orphaned stale lease with nothing stored.
    localStorage.setItem("ss:attempts-owner:44", JSON.stringify({ tab: "gone-tab", at: Date.now() - LEASE_MS - 1 }));

    const { routes, logged } = kidRoutes([words(2)]);
    const { api } = renderAt("/kid/3", routes);
    expect(await screen.findByRole("button", { name: /let's play/i })).toBeTruthy();
    const ended = () => api.callsTo("POST /api/sessions/{session_id}/end").map((c) => c.params.session_id);

    await vi.waitFor(() => expect(ended()).toEqual(["42"]));
    expect(logged.map((a) => a.client_id)).toEqual([stored.client_id]);
    expect(api.callsTo("POST /api/children/{child_id}/sessions")).toHaveLength(0);
    expect(localStorage.getItem("ss:attempts:42")).toBeNull();
    expect(localStorage.getItem("ss:attempts-owner:42")).toBeNull();
    expect(localStorage.getItem("ss:attempts-owner:44")).toBeNull();
    expect(localStorage.getItem("ss:attempts:43")).not.toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(LEASE_MS + 1_000));
    await vi.waitFor(() => expect(ended()).toEqual(["42", "43"]));
    expect(logged.map((a) => a.client_id)).toEqual([stored.client_id, other.client_id]);
    expect(Object.keys(localStorage).filter((k) => k.startsWith("ss:attempts"))).toEqual([]);
  });

  it("a mismatch that reaches the goal shows the picture the child asked for before the session ends", async () => {
    mockSpeech();
    const { routes } = kidRoutes([pairsRound()], { attempt_goal: 1 });
    const { api } = renderAt("/kid/3", routes);
    await startSession();
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    fireEvent.click(screen.getByRole("button", { name: /^Heard “tea”/ }));
    expect(screen.getByRole("status").textContent).toMatch(/You said “tea”!/);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.queryByRole("region", { name: "All done" })).toBeNull();
    expect(screen.getByText(/You said “tea”!/)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(1500)); // MISMATCH_MS = 3 s
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
  });
});

describe("scoring tips for grown-ups (SPEC 10, TASK-32.2)", () => {
  const CARD = "Scoring tips for grown-ups";
  const HINT = /optional: tap what you heard, or skip/i;

  /** The household starts with these display settings, and a PATCH keeps what was sent. */
  function household(settings: Partial<DisplaySettings> = {}) {
    const start = { ...DEFAULT_DISPLAY, ...settings };
    return { ...displaySettings(start), [PATCH]: storedSettings(start) };
  }

  it("explains the three buttons with the score bar's own labels and icons, above Let's play", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(2)]);
    renderAt("/kid/3", routes);
    const card = await screen.findByRole("region", { name: CARD });
    const play = screen.getByRole("button", { name: /let's play/i });
    expect(card.compareDocumentPosition(play) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card).getByRole("heading", { name: "For grown-ups" })).toBeTruthy();
    const lines = within(card).getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(lines).toHaveLength(3);
    expect(within(card).getByText(/what did you hear/i).textContent).toMatch(/optional/i);
    expect(within(card).getByText(/what did you hear/i).textContent).toMatch(/skip/i);
    expect(within(card).getByText(/close by itself/i)).toBeTruthy();
    expect(within(card).getByText(/only hears praise or encouragement/i)).toBeTruthy();

    // The same label and icon as each score bar button, in the same order.
    fireEvent.click(play);
    const bar = await screen.findByRole("group", { name: /score/i });
    const buttons = within(bar).getAllByRole("button").map((b) => b.textContent ?? "");
    expect(buttons).toEqual(["✓Correct", "≈Close", "↻Not yet"]);
    buttons.forEach((b, i) => {
      const [, icon, label] = /^(\W+)(.+)$/.exec(b) ?? [];
      expect(lines[i]).toContain(icon);
      expect(lines[i]).toContain(label);
    });
  });

  it("does not show once seen, or with tips off", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(2)], {}, household({ walkthrough_seen: ["scoring"] }));
    const { unmount } = renderAt("/kid/3", routes);
    expect(await screen.findByRole("button", { name: /let's play/i })).toBeTruthy();
    expect(screen.queryByRole("region", { name: CARD })).toBeNull();
    unmount();

    const off = kidRoutes([words(2)], {}, household({ walkthrough: false }));
    renderAt("/kid/3", off.routes);
    expect(await screen.findByRole("button", { name: /let's play/i })).toBeTruthy();
    expect(screen.queryByRole("region", { name: CARD })).toBeNull();
  });

  it("Got it saves the tip as seen and hides it; that session's panels close by themselves", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    const { api } = renderAt("/kid/3", routes);
    const card = await screen.findByRole("region", { name: CARD });
    fireEvent.click(within(card).getByRole("button", { name: "Got it" }));
    await vi.waitFor(() => expect(screen.queryByRole("region", { name: CARD })).toBeNull());
    expect(api.callsTo(PATCH).map((c) => c.body)).toEqual([{ walkthrough_seen: ["scoring"] }]);

    await startSession();
    expect(api.callsTo(PATCH)).toHaveLength(1); // already seen: nothing more to save
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText(HINT)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(SECOND_TAP_MS));
    expect(screen.queryByRole("group", { name: /what did you hear/i })).toBeNull();
  });

  it("Hide tips turns every tip off at once", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(2)]);
    const { api } = renderAt("/kid/3", routes);
    const card = await screen.findByRole("region", { name: CARD });
    fireEvent.click(within(card).getByRole("button", { name: "Hide tips" }));
    await vi.waitFor(() => expect(screen.queryByRole("region", { name: CARD })).toBeNull());
    expect(api.callsTo(PATCH).map((c) => c.body)).toEqual([{ walkthrough: false }]);
    expect(screen.getByRole("button", { name: /let's play/i })).toBeTruthy();
  });

  it("starting while it shows saves it as seen; only that session's first panel waits, with the hint", async () => {
    mockSpeech();
    const { routes, logged } = kidRoutes([words(4)], { attempt_goal: 3 });
    const { api } = renderAt("/kid/3", routes);
    await screen.findByRole("region", { name: CARD });
    await startSession();
    await vi.waitFor(() => expect(api.callsTo(PATCH).map((c) => c.body)).toEqual([{ walkthrough_seen: ["scoring"] }]));
    expect(screen.queryByRole("region", { name: CARD })).toBeNull();

    // First panel: the hint, and no timeout.
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    const first = screen.getByRole("group", { name: /what did you hear/i });
    expect(within(first).getByText(HINT)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(screen.getByRole("group", { name: /what did you hear/i })).toBe(first);
    fireEvent.click(within(first).getByRole("button", { name: "Skip" }));
    await act(() => vi.advanceTimersByTimeAsync(1500));

    // Later panels close by themselves as before.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText(HINT)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(SECOND_TAP_MS));
    expect(screen.queryByRole("group", { name: /what did you hear/i })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await score("Correct");
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    expect(logged.map((a) => a.result)).toEqual(["not_yet", "close", "correct"]);

    // The next session: no card, and its first panel closes by itself.
    fireEvent.click(screen.getByRole("button", { name: "Back to the start" }));
    expect(await screen.findByRole("button", { name: /let's play/i })).toBeTruthy();
    expect(screen.queryByRole("region", { name: CARD })).toBeNull();
    await startSession();
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    expect(screen.queryByText(HINT)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(SECOND_TAP_MS));
    expect(screen.queryByRole("group", { name: /what did you hear/i })).toBeNull();
    expect(api.callsTo(PATCH)).toHaveLength(1);
  });

  it("skip then reopen: after Hide tips, turning tips back on in Settings brings the card back", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(2)]);
    const { api } = renderAt("/kid/3", routes);
    fireEvent.click(within(await screen.findByRole("region", { name: CARD })).getByRole("button", { name: "Hide tips" }));
    await vi.waitFor(() => expect(screen.queryByRole("region", { name: CARD })).toBeNull());

    const menu = await passGate();
    fireEvent.click(within(menu).getByRole("button", { name: "Back to the parent area" }));
    await vi.waitFor(() => expect(window.location.pathname).toBe("/parent/children/3"));
    act(() => navigate("/parent/settings"));
    const box = (await screen.findByRole("checkbox", { name: /show getting-started tips/i })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await vi.waitFor(() => expect(box.checked).toBe(true));
    expect(api.callsTo(PATCH).map((c) => c.body)).toEqual([{ walkthrough: false }, { walkthrough: true, walkthrough_seen: [] }]);

    act(() => navigate("/kid/3"));
    expect(await screen.findByRole("region", { name: CARD })).toBeTruthy();
  });

  it("skip then reopen: after Got it, turning tips off and on in Settings brings the card back", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(2)]);
    const { api } = renderAt("/kid/3", routes);
    fireEvent.click(within(await screen.findByRole("region", { name: CARD })).getByRole("button", { name: "Got it" }));
    await vi.waitFor(() => expect(screen.queryByRole("region", { name: CARD })).toBeNull());

    act(() => navigate("/parent/settings"));
    const box = (await screen.findByRole("checkbox", { name: /show getting-started tips/i })) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await vi.waitFor(() => expect(box.checked).toBe(false));
    fireEvent.click(box);
    await vi.waitFor(() => expect(box.checked).toBe(true));
    expect(api.callsTo(PATCH).map((c) => c.body)).toEqual([
      { walkthrough_seen: ["scoring"] },
      { walkthrough: false },
      { walkthrough: true, walkthrough_seen: [] },
    ]);

    act(() => navigate("/kid/3"));
    expect(await screen.findByRole("region", { name: CARD })).toBeTruthy();
  });
});

describe("kid mode: the session's suggestions behind the gate (SPEC 10, TASK-13)", () => {
  async function endWith(suggestions: ReturnType<typeof suggestion>[], extra: Partial<Record<RouteKey, Handler | Reply>> = {}) {
    mockSpeech();
    const { routes } = kidRoutes([words(4)], { attempt_goal: 3 }, {
      "POST /api/sessions/{session_id}/end": { body: { ...sessionSummary(3), suggestions } },
      ...extra,
    });
    const view = renderAt("/kid/3", routes);
    await startSession();
    await score("Correct");
    await score("Correct");
    await score("Correct");
    expect(await screen.findByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(view.api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    // Nothing about suggestions on the child's screen.
    expect(screen.queryByText(/Ready to try/)).toBeNull();
    const menu = await passGate();
    return { ...view, menu };
  }

  it("lists them with Approve and Dismiss; approving shows the outcome", async () => {
    const { api, menu } = await endWith([suggestion()], {
      "POST /api/suggestions/{suggestion_id}/approve": { body: suggestion({ status: "approved", resolved_at: "2026-11-05T10:05:00Z" }) },
    });
    const list = await within(menu).findByRole("region", { name: "Suggestions from this session" });
    expect(list.textContent).toContain("Ready to try phrases?");
    expect(list.textContent).toContain("“k” at the start");
    fireEvent.click(within(list).getByRole("button", { name: "Approve" }));
    expect(await within(list).findByText("Approved.")).toBeTruthy();
    expect(within(list).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(api.callsTo("POST /api/suggestions/{suggestion_id}/approve").map((c) => c.params.suggestion_id)).toEqual(["51"]);
  });

  it("after 409 suggestion_resolved or suggestion_stale shows the outcome without buttons", async () => {
    const { menu } = await endWith([suggestion(), suggestion({ id: 52, target_id: 22 })], {
      "POST /api/suggestions/{suggestion_id}/dismiss": { status: 409, body: { detail: "already", code: "suggestion_resolved", params: { status: "approved" } } },
      "POST /api/suggestions/{suggestion_id}/approve": { status: 409, body: { detail: "no longer", code: "suggestion_stale", params: {} } },
    });
    const list = await within(menu).findByRole("region", { name: "Suggestions from this session" });
    const [first, second] = within(list).getAllByRole("listitem") as [HTMLElement, HTMLElement];
    fireEvent.click(within(first).getByRole("button", { name: "Dismiss" }));
    expect((await within(first).findByRole("alert")).textContent).toContain("already been dealt with");
    expect(within(first).getByText("Approved.")).toBeTruthy();
    expect(within(first).queryByRole("button")).toBeNull();
    fireEvent.click(within(second).getByRole("button", { name: "Approve" }));
    expect((await within(second).findByRole("alert")).textContent).toContain("no longer fits");
    expect(within(second).getByText("No longer applies.")).toBeTruthy();
    expect(within(second).queryByRole("button")).toBeNull();
  });

  it("keeps both outcomes when two approvals are in flight at once", async () => {
    const waiting = new Map<string, () => void>();
    const { menu } = await endWith([suggestion(), suggestion({ id: 52, target_id: 22 })], {
      "POST /api/suggestions/{suggestion_id}/approve": (c) =>
        new Promise((resolve) => {
          const id = String(c.params.suggestion_id);
          waiting.set(id, () => resolve({ body: suggestion({ id: Number(id), status: "approved", resolved_at: "2026-11-05T10:05:00Z" }) }));
        }),
    });
    const list = await within(menu).findByRole("region", { name: "Suggestions from this session" });
    const [first, second] = within(list).getAllByRole("listitem") as [HTMLElement, HTMLElement];
    fireEvent.click(within(first).getByRole("button", { name: "Approve" }));
    fireEvent.click(within(second).getByRole("button", { name: "Approve" }));
    await vi.waitFor(() => expect(waiting.size).toBe(2));
    waiting.get("51")?.();
    expect(await within(first).findByText("Approved.")).toBeTruthy();
    waiting.get("52")?.();
    expect(await within(second).findByText("Approved.")).toBeTruthy();
    // The second answer did not put the first card back to open.
    expect(within(first).getByText("Approved.")).toBeTruthy();
    expect(within(list).queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("shows no list when the session raised none", async () => {
    const { menu } = await endWith([]);
    await within(menu).findByText(/3 tries/);
    expect(within(menu).queryByRole("region", { name: "Suggestions from this session" })).toBeNull();
  });
});
