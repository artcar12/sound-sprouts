import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptIn, Round } from "../api/types";
import type { Handler, Reply, RouteKey } from "../test/api";
import { child, sayItRound, sessionStart, sessionSummary } from "../test/fixtures";
import { mockMediaPlay, mockSpeech } from "../test/media";
import { renderAt, signedInRoutes, storedSettings } from "../test/render";
import { releaseMedia } from "../offline/media";
import { resetAudioForTests } from "./audio";
import { resetOutboxForTests, resumeOutbox } from "./outbox";

/**
 * Kid mode without a network (SPEC 19.1): starting needs the server and says so; a session that
 * started online plays to the end offline from in-memory copies of its media, its tries wait
 * in the queue, and the parent menu shows what this device counted until they are sent.
 */

type Batch = { attempts: AttemptIn[] };
const urls = URL as unknown as Record<string, unknown>;

function online(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { value, configurable: true });
  window.dispatchEvent(new Event(value ? "online" : "offline"));
}

function uploadRound(): Round {
  return sayItRound({
    items: [
      { word_id: "key", label: "key", text: "key", carrier_id: null, picture: { kind: "upload", value: "pic0000000000000001" }, model_recording_key: "rec0000000000000001" },
      { word_id: "cup", label: "cup", text: "cup", carrier_id: null, picture: { kind: "upload", value: "pic0000000000000002" }, model_recording_key: null },
    ],
  });
}

function routes(extra: Partial<Record<RouteKey, Handler | Reply>> = {}) {
  const logged: AttemptIn[] = [];
  let down = false;
  const r: Partial<Record<RouteKey, Handler | Reply>> = {
    ...signedInRoutes(),
    "GET /api/children/{child_id}": { body: child({ settings: { session_minutes: [3, 5], attempt_goal: [2, 2], show_text: false, reward_every: 0, visual_complexity: "game", listening_items: 8 } }) },
    "POST /api/children/{child_id}/sessions": { status: 201, body: sessionStart([uploadRound()], { attempt_goal: 2 }) },
    "GET /api/media/{key}": () => {
      if (down) throw new TypeError("Failed to fetch");
      return { body: { file: "bytes" } };
    },
    "POST /api/sessions/{session_id}/attempts": (c) => {
      if (down) throw new TypeError("Failed to fetch");
      const b = c.body as Batch;
      const seen = new Set(logged.map((a) => a.client_id));
      const fresh = b.attempts.filter((a) => !seen.has(a.client_id));
      logged.push(...fresh);
      return { body: { accepted: fresh.map((a) => a.client_id), duplicates: b.attempts.filter((a) => seen.has(a.client_id)).map((a) => a.client_id) } };
    },
    "POST /api/sessions/{session_id}/end": () => {
      if (down) throw new TypeError("Failed to fetch");
      return { body: { ...sessionSummary(logged.length), scored: { correct: 1, close: 1, not_yet: 0 } } };
    },
    "PATCH /api/households/{household_id}/display-settings": storedSettings(),
    ...extra,
  };
  return { routes: r, logged, goDown: (v: boolean) => (down = v) };
}

async function score(label: "Correct" | "Close" | "Not yet") {
  fireEvent.click(screen.getByRole("button", { name: label }));
  if (label !== "Correct") fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await act(() => vi.advanceTimersByTimeAsync(1500));
}

async function parentMenu() {
  const corner = screen.getByRole("button", { name: "Grown-ups" });
  const finger = { pointerId: 7, pointerType: "touch", button: 0, isPrimary: true };
  for (let i = 0; i < 3; i++) { // three quick taps, including each following click (SPEC 10)
    fireEvent.pointerDown(corner, finger);
    fireEvent.pointerUp(corner, finger);
    fireEvent.click(corner, { detail: 1 });
  }
  const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
  const [, a, b] = /(\d+) \+ (\d+)/.exec(within(dialog).getByText(/What is \d+ \+ \d+\?/).textContent ?? "") ?? [];
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: String(Number(a) + Number(b)) } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
  return screen.getByRole("dialog", { name: "Parent menu" });
}

let made = 0;
beforeEach(() => {
  localStorage.clear();
  resetAudioForTests();
  made = 0;
  urls.createObjectURL = vi.fn(() => `blob:copy-${++made}`);
  urls.revokeObjectURL = vi.fn();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  resetOutboxForTests();
  releaseMedia();
  delete urls.createObjectURL;
  delete urls.revokeObjectURL;
  delete (window.navigator as unknown as Record<string, unknown>).onLine;
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("kid mode offline (SPEC 19.1)", () => {
  it("offline, starting says so in friendly words and asks the server nothing; Try again starts once online", async () => {
    mockSpeech();
    mockMediaPlay();
    const { routes: r } = routes();
    const { api } = renderAt("/kid/3", r);
    online(false);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    expect(await screen.findByText("We need the internet to start")).toBeTruthy();
    expect(screen.getByText(/Once it has started, it keeps going without one/)).toBeTruthy();
    expect(api.callsTo("POST /api/children/{child_id}/sessions")).toHaveLength(0);

    online(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("group", { name: /score/i });
    expect(api.callsTo("POST /api/children/{child_id}/sessions")).toHaveLength(1);
  });

  it("a failed start that turns out to be offline shows the same message, not an error", async () => {
    mockSpeech();
    mockMediaPlay();
    const { routes: r } = routes({
      "POST /api/children/{child_id}/sessions": () => {
        online(false);
        throw new TypeError("Failed to fetch");
      },
    });
    renderAt("/kid/3", r);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    expect(await screen.findByText("We need the internet to start")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a session started online plays to the end offline, then its tries and end are sent", async () => {
    mockSpeech();
    const media = mockMediaPlay();
    const { routes: r, logged, goDown } = routes();
    const { api } = renderAt("/kid/3", r);
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    await screen.findByRole("group", { name: /score/i });
    // Fetched once at the start, before the first round.
    expect(api.callsTo("GET /api/media/{key}").map((c) => c.params.key).sort()).toEqual([
      "pic0000000000000001",
      "pic0000000000000002",
      "rec0000000000000001",
    ]);

    goDown(true);
    online(false);
    // Pictures and the recording come from the in-memory copies.
    expect(screen.getByRole("img", { name: "key" }).getAttribute("src")).toMatch(/^blob:copy-/);
    fireEvent.click(screen.getByRole("button", { name: /hear/i }));
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(media.played.at(-1)).toMatch(/^blob:copy-/);
    await score("Correct");
    expect(screen.getByRole("img", { name: "cup" }).getAttribute("src")).toMatch(/^blob:copy-/);
    await score("Close");
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();

    const menu = await parentMenu();
    expect(menu.textContent).toContain("2 tries on this device: 1 correct, 1 close, 0 not yet.");
    expect(menu.textContent).toContain("The full summary and any suggestions come once the tries are sent.");
    expect(within(menu).getByLabelText("Practice saving").textContent).toContain("2 practice tries are saved on this device");
    expect(within(menu).getByLabelText("Practice saving").textContent).toContain("You're offline.");
    expect(JSON.parse(localStorage.getItem("ss:attempts:99") ?? "[]")).toHaveLength(2);
    expect(localStorage.getItem("ss:session-end:99")).toBe("1");
    expect(Object.values(localStorage).join(" ")).not.toContain("Testy"); // the fake child's name

    goDown(false);
    online(true);
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/end")).toHaveLength(1));
    expect(logged.map((a) => [a.word_id, a.result])).toEqual([
      ["key", "correct"],
      ["cup", "close"],
    ]);
    await vi.waitFor(() => expect(menu.textContent).toContain("2 tries: 1 correct, 1 close, 0 not yet."));
    expect(within(menu).queryByLabelText("Practice saving")).toBeNull();
    expect(localStorage.getItem("ss:session-end:99")).toBeNull();
  });

  it("a login that lapses mid-session never shows the child the login screen; tries wait for sign-in", async () => {
    mockSpeech();
    mockMediaPlay();
    let signedIn = true;
    const { routes: r, logged } = routes();
    const post = r["POST /api/sessions/{session_id}/attempts"] as Handler;
    const end = r["POST /api/sessions/{session_id}/end"] as Handler;
    renderAt("/kid/3", {
      ...r,
      "POST /api/sessions/{session_id}/attempts": (c) => (signedIn ? post(c) : { status: 401, body: { detail: "Not signed in" } }),
      "POST /api/sessions/{session_id}/end": (c) => (signedIn ? end(c) : { status: 401, body: {} }),
    });
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    await screen.findByRole("group", { name: /score/i });
    signedIn = false;
    await score("Correct");
    await score("Not yet");
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.queryByLabelText(/password/i)).toBeNull();
    const menu = await parentMenu();
    expect(within(menu).getByLabelText("Practice saving").textContent).toContain("Go back to the parent area and sign in again");
    expect(logged).toHaveLength(0);

    signedIn = true;
    act(() => resumeOutbox()); // what the next sign-in does (HouseholdProvider)
    await vi.waitFor(() => expect(logged.map((a) => a.result)).toEqual(["correct", "not_yet"]));
    await vi.waitFor(() => expect(within(menu).queryByLabelText("Practice saving")).toBeNull());
  });
});
