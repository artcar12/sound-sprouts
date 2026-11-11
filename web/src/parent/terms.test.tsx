import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { DisplaySettings, Goal } from "../api/types";
import { errorChoices, processNames } from "../kid/errorTypes";
import { schedulerConfigValue, schedulerRate, soundInText } from "../reference";
import { navigate } from "../router";
import { goal, reference, target } from "../test/fixtures";
import { clinicalTerms, DEFAULT_DISPLAY, renderAt, signedInRoutes } from "../test/render";
import { makeText } from "../text";

/**
 * TASK-34.2: reference names in everyday words by default, clinical terms behind the terms
 * display setting, applied at once from the Settings screen and kept per household.
 * Fixtures: approach traditional ("One sound at a time" / "Traditional articulation"),
 * process fronting ("Saying t for k and d for g" / "Velar fronting", heard "Says t for k or d
 * for g (tat for cat)"), phoneme k ("k", quoted “k” inside a sentence / "/k/"). TASK-34.3 adds
 * the reviewed plain wording: heard labels, quoted sounds, config values as percentages.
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
    process: { id: "fronting", name: "Velar fronting", plain_name: "Saying t for k and d for g", review_status: "unreviewed" as const },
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
    expect(await screen.findByRole("article", { name: /^“k” at the start/ })).toBeTruthy();
    expect(screen.getByRole("article", { name: /^Saying t for k and d for g/ })).toBeTruthy();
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
    expect(approach.textContent).toMatch(
      /Each session: Say it\. Your child moves up a level after getting about 8 in 10 right lately\. These are the app's starting settings\./,
    );
    const exact = within(approach).getByText("Exact settings").closest("details");
    expect(exact?.textContent).toMatch(/Based on how often your child gets it right: moves up at 80% right\./);
    const targets = await screen.findByRole("region", { name: "Targets" });
    await waitFor(() => expect(targets.textContent).toMatch(/“k” at the start, not in blends\s+· phrases/));
    cleanup();

    renderAt("/parent/children/3", { ...routes, ...clinicalTerms() });
    const clinical = await screen.findByRole("region", { name: "Approach" });
    expect(clinical.textContent).toMatch(/Each session: Say it\. Level advances at 80% accuracy\./);
    expect(clinical.textContent).toMatch(/Based on accuracy: threshold 0\.8\./);
    expect(clinical.textContent).toMatch(/Traditional articulation/);
    const clinicalTargets = await screen.findByRole("region", { name: "Targets" });
    await waitFor(() => expect(clinicalTargets.textContent).toMatch(/\/k\/ at the start, not in clusters\s+· phrase /));
  });

  it("labels error types in the active terms", () => {
    const pattern = target({ kind: "pattern", phoneme: null, position: null, process: twoTargets().targets[1]!.process });
    const plain = makeText("plain");
    const clinical = makeText("clinical");
    // Everyday words say what you would hear (plain_heard); clinical terms name the process.
    expect(errorChoices(plain, reference, pattern).map((c) => c.label)).toEqual([
      "Says t for k or d for g (tat for cat)",
      "Right sound, but not clear (like a lisp)",
      "Something else",
    ]);
    expect(errorChoices(clinical, reference, pattern).map((c) => c.label)).toEqual([
      "Velar fronting",
      "Distortion",
      "Something else",
    ]);
  });

  it("names a sound target's error types from the substitution for that sound", () => {
    // A reference where s has its own substitutions: s to t (a swap), s dropped from a blend,
    // s to a vowel, and a class-based one (fricative dropped at the end).
    const fronting = reference.processes.fronting!;
    const proc = (id: string, substitutions: typeof fronting.substitutions) => ({
      ...fronting, id, name: `Clinical ${id}`, plain_heard: `Heard ${id} (example)`, substitutions,
    });
    const ref = {
      ...reference,
      phonemes: {
        ...reference.phonemes,
        t: { ...reference.phonemes.k!, id: "t", ipa: "t", plain_name: "t", place: "alveolar" as const },
        iy: { ...reference.phonemes.k!, id: "iy", ipa: "i", plain_name: null, kind: "vowel" as const, place: null, manner: null },
      },
      processes: {
        stopping: proc("stopping", [{ from: "s", to: "t" }]),
        cluster_reduction: proc("cluster_reduction", [{ from: "s", to: null, in_cluster: true }]),
        initial: proc("initial", [{ from: "s", to: null, positions: ["initial"] }]),
        vowel: proc("vowel", [{ from: "s", to: "iy" }]),
        final_drop: proc("final_drop", [{ from: "fricative", to: null, positions: ["final"] }]),
      },
    };
    const s = target({ phoneme: { id: "s", name: "/s/", plain_name: "s", review_status: "reviewed" } });
    expect(errorChoices(makeText("plain"), ref, s).map((c) => c.label)).toEqual([
      "Says “t” for “s”",
      "Drops “s” from a blend",
      "Leaves out “s” at the start", // limited to the start: the position stays (TASK-42)
      "Heard vowel (example)", // a vowel isn't named as a letter: the general line instead
      "Heard final_drop (example)", // a class (fricative), not the sound itself
      "Right sound, but not clear (like a lisp)",
      "Something else",
    ]);
    expect(errorChoices(makeText("clinical"), ref, s).map((c) => c.label).slice(0, 5)).toEqual([
      "Clinical stopping",
      "Clinical cluster_reduction",
      "Clinical initial",
      "Clinical vowel",
      "Clinical final_drop",
    ]);
    expect(processNames(makeText("plain"), ref, s).stopping).toBe("Says “t” for “s”");
  });

  it("names every sound a process swaps the target's sound for, in one line", () => {
    // Gliding has l to w and l to y: an l target names both. A vowel substitution listed first
    // doesn't hide the consonant ones, and a swap mixed with a drop falls back to plain_heard.
    const fronting = reference.processes.fronting!;
    const proc = (id: string, substitutions: typeof fronting.substitutions) => ({
      ...fronting, id, name: `Clinical ${id}`, plain_heard: `Heard ${id} (example)`, substitutions,
    });
    const consonant = (id: string) => ({ ...reference.phonemes.k!, id, ipa: id, plain_name: id, place: "alveolar" as const });
    const ref = {
      ...reference,
      phonemes: {
        ...reference.phonemes,
        l: consonant("l"), w: consonant("w"), y: consonant("y"), d: consonant("d"),
        ow: { ...reference.phonemes.k!, id: "ow", ipa: "o", plain_name: null, kind: "vowel" as const, place: null, manner: null },
      },
      processes: {
        gliding: proc("gliding", [{ from: "r", to: "w" }, { from: "l", to: "w" }, { from: "l", to: "y" }]),
        vowel_first: proc("vowel_first", [{ from: "l", to: "ow" }, { from: "l", to: "d" }]),
        three: proc("three", [{ from: "l", to: "w" }, { from: "l", to: "y" }, { from: "l", to: "d" }, { from: "l", to: "w", positions: ["final"] }]),
        mixed: proc("mixed", [{ from: "l", to: "w" }, { from: "l", to: null }]),
        voicing: proc("voicing", [{ from: "l", to: "d", positions: ["initial"] }, { from: "l", to: "y", positions: ["initial"] }]),
        ends: proc("ends", [{ from: "l", to: "d", positions: ["final", "initial"] }]),
        apart: proc("apart", [{ from: "l", to: "d", positions: ["initial"] }, { from: "l", to: "w", positions: ["final"] }]),
      },
    };
    const l = target({ phoneme: { id: "l", name: "/l/", plain_name: "l", review_status: "reviewed" } });
    expect(errorChoices(makeText("plain"), ref, l).map((c) => c.label).slice(0, 4)).toEqual([
      "Says “w” or “y” for “l”",
      "Says “d” for “l”",
      "Says “w”, “y” or “d” for “l”",
      "Heard mixed (example)",
    ]);
    // A line whose substitutions all act only at the same positions keeps them (TASK-42);
    // substitutions limited to different places, or any acting anywhere ("three"), don't.
    const names = processNames(makeText("plain"), ref, l);
    expect(names.voicing).toBe("Says “d” or “y” for “l” at the start");
    expect(names.ends).toBe("Says “d” for “l” at the start or at the end");
    expect(names.apart).toBe("Says “d” or “w” for “l”");
    expect(processNames(makeText("clinical"), ref, l).voicing).toBe("Clinical voicing");
    expect(processNames(makeText("clinical"), ref, l).gliding).toBe("Clinical gliding");
  });

  it("quotes a sound's letters inside a sentence in everyday words only", () => {
    const plain = makeText("plain");
    expect(soundInText(plain.t, "s")).toBe("“s”");
    expect(soundInText(plain.t, "th (as in thin)")).toBe("“th” (as in thin)");
    expect(soundInText(plain.t, "/i/")).toBe("/i/");
    expect(soundInText(makeText("clinical").t, "/s/")).toBe("/s/");
  });

  it("shows fractions in scheduler settings as percentages in everyday words", () => {
    expect(schedulerConfigValue("threshold", 0.8, "plain")).toBe("80%");
    expect(schedulerConfigValue("close_weight", 0.5, "plain")).toBe("50%");
    expect(schedulerConfigValue("window_attempts", 20, "plain")).toBe("20");
    expect(schedulerConfigValue("threshold", 0.8, "clinical")).toBe("0.8");
    expect(schedulerRate(0.8, "plain")).toBe("8 in 10");
    expect(schedulerRate(0.75, "plain")).toBe("8 in 10");
    expect(schedulerRate(0.8, "clinical")).toBe("80%");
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

    // A term-bearing line on this already mounted screen (TASK-42).
    const example = screen.getByTestId("terms-example");
    expect(example.textContent).toBe("For example: Word pairs, sound with a vowel.");

    fireEvent.click(clinical);
    await waitFor(() => expect(api.callsTo(PATCH)).toHaveLength(1));
    expect(api.callsTo(PATCH)[0]?.body).toEqual({ terms: "clinical" });
    await waitFor(() => expect(clinical.checked).toBe(true));
    // The mounted screen rewords at once, before any navigation, and is the same element.
    expect(screen.getByTestId("terms-example")).toBe(example);
    expect(example.textContent).toBe("For example: Minimal pairs, syllable.");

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
    expect(await screen.findByRole("article", { name: /^Saying t for k and d for g/ })).toBeTruthy();
  });

  it("keeps the current terms and says so when saving fails", async () => {
    renderAt("/parent/settings", { ...signedInRoutes(), [PATCH]: { status: 500, body: { detail: "Database is locked" } } });
    fireEvent.click(await screen.findByRole("radio", { name: "Clinical terms" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Database is locked/);
    expect((screen.getByRole("radio", { name: "Everyday words" }) as HTMLInputElement).checked).toBe(true);
  });
});
