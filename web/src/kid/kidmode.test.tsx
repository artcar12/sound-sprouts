import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptIn, Round } from "../api/types";
import { activityRegistry } from "../activities/registry";
import type { Handler, Reply, RouteKey } from "../test/api";
import { child, pairsRound, sayItRound, sessionStart, sessionSummary, target } from "../test/fixtures";
import { mockMediaPlay, mockSpeech } from "../test/media";
import { renderAt, signedInRoutes } from "../test/render";
import { resetAudioForTests } from "./audio";
import { FEEDBACK_BANNED } from "./feedback";

type Batch = { attempts: AttemptIn[] };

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
    "GET /api/children/{child_id}": { body: child({ settings: { session_minutes: [3, 5], attempt_goal: [3, 4], show_text: false, reward_every: 2, visual_complexity: "game" } }) },
    "GET /api/children/{child_id}/targets": { body: [target(), target({ id: 22, kind: "pattern", phoneme: null, process: { id: "fronting", name: "Velar fronting", review_status: "unreviewed" } })] },
    "POST /api/children/{child_id}/sessions": { status: 201, body: sessionStart(rounds, plan) },
    "POST /api/sessions/{session_id}/attempts": (c) => {
      const b = c.body as Batch;
      const seen = new Set(logged.map((a) => a.client_id));
      const fresh = b.attempts.filter((a) => !seen.has(a.client_id));
      logged.push(...fresh);
      return { body: { accepted: fresh.map((a) => a.client_id), duplicates: b.attempts.filter((a) => seen.has(a.client_id)).map((a) => a.client_id) } };
    },
    "POST /api/sessions/{session_id}/end": () => ({ body: sessionSummary(logged.length) }),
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

async function passGate(held = true) {
  if (held) {
    fireEvent.pointerDown(screen.getByRole("button", { name: "Grown-ups" }));
    await act(() => vi.advanceTimersByTimeAsync(2000));
  }
  const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
  const label = within(dialog).getByText(/What is \d+ \+ \d+\?/);
  const [, a, b] = /(\d+) \+ (\d+)/.exec(label.textContent ?? "") ?? [];
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: String(Number(a) + Number(b)) } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
  return screen.getByRole("dialog", { name: "Parent menu" });
}

beforeEach(() => {
  sessionStorage.clear();
  resetAudioForTests();
  mockMediaPlay();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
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
    const reward = screen.getByRole("button", { name: /sticker/i });
    expect(reward.textContent).toMatch(/🦕/);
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
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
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

describe("parent gate (SPEC 10)", () => {
  it("needs a full 2-second hold, then the adult question; then a parent can end the session", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    const { api } = renderAt("/kid/3", routes);
    await startSession();
    await score("Correct");

    const corner = screen.getByRole("button", { name: "Grown-ups" });
    fireEvent.pointerDown(corner);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    fireEvent.pointerUp(corner);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.pointerDown(corner);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(screen.queryByRole("dialog", { name: "Parent menu" })).toBeNull();
    expect(within(dialog).getByText(/another one/)).toBeTruthy();

    const menu = await passGate(false);
    fireEvent.click(within(menu).getByRole("button", { name: "End the session now" }));
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    expect(api.callsTo("POST /api/sessions/{session_id}/attempts")).toHaveLength(1);
  });

  it("keeps the back button inside kid mode and opens the gate at the hold step", async () => {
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
    fireEvent.pointerDown(within(dialog).getByRole("button", { name: "Hold here" }));
    await act(() => vi.advanceTimersByTimeAsync(2000));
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
    expect(Object.keys(activityRegistry).sort()).toEqual(["minimal_pairs", "say_it"]);
  });
});
