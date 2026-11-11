import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Me } from "../api/types";
import type { Handler } from "../test/api";
import { me } from "../test/fixtures";
import { clinicalTerms, DEFAULT_DISPLAY, renderAt, signedInRoutes, storedSettings } from "../test/render";

/** TASK-50: the app intro at first sign-in, remembered on the server, replayable from Settings. */

const ME = "GET /api/auth/me" as const;
const PATCH_ME = "PATCH /api/auth/me" as const;
const PATCH_DISPLAY = "PATCH /api/households/{household_id}/display-settings" as const;
const STEPS = 7;

const fresh: Me = { ...me, intro_seen: false };

/** A PATCH /api/auth/me handler that keeps the flag, like the server. */
function storedMe(start: Me): Handler {
  let stored = { ...start };
  return ({ body }) => {
    stored = { ...stored, ...(body as Partial<Me>) };
    return { body: stored };
  };
}

function firstSignIn(extra = {}) {
  return renderAt("/parent", { ...signedInRoutes(), [ME]: { body: fresh }, [PATCH_ME]: storedMe(fresh), ...extra });
}

const dialog = () => screen.findByRole("dialog", { name: "App intro" });

describe("app intro at first sign-in", () => {
  it("opens over the children page, with focus on its first step, and the page behind is inert", async () => {
    firstSignIn();
    const intro = await dialog();
    const heading = within(intro).getByRole("heading", { name: "Welcome to Sound Sprouts" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(within(intro).getByText(`Step 1 of ${STEPS}`)).toBeTruthy();
    expect(intro.getAttribute("aria-modal")).toBe("true");
    const main = document.querySelector("main.page") as HTMLElement;
    expect(main.hasAttribute("inert")).toBe(true);
    expect(main.getAttribute("aria-hidden")).toBe("true");
    expect((document.querySelector("header.topbar") as HTMLElement).hasAttribute("inert")).toBe(true);
  });

  it("covers the parent areas, kid mode and the Grown-ups gate, with Back and Next", async () => {
    firstSignIn();
    const intro = await dialog();
    expect(within(intro).queryByRole("button", { name: "Back" })).toBeNull();
    const seen: string[] = [];
    for (let i = 1; i <= STEPS; i++) {
      expect(within(intro).getByText(`Step ${i} of ${STEPS}`)).toBeTruthy();
      seen.push(intro.textContent ?? "");
      // Every step can be skipped.
      expect(within(intro).getByRole("button", { name: "Skip intro" })).toBeTruthy();
      if (i < STEPS) fireEvent.click(within(intro).getByRole("button", { name: "Next" }));
    }
    const all = seen.join(" ");
    for (const area of ["Children", "goal", "Mix-ups", "How well others understand", "progress", "Words & pictures", "Privacy", "Settings", "Start practice", "praise"]) {
      expect(all).toContain(area);
    }
    expect(all).toMatch(/tap Grown-ups three times quickly/);
    expect(within(intro).getByRole("button", { name: "Done" })).toBeTruthy();
    fireEvent.click(within(intro).getByRole("button", { name: "Back" }));
    expect(within(intro).getByText(`Step ${STEPS - 1} of ${STEPS}`)).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.tagName).toBe("H2"));
  });

  it("uses the clinical names under clinical terms", async () => {
    firstSignIn(clinicalTerms());
    const intro = await dialog();
    fireEvent.click(within(intro).getByRole("button", { name: "Next" }));
    fireEvent.click(within(intro).getByRole("button", { name: "Next" }));
    expect(within(intro).getByText(/Confusion log/)).toBeTruthy();
    expect(within(intro).getByText(/Intelligibility/)).toBeTruthy();
  });

  it("finishing saves it on the server, closes it and gives focus to the children page", async () => {
    const { api } = firstSignIn();
    const intro = await dialog();
    for (let i = 1; i < STEPS; i++) fireEvent.click(within(intro).getByRole("button", { name: "Next" }));
    fireEvent.click(within(intro).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.callsTo(PATCH_ME).map((c) => c.body)).toEqual([{ intro_seen: true }]);
    const heading = await screen.findByRole("heading", { level: 1, name: "Children" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect((document.querySelector("main.page") as HTMLElement).hasAttribute("inert")).toBe(false);
  });

  it("skipping at any step saves it too", async () => {
    const { api } = firstSignIn();
    const intro = await dialog();
    fireEvent.click(within(intro).getByRole("button", { name: "Next" }));
    fireEvent.click(within(intro).getByRole("button", { name: "Skip intro" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.callsTo(PATCH_ME).map((c) => c.body)).toEqual([{ intro_seen: true }]);
    expect(await screen.findByRole("heading", { level: 1, name: "Children" })).toBeTruthy();
  });

  it("Escape skips it", async () => {
    const { api } = firstSignIn();
    const intro = await dialog();
    fireEvent.keyDown(intro, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.callsTo(PATCH_ME).map((c) => c.body)).toEqual([{ intro_seen: true }]);
  });

  it("stays open with the error when the save fails", async () => {
    firstSignIn({ [PATCH_ME]: { status: 500, body: { detail: "boom" } } });
    const intro = await dialog();
    fireEvent.click(within(intro).getByRole("button", { name: "Skip intro" }));
    expect(await within(intro).findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "App intro" })).toBe(intro);
  });

  it("does not show once seen (another device, or after signing out and in)", async () => {
    renderAt("/parent", signedInRoutes());
    expect(await screen.findByRole("heading", { level: 1, name: "Children" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not show in kid mode", async () => {
    renderAt("/kid/3", { ...signedInRoutes(), [ME]: { body: fresh } });
    expect(await screen.findByRole("button", { name: /let's play/i })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "App intro" })).toBeNull();
  });
});

describe("show the intro again from Settings", () => {
  it("turns the tips back on, opens the intro, and gives focus back to the button after", async () => {
    const { api } = renderAt("/parent/settings", {
      ...signedInRoutes(),
      [PATCH_ME]: storedMe(me),
      "GET /api/households/{household_id}/display-settings": {
        body: { ...DEFAULT_DISPLAY, walkthrough: false, walkthrough_seen: ["scoring"] },
      },
      [PATCH_DISPLAY]: storedSettings({ ...DEFAULT_DISPLAY, walkthrough: false, walkthrough_seen: ["scoring"] }),
    });
    const tips = (await screen.findByRole("checkbox", { name: /show getting-started tips/i })) as HTMLInputElement;
    expect(tips.checked).toBe(false);
    const button = screen.getByRole("button", { name: "Show the intro again" });
    button.focus();
    fireEvent.click(button);

    const intro = await dialog();
    expect(api.callsTo(PATCH_DISPLAY).map((c) => c.body)).toEqual([{ walkthrough: true, walkthrough_seen: [] }]);
    expect(api.callsTo(PATCH_ME).map((c) => c.body)).toEqual([{ intro_seen: false }]);
    expect(within(intro).getByText(`Step 1 of ${STEPS}`)).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.tagName).toBe("H2"));

    fireEvent.click(within(intro).getByRole("button", { name: "Skip intro" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.callsTo(PATCH_ME).map((c) => c.body)).toEqual([{ intro_seen: false }, { intro_seen: true }]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show the intro again" })));
    expect((screen.getByRole("checkbox", { name: /show getting-started tips/i }) as HTMLInputElement).checked).toBe(true);
  });

  it("shows the error and no intro when the reset fails", async () => {
    renderAt("/parent/settings", {
      ...signedInRoutes(),
      [PATCH_DISPLAY]: storedSettings(),
      [PATCH_ME]: { status: 500, body: { detail: "boom" } },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Show the intro again" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
