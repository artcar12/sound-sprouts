import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { resetOutboxForTests } from "../kid/outbox";
import type { Child } from "../api/types";
import { child, me } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

/**
 * TASK-22 (SPEC 17, 18): export and delete per child and per household, the recording
 * retention control, and the draft privacy policy and terms pages with their links.
 */

const DELETE_HH = "DELETE /api/households/{household_id}" as const;
const RETENTION = "GET /api/households/{household_id}/retention" as const;
const PATCH_RETENTION = "PATCH /api/households/{household_id}/retention" as const;

afterEach(() => {
  resetOutboxForTests();
  localStorage.clear();
});

describe("child page data section", () => {
  it.each([["plain", {}], ["clinical", clinicalTerms()]] as const)(
    "links the child's export as a download (%s terms)",
    async (_terms, extra) => {
      renderAt("/parent/children/3", { ...signedInRoutes(), ...extra });
      const section = await screen.findByRole("region", { name: "Testy's data" });
      const link = within(section).getByRole("link", { name: "Download Testy's data" });
      expect(link.getAttribute("href")).toBe("/api/children/3/export");
      expect(link.hasAttribute("download")).toBe(true);
      // Delete is still there, and asks first.
      const remove = screen.getByRole("region", { name: "Remove child" });
      // TASK-84: Remove child keeps the solid red start.
      expect(within(remove).getByRole("button", { name: "Remove Testy" }).className).toBe("danger");
      fireEvent.click(within(remove).getByRole("button", { name: "Remove Testy" }));
      expect(within(remove).getByText(/can't be undone/i)).toBeTruthy();
    },
  );
});

describe("privacy page household section", () => {
  it.each([["plain", {}], ["clinical", clinicalTerms()]] as const)(
    "links the household export and the policy pages (%s terms)",
    async (_terms, extra) => {
      renderAt("/parent/privacy", { ...signedInRoutes(), ...extra });
      const section = await screen.findByRole("region", { name: "Your household's data" });
      const link = within(section).getByRole("link", { name: "Download all our data" });
      expect(link.getAttribute("href")).toBe("/api/households/7/export");
      expect(link.hasAttribute("download")).toBe(true);
      expect(within(section).getByRole("link", { name: "privacy policy" }).getAttribute("href")).toBe("/privacy");
      expect(within(section).getByRole("link", { name: "terms" }).getAttribute("href")).toBe("/terms");
    },
  );

  it("deletes the household only after the confirmation and the password, then signs out", async () => {
    const { api } = renderAt("/parent/privacy", {
      ...signedInRoutes(),
      [DELETE_HH]: { status: 204 },
      "POST /api/auth/logout": { status: 401, body: { detail: "not signed in", code: "not_signed_in", params: {} } },
    });
    const section = await screen.findByRole("region", { name: "Delete your household" });
    expect(within(section).getByText(/every child's profile/i)).toBeTruthy();
    fireEvent.click(within(section).getByRole("button", { name: "Delete our household" }));
    const dialog = within(section).getByRole("group", { name: "Delete our household" });
    expect(within(dialog).getByText(/can't be undone/i)).toBeTruthy();
    const go = within(dialog).getByRole("button", { name: "Delete everything" }) as HTMLButtonElement;
    // Held back until the password is typed (TASK-49): trying says what is missing, sends nothing.
    expect(go.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(go);
    const pw = within(dialog).getByLabelText("Your password, to confirm");
    expect(pw.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(pw.getAttribute("aria-describedby")!)?.textContent).toBe("Type your password to confirm.");
    expect(api.callsTo(DELETE_HH)).toHaveLength(0);
    // Cancel closes it with nothing sent.
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.callsTo(DELETE_HH)).toHaveLength(0);

    fireEvent.click(within(section).getByRole("button", { name: "Delete our household" }));
    fireEvent.change(screen.getByLabelText("Your password, to confirm"), { target: { value: "fake password" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));
    await waitFor(() => expect(api.callsTo(DELETE_HH)).toHaveLength(1));
    const call = api.callsTo(DELETE_HH)[0];
    expect(call?.params).toEqual({ household_id: "7" });
    expect(call?.body).toEqual({ password: "fake password" });
    // Signed out: the login screen shows.
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("clears this household's unsent tries from the device after the delete (TASK-36)", async () => {
    // Session 41 is this household's (child 3, household 7); 42 is another household's child
    // this login also sees; 43 the server doesn't know. Only 41's keys may go.
    const keys = (id: number) => [
      `ss:attempts:${id}`,
      `ss:attempts-refused:${id}`,
      `ss:attempts-owner:${id}`,
      `ss:session-end:${id}`,
    ];
    const queued = JSON.stringify([{ client_id: "11111111-1111-4111-8111-111111111111", word_id: "key" }]);
    for (const id of [41, 42, 43]) {
      localStorage.setItem(`ss:attempts:${id}`, queued);
      localStorage.setItem(`ss:attempts-refused:${id}`, JSON.stringify([{ attempt: {}, status: 422, code: null }]));
      localStorage.setItem(`ss:attempts-owner:${id}`, JSON.stringify({ tab: "another-tab", at: Date.now() }));
      localStorage.setItem(`ss:session-end:${id}`, "1");
    }
    const session = (id: number, childId: number) => ({ id, child_id: childId, started_at: "2026-11-05T09:00:00Z", ended_at: null, plan: {}, rounds: [] });
    const { api } = renderAt("/parent/privacy", {
      ...signedInRoutes(),
      "GET /api/auth/me": {
        body: { ...me, households: [...me.households, { id: 8, name: "Other Household", role: "member" }] },
      },
      "GET /api/children": { body: [child(), child({ id: 9, household_id: 8, name: "Fakey" })] },
      "GET /api/sessions/{session_id}": ({ params }) =>
        params.session_id === "41"
          ? { body: session(41, 3) }
          : params.session_id === "42"
            ? { body: session(42, 9) }
            : { status: 404, body: { detail: "Not Found", code: "not_found", params: {} } },
      [DELETE_HH]: { status: 204 },
      "POST /api/auth/logout": { status: 401, body: { detail: "not signed in", code: "not_signed_in", params: {} } },
    });
    const section = await screen.findByRole("region", { name: "Delete your household" });
    fireEvent.click(within(section).getByRole("button", { name: "Delete our household" }));
    fireEvent.change(screen.getByLabelText("Your password, to confirm"), { target: { value: "fake password" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(api.callsTo(DELETE_HH)).toHaveLength(1);
    for (const key of keys(41)) expect(localStorage.getItem(key), key).toBeNull();
    for (const key of [...keys(42), ...keys(43)]) expect(localStorage.getItem(key), key).not.toBeNull();
  });

  it.each([
    ["the children lookup fails on the network", "children-network"],
    ["the children lookup answers 500", "children-500"],
    ["the session lookup fails on the network", "session-network"],
  ] as const)("still deletes when %s, and clears nothing it couldn't place (TASK-36)", async (_case, mode) => {
    const keys = ["ss:attempts:41", "ss:attempts-refused:41", "ss:attempts-owner:41", "ss:session-end:41"];
    localStorage.setItem("ss:attempts:41", JSON.stringify([{ client_id: "11111111-1111-4111-8111-111111111111", word_id: "key" }]));
    localStorage.setItem("ss:attempts-refused:41", JSON.stringify([{ attempt: {}, status: 422, code: null }]));
    localStorage.setItem("ss:attempts-owner:41", JSON.stringify({ tab: "another-tab", at: Date.now() }));
    localStorage.setItem("ss:session-end:41", "1");
    // The lookups break only once the delete starts, so the page itself loads normally.
    let deleting = false;
    const { api } = renderAt("/parent/privacy", {
      ...signedInRoutes(),
      "GET /api/children": () => {
        if (deleting && mode === "children-network") throw new TypeError("Failed to fetch");
        if (deleting && mode === "children-500") return { status: 500, body: { detail: "boom" } };
        return { body: [child()] };
      },
      "GET /api/sessions/{session_id}": () => {
        if (mode === "session-network") throw new TypeError("Failed to fetch");
        return { body: { id: 41, child_id: 3, started_at: "2026-11-05T09:00:00Z", ended_at: null, plan: {}, rounds: [] } };
      },
      [DELETE_HH]: { status: 204 },
      "POST /api/auth/logout": { status: 401, body: { detail: "not signed in", code: "not_signed_in", params: {} } },
    });
    const section = await screen.findByRole("region", { name: "Delete your household" });
    fireEvent.click(within(section).getByRole("button", { name: "Delete our household" }));
    fireEvent.change(screen.getByLabelText("Your password, to confirm"), { target: { value: "fake password" } });
    deleting = true;
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(api.callsTo(DELETE_HH)).toHaveLength(1);
    // The lookup that failed was really asked.
    expect(api.callsTo("GET /api/sessions/{session_id}")).toHaveLength(mode === "session-network" ? 1 : 0);
    for (const key of keys) expect(localStorage.getItem(key), key).not.toBeNull();
  });

  it("leaves the device's tries alone when the delete is refused", async () => {
    localStorage.setItem("ss:attempts-refused:41", JSON.stringify([{ attempt: {}, status: 422, code: null }]));
    renderAt("/parent/privacy", {
      ...signedInRoutes(),
      "GET /api/sessions/{session_id}": {
        body: { id: 41, child_id: 3, started_at: "2026-11-05T09:00:00Z", ended_at: null, plan: {}, rounds: [] },
      },
      [DELETE_HH]: { status: 403, body: { detail: "wrong", code: "reauth_failed", params: {} } },
    });
    const section = await screen.findByRole("region", { name: "Delete your household" });
    fireEvent.click(within(section).getByRole("button", { name: "Delete our household" }));
    fireEvent.change(screen.getByLabelText("Your password, to confirm"), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));
    expect(await screen.findByText("That password isn't right. Nothing was deleted.")).toBeTruthy();
    expect(localStorage.getItem("ss:attempts-refused:41")).not.toBeNull();
  });

  it("shows a wrong password and keeps everything", async () => {
    renderAt("/parent/privacy", {
      ...signedInRoutes(),
      [DELETE_HH]: { status: 403, body: { detail: "wrong", code: "reauth_failed", params: {} } },
    });
    const section = await screen.findByRole("region", { name: "Delete your household" });
    fireEvent.click(within(section).getByRole("button", { name: "Delete our household" }));
    fireEvent.change(screen.getByLabelText("Your password, to confirm"), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));
    expect(await screen.findByText("That password isn't right. Nothing was deleted.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Names to take out" })).toBeTruthy();
  });

  it("is not offered to a member who isn't the owner", async () => {
    renderAt("/parent/privacy", {
      ...signedInRoutes(),
      "GET /api/auth/me": { body: { ...me, households: [{ id: 7, name: "Test Household", role: "member" }] } },
    });
    await screen.findByRole("region", { name: "Your household's data" });
    expect(screen.queryByRole("region", { name: "Delete your household" })).toBeNull();
  });
});

describe("recording retention in Settings", () => {
  it.each([["plain", {}], ["clinical", clinicalTerms()]] as const)(
    "shows the stored window, keep by default (%s terms)",
    async (_terms, extra) => {
      const { api } = renderAt("/parent/settings", { ...signedInRoutes(), ...extra });
      const keep = (await screen.findByRole("radio", { name: "Keep until I delete them" })) as HTMLInputElement;
      expect(keep.checked).toBe(true);
      expect(api.callsTo(RETENTION)[0]?.params).toEqual({ household_id: "7" });
      // Nothing to save until it changes.
      expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    },
  );

  it("asks before a shorter window, then says how many recordings went", async () => {
    const { api } = renderAt("/parent/settings", {
      ...signedInRoutes(),
      [PATCH_RETENTION]: ({ body }) => ({ body: { ...(body as object), removed: 4 } }),
    });
    fireEvent.click(await screen.findByRole("radio", { name: "30 days" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText(/older than 30 days are deleted now/i)).toBeTruthy();
    expect(api.callsTo(PATCH_RETENTION)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Delete older recordings" }));
    await waitFor(() => expect(api.callsTo(PATCH_RETENTION)).toHaveLength(1));
    expect(api.callsTo(PATCH_RETENTION)[0]?.body).toEqual({ recording_retention: "30_days" });
    expect(await screen.findByText("Saved. 4 recordings were deleted.")).toBeTruthy();
  });

  it("says up front that a change waits for Save, and flags an unsaved pick (TASK-59)", async () => {
    renderAt("/parent/settings", {
      ...signedInRoutes(),
      [RETENTION]: { body: { recording_retention: "30_days", removed: 0 } },
      [PATCH_RETENTION]: ({ body }) => ({ body: { ...(body as object), removed: 0 } }),
    });
    const stored = await screen.findByRole("radio", { name: "30 days" });
    const group = stored.closest("fieldset") as HTMLElement;
    expect(screen.getByText(/takes effect only when you press Save/i).id).toBe(group.getAttribute("aria-describedby"));
    expect(screen.queryByTestId("retention-unsaved")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "1 year" }));
    expect(screen.getByTestId("retention-unsaved").textContent).toMatch(/Not saved yet: “1 year”/);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(screen.queryByTestId("retention-unsaved")).toBeNull();
  });

  it("saves a longer window without asking", async () => {
    const { api } = renderAt("/parent/settings", {
      ...signedInRoutes(),
      [RETENTION]: { body: { recording_retention: "30_days", removed: 0 } },
      [PATCH_RETENTION]: ({ body }) => ({ body: { ...(body as object), removed: 0 } }),
    });
    expect(((await screen.findByRole("radio", { name: "30 days" })) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "1 year" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo(PATCH_RETENTION)).toHaveLength(1));
    expect(api.callsTo(PATCH_RETENTION)[0]?.body).toEqual({ recording_retention: "1_year" });
    expect(await screen.findByText("Saved.")).toBeTruthy();
  });
});

describe("privacy policy and terms pages", () => {
  it("shows the privacy policy without a login, marked as a draft", async () => {
    const { api } = renderAt("/privacy", {});
    expect(screen.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeTruthy();
    expect(screen.getByRole("note").textContent).toMatch(/draft/i);
    for (const heading of ["What the app stores", "Where it is stored", "What leaves your household", "How long it is kept", "Your choices"]) {
      expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
    }
    expect(screen.getByText(/takes out your child's name/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Terms of use" }).getAttribute("href")).toBe("/terms");
    expect(api.calls).toHaveLength(0);
  });

  it("shows the terms without a login, marked as a draft", () => {
    const { api } = renderAt("/terms", {});
    expect(screen.getByRole("heading", { level: 1, name: "Terms of use" })).toBeTruthy();
    expect(screen.getByRole("note").textContent).toMatch(/draft/i);
    expect(screen.getByText(/not therapy, diagnosis or medical advice/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Privacy policy" }).getAttribute("href")).toBe("/privacy");
    expect(api.calls).toHaveLength(0);
  });

  it("are linked from the login screen", async () => {
    renderAt("/parent", { "GET /api/auth/me": { status: 401, body: { detail: "not signed in" } } });
    await screen.findByRole("button", { name: "Sign in" });
    expect(screen.getByRole("link", { name: "Privacy policy" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("link", { name: "Terms of use" }).getAttribute("href")).toBe("/terms");
  });
});

const AUDIT = "GET /api/households/{household_id}/audit-events" as const;

describe("downloads and deletes log on the Privacy page (TASK-36)", () => {
  it("lists who did what for the owner, naming children and windows", async () => {
    const { api } = renderAt("/parent/privacy", {
      ...signedInRoutes(),
      [AUDIT]: {
        body: [
          { id: 4, action: "delete_child", created_at: "2026-11-08T10:00:00Z", by: null, child_id: 9, child_name: null, target_email: null, recording_retention: null },
          { id: 3, action: "retention_change", created_at: "2026-11-07T10:00:00Z", by: "parent@example.test", child_id: null, child_name: null, target_email: null, recording_retention: "30_days" },
          { id: 2, action: "export_child", created_at: "2026-11-06T10:00:00Z", by: "parent@example.test", child_id: 3, child_name: "Testy", target_email: null, recording_retention: null },
          { id: 1, action: "export_household", created_at: "2026-11-05T10:00:00Z", by: "parent@example.test", child_id: null, child_name: null, target_email: null, recording_retention: null },
        ],
      },
    });
    const section = await screen.findByRole("region", { name: "Downloads and deletes" });
    expect(await within(section).findByText(/Removed a removed child, by a former member/)).toBeTruthy();
    expect(within(section).getByText(/Recordings kept: 30 days, by parent@example.test/)).toBeTruthy();
    expect(within(section).getByText(/Downloaded Testy's data, by parent@example.test/)).toBeTruthy();
    expect(within(section).getByText(/Downloaded all the household's data/)).toBeTruthy();
    expect(api.callsTo(AUDIT)[0]?.params).toEqual({ household_id: "7" });
  });

  it("says when there is nothing yet, in both term sets", async () => {
    for (const extra of [{}, clinicalTerms()]) {
      const view = renderAt("/parent/privacy", { ...signedInRoutes(), ...extra, [AUDIT]: { body: [] } });
      const section = await screen.findByRole("region", { name: "Downloads and deletes" });
      expect(await within(section).findByText("Nothing yet.")).toBeTruthy();
      view.unmount();
    }
  });

  it("is not shown to a member who isn't the owner", async () => {
    const { api } = renderAt("/parent/privacy", {
      ...signedInRoutes(),
      "GET /api/auth/me": { body: { ...me, households: [{ id: 7, name: "Test Household", role: "member" }] } },
    });
    await screen.findByRole("region", { name: "Your household's data" });
    expect(screen.queryByRole("region", { name: "Downloads and deletes" })).toBeNull();
    expect(api.callsTo(AUDIT)).toHaveLength(0);
  });

  it("labels an add_member audit event without the login email when it is unavailable (TASK-46)", async () => {
    renderAt("/parent/privacy", {
      ...signedInRoutes(),
      [AUDIT]: {
        body: [
          { id: 5, action: "add_member", created_at: "2026-11-09T10:00:00Z", by: "owner@example.test", child_id: null, child_name: null, target_email: null, recording_retention: null },
        ],
      },
    });
    const section = await screen.findByRole("region", { name: "Downloads and deletes" });
    expect(await within(section).findByText(/Added a grown-up, by owner@example.test/)).toBeTruthy();
  });

  it("labels an add_member audit event with the added login's email when available (TASK-46)", async () => {
    renderAt("/parent/privacy", {
      ...signedInRoutes(),
      [AUDIT]: {
        body: [
          { id: 5, action: "add_member", created_at: "2026-11-09T10:00:00Z", by: "owner@example.test", child_id: null, child_name: null, target_email: "added@example.test", recording_retention: null },
        ],
      },
    });
    const section = await screen.findByRole("region", { name: "Downloads and deletes" });
    expect(await within(section).findByText(/Added a grown-up \(added@example.test\), by owner@example.test/)).toBeTruthy();
  });
});

describe("recording tries switch in the child form (TASK-36)", () => {
  it.each([
    ["plain", {}, /record testy's tries/i],
    ["clinical", clinicalTerms(), /record attempts for testy/i],
  ] as const)("is on by default and sends only record_attempts (%s terms)", async (_terms, extra, name) => {
    const { api } = renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      ...extra,
      "PATCH /api/children/{child_id}": ({ body }) => ({ body: child({ ...(body as Partial<Child>) }) }),
    });
    const box = (await screen.findByRole("checkbox", { name })) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    expect(api.callsTo("PATCH /api/children/{child_id}")[0]?.body).toEqual({ record_attempts: false });
  });

  it("shows a child whose tries aren't recorded as off", async () => {
    renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child({ record_attempts: false }) },
    });
    const box = (await screen.findByRole("checkbox", { name: /record testy's tries/i })) as HTMLInputElement;
    expect(box.checked).toBe(false);
  });
});
