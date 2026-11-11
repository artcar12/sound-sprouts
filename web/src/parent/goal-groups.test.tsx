import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { goal } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

/** TASK-52: the child page keeps draft goals and approved ones apart. */

const GOALS = "GET /api/children/{child_id}/goals" as const;

const approved = (overrides = {}) =>
  goal({ status: "approved", approved_at: "2026-11-02T10:00:00Z", target_ids: [5], ...overrides });

const mixed = [
  approved({ id: 10, source: "lists", created_at: "2026-11-01T10:00:00Z" }),
  goal({ id: 11, status: "archived", created_at: "2026-11-02T10:00:00Z" }),
  goal({ id: 12, created_at: "2026-11-03T10:00:00Z" }),
  goal({ id: 13, source: "lists", created_at: "2026-11-04T10:00:00Z" }),
];

function goalLinks(group: HTMLElement): string[] {
  return within(group)
    .getAllByRole("link")
    .map((a) => a.getAttribute("href") ?? "");
}

describe.each([
  ["everyday words", {}],
  ["clinical terms", clinicalTerms()],
])("child page goal groups (%s)", (_name, terms) => {
  it("lists drafts as waiting for review, not practiced yet, apart from the goals added to practice", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), ...terms, [GOALS]: { body: mixed } });
    const drafts = await screen.findByRole("region", { name: "Waiting for your review" });
    const inPractice = screen.getByRole("region", { name: "Added to practice" });

    // Newest first in each group; the archived goal is in neither.
    expect(goalLinks(drafts)).toEqual(["/parent/goals/13", "/parent/goals/12"]);
    expect(goalLinks(inPractice)).toEqual(["/parent/goals/10"]);
    expect(within(drafts).getByText(/drafts are not practiced yet/i)).toBeTruthy();
    for (const item of within(drafts).getAllByRole("listitem")) {
      expect(item.textContent).toMatch(/not practiced yet/);
    }
    expect(inPractice.textContent).not.toMatch(/not practiced yet/);
    expect(screen.queryByRole("region", { name: "Old goals" })).toBeNull();
  });

  it("shows old goals as their own group behind the toggle", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), ...terms, [GOALS]: { body: mixed } });
    fireEvent.click(await screen.findByRole("button", { name: "Show 1 old goals" }));
    const old = screen.getByRole("region", { name: "Old goals" });
    expect(goalLinks(old)).toEqual(["/parent/goals/11"]);
    expect(goalLinks(screen.getByRole("region", { name: "Waiting for your review" }))).toHaveLength(2);
  });
});

describe("child page goal groups when one is empty", () => {
  it("leaves out the drafts group with no draft", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), [GOALS]: { body: [approved({ id: 10 })] } });
    expect(await screen.findByRole("region", { name: "Added to practice" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Waiting for your review" })).toBeNull();
  });

  it("leaves out the practice group with only drafts", async () => {
    renderAt("/parent/children/3", { ...signedInRoutes(), [GOALS]: { body: [goal({ id: 12 })] } });
    expect(await screen.findByRole("region", { name: "Waiting for your review" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Added to practice" })).toBeNull();
  });

  it("says no goals yet with none", async () => {
    renderAt("/parent/children/3", signedInRoutes());
    expect(await screen.findByText("No goals yet.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Waiting for your review" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Added to practice" })).toBeNull();
  });
});
