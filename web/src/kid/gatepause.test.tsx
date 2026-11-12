import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SECOND_TAP_MS } from "../activities/shared";
import type { Round } from "../api/types";
import type { Handler, Reply, RouteKey } from "../test/api";
import { child, listeningRound, sayItRound, sessionStart, sessionSummary, target } from "../test/fixtures";
import { mockMediaPlay, mockSpeech } from "../test/media";
import { renderAt, signedInRoutes, storedSettings, walkthroughOff } from "../test/render";
import { resetAudioForTests } from "./audio";
import { resetOutboxForTests } from "./outbox";

// Pin the sticker to the last try of each reward_every block (the old fixed schedule, TASK-47),
// as kidmode.test.tsx does, so the sticker test knows which try shows it.
vi.mock("./stickerSchedule", async (importOriginal) => {
  const real = await importOriginal<typeof import("./stickerSchedule")>();
  return { ...real, stickerSchedule: (every: number) => real.stickerSchedule(every, () => 0.999) };
});

/**
 * TASK-70: while the Grown-ups gate or the parent menu is open the session is paused (the time
 * limit, the sticker, feedback, the "What did you hear?" panel, the listening gap and playback),
 * and both are real modals (focus moves in, is trapped, Escape closes, focus returns).
 */

function words(n: number): Round {
  const all = ["key", "cup", "kite", "cake", "car", "cow"];
  return sayItRound({
    items: all.slice(0, n).map((w) => ({ word_id: w, label: w, text: w, carrier_id: null, picture: { kind: "emoji", value: "🔑" }, model_recording_key: null })),
  });
}

function kidRoutes(rounds: Round[], plan: { attempt_goal?: number; time_limit_minutes?: number } = {}) {
  const routes: Partial<Record<RouteKey, Handler | Reply>> = {
    ...signedInRoutes(),
    "GET /api/children/{child_id}": { body: child({ settings: { session_minutes: [3, 5], attempt_goal: [3, 4], show_text: false, reward_every: 2, visual_complexity: "game", listening_items: 8 } }) },
    "GET /api/children/{child_id}/targets": { body: [target()] },
    "POST /api/children/{child_id}/sessions": { status: 201, body: sessionStart(rounds, plan) },
    "POST /api/sessions/{session_id}/attempts": (c) => {
      const ids = (c.body as { attempts: { client_id: string }[] }).attempts.map((a) => a.client_id);
      return { body: { accepted: ids, duplicates: [] } };
    },
    "POST /api/sessions/{session_id}/end": () => ({ body: sessionSummary(0) }),
    "PATCH /api/households/{household_id}/display-settings": storedSettings(),
    ...walkthroughOff(), // no scoring tips, so the first panel times out like the rest
  };
  return routes;
}

const finger = { pointerId: 7, pointerType: "touch", button: 0, isPrimary: true };

function tapThrice(button: HTMLElement) {
  for (let i = 0; i < 3; i++) {
    fireEvent.pointerDown(button, finger);
    fireEvent.pointerUp(button, finger);
    fireEvent.click(button, { detail: 1 });
  }
}

const corner = () => screen.getByRole("button", { name: "Grown-ups" });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Open the gate from the corner; it shows the adult question. */
function openGate() {
  tapThrice(corner());
  return screen.getByRole("dialog", { name: "For grown-ups" });
}

function passGate() {
  const dialog = openGate();
  const [, a, b] = /(\d+) \+ (\d+)/.exec(within(dialog).getByText(/What is \d+ \+ \d+\?/).textContent ?? "") ?? [];
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: String(Number(a) + Number(b)) } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
  return screen.getByRole("dialog", { name: "Parent menu" });
}

const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

async function startSession() {
  fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
  await screen.findByRole("group", { name: /score/i });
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

// Long fake-time jumps (minutes of outbox heartbeats) are slow on a loaded machine.
describe("kid mode pauses behind the Grown-ups gate and menu (TASK-70, SPEC 10)", { timeout: 30_000 }, () => {
  it("time in the gate or the menu does not count toward the time limit", async () => {
    mockSpeech();
    renderAt("/kid/3", kidRoutes([words(6)], { attempt_goal: 40, time_limit_minutes: 1 }));
    await startSession();
    await wait(30_000);

    openGate();
    await wait(120_000);
    expect(screen.queryByText("Last one!")).toBeNull();
    escape();
    expect(screen.queryByRole("dialog")).toBeNull();

    const menu = passGate();
    await wait(120_000);
    expect(screen.queryByText("Last one!")).toBeNull();
    fireEvent.click(within(menu).getByRole("button", { name: "Keep practicing" }));

    await wait(28_000);
    expect(screen.queryByText("Last one!")).toBeNull();
    await wait(3_000);
    expect(screen.getByText("Last one!")).toBeTruthy();
  });

  it("holds the child's feedback until the gate closes", async () => {
    mockSpeech();
    renderAt("/kid/3", kidRoutes([words(4)]));
    await startSession();
    fireEvent.click(screen.getByRole("button", { name: "Correct" }));
    expect(document.querySelector(".feedback")).not.toBeNull();
    await wait(500);
    openGate();
    await wait(10_000);
    expect(document.querySelector(".feedback")).not.toBeNull();
    escape();
    await wait(600);
    expect(document.querySelector(".feedback")).not.toBeNull();
    await wait(600);
    expect(document.querySelector(".feedback")).toBeNull();
  });

  it("holds the What did you hear? panel timeout until the gate closes", async () => {
    mockSpeech();
    renderAt("/kid/3", kidRoutes([words(4)]));
    await startSession();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const panel = () => screen.queryByRole("group", { name: "What did you hear? (optional)" });
    expect(panel()).not.toBeNull();
    await wait(2_000);
    const bar = () => panel()?.querySelector<HTMLElement>(".second-tap-timer")?.style.animationPlayState;
    expect(bar()).toBe("running");
    openGate();
    expect(bar()).toBe("paused"); // the timer bar stops with it
    await wait(SECOND_TAP_MS * 3);
    expect(panel()).not.toBeNull();
    escape();
    expect(bar()).toBe("running");
    await wait(SECOND_TAP_MS - 2_000 - 500); // the time it had left, not the full timeout again
    expect(panel()).not.toBeNull();
    await wait(1_000);
    expect(panel()).toBeNull();
  });

  it("keeps the sticker up while the gate is open", async () => {
    mockSpeech();
    renderAt("/kid/3", kidRoutes([words(4)]));
    await startSession();
    const sticker = () => screen.queryByRole("button", { name: /sticker/i });
    fireEvent.click(screen.getByRole("button", { name: "Correct" }));
    await wait(1_500);
    fireEvent.click(screen.getByRole("button", { name: "Correct" })); // reward_every = 2
    expect(sticker()).not.toBeNull();
    openGate();
    await wait(10_000);
    expect(sticker()).not.toBeNull();
    escape();
    await wait(2_000);
    expect(sticker()).not.toBeNull();
    await wait(600);
    expect(sticker()).toBeNull();
  });

  it("holds the gap between listening words until the gate closes", async () => {
    mockSpeech();
    renderAt("/kid/3", kidRoutes([listeningRound(), words(2)]));
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    fireEvent.click(await screen.findByRole("button", { name: /listen/i }));
    await wait(100); // the first word has played; its gap runs
    expect(screen.getByText("1 of 3")).toBeTruthy();
    openGate();
    await wait(10_000);
    expect(screen.getByText("1 of 3")).toBeTruthy();
    escape();
    await wait(1_300);
    expect(screen.getByText("2 of 3")).toBeTruthy();
  });

  it("holds speech playing while the gate is open and resumes it on close; End now resumes nothing", async () => {
    const speech = mockSpeech();
    const synth = Object.assign(speech.synth, { speaking: false, pending: false, pause: vi.fn(), resume: vi.fn() });
    renderAt("/kid/3", kidRoutes([words(4)]));
    await startSession();

    synth.speaking = true; // a model word is being spoken
    openGate();
    expect(synth.pause).toHaveBeenCalledTimes(1);
    escape();
    expect(synth.resume).toHaveBeenCalledTimes(1);

    const menu = passGate();
    expect(synth.pause).toHaveBeenCalledTimes(2);
    fireEvent.click(within(menu).getByRole("button", { name: "Finish and save practice" }));
    expect(screen.getByRole("region", { name: "All done" })).toBeTruthy();
    expect(synth.resume).toHaveBeenCalledTimes(1);
    expect(synth.cancel).toHaveBeenCalled();
  });
});

describe("the gate and the parent menu are real modals (TASK-70)", { timeout: 30_000 }, () => {
  it("the gate takes focus, traps Tab, closes with Escape and gives focus back", async () => {
    mockSpeech();
    renderAt("/kid/3", kidRoutes([words(4)]));
    await startSession();
    corner().focus();

    const dialog = openGate();
    const input = within(dialog).getByRole("textbox");
    const back = within(dialog).getByRole("button", { name: "Back to practice" });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(back, { key: "Tab" });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(back);

    escape();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(corner());
  });

  it("the gate at the tap step (back button) holds focus on the dialog", async () => {
    mockSpeech();
    renderAt("/kid/3", kidRoutes([words(4)]));
    await startSession();
    const score = screen.getByRole("button", { name: "Correct" });
    score.focus();
    await act(async () => {
      window.history.back();
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeTruthy());
    });
    const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
    expect(document.activeElement).toBe(dialog);
    const tap = within(dialog).getByRole("button", { name: "Tap here" });
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Back to practice" }));
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(document.activeElement).toBe(tap);
    escape();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(score);
  });

  it("the menu takes focus, traps Tab, closes with Escape and gives focus back", async () => {
    mockSpeech();
    renderAt("/kid/3", kidRoutes([words(4)]));
    await startSession();
    corner().focus();

    const menu = passGate();
    expect(document.activeElement).toBe(menu);
    const keep = within(menu).getByRole("button", { name: "Keep practicing" });
    fireEvent.keyDown(menu, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(keep);
    fireEvent.keyDown(keep, { key: "Tab" });
    expect(menu.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(keep);

    escape();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("group", { name: /score/i })).toBeTruthy(); // Escape goes on with practice
    expect(document.activeElement).toBe(corner());
  });
});
