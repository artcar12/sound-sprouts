import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Probe, RateProbe, Rating } from "../api/types";
import { goal } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

/** TASK-16: intelligibility checks, listening links and the rater page (SPEC 13). Fake data only. */

const PAGE = "/parent/children/3/intelligibility";
const LIST = "GET /api/children/{child_id}/probes" as const;
const TOKEN = "A".repeat(43);

function rating(overrides: Partial<Rating> = {}): Rating {
  return {
    id: 7,
    rater_relation: "neighbour",
    rated_at: "2026-11-06T10:00:00Z",
    words_understood: 1,
    words_total: 2,
    percent: 50,
    items: [
      { word: "cat", understood: true, heard: null },
      { word: "cup", understood: false, heard: "tup" },
    ],
    ...overrides,
  };
}

function probe(overrides: Partial<Probe> = {}): Probe {
  return {
    id: 5,
    child_id: 3,
    kind: "naming",
    items: [
      { word_id: "cat", word: "cat", picture: null },
      { word_id: "cup", word: "cup", picture: null },
    ],
    recording_key: null,
    recorded_at: "2026-11-05T12:00:00Z",
    rater_link: null,
    ratings: [],
    words_understood: 0,
    words_total: 0,
    percent_understood: null,
    ...overrides,
  };
}

function rateProbe(overrides: Partial<RateProbe> = {}): RateProbe {
  return {
    kind: "naming",
    items: [{ word: "cat" }, { word: "cup" }],
    has_recording: true,
    already_rated: false,
    expires_at: "2026-11-20T12:00:00Z",
    ...overrides,
  };
}

class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm";
  stream = { getTracks: () => [] };
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["cat cup"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

const objectUrls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
beforeEach(() => {
  URL.createObjectURL = () => "blob:clip";
  URL.revokeObjectURL = () => undefined;
});

afterEach(() => {
  URL.createObjectURL = objectUrls.create;
  URL.revokeObjectURL = objectUrls.revoke;
  cleanup();
  vi.unstubAllGlobals();
  delete (navigator as { mediaDevices?: unknown }).mediaDevices;
  delete (navigator as { clipboard?: unknown }).clipboard;
});

describe("rater page", () => {
  it("needs no login, shows only the words, and sends verdicts with a relation", async () => {
    const { api } = renderAt(`/rate/${TOKEN}`, {
      "GET /api/rate/{token}": { body: rateProbe() },
      "POST /api/rate/{token}": { status: 201, body: { words_understood: 1, words_total: 2 } },
    });
    expect(await screen.findByRole("heading", { name: "How much could you understand?" })).toBeTruthy();
    expect(api.callsTo("GET /api/auth/me")).toHaveLength(0);
    expect(screen.getByLabelText("The recording").getAttribute("src")).toBe(`/api/rate/${TOKEN}/recording`);

    const send = screen.getByRole("button", { name: "Send my answer" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(screen.getByText("2 words left to mark.")).toBeTruthy();
    const cat = screen.getByRole("radiogroup", { name: "Word 1: “cat”" });
    fireEvent.click(within(cat).getByLabelText("I understood it"));
    for (const radio of within(cat).getAllByRole("radio")) expect(radio.closest("label")?.className).toBe("check"); // TASK-83
    const cup = screen.getByRole("radiogroup", { name: "Word 2: “cup”" });
    fireEvent.click(within(cup).getByLabelText("I didn't understand it"));
    fireEvent.change(screen.getByLabelText("What did you hear? (optional)"), { target: { value: " tup " } });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("How do you know the child?"), { target: { value: " neighbour " } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);

    expect(await screen.findByRole("heading", { name: "Thank you!" })).toBeTruthy();
    const body = api.callsTo("POST /api/rate/{token}")[0]?.body;
    expect(body).toEqual({
      rater_relation: "neighbour",
      items: [
        { understood: true, heard: null },
        { understood: false, heard: "tup" },
      ],
    });
    expect(JSON.stringify(body)).not.toMatch(/name/);
  });

  it("shows the expired state for a link the server doesn't know", async () => {
    renderAt(`/rate/${TOKEN}`, { "GET /api/rate/{token}": { status: 404, body: { detail: "Not Found", code: "not_found", params: {} } } });
    expect(await screen.findByRole("heading", { name: "This link has expired" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send my answer" })).toBeNull();
  });

  it("shows the expired state when the link stops while answering", async () => {
    renderAt(`/rate/${TOKEN}`, {
      "GET /api/rate/{token}": { body: rateProbe({ items: [{ word: "cat" }], already_rated: true }) },
      "POST /api/rate/{token}": { status: 404, body: { detail: "Not Found", code: "not_found", params: {} } },
    });
    expect(await screen.findByText(/Someone has already answered/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("I understood it"));
    fireEvent.change(screen.getByLabelText("How do you know the child?"), { target: { value: "aunt" } });
    fireEvent.click(screen.getByRole("button", { name: "Send my answer" }));
    expect(await screen.findByRole("heading", { name: "This link has expired" })).toBeTruthy();
  });

  it("stays in plain words and shows a server refusal", async () => {
    renderAt(`/rate/${TOKEN}`, {
      ...clinicalTerms(),
      "GET /api/rate/{token}": { body: rateProbe({ items: [{ word: "cat" }] }) },
      "POST /api/rate/{token}": { status: 409, body: { detail: "x", code: "rating_limit", params: { max: 10 } } },
    });
    fireEvent.click(await screen.findByLabelText("I understood it"));
    fireEvent.change(screen.getByLabelText("How do you know the child?"), { target: { value: "aunt" } });
    fireEvent.click(screen.getByRole("button", { name: "Send my answer" }));
    expect(await screen.findByText("This recording has 10 answers already, which is enough.")).toBeTruthy();
  });
});

describe("intelligibility on the child page", () => {
  it("shows the latest rated percent and links to the page", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      [LIST]: { body: [probe({ id: 6 }), probe({ percent_understood: 62.5, ratings: [rating()] })] },
    });
    const section = await screen.findByRole("region", { name: "How well others understand" });
    expect(await within(section).findByText("Latest: 62.5% of words understood")).toBeTruthy();
    expect(within(section).getByRole("link", { name: "Open" }).getAttribute("href")).toBe(PAGE);
  });

  it("is called intelligibility in clinical terms", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), ...clinicalTerms() });
    expect(await screen.findByRole("region", { name: "Intelligibility" })).toBeTruthy();
  });
});

describe("intelligibility page", () => {
  it("starts a check and shows its pictures", async () => {
    const { api } = renderAt(PAGE, {
      ...signedInRoutes(),
      "POST /api/children/{child_id}/probes": { status: 201, body: probe() },
    });
    expect(await screen.findByRole("heading", { name: "How well others understand: Testy" })).toBeTruthy();
    expect(screen.getByText("No checks yet.")).toBeTruthy();
    // Each kind is a check row: the radio beside its name (TASK-83).
    for (const radio of screen.getAllByRole("radio")) expect(radio.closest("label")?.className).toBe("check");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const pictures = await screen.findByRole("list", { name: "Pictures to name" });
    expect(within(pictures).getAllByRole("listitem")).toHaveLength(2);
    expect(api.callsTo("POST /api/children/{child_id}/probes")[0]?.body).toEqual({ kind: "naming", item_count: 15 });
    // No link before a recording.
    expect(screen.queryByRole("button", { name: "Make a listening link" })).toBeNull();
  });

  it("records with a tap to start and stop, then saves the recording", async () => {
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
    const { api } = renderAt(PAGE, {
      ...signedInRoutes(),
      [LIST]: { body: [probe()] },
      "PUT /api/probes/{probe_id}/recording": { body: probe({ recording_key: "r".repeat(24) }) },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Start recording" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop recording" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save the recording" }));
    await waitFor(() => expect(api.callsTo("PUT /api/probes/{probe_id}/recording")).toHaveLength(1));
    expect(String(api.callsTo("PUT /api/probes/{probe_id}/recording")[0]?.body)).toMatch(/name="file"; filename="[^"]*"\r\nContent-Type: audio\/webm/);
    expect(await screen.findByRole("button", { name: "Make a listening link" })).toBeTruthy();
  });

  it("saves typed words for free talk", async () => {
    const { api } = renderAt(PAGE, {
      ...signedInRoutes(),
      [LIST]: { body: [probe({ kind: "free_speech", items: [] })] },
      "PUT /api/probes/{probe_id}/items": { body: probe({ kind: "free_speech", items: [{ word_id: null, word: "more", picture: null }] }) },
    });
    fireEvent.change(await screen.findByLabelText("What your child said"), { target: { value: "more juice" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the words" }));
    await waitFor(() => expect(api.callsTo("PUT /api/probes/{probe_id}/items")[0]?.body).toEqual({ text: "more juice" }));
  });

  it("says the listener sees the typed words and names the refused private ones", async () => {
    renderAt(PAGE, {
      ...signedInRoutes(),
      [LIST]: { body: [probe({ kind: "free_speech", items: [] })] },
      "PUT /api/probes/{probe_id}/items": {
        status: 422,
        body: { detail: "x", code: "probe_items_private", params: { words: ["Pipkin", "Mary Ann"] } },
      },
    });
    expect(await screen.findByText(/The listener sees these words and marks each one, so leave out names/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("What your child said"), { target: { value: "Pipkin and Mary Ann" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the words" }));
    expect(await screen.findByText(/leave out names and other private words: Pipkin.*Mary Ann\./)).toBeTruthy();
  });

  it("keeps the recording and words while a link is out", async () => {
    const live = probe({
      kind: "free_speech",
      recording_key: "r".repeat(24),
      items: [{ word_id: null, word: "more", picture: null }],
      rater_link: { token: TOKEN, expires_at: "2026-11-19T12:00:00Z", expired: false },
    });
    renderAt(PAGE, { ...signedInRoutes(), [LIST]: { body: [live] } });
    expect(await screen.findByText(/A listening link is out, so the recording and words stay as they are/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /recording/i })).toBeNull();
    expect(screen.queryByLabelText("What your child said")).toBeNull();
    expect(screen.getByText("1 word: more")).toBeTruthy();
  });

  it("lets an expired link's check be changed again", async () => {
    const old = probe({
      kind: "free_speech",
      recording_key: "r".repeat(24),
      items: [{ word_id: null, word: "more", picture: null }],
      rater_link: { token: TOKEN, expires_at: "2026-11-01T12:00:00Z", expired: true },
    });
    renderAt(PAGE, { ...signedInRoutes(), [LIST]: { body: [old] } });
    expect(await screen.findByLabelText("What your child said")).toBeTruthy();
    expect(screen.queryByText(/A listening link is out/)).toBeNull();
  });

  it("makes a link, shows the full URL with a warning, copies it and stops it", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const recorded = probe({ recording_key: "r".repeat(24) });
    const linked = probe({ recording_key: "r".repeat(24), rater_link: { token: TOKEN, expires_at: "2026-11-19T12:00:00Z", expired: false } });
    const { api } = renderAt(PAGE, {
      ...signedInRoutes(),
      [LIST]: { body: [recorded] },
      "POST /api/probes/{probe_id}/rater-link": { body: linked },
      "DELETE /api/probes/{probe_id}/rater-link": { body: recorded },
    });
    expect(await screen.findByText(/Anyone with the link can hear the recording/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Make a listening link" }));
    const url = `${window.location.origin}/rate/${TOKEN}`;
    expect(((await screen.findByLabelText("Link")) as HTMLInputElement).value).toBe(url);
    expect(api.callsTo("POST /api/probes/{probe_id}/rater-link")[0]?.body).toEqual({ days: 14 });
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText("Copied.")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(url);
    expect(screen.getByText(/A listening link is out, so the recording and words stay/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Stop the link" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop the link" }));
    await waitFor(() => expect(api.callsTo("DELETE /api/probes/{probe_id}/rater-link")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByLabelText("Link")).toBeNull());
    expect(screen.queryByText(/A listening link is out/)).toBeNull();
  });

  it("lists answers with relation, percent and missed words, and removes one", async () => {
    const rated = probe({ recording_key: "r".repeat(24), ratings: [rating()], percent_understood: 50, words_understood: 1, words_total: 2 });
    const { api } = renderAt(PAGE, {
      ...signedInRoutes(),
      [LIST]: { body: [rated] },
      "DELETE /api/probe-ratings/{rating_id}": { status: 204 },
      "GET /api/probes/{probe_id}": { body: probe({ recording_key: "r".repeat(24) }) },
    });
    const answers = await screen.findByRole("region", { name: "Answers" });
    expect(within(answers).getByText("neighbour: 50% of words understood")).toBeTruthy();
    expect(within(answers).getByText("Not understood: “cup” (heard “tup”)")).toBeTruthy();
    expect(screen.getByText("All answers: 50% of words understood")).toBeTruthy();
    expect(screen.getByText(/the recording and words stay as they are/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start recording" })).toBeNull();

    fireEvent.click(within(answers).getByRole("button", { name: "Remove" }));
    fireEvent.click(await within(answers).findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.callsTo("DELETE /api/probe-ratings/{rating_id}")[0]?.params.rating_id).toBe("7"));
    expect(await screen.findByText("Nobody has answered yet.")).toBeTruthy();
  });

  it("deletes a check", async () => {
    const { api } = renderAt(PAGE, {
      ...signedInRoutes(),
      [LIST]: { body: [probe()] },
      "DELETE /api/probes/{probe_id}": { status: 204 },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Delete this check" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete this check" }));
    await waitFor(() => expect(api.callsTo("DELETE /api/probes/{probe_id}")).toHaveLength(1));
    expect(await screen.findByText("No checks yet.")).toBeTruthy();
  });
});

describe("goal from the answers", () => {
  const MAKE = "POST /api/children/{child_id}/goals/from-intelligibility" as const;
  const rated = () => probe({ recording_key: "r".repeat(24), ratings: [rating()], percent_understood: 50 });

  it("is offered once someone has answered, and opens the draft", async () => {
    const draft = goal({ id: 31, source: "intelligibility" });
    const { api } = renderAt(PAGE, {
      ...signedInRoutes(),
      [LIST]: { body: [rated()] },
      [MAKE]: { status: 201, body: draft },
      "GET /api/goals/{goal_id}": { body: draft },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Make a goal" }));
    await waitFor(() => expect(window.location.pathname).toBe("/parent/goals/31"));
    expect(api.callsTo(MAKE)[0]?.body).toEqual({});
  });

  it("is not offered before anyone answers", async () => {
    renderAt(PAGE, { ...signedInRoutes(), [LIST]: { body: [probe()] } });
    expect(await screen.findByRole("button", { name: "Delete this check" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make a goal" })).toBeNull();
  });

  it("shows why on the review page and regenerates through the intelligibility page", async () => {
    const draft = goal({
      id: 31,
      source: "intelligibility",
      notes: [{ text: "x", code: "intelligibility_reason", params: { target: { kind: "process", process_id: "fronting" }, reason: "k came out as t" } }],
    });
    renderAt("/parent/goals/31", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: draft } });
    const why = await screen.findByRole("region", { name: "Why the app suggests these" });
    expect(within(why).getByText(/k came out as t/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "What the app changed" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Make a new draft" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe(`${PAGE}?replaces=31`));
  });

  it("passes replaces_goal_id when making the goal again", async () => {
    const draft = goal({ id: 32, source: "intelligibility" });
    const { api } = renderAt(`${PAGE}?replaces=31`, {
      ...signedInRoutes(),
      [LIST]: { body: [rated()] },
      [MAKE]: { status: 201, body: draft },
      "GET /api/goals/{goal_id}": { body: draft },
    });
    expect(await screen.findByText(/replaces the draft you chose to make again/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Make a goal" }));
    await waitFor(() => expect(api.callsTo(MAKE)[0]?.body).toEqual({ replaces_goal_id: 31 }));
  });

  it("words a missing-ratings refusal", async () => {
    renderAt(`${PAGE}?replaces=31`, {
      ...signedInRoutes(),
      [MAKE]: { status: 409, body: { detail: "x", code: "intelligibility_no_ratings", params: {} } },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Make a goal" }));
    expect(await screen.findByText("Nobody has answered a listening link yet. Share one first.")).toBeTruthy();
  });
});
