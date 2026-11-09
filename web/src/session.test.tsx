import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mediaUrl } from "./api/client";
import type { AttemptIn } from "./api/types";
import { resetOutboxForTests } from "./kid/outbox";
import { keepMediaOffline, releaseMedia } from "./offline/media";
import { me } from "./test/fixtures";
import { renderAt, signedInRoutes } from "./test/render";

/**
 * Household media leaves the device when the login ends (SPEC 18, 19.1; TASK-37): sign-out,
 * an /api/auth/me 401 and a 401 from any other call each delete `ss-media` and revoke the
 * in-memory copies, so `mediaUrl` falls back to the server path and its household check.
 * And sign-out warns the parent when tries are still waiting on the device.
 */

const KEY = "rec0000000000000001";
const media = { "GET /api/media/{key}": { body: { bytes: "x" } } } as const;
let deleted: string[] = [];
const urls = URL as unknown as Record<string, unknown>;

beforeEach(() => {
  deleted = [];
  let made = 0;
  urls.createObjectURL = vi.fn(() => `blob:copy-${++made}`);
  urls.revokeObjectURL = vi.fn();
  localStorage.clear();
});
afterEach(() => {
  releaseMedia();
  resetOutboxForTests();
  delete urls.createObjectURL;
  delete urls.revokeObjectURL;
  localStorage.clear();
});

/** Cache Storage as the page sees it; stubbed after renderAt's fetch stub, removed by setup.ts. */
function stubCaches() {
  vi.stubGlobal("caches", { delete: vi.fn(async (name: string) => (deleted.push(name), true)) });
}

async function copyOneFile() {
  await keepMediaOffline([KEY]);
  expect(mediaUrl(KEY)).toBe("blob:copy-1");
}

function expectMediaGone() {
  expect(deleted).toContain("ss-media");
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:copy-1");
  expect(mediaUrl(KEY)).toBe(`/api/media/${KEY}`);
}

describe("media leaves the device when the login ends (SPEC 18)", () => {
  it("on sign-out", async () => {
    renderAt("/parent", { ...signedInRoutes(), ...media, "POST /api/auth/logout": { status: 204 } });
    stubCaches();
    await screen.findByRole("heading", { name: "Children" });
    await copyOneFile();
    expect(deleted).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Email")).toBeTruthy();
    await waitFor(expectMediaGone);
  });

  it("when /api/auth/me answers 401", async () => {
    stubCaches();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x")));
    await copyOneFile();
    renderAt("/parent", { ...signedInRoutes(), "GET /api/auth/me": { status: 401, body: { detail: "not signed in" } } });
    stubCaches();
    expect(await screen.findByLabelText("Email")).toBeTruthy();
    await waitFor(expectMediaGone);
  });

  it("when another call answers 401 (the login expired)", async () => {
    let expired = false;
    renderAt("/parent", {
      ...signedInRoutes(),
      ...media,
      "GET /api/children": () => (expired ? { status: 401, body: { detail: "not signed in" } } : { body: [] }),
      "GET /api/auth/me": { body: me },
    });
    stubCaches();
    await screen.findByRole("heading", { name: "Children" });
    await copyOneFile();
    expired = true;
    fireEvent.click(screen.getByRole("link", { name: "Settings" }));
    fireEvent.click(screen.getByRole("link", { name: "Children" }));
    expect(await screen.findByText(/signed out/i)).toBeTruthy();
    await waitFor(expectMediaGone);
  });
});

const waitingTry = (id: string): AttemptIn => ({
  client_id: id,
  created_at: "2026-11-05T10:01:00Z",
  activity_id: "say_it",
  scorer: "parent",
  target_id: 21,
  word_id: "key",
  level: "word",
  result: "close",
});

describe("sign-out with tries still on the device (SPEC 19.1)", () => {
  it("warns, and signs out only when the parent says so; the tries stay", async () => {
    localStorage.setItem("ss:attempts:41", JSON.stringify([waitingTry("11111111-1111-4111-8111-111111111111"), waitingTry("22222222-2222-4222-8222-222222222222")]));
    localStorage.setItem("ss:attempts-refused:42", JSON.stringify([{ attempt: waitingTry("33333333-3333-4333-8333-333333333333"), status: 422, code: null }]));
    const { api } = renderAt("/parent", {
      ...signedInRoutes(),
      // Offline: nothing gets sent while the test runs.
      "POST /api/sessions/{session_id}/attempts": () => {
        throw new TypeError("Failed to fetch");
      },
      "POST /api/auth/logout": { status: 204 },
    });
    stubCaches();
    await screen.findByRole("heading", { name: "Children" });

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    const warning = await screen.findByRole("group", { name: "Sign out" });
    expect(warning.textContent).toContain("2 practice tries aren't sent yet");
    expect(warning.textContent).toContain("1 practice try the server refused");
    expect(api.callsTo("POST /api/auth/logout")).toHaveLength(0);

    fireEvent.click(within(warning).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Sign out" })).toBeNull();
    expect(api.callsTo("POST /api/auth/logout")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    fireEvent.click(within(await screen.findByRole("group", { name: "Sign out" })).getByRole("button", { name: "Sign out anyway" }));
    expect(await screen.findByLabelText("Email")).toBeTruthy();
    expect(api.callsTo("POST /api/auth/logout")).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem("ss:attempts:41") ?? "[]")).toHaveLength(2);
  });

  it("signs out at once when nothing is waiting", async () => {
    const { api } = renderAt("/parent", { ...signedInRoutes(), "POST /api/auth/logout": { status: 204 } });
    stubCaches();
    await screen.findByRole("heading", { name: "Children" });
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Email")).toBeTruthy();
    expect(api.callsTo("POST /api/auth/logout")).toHaveLength(1);
  });
});
