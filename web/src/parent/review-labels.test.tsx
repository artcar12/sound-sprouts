import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { child } from "../test/fixtures";
import { badgesOn, clinicalTerms, displaySettings, renderAt, signedInRoutes } from "../test/render";

/**
 * TASK-31 review round 1: the "(unreviewed)" suffix on dropdown options is a review label too,
 * so it follows the household's show_review_badges setting like ReviewBadge (SPEC 5, AC #3).
 * Fixtures: approach traditional, phoneme k and process fronting are unreviewed.
 */

type Routes = ReturnType<typeof signedInRoutes>;

function optionText(select: HTMLElement, value: string): string {
  return (select.querySelector(`option[value="${value}"]`) as HTMLOptionElement).textContent ?? "";
}

async function childFormApproach(extra: Routes) {
  renderAt("/parent/children/new", { ...signedInRoutes(), ...extra });
  return optionText(await screen.findByLabelText("Approach"), "traditional");
}

async function goalFromListsSound(extra: Routes) {
  renderAt("/parent/children/3/goals/new", { ...signedInRoutes(), ...extra });
  const kind = await screen.findByLabelText("What to practise");
  fireEvent.change(kind, { target: { value: "sound_position" } });
  return optionText(screen.getByLabelText("Sound"), "k");
}

async function goalFromListsPattern(extra: Routes) {
  // Minimal pairs takes the pattern kind.
  const mp = { id: "minimal_pairs", name: "Minimal pairs", plain_name: "Word pairs (key and tea)", review_status: "reviewed" as const };
  renderAt("/parent/children/3/goals/new", {
    ...signedInRoutes(),
    "GET /api/children/{child_id}": { body: child({ approach: mp }) },
    "GET /api/children": { body: [child({ approach: mp })] },
    ...extra,
  });
  const kind = await screen.findByLabelText("What to practise");
  fireEvent.change(kind, { target: { value: "pattern" } });
  return optionText(screen.getByLabelText("Sound pattern"), "fronting");
}

async function approachChangeOption(extra: Routes) {
  // On minimal pairs, the switch list offers traditional (unreviewed).
  const mp = { id: "minimal_pairs", name: "Minimal pairs", plain_name: "Word pairs (key and tea)", review_status: "reviewed" as const };
  renderAt("/parent/children/3", {
    ...signedInRoutes(),
    "GET /api/children/{child_id}": { body: child({ approach: mp }) },
    "GET /api/children": { body: [child({ approach: mp })] },
    ...extra,
  });
  const section = await screen.findByRole("region", { name: "Approach" });
  return optionText(within(section).getByLabelText("Switch to"), "traditional");
}

const BOTH = displaySettings({ show_review_badges: true, terms: "clinical" });

describe("review labels in dropdown options", () => {
  it("child form: approach option unlabelled by default", async () => {
    expect(await childFormApproach({})).toBe("One sound at a time (suggested)");
  });
  it("child form: approach option labelled with the setting on", async () => {
    expect(await childFormApproach(badgesOn())).toBe("One sound at a time (suggested) (unreviewed)");
  });
  it("child form: approach option in clinical terms (TASK-34.2)", async () => {
    expect(await childFormApproach(clinicalTerms())).toBe("Traditional articulation (suggested)");
  });
  it("child form: approach option in clinical terms with the setting on", async () => {
    expect(await childFormApproach(BOTH)).toBe("Traditional articulation (suggested) (unreviewed)");
  });

  it("goal from lists: sound option unlabelled by default", async () => {
    expect(await goalFromListsSound({})).toBe("k");
  });
  it("goal from lists: sound option labelled with the setting on", async () => {
    expect(await goalFromListsSound(badgesOn())).toBe("k (unreviewed)");
  });
  it("goal from lists: sound option in clinical terms (TASK-34.2)", async () => {
    expect(await goalFromListsSound(clinicalTerms())).toBe("/k/ (k)");
  });
  it("goal from lists: sound option in clinical terms with the setting on", async () => {
    expect(await goalFromListsSound(BOTH)).toBe("/k/ (k) (unreviewed)");
  });

  it("goal from lists: pattern option unlabelled by default", async () => {
    expect(await goalFromListsPattern({})).not.toMatch(/unreviewed/i);
  });
  it("goal from lists: pattern option labelled with the setting on", async () => {
    expect(await goalFromListsPattern(badgesOn())).toMatch(/\(unreviewed\)$/);
  });

  it("approach change: option unlabelled by default", async () => {
    expect(await approachChangeOption({})).toBe("One sound at a time");
  });
  it("approach change: option labelled with the setting on", async () => {
    expect(await approachChangeOption(badgesOn())).toBe("One sound at a time (unreviewed)");
  });
  it("approach change: option in clinical terms (TASK-34.2)", async () => {
    expect(await approachChangeOption(BOTH)).toBe("Traditional articulation (unreviewed)");
  });
});

/**
 * TASK-85: RefLabel put a space before ReviewBadge even when the badge was hidden, so the goal
 * page read "Approach: One sound at a time . It can practise". The space now comes with the badge.
 */
async function goalFromListsApproachLine(extra: Routes) {
  renderAt("/parent/children/3/goals/new", { ...signedInRoutes(), ...extra });
  const line = await screen.findByText((_, el) => el?.tagName === "P" && /^Approach:/.test(el.textContent ?? ""));
  return line.textContent ?? "";
}

describe("reference label spacing", () => {
  it("no space before the punctuation when the badge is hidden", async () => {
    expect(await goalFromListsApproachLine({})).toMatch(/^Approach: One sound at a time\. It can practise/);
  });
  it("one space between the name and the badge when the badge shows", async () => {
    expect(await goalFromListsApproachLine(badgesOn())).toMatch(/^Approach: One sound at a time Unreviewed\. It can practise/);
  });
});
