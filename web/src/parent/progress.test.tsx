import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { target } from "../test/fixtures";
import { renderAt, signedInRoutes } from "../test/render";

/** TASK-12: each active target's card says where it stands with its scheduler (SPEC 11). */

const ACC = { window_attempts: 20, in_turn: null, cycle: null };
const CYC = { needs_more: null, window_attempts: null, accuracy: null };

async function cards(targets: ReturnType<typeof target>[]): Promise<HTMLElement> {
  renderAt("/parent/children/3", {
    ...signedInRoutes(),
    "GET /api/children/{child_id}/targets": { body: targets },
  });
  const section = await screen.findByRole("region", { name: "Targets" });
  await waitFor(() => expect(within(section).getAllByRole("listitem")).toHaveLength(targets.length));
  return section;
}

describe("child page: target progress", () => {
  it("shows needs N more tries until the window fills, then how often it was right", async () => {
    const section = await cards([
      target({ id: 21, progress: { ...ACC, needs_more: 15, accuracy: 0.7 } }),
      target({ id: 22, progress: { ...ACC, needs_more: 1, accuracy: 1 } }),
      target({ id: 23, progress: { ...ACC, needs_more: 0, accuracy: 0.85 } }),
    ]);
    const [a, b, c] = within(section).getAllByRole("listitem");
    expect(a?.textContent).toContain("Needs 15 more tries before the app can suggest a level change.");
    expect(b?.textContent).toContain("Needs 1 more try before");
    expect(c?.textContent).toContain("85% right over the last 20 tries.");
    expect(c?.textContent).not.toContain("more tr");
  });

  it("says whose turn it is under Cycles, and nothing for the others", async () => {
    const section = await cards([
      target({ id: 21, progress: { ...CYC, in_turn: true, cycle: 2 } }),
      target({ id: 22, progress: { ...CYC, in_turn: false, cycle: 2 } }),
    ]);
    const [a, b] = within(section).getAllByRole("listitem");
    expect(a?.textContent).toContain("Practising now (round 2).");
    expect(b?.textContent).not.toContain("Practising now");
  });

  it("shows nothing without progress, or for a learned target", async () => {
    const section = await cards([
      target({ id: 21 }),
      target({ id: 22, status: "mastered", progress: { ...ACC, needs_more: 4, accuracy: null } }),
    ]);
    expect(section.textContent).not.toMatch(/more tr|Practising now|right over/);
  });
});
