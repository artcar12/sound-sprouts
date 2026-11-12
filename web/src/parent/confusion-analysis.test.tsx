import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { ConfusionAnalysis } from "../api/types";
import { navigate } from "../router";
import { goal, suggestion } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

/** TASK-10: the confusion log analysis panel and the goal from it (SPEC 12, SPEC 8 source 3). */

const LOG = "/parent/children/3/confusion";
const RUN = "POST /api/children/{child_id}/confusion/analysis" as const;
const GET = "GET /api/children/{child_id}/confusion/analysis" as const;
const MAKE = "POST /api/children/{child_id}/goals/from-confusion" as const;
const ENTRIES = "GET /api/children/{child_id}/confusion" as const;

/** One logged mix-up: the run button needs at least one (TASK-56). */
const LOGGED = {
  [ENTRIES]: { body: [{ id: 1, child_id: 3, meant: "cookie", heard: "tootie", audio_key: null, created_at: "2026-11-06T08:00:00Z" }] },
};

const MENTION =
  "Some words come out differently each time. Mention this to your speech therapist (SLP): a word that comes out a different way every time can mean your child finds it hard to plan the mouth movements for speech (motor planning), which needs a different kind of practice.";

function analysis(overrides: Partial<ConfusionAnalysis> = {}): ConfusionAnalysis {
  return {
    id: 7,
    child_id: 3,
    created_at: "2026-11-06T09:00:00Z",
    entry_ids: [1, 2, 3, 4],
    new_entries: 0,
    removed_entries: 0,
    labels: [
      { entry_id: 1, meant: "cookie", heard: "tootie", substitutions: [{ from_phoneme: "k", to_phoneme: "t" }], process_ids: ["fronting"], unmapped: null },
      { entry_id: 2, meant: "car", heard: "tar", substitutions: [{ from_phoneme: "k", to_phoneme: "t" }], process_ids: ["fronting"], unmapped: null },
      { entry_id: 3, meant: "sun", heard: "tun", substitutions: [{ from_phoneme: "s", to_phoneme: "t" }], process_ids: ["stopping"], unmapped: null },
      { entry_id: 5, meant: "moon", heard: "noon", substitutions: [], process_ids: [], unmapped: "not a listed process" },
    ],
    unmapped_words: [
      { entry_id: 4, meant: "Zorblat", reason: "not_in_dictionary" },
      { entry_id: 6, meant: "Testy", reason: "private" },
    ],
    processes: [
      {
        process_id: "fronting",
        entries: 2,
        entry_ids: [1, 2],
        instances: 3,
        substitutions: [{ from_phoneme: "k", to_phoneme: "t", entries: 2, instances: 3 }],
      },
      {
        process_id: "stopping",
        entries: 1,
        entry_ids: [3],
        instances: 1,
        substitutions: [{ from_phoneme: "s", to_phoneme: null, entries: 1, instances: 1 }],
      },
    ],
    substitutions: [],
    inconsistent_words: [],
    min_heard_forms: 3,
    mention_to_slp: null,
    suggestions: [
      { rank: 1, process_id: "fronting", entries: 2, pick: { kind: "pattern", process_id: "fronting", phoneme_id: null }, reason: null },
      { rank: 2, process_id: "stopping", entries: 1, pick: { kind: "pattern", process_id: "stopping", phoneme_id: null }, reason: null },
    ],
    ...overrides,
  };
}

afterEach(cleanup);

describe("confusion log analysis", () => {
  it("runs the analysis and shows the ranking, unmapped words and unexplained entries", async () => {
    const { api } = renderAt(LOG, { ...signedInRoutes(), ...LOGGED, [RUN]: { status: 201, body: analysis() } });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    expect(await within(panel).findByText("Not looked yet.")).toBeTruthy();
    const runButton = within(panel).getByRole("button", { name: "Look for patterns" });
    fireEvent.click(runButton);
    await waitFor(() => expect((runButton as HTMLButtonElement).disabled).toBe(true));
    const ranking = await within(panel).findByRole("list", { name: "Patterns, most mix-ups first" });
    const items = within(ranking).getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("Saying t for k and d for g");
    expect(items[0]?.textContent).toContain("explains 2 mix-ups, mostly “t” for “k”");
    expect(items[1]?.textContent).toContain("explains 1 mix-up, mostly leaves out “s”");
    expect(within(panel).getByText("No pattern found for: “moon”.")).toBeTruthy();
    expect(within(panel).getByText("“Zorblat”: the app doesn't know how this word sounds yet.")).toBeTruthy();
    expect(within(panel).getByText(/“Testy”: left out because it looks like a name/)).toBeTruthy();
    expect(within(panel).queryByRole("note")).toBeNull();
    expect(within(panel).getByRole("button", { name: "Look again" })).toBeTruthy();
    expect(api.callsTo(RUN)).toHaveLength(1);
  });

  it("shows the newest stored analysis, entries logged since and the mention-to-SLP line", async () => {
    renderAt(LOG, {
      ...signedInRoutes(),
      [GET]: {
        body: analysis({
          new_entries: 2,
          inconsistent_words: [{ meant: "cookie", heard_forms: ["cootie", "tookie", "tootie"], entries: 3 }],
          mention_to_slp: { code: "mention_to_slp", params: { words: 1 }, text: MENTION },
        }),
      },
    });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    expect(await within(panel).findByText(/2 mix-ups logged since\. Look again to include them\./)).toBeTruthy();
    const note = within(panel).getByRole("note", { name: "Something to tell your SLP" });
    expect(note.textContent).toContain(MENTION);
    expect(note.textContent).toContain("Came out different ways: “cookie”.");
  });

  it("uses clinical terms when the household picks them", async () => {
    renderAt(LOG, { ...signedInRoutes(), ...clinicalTerms(), [GET]: { body: analysis() } });
    const panel = await screen.findByRole("region", { name: "Confusion log analysis" });
    const ranking = await within(panel).findByRole("list", { name: "Patterns, most mix-ups first" });
    const items = within(ranking).getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("Velar fronting");
    expect(items[0]?.textContent).toContain("mostly /k/ → t");
    expect(items[1]?.textContent).toContain("mostly /s/ deleted");
  });

  it("words a failed run from the server code", async () => {
    renderAt(LOG, {
      ...signedInRoutes(),
      ...LOGGED,
      [RUN]: { status: 503, body: { detail: "x", code: "analysis_llm_unavailable", params: { cause: "Timeout" } } },
    });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    const runButton = await within(panel).findByRole("button", { name: "Look for patterns" });
    fireEvent.click(runButton);
    await waitFor(() => expect((runButton as HTMLButtonElement).disabled).toBe(true));
    expect(await within(panel).findByText(/The pattern finder can't be reached right now \(Timeout\)/)).toBeTruthy();
  });

  it("disables the run with nothing logged and says why, in both term sets (TASK-56)", async () => {
    const { api } = renderAt(LOG, signedInRoutes());
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    const reason = await within(panel).findByText("Log a first mix-up above, then look for patterns.");
    const runButton = within(panel).getByRole("button", { name: "Look for patterns" }) as HTMLButtonElement;
    expect(runButton.disabled).toBe(true);
    expect(runButton.getAttribute("aria-describedby")).toBe(reason.id);
    fireEvent.click(runButton);
    expect(api.callsTo(RUN)).toHaveLength(0);
    cleanup();

    renderAt(LOG, { ...signedInRoutes(), ...clinicalTerms() });
    const clinical = await screen.findByRole("region", { name: "Confusion log analysis" });
    expect(await within(clinical).findByText("Log a first entry above to run the analysis.")).toBeTruthy();
    expect((within(clinical).getByRole("button", { name: "Look for patterns" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("enables the run once a mix-up is logged and links to the lists when analysis isn't set up (TASK-56)", async () => {
    renderAt(LOG, {
      ...signedInRoutes(),
      ...LOGGED,
      [RUN]: { status: 503, body: { detail: "x", code: "analysis_llm_not_configured", params: {} } },
    });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    const runButton = (await within(panel).findByRole("button", { name: "Look for patterns" })) as HTMLButtonElement;
    await waitFor(() => expect(runButton.disabled).toBe(false));
    expect(within(panel).queryByText(/Log a first mix-up/)).toBeNull();
    expect(within(panel).queryByRole("link", { name: "Pick goals from the lists instead" })).toBeNull();
    fireEvent.click(runButton);
    expect(await within(panel).findByText(/Looking for patterns isn't set up here/)).toBeTruthy();
    const link = within(panel).getByRole("link", { name: "Pick goals from the lists instead" });
    expect(link.getAttribute("href")).toBe("/parent/children/3/goals/new");
    fireEvent.click(link);
    expect(await screen.findByRole("heading", { level: 1, name: /^Pick goals for / })).toBeTruthy();
  });

  it("offers no lists link for a reply that a retry may fix (TASK-56)", async () => {
    renderAt(LOG, {
      ...signedInRoutes(),
      ...LOGGED,
      [RUN]: { status: 502, body: { detail: "x", code: "analysis_llm_invalid_reply", params: { retries: 2 } } },
    });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    const runButton = (await within(panel).findByRole("button", { name: "Look for patterns" })) as HTMLButtonElement;
    await waitFor(() => expect(runButton.disabled).toBe(false));
    fireEvent.click(runButton);
    expect(await within(panel).findByText(/didn't make sense/)).toBeTruthy();
    expect(within(panel).queryByRole("link", { name: "Pick goals from the lists instead" })).toBeNull();
  });

  const allSkipped = () =>
    analysis({
      entry_ids: [4],
      labels: [],
      unmapped_words: [{ entry_id: 4, meant: "Zorblat", reason: "not_in_dictionary" }],
      processes: [],
      suggestions: [],
    });

  it("says plainly when every entry was skipped and opens the not-looked-at list (TASK-48)", async () => {
    renderAt(LOG, { ...signedInRoutes(), [GET]: { body: allSkipped() } });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    expect(await within(panel).findByText(/None of the mix-ups could be looked at/)).toBeTruthy();
    expect(within(panel).queryByText("No pattern explained the mix-ups looked at.")).toBeNull();
    const list = within(panel).getByText("Not looked at").closest("details");
    expect(list?.open).toBe(true);
    expect(within(panel).getByText("“Zorblat”: the app doesn't know how this word sounds yet.")).toBeTruthy();
  });

  it("words the all-skipped case in clinical terms (TASK-48)", async () => {
    renderAt(LOG, { ...signedInRoutes(), ...clinicalTerms(), [GET]: { body: allSkipped() } });
    const panel = await screen.findByRole("region", { name: "Confusion log analysis" });
    expect(await within(panel).findByText(/No entries could be analyzed/)).toBeTruthy();
  });

  it("keeps the not-looked-at list closed when some entries were looked at", async () => {
    renderAt(LOG, { ...signedInRoutes(), [GET]: { body: analysis({ suggestions: [] }) } });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    expect(await within(panel).findByText("No pattern explained the mix-ups looked at.")).toBeTruthy();
    expect(within(panel).getByText("Not looked at").closest("details")?.open).toBe(false);
  });

  it("labels the result still shown after a failed Look again as the earlier one (TASK-48)", async () => {
    renderAt(LOG, {
      ...signedInRoutes(),
      ...LOGGED,
      [GET]: { body: analysis() },
      [RUN]: { status: 503, body: { detail: "x", code: "analysis_llm_not_configured", params: {} } },
    });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    expect(await within(panel).findByText(/^Last looked /)).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Look again" }));
    expect(await within(panel).findByText(/Looking for patterns isn't set up here/)).toBeTruthy();
    expect(within(panel).getByText(/^Looking again didn't work\. Below is the earlier result, from /)).toBeTruthy();
    expect(within(panel).queryByText(/^Last looked /)).toBeNull();
    expect(within(panel).getByRole("list", { name: "Patterns, most mix-ups first" })).toBeTruthy();
  });

  it("explains a pattern the approach can't practise and leaves it unticked", async () => {
    renderAt(LOG, {
      ...signedInRoutes(),
      [GET]: {
        body: analysis({
          suggestions: [
            {
              rank: 1,
              process_id: "fronting",
              entries: 2,
              pick: null,
              reason: { code: "confusion_no_target", params: { process_id: "fronting", approach: "traditional" }, text: "x" },
            },
          ],
        }),
      },
    });
    const box = (await screen.findByRole("checkbox")) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(screen.getByText(/these mix-ups don't show a sound to practise for Saying t for k/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make a draft goal (you check it first)" }).getAttribute("aria-disabled")).toBe("true");
  });
});

describe("evidence and preselection (TASK-64)", () => {
  const label = (entry_id: number, meant: string, heard: string, process_ids: string[]) => ({
    entry_id,
    meant,
    heard,
    substitutions: [],
    process_ids,
    unmapped: null,
  });

  it("lists up to three meant/heard pairs under each pattern", async () => {
    const base = analysis();
    renderAt(LOG, {
      ...signedInRoutes(),
      [GET]: {
        body: analysis({
          labels: [
            label(1, "cookie", "tootie", ["fronting"]),
            label(2, "car", "tar", ["fronting"]),
            label(3, "sun", "tun", ["stopping", "fronting"]),
            label(4, "go", "do", ["fronting"]),
          ],
          processes: [
            { ...base.processes[0]!, entries: 4, entry_ids: [2, 1, 3, 4] },
            // No entry_ids: the labels naming the pattern are the evidence.
            { ...base.processes[1]!, entry_ids: [] },
          ],
        }),
      },
    });
    const ranking = await screen.findByRole("list", { name: "Patterns, most mix-ups first" });
    const [fronting, stopping] = within(ranking).getAllByRole("listitem");
    expect(
      within(fronting!).getByText("For example: “car” sounded like “tar”, “cookie” sounded like “tootie”, “sun” sounded like “tun”."),
    ).toBeTruthy();
    expect(fronting!.textContent).not.toContain("“go”");
    // An entry can back more than one pattern.
    expect(within(stopping!).getByText("For example: “sun” sounded like “tun”.")).toBeTruthy();
  });

  it("says why patterns start ticked and that a mix-up can fit more than one", async () => {
    renderAt(LOG, { ...signedInRoutes(), [GET]: { body: analysis() } });
    expect(
      await screen.findByText(
        "The top 2 patterns a goal can practice start ticked. One mix-up can fit more than one pattern, so it may count under each.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make a draft goal (you check it first)" })).toBeTruthy();
  });

  it("leaves out the ticked sentence when nothing can be practiced", async () => {
    const [first] = analysis().suggestions;
    renderAt(LOG, {
      ...signedInRoutes(),
      [GET]: {
        body: analysis({
          suggestions: [{ ...first!, pick: null, reason: { code: "confusion_no_target", params: { process_id: "fronting", approach: "traditional" }, text: "x" } }],
        }),
      },
    });
    expect(await screen.findByText("One mix-up can fit more than one pattern, so it may count under each.")).toBeTruthy();
    expect(screen.queryByText(/start ticked|starts ticked/)).toBeNull();
  });
});

describe("goal from the confusion log", () => {
  it("sends the ticked patterns and opens the draft for review", async () => {
    const draft = goal({ id: 21, source: "confusion", input_text: null, suggested_approach: null });
    const { api } = renderAt(LOG, {
      ...signedInRoutes(),
      [GET]: { body: analysis() },
      [MAKE]: { status: 201, body: draft },
      "GET /api/goals/{goal_id}": { body: draft },
    });
    const boxes = (await screen.findAllByRole("checkbox")) as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, true]); // the top suggestions start ticked
    // Each pattern is a check row: the box beside the pattern's name, not above it (TASK-83).
    for (const b of boxes) expect(b.closest("label")?.className).toBe("check");
    fireEvent.click(boxes[1] as HTMLInputElement);
    await waitFor(() => expect((screen.getAllByRole("checkbox")[1] as HTMLInputElement).checked).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Make a draft goal (you check it first)" }));
    await waitFor(() => expect(api.callsTo(MAKE)).toHaveLength(1));
    expect(api.callsTo(MAKE)[0]?.body).toEqual({ process_ids: ["fronting"] });
    await waitFor(() => expect(window.location.pathname).toBe("/parent/goals/21"));
  });

  it("regenerates from the review screen through the confusion page", async () => {
    const draft = goal({ id: 21, source: "confusion", input_text: null, suggested_approach: null });
    renderAt("/parent/goals/21", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: draft } });
    fireEvent.click(await screen.findByRole("button", { name: "Make a new draft" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe(`${LOG}?replaces=21`));
  });

  it("passes replaces_goal_id when making the goal again", async () => {
    const draft = goal({ id: 22, source: "confusion" });
    const { api } = renderAt(`${LOG}?replaces=21`, {
      ...signedInRoutes(),
      [GET]: { body: analysis() },
      [MAKE]: { status: 201, body: draft },
      "GET /api/goals/{goal_id}": { body: draft },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Make a draft goal (you check it first)" }));
    await waitFor(() => expect(api.callsTo(MAKE)).toHaveLength(1));
    expect(api.callsTo(MAKE)[0]?.body).toEqual({ process_ids: ["fronting", "stopping"], replaces_goal_id: 21 });
  });

  it("the child page lists the suggestion a run just stored (TASK-40)", async () => {
    let ran = false;
    const stored = suggestion({
      id: 60,
      kind: "mention_to_slp",
      target_id: null,
      detail: { from_level: null, to_level: null, analysis_id: 7, code: "mention_to_slp", params: { words: 1 }, text: MENTION, words: ["cookie"] },
    });
    const { api } = renderAt(LOG, {
      ...signedInRoutes(),
      ...LOGGED,
      [RUN]: () => {
        ran = true;
        return { status: 201, body: analysis({ mention_to_slp: { code: "mention_to_slp", params: { words: 1 }, text: MENTION } }) };
      },
      "GET /api/children/{child_id}/suggestions": () => ({ body: ran ? [stored] : [] }),
    });
    const panel = await screen.findByRole("region", { name: "Patterns in the mix-ups" });
    await within(panel).findByText("Not looked yet.");
    const runButton = within(panel).getByRole("button", { name: "Look for patterns" });
    fireEvent.click(runButton);
    await waitFor(() => expect((runButton as HTMLButtonElement).disabled).toBe(true));
    await within(panel).findByRole("note", { name: "Something to tell your SLP" });
    act(() => navigate("/parent/children/3"));
    const list = await screen.findByRole("region", { name: "Suggestions" });
    expect(list.textContent).toContain("Mention to your speech therapist (SLP)");
    expect(list.textContent).toContain(MENTION);
    const [run] = api.callsTo(RUN);
    const loads = api.callsTo("GET /api/children/{child_id}/suggestions").map((c) => api.calls.indexOf(c));
    expect(loads.some((i) => i > api.calls.indexOf(run as (typeof api.calls)[number]))).toBe(true);
  });
});
