import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { DisplaySettings, Goal } from "../api/types";
import { errorChoices } from "../kid/errorTypes";
import { navigate } from "../router";
import { goal, reference, target } from "../test/fixtures";
import { clinicalTerms, DEFAULT_DISPLAY, renderAt, signedInRoutes } from "../test/render";
import { makeText } from "../text";

/**
 * TASK-34.2: reference names in everyday words by default, clinical terms behind the terms
 * display setting, applied at once from the Settings screen and kept per household.
 * Fixtures: approach traditional ("One sound at a time" / "Traditional articulation"),
 * process fronting ("Front sounds for back sounds (t for k)" / "Velar fronting"), phoneme k
 * ("k" / "/k/").
 */

const SETTINGS = "GET /api/households/{household_id}/display-settings" as const;
const PATCH = "PATCH /api/households/{household_id}/display-settings" as const;

/** A draft with a sound target (k at the start) and a pattern target (fronting). */
function twoTargets(): Goal {
  const k = goal().targets[0]!;
  const pattern = {
    ...k,
    kind: "pattern" as const,
    phoneme_id: null,
    phoneme: null,
    process_id: "fronting",
    process: { id: "fronting", name: "Velar fronting", plain_name: "Front sounds for back sounds (t for k)", review_status: "unreviewed" as const },
    position: null,
    in_cluster: null,
    pairs_needing_picture: [],
    flags: [],
  };
  return goal({ targets: [k, pattern] });
}

describe("terms setting: names on screen", () => {
  it("shows everyday words by default", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: twoTargets() } });
    expect(await screen.findByRole("article", { name: /^k at the start/ })).toBeTruthy();
    expect(screen.getByRole("article", { name: /^Front sounds for back sounds \(t for k\)/ })).toBeTruthy();
    expect(screen.getByTestId("goal-approach").textContent).toMatch(/One sound at a time/);
    expect(screen.queryByText(/Velar fronting/)).toBeNull();
    expect(screen.queryByText(/Traditional articulation/)).toBeNull();
    expect(screen.getByText("draft", { selector: ".status" })).toBeTruthy();
  });

  it("shows clinical terms when the household chose them", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), ...clinicalTerms(), "GET /api/goals/{goal_id}": { body: twoTargets() } });
    expect(await screen.findByRole("article", { name: /^\/k\/ at the start/ })).toBeTruthy();
    expect(screen.getByRole("article", { name: /^Velar fronting/ })).toBeTruthy();
    expect(screen.getByTestId("goal-approach").textContent).toMatch(/Traditional articulation/);
    expect(screen.queryByText(/One sound at a time/)).toBeNull();
  });

  it("names the approach's activities, scheduler and levels through the dictionary on the child page", async () => {
    const routes = {
      ...signedInRoutes(),
      "GET /api/children/{child_id}/targets": { body: [target({ level: "phrase" })] },
    };
    renderAt("/parent/children/3", routes);
    const approach = await screen.findByRole("region", { name: "Approach" });
    expect(approach.textContent).toMatch(/Practises: Say it\. Moves on by how often your child gets it right \(right this often to move up 0\.8\)/);
    const targets = await screen.findByRole("region", { name: "Targets" });
    await waitFor(() => expect(targets.textContent).toMatch(/k at the start, not in blends\s+· phrases/));
    cleanup();

    renderAt("/parent/children/3", { ...routes, ...clinicalTerms() });
    const clinical = await screen.findByRole("region", { name: "Approach" });
    expect(clinical.textContent).toMatch(/Moves on by accuracy \(threshold 0\.8\)/);
    expect(clinical.textContent).toMatch(/Traditional articulation/);
    const clinicalTargets = await screen.findByRole("region", { name: "Targets" });
    await waitFor(() => expect(clinicalTargets.textContent).toMatch(/\/k\/ at the start, not in clusters\s+· phrase /));
  });

  it("labels error types in the active terms", () => {
    const pattern = target({ kind: "pattern", phoneme: null, position: null, process: twoTargets().targets[1]!.process });
    const plain = makeText("plain");
    const clinical = makeText("clinical");
    expect(errorChoices(plain.t, plain.refName, reference, pattern).map((c) => c.label)).toEqual([
      "Front sounds for back sounds (t for k)",
      "Sounds a bit off",
      "Something else",
    ]);
    expect(errorChoices(clinical.t, clinical.refName, reference, pattern).map((c) => c.label)).toEqual([
      "Velar fronting",
      "Distortion",
      "Something else",
    ]);
  });

  it("falls back to the clinical form where an entry has no plain one", () => {
    const plain = makeText("plain");
    expect(plain.refName({ name: "/i/", plain_name: null })).toBe("/i/");
    expect(plain.refDescription({ description: "Clinical text.", plain_description: null })).toBe("Clinical text.");
    expect(plain.refDescription({ description: "Clinical text.", plain_description: "Plain text." })).toBe("Plain text.");
    expect(makeText("clinical").refDescription({ description: "Clinical text.", plain_description: "Plain text." })).toBe("Clinical text.");
  });
});

describe("terms setting: the Settings toggle", () => {
  it("switches to clinical terms at once, without reloading, and saves it for the household", async () => {
    let stored: DisplaySettings = { ...DEFAULT_DISPLAY };
    const routes = {
      ...signedInRoutes(),
      [SETTINGS]: () => ({ body: stored }),
      [PATCH]: ({ body }: { body: unknown }) => {
        stored = { ...stored, ...(body as Partial<DisplaySettings>) };
        return { body: stored };
      },
      "GET /api/goals/{goal_id}": { body: twoTargets() },
    };
    const { api } = renderAt("/parent/settings", routes);
    const everyday = (await screen.findByRole("radio", { name: "Everyday words" })) as HTMLInputElement;
    const clinical = screen.getByRole("radio", { name: "Clinical terms" }) as HTMLInputElement;
    expect(everyday.checked).toBe(true);
    expect(clinical.checked).toBe(false);

    fireEvent.click(clinical);
    await waitFor(() => expect(api.callsTo(PATCH)).toHaveLength(1));
    expect(api.callsTo(PATCH)[0]?.body).toEqual({ terms: "clinical" });
    await waitFor(() => expect(clinical.checked).toBe(true));

    // Client-side navigation: clinical names straight away, settings not fetched again.
    act(() => navigate("/parent/goals/11"));
    expect(await screen.findByRole("article", { name: /^Velar fronting/ })).toBeTruthy();
    expect(api.callsTo(SETTINGS)).toHaveLength(1);

    // A fresh load (another device, or a reload) reads the saved choice.
    cleanup();
    renderAt("/parent/goals/11", routes);
    expect(await screen.findByRole("article", { name: /^\/k\/ at the start/ })).toBeTruthy();

    // And back to everyday words.
    act(() => navigate("/parent/settings"));
    fireEvent.click(await screen.findByRole("radio", { name: "Everyday words" }));
    await waitFor(() => expect(stored.terms).toBe("plain"));
    act(() => navigate("/parent/goals/11"));
    expect(await screen.findByRole("article", { name: /^Front sounds for back sounds/ })).toBeTruthy();
  });

  it("keeps the current terms and says so when saving fails", async () => {
    renderAt("/parent/settings", { ...signedInRoutes(), [PATCH]: { status: 500, body: { detail: "Database is locked" } } });
    fireEvent.click(await screen.findByRole("radio", { name: "Clinical terms" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Database is locked/);
    expect((screen.getByRole("radio", { name: "Everyday words" }) as HTMLInputElement).checked).toBe(true);
  });
});
