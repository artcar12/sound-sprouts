import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { navigate } from "../router";
import type { Reply } from "../test/api";
import { me } from "../test/fixtures";
import { DEFAULT_DISPLAY, displaySettings, renderAt, signedInRoutes, storedSettings } from "../test/render";

/**
 * TASK-35.2: the household's look (SPEC 3.2, SPEC 6 style key). HouseholdProvider puts the
 * chosen style on <html data-style>, which switches the :root[data-style] token block in
 * styles.css; the Settings screen picks it.
 */

const SETTINGS = "GET /api/households/{household_id}/display-settings" as const;
const PATCH = "PATCH /api/households/{household_id}/display-settings" as const;

const rootStyle = () => document.documentElement.getAttribute("data-style");

describe("data-style on the root element", () => {
  it("is set from the household's style when the settings load", async () => {
    renderAt("/parent", { ...signedInRoutes(), ...displaySettings({ style: "calm" }) });
    await screen.findByRole("navigation", { name: "Parent" });
    // The attribute is set in an effect, which can run just after the first paint.
    await waitFor(() => expect(rootStyle()).toBe("calm"));
  });

  it("is soft by default", async () => {
    renderAt("/parent", signedInRoutes());
    await screen.findByRole("navigation", { name: "Parent" });
    // The attribute is set in an effect, which can run just after the first paint.
    await waitFor(() => expect(rootStyle()).toBe("soft"));
  });

  it("is removed when the household provider unmounts (sign-out shows soft)", async () => {
    const { unmount } = renderAt("/parent", { ...signedInRoutes(), ...displaySettings({ style: "playful" }) });
    await screen.findByRole("navigation", { name: "Parent" });
    // The attribute is set in an effect, which can run just after the first paint.
    await waitFor(() => expect(rootStyle()).toBe("playful"));
    unmount();
    expect(rootStyle()).toBeNull();
  });

  it("is removed on sign-out", async () => {
    renderAt("/parent", { ...signedInRoutes(), ...displaySettings({ style: "plain" }), "POST /api/auth/logout": { status: 204 } });
    await screen.findByRole("navigation", { name: "Parent" });
    // The attribute is set in an effect, which can run just after the first paint.
    await waitFor(() => expect(rootStyle()).toBe("plain"));
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(rootStyle()).toBeNull());
  });

  it("keeps the previous household's style while a switched-to household's settings load (TASK-43)", async () => {
    let release: (reply: Reply) => void = () => {};
    const pending = new Promise<Reply>((resolve) => {
      release = resolve;
    });
    const { api } = renderAt("/parent", {
      ...signedInRoutes(),
      "GET /api/auth/me": { body: { ...me, households: [...me.households, { id: 8, name: "Other Household", role: "member" }] } },
      [SETTINGS]: ({ params }) => (params.household_id === "8" ? pending : { body: { ...DEFAULT_DISPLAY, style: "calm" } }),
    });
    await screen.findByRole("navigation", { name: "Parent" });
    await waitFor(() => expect(rootStyle()).toBe("calm"));

    fireEvent.change(screen.getByRole("combobox", { name: "Household" }), { target: { value: "8" } });
    await waitFor(() => expect(api.callsTo(SETTINGS).map((c) => c.params.household_id)).toEqual(["7", "8"]));
    // Loading: the old look stays on <html>, so the loading line does not flash in soft.
    expect(rootStyle()).toBe("calm");

    await act(async () => release({ body: { ...DEFAULT_DISPLAY, style: "playful" } }));
    await waitFor(() => expect(rootStyle()).toBe("playful"));
  });

  it("drops the previous household's style when a switched-to household's settings fail to load (TASK-43)", async () => {
    let otherCalls = 0;
    const { api } = renderAt("/parent", {
      ...signedInRoutes(),
      "GET /api/auth/me": { body: { ...me, households: [...me.households, { id: 8, name: "Other Household", role: "member" }] } },
      [SETTINGS]: ({ params }) => {
        if (params.household_id !== "8") return { body: { ...DEFAULT_DISPLAY, style: "calm" } };
        otherCalls += 1;
        return otherCalls === 1 ? { status: 500, body: { detail: "Database is locked" } } : { body: { ...DEFAULT_DISPLAY, style: "playful" } };
      },
    });
    await screen.findByRole("navigation", { name: "Parent" });
    await waitFor(() => expect(rootStyle()).toBe("calm"));

    fireEvent.change(screen.getByRole("combobox", { name: "Household" }), { target: { value: "8" } });
    // The error screen belongs to the new household, whose look is unknown: soft, not the old calm.
    expect((await screen.findByRole("alert")).textContent).toMatch(/Database is locked/);
    await waitFor(() => expect(rootStyle()).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(rootStyle()).toBe("playful"));
    expect(api.callsTo(SETTINGS).map((c) => c.params.household_id)).toEqual(["7", "8", "8"]);
  });

  it("keeps the household's style when only the reference fails to load", async () => {
    renderAt("/parent", { ...signedInRoutes(), ...displaySettings({ style: "calm" }), "GET /api/reference": { status: 500, body: { detail: "Database is locked" } } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Database is locked/);
    await waitFor(() => expect(rootStyle()).toBe("calm"));
  });
});

describe("Look picker in Settings", () => {
  it("offers the four styles, each with a hint, and reflects the stored one", async () => {
    renderAt("/parent/settings", { ...signedInRoutes(), ...displaySettings({ style: "calm" }) });
    const look = await screen.findByRole("group", { name: "Look" });
    const radios = within(look).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => r.value)).toEqual(["soft", "playful", "calm", "plain"]);
    expect(radios.filter((r) => r.checked).map((r) => r.value)).toEqual(["calm"]);
    for (const name of [/^Soft/, /^Playful/, /^Calm/, /^Plain/]) expect(within(look).getByRole("radio", { name })).toBeTruthy();
    for (const label of look.querySelectorAll("label")) expect(label.querySelector(".hint")?.textContent).toBeTruthy();
  });

  it("PATCHes {style} and restyles at once, without reloading", async () => {
    const { api } = renderAt("/parent/settings", { ...signedInRoutes(), [PATCH]: storedSettings() });
    const look = await screen.findByRole("group", { name: "Look" });
    await waitFor(() => expect(rootStyle()).toBe("soft"));
    fireEvent.click(within(look).getByRole("radio", { name: /^Playful/ }));
    await waitFor(() => expect(api.callsTo(PATCH)).toHaveLength(1));
    expect(api.callsTo(PATCH)[0]?.body).toEqual({ style: "playful" });
    await waitFor(() => expect(rootStyle()).toBe("playful"));
    expect((within(look).getByRole("radio", { name: /^Playful/ }) as HTMLInputElement).checked).toBe(true);

    // Other screens keep it, and the settings are not fetched again.
    act(() => navigate("/parent"));
    await screen.findByRole("heading", { name: "Children" });
    await waitFor(() => expect(rootStyle()).toBe("playful"));
    expect(api.callsTo(SETTINGS)).toHaveLength(1);

    act(() => navigate("/parent/settings"));
    fireEvent.click(within(await screen.findByRole("group", { name: "Look" })).getByRole("radio", { name: /^Plain/ }));
    await waitFor(() => expect(rootStyle()).toBe("plain"));
    expect(api.callsTo(PATCH)[1]?.body).toEqual({ style: "plain" });
  });

  it("keeps the old style and says so when saving fails", async () => {
    renderAt("/parent/settings", { ...signedInRoutes(), [PATCH]: { status: 500, body: { detail: "Database is locked" } } });
    const look = await screen.findByRole("group", { name: "Look" });
    fireEvent.click(within(look).getByRole("radio", { name: /^Calm/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Database is locked/);
    expect(rootStyle()).toBe("soft");
    expect((within(look).getByRole("radio", { name: /^Soft/ }) as HTMLInputElement).checked).toBe(true);
  });
});
