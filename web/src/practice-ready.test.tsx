import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAudioForTests } from "./kid/audio";
import { resetOutboxForTests } from "./kid/outbox";
import type { Handler, Reply, RouteKey } from "./test/api";
import { goal } from "./test/fixtures";
import { mockMediaPlay, mockSpeech } from "./test/media";
import { renderAt, signedInRoutes } from "./test/render";

/** TASK-63: the child page names the setup step that blocks practice; kid mode's empty screen
 * leads a grown-up straight to where it is fixed. */

const CHECK = "GET /api/children/{child_id}/practice-check" as const;
const GOALS = "GET /api/children/{child_id}/goals" as const;
const START = "POST /api/children/{child_id}/sessions" as const;

const approved = goal({ id: 10, status: "approved", approved_at: "2026-11-02T10:00:00Z", target_ids: [21] });

const needsRecording = {
  activity_id: "say_it",
  target_id: "21",
  reason: "Isolation level for /k/ needs your own recording of /k/ said on its own.",
  code: "needs_recording",
  params: { target: "/k/", level: "isolation", sounds: ["k"] },
};
const noPictures = { activity_id: "listening", target_id: "21", reason: "no picturable words", code: "no_picturable_words", params: {} };
const noTargets = { activity_id: "*", target_id: null, reason: "no active targets", code: "no_active_targets", params: {} };
const RECORD_PATH = "/parent/words?level=isolation&sound=k#sound-models";

function head(): HTMLElement {
  return document.querySelector(".page-head") as HTMLElement;
}

/** The first render is slow under load: wait longer than the default second. */
const findLink = (name: string) => screen.findByRole("link", { name }, { timeout: 5000 });

function childPage(extra: Partial<Record<RouteKey, Handler | Reply>>) {
  return renderAt("/parent/children/3", { ...signedInRoutes(), [GOALS]: { body: [approved] }, ...extra });
}

describe("child page practice action", () => {
  it("with no approved goal, names making a goal instead of Start practice", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), [CHECK]: { body: { ready: false, skipped: [noTargets] } } });
    const link = await findLink("Make a goal to start practice");
    expect(head().contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("/parent/children/3/goals/new");
    expect(link.className).toMatch(/primary/);
    expect(within(head()).queryByRole("link", { name: "Start practice" })).toBeNull();
  });

  it("with an approved target missing its recording, links to record it", async () => {
    childPage({ [CHECK]: { body: { ready: false, skipped: [needsRecording] } } });
    const link = await findLink("Add a recording to start practice");
    expect(head().contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe(RECORD_PATH);
    expect(within(head()).queryByRole("link", { name: "Start practice" })).toBeNull();
  });

  it("with words missing pictures, links to Words & pictures", async () => {
    childPage({ [CHECK]: { body: { ready: false, skipped: [noPictures] } } });
    const link = await findLink("Add pictures to start practice");
    expect(link.getAttribute("href")).toBe("/parent/words");
  });

  it("with an approved goal but no active target left (all mastered or archived), says to make a goal", async () => {
    childPage({ [CHECK]: { body: { ready: false, skipped: [noTargets] } } });
    expect(await findLink("Make a goal to start practice")).toBeTruthy();
  });

  it("when ready, Start practice is the primary action, even with some targets skipped", async () => {
    const { api } = childPage({ [CHECK]: { body: { ready: true, skipped: [needsRecording] } } });
    await waitFor(() => expect(api.callsTo(CHECK)).toHaveLength(1));
    const link = await findLink("Start practice");
    expect(head().contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("/kid/3");
    expect(link.className).toMatch(/primary/);
    expect(screen.queryByRole("link", { name: /to start practice$/ })).toBeNull();
  });

  it("an unknown reason or a failed check leaves Start practice for the server to decide", async () => {
    const { api } = childPage({ [CHECK]: { body: { ready: false, skipped: [{ ...noPictures, code: "attempt_goal_used" }] } } });
    await waitFor(() => expect(api.callsTo(CHECK)).toHaveLength(1));
    const link = await findLink("Start practice");
    expect(head().contains(link)).toBe(true);
  });
});

const finger = { pointerId: 7, pointerType: "touch", button: 0, isPrimary: true };

function tapThrice(button: HTMLElement) {
  for (let i = 0; i < 3; i++) {
    fireEvent.pointerDown(button, finger);
    fireEvent.pointerUp(button, finger);
    fireEvent.click(button, { detail: 1 });
  }
}

/** The fix button opens the full gate: three taps, then the sum. */
function passFullGate() {
  const dialog = screen.getByRole("dialog", { name: "For grown-ups" });
  tapThrice(within(dialog).getByRole("button", { name: "Tap here" }));
  const label = within(dialog).getByText(/What is \d+ \+ \d+\?/);
  const [, a, b] = /(\d+) \+ (\d+)/.exec(label.textContent ?? "") ?? [];
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: String(Number(a) + Number(b)) } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
}

async function emptyScreen(skipped: unknown[]) {
  mockSpeech();
  renderAt("/kid/3", { ...signedInRoutes(), [START]: { status: 409, body: { detail: { message: "nothing to practice", skipped } } } });
  fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
  expect(await screen.findByText("Nothing to practise yet!")).toBeTruthy();
}

describe("kid mode empty screen fix path", () => {
  beforeEach(() => {
    localStorage.clear();
    resetAudioForTests();
    mockMediaPlay();
  });
  afterEach(() => {
    resetOutboxForTests();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("a missing recording leads through the gate straight to recording it", async () => {
    await emptyScreen([needsRecording]);
    fireEvent.click(screen.getByRole("button", { name: "Grown-ups: fix this" }));
    passFullGate();
    await waitFor(() => expect(window.location.pathname).toBe("/parent/words"));
    expect(window.location.search).toBe("?level=isolation&sound=k");
    expect(window.location.hash).toBe("#sound-models");
  });

  it("no goal leads to the child page, whose next step knows about drafts", async () => {
    await emptyScreen([noTargets]);
    fireEvent.click(screen.getByRole("button", { name: "Grown-ups: fix this" }));
    passFullGate();
    await waitFor(() => expect(window.location.pathname).toBe("/parent/children/3"));
  });

  it("the gate's Back keeps the child in kid mode", async () => {
    await emptyScreen([noPictures]);
    fireEvent.click(screen.getByRole("button", { name: "Grown-ups: fix this" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "For grown-ups" })).getByRole("button", { name: /back/i }));
    expect(screen.queryByRole("dialog", { name: "For grown-ups" })).toBeNull();
    expect(window.location.pathname).toBe("/kid/3");
  });
});
