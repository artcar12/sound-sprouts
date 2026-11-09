import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { me } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

/**
 * TASK-22 (SPEC 17, 18): export and delete per child and per household, the recording
 * retention control, and the draft privacy policy and terms pages with their links.
 */

const DELETE_HH = "DELETE /api/households/{household_id}" as const;
const RETENTION = "GET /api/households/{household_id}/retention" as const;
const PATCH_RETENTION = "PATCH /api/households/{household_id}/retention" as const;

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
    expect(go.disabled).toBe(true);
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
