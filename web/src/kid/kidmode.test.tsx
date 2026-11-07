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
import { LEASE_MS, TAB_ID } from "./attemptQueue";
import { resetOutboxForTests } from "./outbox";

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

  it("refuses an empty answer and repeated wrong answers, with a new question each time", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    renderAt("/kid/3", routes);
    await startSession();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Grown-ups" }));
    await act(() => vi.advanceTimersByTimeAsync(2000));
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

  it("leaving through the gate replaces kid mode in history: Back from the parent area doesn't return to it", async () => {
    mockSpeech();
    const { routes } = kidRoutes([words(4)]);
    window.history.replaceState(null, "", "/parent");
    window.history.pushState(null, "", "/kid/3");
    renderAt("/kid/3", routes);
    await startSession();
    const menu = await passGate();
    fireEvent.click(within(menu).getByRole("button", { name: "Back to the parent area" }));
    await vi.waitFor(() => expect(window.location.pathname).toBe("/parent/children/3"));
    expect(screen.queryByRole("group", { name: /score/i })).toBeNull();

    await act(async () => {
      window.history.back();
      await vi.waitFor(() => expect(window.location.pathname).toBe("/parent"));
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /let's play/i })).toBeNull();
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
    for (const r of [sayItRound(), pairsRound()]) expect(activityRegistry[r.activity_id]).toBeTypeOf("function");
  });
});

describe("attempt delivery across sessions and page loads (SPEC 10)", () => {
  it("offline at the end, Finish, play again, back online: both sessions are delivered and ended", async () => {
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
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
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
