import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConfusionEntry } from "../api/types";
import type { Call } from "../test/api";
import { child } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

/** TASK-9: the confusion log quick-add (SPEC 12). Fake child and entries only. */

const LOG = "/parent/children/3/confusion";
const POST = "POST /api/children/{child_id}/confusion" as const;

function entry(overrides: Partial<ConfusionEntry> = {}): ConfusionEntry {
  return { id: 1, child_id: 3, meant: "cookie", heard: "tootie", audio_key: null, created_at: "2026-11-05T12:00:00Z", ...overrides };
}

/** A POST handler that answers like the server: the fields sent, an id and a time. */
function storesEntry(): (call: Call) => { status: number; body: ConfusionEntry } {
  let next = 50;
  return ({ body }) => {
    const text = String(body);
    const field = (name: string) => new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(text)?.[1] ?? "";
    const hasFile = /name="file"/.test(text);
    return { status: 201, body: entry({ id: next++, meant: field("meant"), heard: field("heard"), audio_key: hasFile ? "k".repeat(24) : null }) };
  };
}

/** The log as the server keeps it: GET lists it newest first, POST adds, DELETE removes. */
function serverLog(initial: ConfusionEntry[] = []) {
  let log = [...initial];
  const store = storesEntry();
  return {
    get entries() {
      return log;
    },
    routes: {
      "GET /api/children/{child_id}/confusion": () => ({ body: log }),
      [POST]: async (call: Call) => {
        const reply = store(call);
        log = [reply.body, ...log];
        return reply;
      },
      "DELETE /api/confusion/{entry_id}": ({ params }: Call) => {
        log = log.filter((e) => String(e.id) !== params.entry_id);
        return { status: 204 };
      },
    },
  };
}

// The pointer that holds the record button, and a second one (another finger).
const finger = { pointerId: 7, pointerType: "touch", button: 0, isPrimary: true };
const otherFinger = { ...finger, pointerId: 8, isPrimary: false };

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
    this.ondataavailable?.({ data: new Blob(["said it"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

function microphone(getUserMedia: () => Promise<unknown> = async () => ({ getTracks: () => [] })) {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
}

const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

// jsdom has no object URLs; the clip preview needs one.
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
});

describe("confusion log on the child page", () => {
  it("shows the newest entries with play controls and a way to the quick-add", async () => {
    const { api } = renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}/confusion": {
        body: [entry({ id: 2, meant: "spoon", heard: "poon", audio_key: "a".repeat(24) }), entry()],
      },
    });
    const section = await screen.findByRole("region", { name: "Mix-ups" });
    expect(await within(section).findByText("“spoon” sounded like “poon”")).toBeTruthy();
    const items = within(section).getAllByRole("listitem");
    expect(items[0]?.textContent).toMatch(/spoon/);
    expect(items[1]?.textContent).toMatch(/cookie/);
    expect(within(section).getByLabelText("Play “spoon”").getAttribute("src")).toBe(`/api/media/${"a".repeat(24)}`);
    expect(within(section).queryByLabelText("Play “cookie”")).toBeNull();
    expect(within(section).queryByRole("button", { name: "Delete" })).toBeNull();
    expect(within(section).getByRole("link", { name: "Log a mix-up" }).getAttribute("href")).toBe(LOG);
    expect(within(section).getByRole("link", { name: "Patterns in the mix-ups" }).getAttribute("href")).toBe(`${LOG}#patterns`);
    expect(api.callsTo("GET /api/children/{child_id}/confusion")[0]?.search.get("limit")).toBe("3");
  });

  it("is called the confusion log in clinical terms", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      ...clinicalTerms(),
      "GET /api/children/{child_id}/confusion": { body: [entry()] },
    });
    const section = await screen.findByRole("region", { name: "Confusion log" });
    expect(await within(section).findByRole("link", { name: "Confusion log analysis" })).toBeTruthy();
    expect(within(section).getByRole("link", { name: "Log an entry" }).getAttribute("href")).toBe(LOG);
  });

  it("has no link to the analysis before anything is logged", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), "GET /api/children/{child_id}/confusion": { body: [] } });
    const section = await screen.findByRole("region", { name: "Mix-ups" });
    expect(await within(section).findByText("Nothing logged yet.")).toBeTruthy();
    expect(within(section).queryByRole("link", { name: "Patterns in the mix-ups" })).toBeNull();
  });
});

describe("confusion log quick-add", () => {
  it("has the child preselected and saves without audio in one tap", async () => {
    const server = serverLog();
    const { api } = renderAt(LOG, { ...signedInRoutes(), ...server.routes });
    expect(await screen.findByRole("heading", { name: "Mix-ups: Testy" })).toBeTruthy();
    expect(screen.getByText("Nothing logged yet.")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.getAttribute("aria-disabled")).toBe("true");

    type(/what they meant/i, " cookie ");
    type(/what it sounded like/i, "   ");
    expect(save.getAttribute("aria-disabled")).toBe("true");
    type(/what it sounded like/i, "tootie");
    expect(save.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(save);

    await waitFor(() => expect(api.callsTo(POST)).toHaveLength(1));
    const call = api.callsTo(POST)[0];
    expect(call?.params.child_id).toBe("3");
    expect(String(call?.body)).toMatch(/name="meant"\r\n\r\ncookie\r\n/);
    expect(String(call?.body)).toMatch(/name="heard"\r\n\r\ntootie\r\n/);
    expect(String(call?.body)).not.toMatch(/name="file"/);
    expect(String(call?.body)).not.toMatch(/created_at|child_id/);

    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Saved: “cookie” sounded like “tootie”.");
    const recent = screen.getByRole("region", { name: "Recent entries" });
    expect(await within(recent).findByText("“cookie” sounded like “tootie”")).toBeTruthy();
    // The list came back from the server after the save, not from the reply alone.
    expect(api.callsTo("GET /api/children/{child_id}/confusion")).toHaveLength(2);
    expect((screen.getByLabelText(/what they meant/i) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/what it sounded like/i) as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(screen.getByLabelText(/what they meant/i));
  });

  it("records while the button is held and sends the clip with the entry", async () => {
    microphone();
    const { api } = renderAt(LOG, { ...signedInRoutes(), ...serverLog().routes });
    const hold = await screen.findByRole("button", { name: "Hold to record (optional)" });
    fireEvent.pointerDown(hold, finger);
    const recording = await screen.findByRole("button", { name: "Recording… let go to stop" });
    fireEvent.pointerUp(recording, finger);
    expect(await screen.findByLabelText("Your recording")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /hold to record/i })).toBeNull();

    type(/what they meant/i, "cookie");
    type(/what it sounded like/i, "tootie");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo(POST)).toHaveLength(1));
    // jsdom's FormData drops the file name, so only the field and its type are checked here.
    expect(String(api.callsTo(POST)[0]?.body)).toMatch(/name="file"; filename="[^"]*"\r\nContent-Type: audio\/webm/);

    const recent = await screen.findByRole("region", { name: "Recent entries" });
    expect((await within(recent).findByLabelText("Play “cookie”")).getAttribute("src")).toBe(`/api/media/${"k".repeat(24)}`);
    // The clip is gone after saving: the next entry starts without one.
    expect(screen.getByRole("button", { name: "Hold to record (optional)" })).toBeTruthy();
  });

  it("can drop a clip before saving", async () => {
    microphone();
    const { api } = renderAt(LOG, { ...signedInRoutes(), [POST]: storesEntry() });
    const hold = await screen.findByRole("button", { name: "Hold to record (optional)" });
    fireEvent.pointerDown(hold, finger);
    fireEvent.pointerUp(await screen.findByRole("button", { name: /let go to stop/ }), finger);
    fireEvent.click(await screen.findByRole("button", { name: "Remove recording" }));
    type(/what they meant/i, "cup");
    type(/what it sounded like/i, "tup");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo(POST)).toHaveLength(1));
    expect(String(api.callsTo(POST)[0]?.body)).not.toMatch(/name="file"/);
  });

  it("keeps nothing when released before the microphone started", async () => {
    let allow: (s: unknown) => void = () => undefined;
    microphone(() => new Promise((resolve) => (allow = resolve)));
    renderAt(LOG, { ...signedInRoutes(), [POST]: storesEntry() });
    const hold = await screen.findByRole("button", { name: "Hold to record (optional)" });
    fireEvent.pointerDown(hold, finger);
    fireEvent.pointerUp(hold, finger);
    await act(async () => allow({ getTracks: () => [] }));
    expect(await screen.findByText("Hold the button down while your child says it.")).toBeTruthy();
    expect(screen.queryByLabelText("Your recording")).toBeNull();
  });

  it("lists entries newest first, plays audio and deletes after asking", async () => {
    const server = serverLog([entry({ id: 2, meant: "spoon", heard: "poon", audio_key: "a".repeat(24) }), entry()]);
    const { api } = renderAt(LOG, { ...signedInRoutes(), ...server.routes });
    const recent = await screen.findByRole("region", { name: "Recent entries" });
    const items = await within(recent).findAllByRole("listitem");
    expect(items.map((li) => li.querySelector("strong")?.textContent)).toEqual(["“spoon” sounded like “poon”", "“cookie” sounded like “tootie”"]);
    expect(items[0]?.querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-05T12:00:00Z");
    expect(within(items[0] as HTMLElement).getByLabelText("Play “spoon”").getAttribute("src")).toBe(`/api/media/${"a".repeat(24)}`);

    fireEvent.click(within(items[0] as HTMLElement).getByRole("button", { name: "Delete" }));
    expect(within(items[0] as HTMLElement).getByText("Delete this entry and its recording?")).toBeTruthy();
    fireEvent.click(within(within(items[0] as HTMLElement).getByRole("group")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(api.callsTo("DELETE /api/confusion/{entry_id}")).toHaveLength(1));
    expect(api.callsTo("DELETE /api/confusion/{entry_id}")[0]?.params.entry_id).toBe("2");
    await waitFor(() => expect(within(recent).queryByText(/spoon/)).toBeNull());
    expect(within(recent).getByText("“cookie” sounded like “tootie”")).toBeTruthy();
  });

  it("keeps a delete that finishes while a save is in flight (reloads from the server)", async () => {
    const server = serverLog([entry({ id: 2, meant: "spoon", heard: "poon" })]);
    let answer: () => void = () => undefined;
    const { api } = renderAt(LOG, {
      ...signedInRoutes(),
      ...server.routes,
      // The save is slow: it answers only when the test says so.
      [POST]: (call: Call) =>
        new Promise((resolve) => {
          answer = () => resolve(server.routes[POST](call));
        }),
    });
    const recent = await screen.findByRole("region", { name: "Recent entries" });
    await within(recent).findByText("“spoon” sounded like “poon”");
    type(/what they meant/i, "cookie");
    type(/what it sounded like/i, "tootie");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo(POST)).toHaveLength(1));

    fireEvent.click(within(recent).getByRole("button", { name: "Delete" }));
    fireEvent.click(within(within(recent).getByRole("group")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(within(recent).queryByText(/spoon/)).toBeNull());

    await act(async () => answer());
    expect(await within(recent).findByText("“cookie” sounded like “tootie”")).toBeTruthy();
    expect(within(recent).queryByText(/spoon/)).toBeNull();
    expect(server.entries.map((e) => e.meant)).toEqual(["cookie"]);
  });

  it("follows only the pointer that started the hold", async () => {
    microphone();
    renderAt(LOG, { ...signedInRoutes(), ...serverLog().routes });
    const hold = await screen.findByRole("button", { name: "Hold to record (optional)" });
    // A secondary button does not start a recording.
    fireEvent.pointerDown(hold, { pointerId: 1, pointerType: "mouse", button: 2, isPrimary: true });
    expect(screen.queryByRole("button", { name: /let go to stop/ })).toBeNull();

    fireEvent.pointerDown(hold, finger);
    const recording = await screen.findByRole("button", { name: "Recording… let go to stop" });
    // A second finger lands and lifts: still recording.
    fireEvent.pointerDown(recording, otherFinger);
    fireEvent.pointerUp(recording, otherFinger);
    fireEvent.pointerCancel(recording, otherFinger);
    // A secondary button released on it does not stop it either.
    fireEvent.pointerUp(recording, { ...finger, pointerId: 1, pointerType: "mouse", button: 2 });
    await act(async () => undefined);
    expect(screen.getByRole("button", { name: "Recording… let go to stop" })).toBe(recording);
    expect(screen.queryByLabelText("Your recording")).toBeNull();

    fireEvent.pointerUp(recording, finger);
    expect(await screen.findByLabelText("Your recording")).toBeTruthy();
  });

  it("records when the browser refuses pointer capture, and ends when the finger slides off", async () => {
    microphone();
    const refuse = vi.fn(() => {
      throw new DOMException("no active pointer", "NotFoundError");
    });
    Object.assign(HTMLElement.prototype, { setPointerCapture: refuse });
    try {
      renderAt(LOG, { ...signedInRoutes(), ...serverLog().routes });
      const hold = await screen.findByRole("button", { name: "Hold to record (optional)" });
      fireEvent.pointerDown(hold, finger);
      expect(refuse).toHaveBeenCalledWith(7);
      const recording = await screen.findByRole("button", { name: "Recording… let go to stop" });
      // Without capture, leaving the button is the release.
      fireEvent.pointerLeave(recording, otherFinger);
      expect(screen.queryByLabelText("Your recording")).toBeNull();
      fireEvent.pointerLeave(recording, finger);
      expect(await screen.findByLabelText("Your recording")).toBeTruthy();
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).setPointerCapture;
    }
  });

  it("keeps recording when a captured finger slides off, and ends on slide-off once capture is lost", async () => {
    microphone();
    // jsdom has no pointer capture: this stands in for a browser that has it (as kid/gate.test.tsx does).
    const capture = vi.fn();
    Object.assign(HTMLElement.prototype, { setPointerCapture: capture });
    try {
      renderAt(LOG, { ...signedInRoutes(), ...serverLog().routes });
      const hold = await screen.findByRole("button", { name: "Hold to record (optional)" });
      fireEvent.pointerDown(hold, finger);
      expect(capture).toHaveBeenCalledWith(7);
      const recording = await screen.findByRole("button", { name: "Recording… let go to stop" });
      // Captured, the finger leaving the button is not a release.
      fireEvent.pointerLeave(recording, finger);
      await act(async () => undefined);
      expect(screen.getByRole("button", { name: "Recording… let go to stop" })).toBe(recording);
      expect(screen.queryByLabelText("Your recording")).toBeNull();
      // Another pointer losing capture does not change that.
      fireEvent.lostPointerCapture(recording, otherFinger);
      fireEvent.pointerLeave(recording, finger);
      await act(async () => undefined);
      expect(screen.queryByLabelText("Your recording")).toBeNull();
      // Once the browser takes the capture away, leaving ends the recording.
      fireEvent.lostPointerCapture(recording, finger);
      fireEvent.pointerLeave(recording, finger);
      expect(await screen.findByLabelText("Your recording")).toBeTruthy();
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).setPointerCapture;
    }
  });

  it("shows the server's error and keeps what was typed", async () => {
    renderAt(LOG, {
      ...signedInRoutes(),
      [POST]: { status: 415, body: { detail: "expected an audio recording", code: "expected_audio", params: {} } },
    });
    await screen.findByLabelText(/what they meant/i);
    type(/what they meant/i, "cookie");
    type(/what it sounded like/i, "tootie");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((screen.getByLabelText(/what they meant/i) as HTMLInputElement).value).toBe("cookie");
  });

  it("uses the child from the path", async () => {
    renderAt("/parent/children/4/confusion", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child({ id: 4, name: "Fakey" }) },
    });
    expect(await screen.findByRole("heading", { name: "Mix-ups: Fakey" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Fakey" }).getAttribute("href")).toBe("/parent/children/4");
  });
});
