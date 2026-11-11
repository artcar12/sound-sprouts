import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { navigate } from "../router";
import { goal } from "../test/fixtures";
import { badgesOn, DEFAULT_DISPLAY, renderAt, signedInRoutes } from "../test/render";

/** TASK-31: review badges follow the household display settings, off by default. */

const SETTINGS = "GET /api/households/{household_id}/display-settings" as const;
const PATCH = "PATCH /api/households/{household_id}/display-settings" as const;

describe("review badges", () => {
  it("are hidden by default", async () => {
    const { api } = renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal() } });
    const target = await screen.findByRole("article", { name: /“k” at the start/i });
    // The flag text is there; its review label is not.
    expect(within(target).getByText(/past the usual age/i)).toBeTruthy();
    expect(screen.queryByText("Unreviewed")).toBeNull();
    expect(screen.queryByText("SLP changed")).toBeNull();
    expect(api.callsTo(SETTINGS)).toHaveLength(1);
    expect(api.callsTo(SETTINGS)[0]?.params).toEqual({ household_id: "7" });
  });

  it("show as before when the setting is on", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), ...badgesOn(), "GET /api/goals/{goal_id}": { body: goal() } });
    const target = await screen.findByRole("article", { name: /“k” at the start/i });
    expect(within(target).getAllByText("Unreviewed").length).toBeGreaterThanOrEqual(2);
  });
});

describe("settings screen", () => {
  it("is in the parent navigation", async () => {
    renderAt("/parent", signedInRoutes());
    const nav = await screen.findByRole("navigation", { name: "Parent" });
    fireEvent.click(within(nav).getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeTruthy();
    expect(window.location.pathname).toBe("/parent/settings");
  });

  it("turns the badges on and applies it at once, without reloading", async () => {
    let stored = false;
    const { api } = renderAt("/parent/settings", {
      ...signedInRoutes(),
      [PATCH]: ({ body }) => {
        stored = (body as { show_review_badges: boolean }).show_review_badges;
        return { body: { ...DEFAULT_DISPLAY, show_review_badges: stored } };
      },
      "GET /api/goals/{goal_id}": { body: goal() },
    });
    const toggle = (await screen.findByRole("checkbox", { name: /show slp review labels/i })) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(api.callsTo(PATCH)).toHaveLength(1));
    expect(api.callsTo(PATCH)[0]?.body).toEqual({ show_review_badges: true });
    await waitFor(() => expect(toggle.checked).toBe(true));

    // Client-side navigation: the new value is used, the settings are not fetched again.
    act(() => navigate("/parent/goals/11"));
    const target = await screen.findByRole("article", { name: /“k” at the start/i });
    expect(within(target).getAllByText("Unreviewed").length).toBeGreaterThanOrEqual(2);
    expect(api.callsTo(SETTINGS)).toHaveLength(1);

    // And off again.
    act(() => navigate("/parent/settings"));
    const again = (await screen.findByRole("checkbox", { name: /show slp review labels/i })) as HTMLInputElement;
    expect(again.checked).toBe(true);
    fireEvent.click(again);
    await waitFor(() => expect(again.checked).toBe(false));
    expect(stored).toBe(false);
    act(() => navigate("/parent/goals/11"));
    await screen.findByRole("article", { name: /“k” at the start/i });
    expect(screen.queryByText("Unreviewed")).toBeNull();
    expect(api.callsTo(SETTINGS)).toHaveLength(1);
  });

  it("keeps the old value and says so when saving fails", async () => {
    renderAt("/parent/settings", {
      ...signedInRoutes(),
      [PATCH]: { status: 500, body: { detail: "Database is locked" } },
    });
    const toggle = (await screen.findByRole("checkbox", { name: /show slp review labels/i })) as HTMLInputElement;
    fireEvent.click(toggle);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Database is locked/);
    expect(toggle.checked).toBe(false);
  });
});

describe("settings say each change was saved (TASK-59)", () => {
  it("shows Saved next to the control that changed, and moves with the next change", async () => {
    renderAt("/parent/settings", {
      ...signedInRoutes(),
      [PATCH]: ({ body }) => ({ body: { ...DEFAULT_DISPLAY, ...(body as object) } }),
    });
    const toggle = await screen.findByRole("checkbox", { name: /show slp review labels/i });
    // Nothing said before a change.
    expect(screen.queryByText("Saved.")).toBeNull();
    fireEvent.click(toggle);
    const saved = await screen.findByText("Saved.");
    expect(saved.getAttribute("role")).toBe("status");
    // It sits right after the badges control, not the look picker.
    expect(toggle.closest("label")?.nextElementSibling).toBe(saved);

    const look = screen.getByRole("group", { name: "Look" });
    fireEvent.click(within(look).getByRole("radio", { name: /calm/i }));
    await waitFor(() => expect(within(look).getByText("Saved.")).toBeTruthy());
    expect(screen.getAllByText("Saved.")).toHaveLength(1);
  });

  it("shows the error next to the control that failed, with no Saved", async () => {
    renderAt("/parent/settings", {
      ...signedInRoutes(),
      [PATCH]: { status: 500, body: { detail: "Database is locked" } },
    });
    const terms = await screen.findByRole("group", { name: "Names for sounds and patterns" });
    fireEvent.click(within(terms).getByRole("radio", { name: "Clinical terms" }));
    const alert = await within(terms).findByRole("alert");
    expect(alert.textContent).toMatch(/Database is locked/);
    expect(screen.queryByText("Saved.")).toBeNull();
    expect((within(terms).getByRole("radio", { name: "Everyday words" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("loading the display settings", () => {
  it("offers a retry when they can't be loaded", async () => {
    let fail = true;
    renderAt("/parent", {
      ...signedInRoutes(),
      [SETTINGS]: () => (fail ? { status: 500 } : { body: DEFAULT_DISPLAY }),
    });
    expect((await screen.findByRole("alert")).textContent).toMatch(/settings/i);
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("navigation", { name: "Parent" })).toBeTruthy();
  });
});
