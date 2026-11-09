import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AttemptIn } from "../api/types";
import { me } from "../test/fixtures";
import { renderAt, signedInRoutes } from "../test/render";
import { queueFor, resetOutboxForTests } from "./outbox";

/** The sync indicator in parent mode and on the login screen (SPEC 19.1). */

type Batch = { attempts: AttemptIn[] };
const ok = (b: Batch) => ({ body: { accepted: b.attempts.map((a) => a.client_id), duplicates: [] } });
const stored = (id: string, word = "key"): AttemptIn => ({
  client_id: id,
  created_at: "2026-11-05T10:01:00Z",
  activity_id: "say_it",
  scorer: "parent",
  target_id: 21,
  word_id: word,
  level: "word",
  result: "close",
});

function online(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { value, configurable: true });
  window.dispatchEvent(new Event(value ? "online" : "offline"));
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  resetOutboxForTests();
  delete (window.navigator as unknown as Record<string, unknown>).onLine;
  vi.useRealTimers();
  localStorage.clear();
});

const indicator = () => screen.queryByLabelText("Practice saving");

describe("sync indicator (SPEC 19.1)", () => {
  it("shows nothing when everything is sent", async () => {
    renderAt("/parent", signedInRoutes());
    await screen.findByRole("heading", { name: /children/i });
    expect(indicator()).toBeNull();
  });

  it("offline: the queued count, why, and the last sync; gone once delivered", async () => {
    let down = true;
    localStorage.setItem("ss:attempts:41", JSON.stringify([stored("11111111-1111-4111-8111-111111111111"), stored("22222222-2222-4222-8222-222222222222", "cup")]));
    localStorage.setItem("ss:sync-last", "2026-11-05T09:30:00Z");
    online(false);
    renderAt("/parent", {
      ...signedInRoutes(),
      "POST /api/sessions/{session_id}/attempts": (c) => {
        if (down) throw new TypeError("Failed to fetch");
        return ok(c.body as Batch);
      },
      "POST /api/sessions/{session_id}/end": { body: { id: 41, child_id: 3, started_at: "", ended_at: "", attempt_count: 2, exposure_count: 0, scored: { correct: 0, close: 2, not_yet: 0 }, suggestions: [] } },
    });
    const status = await within(await screen.findByLabelText("Practice saving")).findByRole("status");
    expect(status.textContent).toContain("2 practice tries are saved on this device and not sent yet.");
    expect(status.textContent).toContain("You're offline.");
    expect(status.textContent).toMatch(/Last sent .*2026/);

    down = false;
    act(() => online(true));
    await vi.waitFor(() => expect(indicator()).toBeNull());
    expect(localStorage.getItem("ss:sync-last")).not.toBe("2026-11-05T09:30:00Z");
  });

  it("a lapsed login pauses sync without leaving the page; Sign in, then it resumes", async () => {
    let signedIn = false;
    const routes = {
      ...signedInRoutes(),
      "POST /api/sessions/{session_id}/attempts": (c: { body: unknown }) =>
        signedIn ? ok(c.body as Batch) : { status: 401, body: { detail: "Not signed in" } },
      "POST /api/auth/login": () => {
        signedIn = true;
        return { body: me };
      },
    };
    const { api } = renderAt("/parent", routes);
    await screen.findByRole("heading", { name: /children/i });
    act(() => {
      queueFor(42).add({ activity_id: "say_it", scorer: "parent", target_id: 21, word_id: "key", level: "word", result: "correct" });
    });
    await act(() => vi.advanceTimersByTimeAsync(11_000)); // the batch timer
    const status = await within(await screen.findByLabelText("Practice saving")).findByRole("status");
    expect(status.textContent).toContain("Sign in again to send it.");
    // Still on the parent page: a sync 401 never sends anyone to the login screen by itself.
    expect(screen.getByRole("heading", { name: /children/i })).toBeTruthy();

    fireEvent.click(within(status).getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("1 practice try is waiting on this device. It's sent after you sign in.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "parent@example.test" } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
    await vi.waitFor(() => expect(api.callsTo("POST /api/sessions/{session_id}/attempts")).toHaveLength(2));
    await vi.waitFor(() => expect(indicator()).toBeNull());
  });

  it("refused tries show as an error with Try sending again and Discard", async () => {
    localStorage.setItem(
      "ss:attempts-refused:43",
      JSON.stringify([{ attempt: stored("33333333-3333-4333-8333-333333333333"), status: 422, code: "invalid_attempts" }]),
    );
    renderAt("/parent", signedInRoutes());
    const alert = await within(await screen.findByLabelText("Practice saving")).findByRole("alert");
    expect(alert.textContent).toContain("The server refused 1 practice try, so it isn't saved.");
    fireEvent.click(within(alert).getByRole("button", { name: "Discard" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Discard" })).getByRole("button", { name: "Discard" }));
    await vi.waitFor(() => expect(indicator()).toBeNull());
    expect(localStorage.getItem("ss:attempts-refused:43")).toBeNull();
  });
});
