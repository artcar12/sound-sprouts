import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { navigate } from "../router";
import { goal } from "../test/fixtures";
import { DEFAULT_DISPLAY, renderAt, signedInRoutes, storedSettings, walkthroughOff } from "../test/render";

/** TASK-32.1: the next-step prompts on the child page and the goal review, and their tips. */

const GOALS = "GET /api/children/{child_id}/goals" as const;
const PATCH = "PATCH /api/households/{household_id}/display-settings" as const;

const MAKE_GOAL_TIP = /a goal tells the app which sounds to practice/i;
const APPROVE_TIP = /your goal is still a draft/i;
const START_TIP = /practice picks from the sounds and words you approved/i;

const approved = (overrides = {}) =>
  goal({ status: "approved", approved_at: "2026-11-02T10:00:00Z", target_ids: [5], ...overrides });

function startPractice(): HTMLElement {
  const head = document.querySelector(".page-head") as HTMLElement;
  return within(head).getByRole("link", { name: "Start practice" });
}

/** Practice can't run yet: the page head names the step instead of Start practice (TASK-63). */
function headStep(name: string): HTMLElement {
  const head = document.querySelector(".page-head") as HTMLElement;
  expect(within(head).queryByRole("link", { name: "Start practice" })).toBeNull();
  return within(head).getByRole("link", { name });
}

describe("child page next step", () => {
  it("with no goal, says to make one, offers the three ways in plain words, and the head names the step, not Start practice", async () => {
    renderAt("/parent/children/3", signedInRoutes());
    const panel = await screen.findByRole("region", { name: "Next step" });
    expect(within(panel).getByRole("heading", { name: "Next: make a goal" })).toBeTruthy();
    // TASK-68: written goals from a speech therapist, a known sound, or not sure yet.
    const links = within(panel).getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["We have written goals from a speech therapist", "/parent/children/3/goals/paste"],
      ["I know which sound to work on", "/parent/children/3/goals/new"],
      ["I'm not sure yet", "/parent/children/3/confusion"],
    ]);
    expect(within(panel).getByText(/paste them in/i)).toBeTruthy();
    expect(within(panel).getByText(/choose the sound/i)).toBeTruthy();
    expect(within(panel).getByText(/write down words that come out wrong/i)).toBeTruthy();
    // No clinical words in the paths.
    expect(panel.textContent).not.toMatch(/SLP|lists/);
    expect(within(panel).getByText(MAKE_GOAL_TIP)).toBeTruthy();
    expect(headStep("Make a goal to start practice").getAttribute("href")).toBe("/parent/children/3/goals/new");
  });

  it.each([
    ["We have written goals from a speech therapist", "/parent/children/3/goals/paste"],
    ["I know which sound to work on", "/parent/children/3/goals/new"],
    ["I'm not sure yet", "/parent/children/3/confusion"],
  ])("the %s path goes straight to its screen", async (name, path) => {
    renderAt("/parent/children/3", signedInRoutes());
    const panel = await screen.findByRole("region", { name: "Next step" });
    fireEvent.click(within(panel).getByRole("link", { name }));
    await waitFor(() => expect(window.location.pathname).toBe(path));
  });

  it("with only drafts, says to check and approve the newest one", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      [GOALS]: {
        body: [
          goal({ id: 11, created_at: "2026-11-01T10:00:00Z" }),
          goal({ id: 13, status: "archived", created_at: "2026-11-03T10:00:00Z" }),
          goal({ id: 12, created_at: "2026-11-02T10:00:00Z" }),
        ],
      },
    });
    const panel = await screen.findByRole("region", { name: "Next step" });
    expect(within(panel).getByRole("heading", { name: "Next: check and approve the goal" })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Check the goal" }).getAttribute("href")).toBe("/parent/goals/12");
    expect(within(panel).getByText(APPROVE_TIP)).toBeTruthy();
    expect(within(panel).queryByRole("link", { name: "I know which sound to work on" })).toBeNull();
    expect(headStep("Check the draft goal to start practice").getAttribute("href")).toBe("/parent/goals/12");
  });

  it("with an approved goal and no draft, shows no panel and Start practice is primary again", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      [GOALS]: { body: [approved({ id: 10 }), goal({ id: 12, status: "archived" })] },
    });
    expect(await screen.findByRole("heading", { name: "Goals" })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByRole("link", { name: /from your slp/i })).toHaveLength(1));
    expect(screen.queryByRole("region", { name: "Next step" })).toBeNull();
    expect(startPractice().className).toMatch(/primary/);
  });

  it("with a later draft beside an approved goal, says to check and approve it, and Start practice stays primary (TASK-52)", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      [GOALS]: { body: [approved({ id: 10 }), goal({ id: 12, created_at: "2026-11-05T10:00:00Z" })] },
    });
    const panel = await screen.findByRole("region", { name: "Next step" });
    expect(within(panel).getByRole("heading", { name: "Next: check and approve the goal" })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Check the goal" }).getAttribute("href")).toBe("/parent/goals/12");
    expect(within(panel).queryByRole("link", { name: "Pick from lists" })).toBeNull();
    expect(startPractice().className).toMatch(/primary/);
  });
});

describe("goal review start-practice prompt", () => {
  it("shows after Approve, linking to kid mode for the goal's child", async () => {
    const { api } = renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      "GET /api/goals/{goal_id}": { body: goal() },
      "POST /api/goals/{goal_id}/approve": { body: approved() },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Approve and add to practice" }));
    await waitFor(() => expect(api.callsTo("POST /api/goals/{goal_id}/approve")).toHaveLength(1));
    const prompt = await screen.findByRole("region", { name: "Next step" });
    expect(within(prompt).getByText(/approved\. 1 target is now in practice/i)).toBeTruthy();
    expect(within(prompt).getByRole("heading", { name: "Next: start practice" })).toBeTruthy();
    expect(within(prompt).getByRole("link", { name: "Start practice" }).getAttribute("href")).toBe("/kid/3");
    expect(within(prompt).getByText(START_TIP)).toBeTruthy();
  });

  it("shows on an approved goal opened later", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: approved({ child_id: 4 }) } });
    const prompt = await screen.findByRole("region", { name: "Next step" });
    expect(within(prompt).getByRole("link", { name: "Start practice" }).getAttribute("href")).toBe("/kid/4");
  });

  it("does not show on a draft", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal() } });
    expect(await screen.findByRole("button", { name: "Approve and add to practice" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Next step" })).toBeNull();
  });
});

describe("getting-started tips", () => {
  it("are hidden with the setting off, while the prompts and links stay", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), ...walkthroughOff() });
    const panel = await screen.findByRole("region", { name: "Next step" });
    expect(within(panel).getByRole("heading", { name: "Next: make a goal" })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "I know which sound to work on" })).toBeTruthy();
    expect(screen.queryByText(MAKE_GOAL_TIP)).toBeNull();
    expect(screen.queryByRole("button", { name: "Hide tips" })).toBeNull();
    expect(headStep("Make a goal to start practice")).toBeTruthy();
  });

  it("are hidden on the goal review with the setting off, while the prompt stays", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), ...walkthroughOff(), "GET /api/goals/{goal_id}": { body: approved() } });
    const prompt = await screen.findByRole("region", { name: "Next step" });
    expect(within(prompt).getByRole("link", { name: "Start practice" })).toBeTruthy();
    expect(screen.queryByText(START_TIP)).toBeNull();
  });

  it("Hide tips saves the setting and hides every tip at once", async () => {
    const { api } = renderAt("/parent/children/3", {
      ...signedInRoutes(),
      [PATCH]: storedSettings(),
      "GET /api/goals/{goal_id}": { body: approved() },
    });
    const panel = await screen.findByRole("region", { name: "Next step" });
    expect(within(panel).getByText(MAKE_GOAL_TIP)).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Hide tips" }));
    await waitFor(() => expect(api.callsTo(PATCH)).toHaveLength(1));
    expect(api.callsTo(PATCH)[0]?.body).toEqual({ walkthrough: false });
    await waitFor(() => expect(screen.queryByText(MAKE_GOAL_TIP)).toBeNull());
    // The prompt itself stays.
    expect(within(panel).getByRole("heading", { name: "Next: make a goal" })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "We have written goals from a speech therapist" })).toBeTruthy();

    // Another screen, without a reload: its tip is gone too.
    act(() => navigate("/parent/goals/11"));
    const prompt = await screen.findByRole("region", { name: "Next step" });
    expect(within(prompt).getByRole("link", { name: "Start practice" })).toBeTruthy();
    expect(screen.queryByText(START_TIP)).toBeNull();
  });

  it("Hide tips shows an error and keeps the tip when saving fails", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), [PATCH]: { status: 500, body: { detail: "Database is locked" } } });
    const panel = await screen.findByRole("region", { name: "Next step" });
    fireEvent.click(within(panel).getByRole("button", { name: "Hide tips" }));
    expect((await within(panel).findByRole("alert")).textContent).toMatch(/Database is locked/);
    expect(within(panel).getByText(MAKE_GOAL_TIP)).toBeTruthy();
  });
});

describe("settings: getting-started tips", () => {
  it("turning them on saves walkthrough true and clears the seen list, and the tips come back", async () => {
    const { api } = renderAt("/parent/settings", {
      ...signedInRoutes(),
      ...walkthroughOff(),
      [PATCH]: storedSettings({ ...DEFAULT_DISPLAY, walkthrough: false, walkthrough_seen: ["scoring"] }),
    });
    const box = (await screen.findByRole("checkbox", { name: /show getting-started tips/i })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(api.callsTo(PATCH)).toHaveLength(1));
    expect(api.callsTo(PATCH)[0]?.body).toEqual({ walkthrough: true, walkthrough_seen: [] });
    await waitFor(() => expect(box.checked).toBe(true));

    act(() => navigate("/parent/children/3"));
    expect(await screen.findByText(MAKE_GOAL_TIP)).toBeTruthy();
  });

  it("turning them off saves walkthrough false only", async () => {
    const { api } = renderAt("/parent/settings", { ...signedInRoutes(), [PATCH]: storedSettings() });
    const box = (await screen.findByRole("checkbox", { name: /show getting-started tips/i })) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(api.callsTo(PATCH)).toHaveLength(1));
    expect(api.callsTo(PATCH)[0]?.body).toEqual({ walkthrough: false });
    await waitFor(() => expect(box.checked).toBe(false));
  });
});
