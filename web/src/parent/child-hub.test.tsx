import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { child, goal } from "../test/fixtures";
import { renderAt, signedInRoutes } from "../test/render";

/** TASK-65: the child page as a daily hub, actions first and the practice setup folded away. */

const GOALS = "GET /api/children/{child_id}/goals" as const;
const CHILD = "GET /api/children/{child_id}" as const;

const approved = (overrides = {}) =>
  goal({ status: "approved", approved_at: "2026-11-02T10:00:00Z", target_ids: [5], ...overrides });

/** True when `a` comes before `b` in document order, which is also the reading and tab order. */
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

async function quickActions(): Promise<HTMLElement> {
  // Generous: the first render of a file is slow on a loaded machine.
  return screen.findByRole("navigation", { name: "Quick actions" }, { timeout: 5000 });
}

describe("child page quick actions", () => {
  it("come right under the name: Start practice, Log a mix-up, Review drafts, See progress, in that order", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), [GOALS]: { body: [approved({ id: 10 }), goal({ id: 12 })] } });
    const nav = await quickActions();
    await waitFor(() => expect(within(nav).getAllByRole("link")).toHaveLength(3));
    const head = document.querySelector(".page-head") as HTMLElement;
    const start = within(head).getByRole("link", { name: "Start practice" });
    const names = within(nav)
      .getAllByRole("link")
      .map((a) => a.textContent);
    expect(names).toEqual(["Log a mix-up", "Review drafts (1)", "See progress"]);
    expect(before(start, nav)).toBe(true);
    expect(within(nav).getByRole("link", { name: "Log a mix-up" }).getAttribute("href")).toBe("/parent/children/3/confusion");
    expect(within(nav).getByRole("link", { name: "See progress" }).getAttribute("href")).toBe("/parent/children/3/progress");
  });

  it("put the actions, then what is practised, then the setup, then the goals and the logs", async () => {
    renderAt("/parent/children/3", signedInRoutes());
    const nav = await quickActions();
    const targets = await screen.findByRole("region", { name: "Targets" });
    const setup = screen.getByRole("region", { name: "Practice setup" });
    const goals = screen.getByRole("region", { name: "Goals" });
    const mixUps = screen.getByRole("region", { name: "Mix-ups" });
    expect(before(nav, targets)).toBe(true);
    expect(before(targets, setup)).toBe(true);
    expect(before(setup, goals)).toBe(true);
    expect(before(goals, mixUps)).toBe(true);
  });

  it("count only drafts, and one draft opens that goal", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      [GOALS]: { body: [approved({ id: 10 }), goal({ id: 12 }), goal({ id: 13, status: "archived" })] },
    });
    const nav = await quickActions();
    const link = await within(nav).findByRole("link", { name: "Review drafts (1)" });
    expect(link.getAttribute("href")).toBe("/parent/goals/12");
  });

  it("with several drafts, jump to the goals section with the count", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      [GOALS]: { body: [goal({ id: 11 }), goal({ id: 12 }), goal({ id: 14 }), approved({ id: 10 })] },
    });
    const nav = await quickActions();
    const link = await within(nav).findByRole("link", { name: "Review drafts (3)" });
    const anchor = link.getAttribute("href") ?? "";
    expect(anchor).toMatch(/^#/);
    const section = document.getElementById(anchor.slice(1)) as HTMLElement;
    expect(within(section).getByRole("region", { name: "Goals" })).toBeTruthy();
  });

  it("leave Review drafts out when there is nothing to review", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), [GOALS]: { body: [approved({ id: 10 })] } });
    await screen.findByRole("link", { name: /from your slp/i });
    const nav = await quickActions();
    expect(within(nav).queryByRole("link", { name: /Review drafts/ })).toBeNull();
    expect(within(nav).getAllByRole("link")).toHaveLength(2);
  });
});

describe("practice setup", () => {
  it("is folded by default, with the approach and settings source still named", async () => {
    renderAt("/parent/children/3", signedInRoutes());
    const setup = await screen.findByRole("region", { name: "Practice setup" });
    const details = setup.querySelector("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(setup.querySelector(":scope > .hint")?.textContent).toMatch(/Approach: One sound at a time\s*· The usual settings/);
    // The two panels live inside the fold.
    expect(details.contains(within(setup).getByRole("region", { name: "Practice settings" }))).toBe(true);
    expect(details.contains(within(setup).getByRole("region", { name: "Approach" }))).toBe(true);
    fireEvent.click(within(details).getByText("Settings and approach"));
    await waitFor(() => expect(details.open).toBe(true));
  });

  it("keeps an age-band warning visible while folded", async () => {
    const moved = child({
      settings_moved_from: { session_minutes: [3, 5], attempt_goal: [10, 20], show_text: false, reward_every: 3, visual_complexity: "simple", listening_items: 6 },
    });
    renderAt("/parent/children/3", { ...signedInRoutes(), [CHILD]: { body: moved } });
    const setup = await screen.findByRole("region", { name: "Practice setup" });
    const details = setup.querySelector("details") as HTMLDetailsElement;
    const notice = within(setup).getByRole("region", { name: /settings changed for a new age group/i });
    expect(details.open).toBe(false);
    expect(details.contains(notice)).toBe(false);
    expect(within(notice).getByRole("button", { name: "OK" })).toBeTruthy();
  });

  it("keeps a new-defaults offer visible while folded", async () => {
    const offer = { session_minutes: [5, 10] as [number, number], attempt_goal: [30, 50] as [number, number], show_text: false, reward_every: 5, visual_complexity: "game" as const, listening_items: 8 };
    const custom = child({ age_months: 60, settings_source: "custom", band_offer: offer });
    renderAt("/parent/children/3", { ...signedInRoutes(), [CHILD]: { body: custom } });
    const setup = await screen.findByRole("region", { name: "Practice setup" });
    const details = setup.querySelector("details") as HTMLDetailsElement;
    const banner = within(setup).getByRole("region", { name: /usual settings for a new age group/i });
    expect(details.contains(banner)).toBe(false);
    expect(within(banner).getByRole("button", { name: "Keep my settings" })).toBeTruthy();
  });
});
