import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChildProgress, TargetSeries } from "../api/types";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";
import { accuracyPercent, foldErrorTypes, openingWeeks, thisWeek, TOP_ERROR_TYPES } from "./ProgressPage";

/** TASK-17: the progress screen draws the server's series (SPEC 14). Fake data only. */

const PAGE = "/parent/children/3/progress";
const ROUTE = "GET /api/children/{child_id}/progress" as const;
const WEEKS = ["2026-10-19", "2026-10-26", "2026-11-02"];

function empty(overrides: Partial<ChildProgress> = {}): ChildProgress {
  return {
    child_id: 3,
    start: "2026-10-19",
    end: "2026-11-05",
    group: "week",
    tz: "UTC",
    first_practice: "2025-01-02", // a long history unless a test says otherwise (TASK-61)
    periods: WEEKS,
    close_weight: 0.5,
    targets: [],
    errors: { error_types: [], periods: WEEKS.map((period) => ({ period, missed: 0, untagged: 0, counts: {} })) },
    volume: WEEKS.map((period) => ({ period, sessions: 0, scored_attempts: 0, exposures: 0 })),
    intelligibility: [],
    ...overrides,
  };
}

function kTarget(overrides: Partial<TargetSeries> = {}): TargetSeries {
  return {
    target_id: 21,
    kind: "sound_position",
    process_id: null,
    phoneme_id: "k",
    position: "initial",
    in_cluster: null,
    level: "phrase",
    status: "active",
    points: [
      { period: "2026-10-26", level: "word", attempts: 10, correct: 6, close: 2, not_yet: 2, accuracy: 0.7 },
      { period: "2026-11-02", level: "word", attempts: 4, correct: 4, close: 0, not_yet: 0, accuracy: 1 },
      { period: "2026-11-02", level: "phrase", attempts: 5, correct: 2, close: 1, not_yet: 2, accuracy: 0.5 },
    ],
    level_changes: [
      {
        at: "2026-11-03T09:00:00Z",
        period: "2026-11-02",
        from_level: "word",
        to_level: "phrase",
        from_status: null,
        to_status: null,
        reason: "scheduler",
      },
    ],
    ...overrides,
  };
}

function full(): ChildProgress {
  return empty({
    targets: [kTarget()],
    errors: {
      error_types: ["fronting", "distortion"],
      periods: [
        { period: "2026-10-19", missed: 0, untagged: 0, counts: {} },
        { period: "2026-10-26", missed: 4, untagged: 1, counts: { fronting: 2, distortion: 1 } },
        { period: "2026-11-02", missed: 3, untagged: 0, counts: { fronting: 3 } },
      ],
    },
    volume: [
      { period: "2026-10-19", sessions: 0, scored_attempts: 0, exposures: 0 },
      { period: "2026-10-26", sessions: 2, scored_attempts: 10, exposures: 8 },
      { period: "2026-11-02", sessions: 3, scored_attempts: 9, exposures: 0 },
    ],
    intelligibility: [
      {
        probe_id: 5,
        recorded_at: "2026-10-28T12:00:00Z",
        kind: "naming",
        words_understood: 9,
        words_total: 15,
        percent_understood: 60,
        ratings: [{ rater_relation: "neighbour", rated_at: "2026-10-29T12:00:00Z", words_understood: 9, words_total: 15, percent: 60 }],
      },
    ],
  });
}

async function open(body: ChildProgress, extra = {}) {
  const view = renderAt(PAGE, { ...signedInRoutes(), ...extra, [ROUTE]: { body } });
  await screen.findByRole("heading", { level: 1, name: /Progress/ });
  await screen.findByRole("region", { name: "Practice" });
  return view;
}

describe("progress screen", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows an empty state for every chart when there is no data", async () => {
    await open(empty());
    expect(screen.getByRole("region", { name: "How often it was right" }).textContent).toContain(
      "No sounds to practise yet",
    );
    expect(screen.getByRole("region", { name: "What you heard" }).textContent).toContain("No Close or Not yet results");
    expect(screen.getByRole("region", { name: "Practice" }).textContent).toContain("No practice in this time yet.");
    expect(screen.getByRole("region", { name: "How well others understand" }).textContent).toContain(
      "No answered checks in this time.",
    );
    expect(document.querySelector(".recharts-wrapper")).toBeNull();
  });

  it("says a target with no practice yet has none, with its current level", async () => {
    await open(empty({ targets: [kTarget({ points: [], level_changes: [], level: "word" })] }));
    const section = screen.getByRole("region", { name: "How often it was right" });
    expect(section.textContent).toContain("Now: words");
    expect(section.textContent).toContain("No scored practice in this time yet.");
  });

  it("draws accuracy per target and level with level changes marked", async () => {
    await open(full());
    const section = screen.getByRole("region", { name: "How often it was right" });
    const article = within(section).getByRole("article");
    expect(article.textContent).toContain("Now: phrases");
    // One line per level, a marker for the change, and the change listed in words.
    await waitFor(() => expect(article.querySelectorAll(".recharts-line").length).toBe(2));
    expect(article.querySelectorAll(".recharts-reference-line").length).toBe(1);
    expect(article.textContent).toContain("→ phrases");
    const changes = within(article).getByRole("list", { name: "Changes" });
    expect(changes.textContent).toMatch(/moved to phrases \(suggestion approved\)/);
    // The numbers table: period, level, tries, percent right.
    const rows = within(article).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual([
      "WhenPractisingTriesRight",
      expect.stringMatching(/^Week of Oct 26words1070%$/),
      expect.stringMatching(/^Week of Nov 2words4100%$/),
      expect.stringMatching(/^Week of Nov 2phrases550%$/),
    ]);
    expect(section.textContent).toContain("A Close counts as 50% right.");
  });

  it("marks a status change as learned", async () => {
    await open(
      empty({
        targets: [
          kTarget({
            status: "mastered",
            level_changes: [
              {
                at: "2026-11-04T09:00:00Z",
                period: "2026-11-02",
                from_level: "phrase",
                to_level: "phrase",
                from_status: "active",
                to_status: "mastered",
                reason: "manual",
              },
            ],
          }),
        ],
      }),
    );
    const article = within(screen.getByRole("region", { name: "How often it was right" })).getByRole("article");
    expect(article.textContent).toContain("Now: phrases, learned");
    expect(within(article).getByRole("list", { name: "Changes" }).textContent).toMatch(/learned \(you changed it\)/);
    expect(article.textContent).toContain("→ learned");
  });

  it("draws error types, practice volume and the intelligibility trend", async () => {
    await open(full());
    const errors = screen.getByRole("region", { name: "What you heard" });
    await waitFor(() => expect(errors.querySelectorAll(".recharts-bar").length).toBeGreaterThan(0));
    const errorRows = within(errors).getAllByRole("row").map((r) => r.textContent);
    expect(errorRows[0]).toBe("WhenClose or Not yetSaying t for k and d for gRight sound, but not clear (like a lisp)Nothing picked");
    expect(errorRows.slice(1)).toEqual([expect.stringMatching(/Oct 264211$/), expect.stringMatching(/Nov 23300$/)]);

    const volume = screen.getByRole("region", { name: "Practice" });
    expect(volume.querySelectorAll(".recharts-wrapper").length).toBe(2); // sessions and tries apart
    expect(within(volume).getAllByRole("row").map((r) => r.textContent).slice(1)).toEqual([
      expect.stringMatching(/Oct 262108$/),
      expect.stringMatching(/Nov 2390$/),
    ]);

    const intel = screen.getByRole("region", { name: "How well others understand" });
    await waitFor(() => expect(intel.querySelectorAll(".recharts-line").length).toBe(1));
    expect(intel.textContent).toContain("60% of words understood");
    expect(intel.textContent).toContain("neighbour 60%");
  });

  it("uses clinical terms when the household picks them", async () => {
    await open(full(), clinicalTerms());
    expect(screen.getByRole("region", { name: "Accuracy per target" })).toBeTruthy();
    const errors = screen.getByRole("region", { name: "Error types" });
    expect(within(errors).getAllByRole("row")[0]?.textContent).toContain("Velar fronting");
    expect(screen.getByRole("region", { name: "Intelligibility" })).toBeTruthy();
  });

  it("asks for the chosen range in this device's time zone", async () => {
    const { api } = await open(full());
    const first = api.calls.find((c) => c.path === "/api/children/3/progress");
    expect(first?.search.get("group")).toBe("week");
    expect(first?.search.get("tz")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: /Show/ }), { target: { value: "4" } });
    await waitFor(() =>
      expect(api.calls.filter((c) => c.path === "/api/children/3/progress").at(-1)?.search.get("group")).toBe("day"),
    );
    const last = api.calls.filter((c) => c.path === "/api/children/3/progress").at(-1);
    const days = (Date.parse(last?.search.get("end") ?? "") - Date.parse(last?.search.get("start") ?? "")) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(21);
    expect(days).toBeLessThan(28);
  });

  it("offers the SLP summary PDF for the range on screen (TASK-18)", async () => {
    const { api } = await open(full());
    const link = screen.getByRole("link", { name: "Download a summary for the speech therapist (PDF)" });
    expect(link.hasAttribute("download")).toBe(true);
    const progressCall = api.calls.find((c) => c.path === "/api/children/3/progress");
    const href = new URL(link.getAttribute("href") ?? "", "https://app.test");
    expect(href.pathname).toBe("/api/children/3/slp-summary.pdf");
    expect(href.searchParams.get("start")).toBe(progressCall?.search.get("start"));
    expect(href.searchParams.get("end")).toBe(progressCall?.search.get("end"));
    expect(href.searchParams.get("tz")).toBe(progressCall?.search.get("tz"));
    expect(screen.getByText(/name is left off/)).toBeTruthy();
    // The range follows the Show choice.
    fireEvent.change(screen.getByRole("combobox", { name: /Show/ }), { target: { value: "52" } });
    const later = new URL(link.getAttribute("href") ?? "", "https://app.test");
    expect(Date.parse(later.searchParams.get("start") ?? "")).toBeLessThan(
      Date.parse(href.searchParams.get("start") ?? ""),
    );
  });

  it("names the SLP summary in clinical terms", async () => {
    await open(full(), clinicalTerms());
    expect(screen.getByRole("link", { name: "Download SLP summary (PDF)" })).toBeTruthy();
  });

  it.each([
    [5, 5, false],
    [6, 5, true],
  ])("with exactly %i error types draws %i of them and folds from the sixth (TASK-38)", async (n, drawn, folds) => {
    const ids = ["fronting", "stopping", "gliding", "cluster_reduction", "distortion", "other"].slice(0, n);
    const counts = Object.fromEntries(ids.map((id, i) => [id, ids.length - i]));
    const missed = Object.values(counts).reduce((a, b) => a + b, 0) + 1;
    await open(
      empty({
        errors: {
          error_types: ids,
          periods: WEEKS.map((period, i) =>
            i === 1 ? { period, missed, untagged: 1, counts } : { period, missed: 0, untagged: 0, counts: {} },
          ),
        },
      }),
    );
    const errors = screen.getByRole("region", { name: "What you heard" });
    // One bar series per type drawn, one for "Everything else" when any fold, one for Nothing picked.
    await waitFor(() => expect(errors.querySelectorAll(".recharts-bar").length).toBe(drawn + (folds ? 1 : 0) + 1));
    const legend = errors.querySelector(".recharts-legend-wrapper")?.textContent ?? "";
    expect(legend.includes("Everything else")).toBe(folds);
    expect(legend).toContain("Nothing picked");
    // The numbers table always lists every type.
    expect(within(errors).getAllByRole("columnheader")).toHaveLength(n + 3);
    // The folded series and Nothing picked use the two greys, never a sixth series color.
    const fills = [...errors.querySelectorAll(".recharts-legend-item path, .recharts-legend-item rect")].map((el) =>
      el.getAttribute("fill"),
    );
    expect(fills.filter((f) => f === "var(--chart-other)")).toHaveLength(folds ? 1 : 0);
    expect(fills.filter((f) => f === "var(--chart-untagged)")).toHaveLength(1);
  });

  it("folds error types by the same rule as the PDF: five, then the rest", () => {
    expect(TOP_ERROR_TYPES).toBe(5);
    expect(foldErrorTypes(["a", "b", "c", "d", "e"])).toEqual({ shown: ["a", "b", "c", "d", "e"], folded: [] });
    expect(foldErrorTypes(["a", "b", "c", "d", "e", "f"])).toEqual({ shown: ["a", "b", "c", "d", "e"], folded: ["f"] });
  });

  it("rounds accuracy to one decimal in the chart, tooltip and table alike (TASK-38)", async () => {
    expect(accuracyPercent(0.625)).toBe(62.5);
    expect(accuracyPercent(2 / 3)).toBe(66.7);
    expect(accuracyPercent(1)).toBe(100);
    // Half up, the same as the PDF's accuracy_text (pytest test_accuracy_rounds_half_up_like_the_screen).
    expect(accuracyPercent(0.0625)).toBe(6.3); // one Close in 8 tries at 0.5
    expect(accuracyPercent(0.3125)).toBe(31.3);
    expect(accuracyPercent(0.5625)).toBe(56.3);
    expect(accuracyPercent(0.8125)).toBe(81.3);
    expect(accuracyPercent(201 / 400)).toBe(50.3); // 0.5025 * 1000 is 502.49999999999994 as a float
    await open(
      empty({
        targets: [
          kTarget({
            level_changes: [],
            points: [{ period: "2026-11-02", level: "word", attempts: 8, correct: 4, close: 2, not_yet: 2, accuracy: 0.625 }],
          }),
        ],
      }),
    );
    const article = within(screen.getByRole("region", { name: "How often it was right" })).getByRole("article");
    const rows = within(article).getAllByRole("row").map((r) => r.textContent);
    expect(rows[1]).toMatch(/words862\.5%$/);
  });

  it("puts the range label above its choice, not centred in a row (TASK-38)", async () => {
    await open(full());
    const label = screen.getByRole("combobox", { name: /Show/ }).closest("label");
    expect(label?.className).toBe("range-pick");
  });

  it("offers the SLP summary PDF on the child page too, for the last 12 weeks (TASK-38)", async () => {
    renderAt("/parent/children/3", signedInRoutes());
    const link = await screen.findByRole("link", { name: "Download a summary for the speech therapist (PDF)" });
    expect(link.hasAttribute("download")).toBe(true);
    const href = new URL(link.getAttribute("href") ?? "", "https://app.test");
    expect(href.pathname).toBe("/api/children/3/slp-summary.pdf");
    const days = (Date.parse(href.searchParams.get("end") ?? "") - Date.parse(href.searchParams.get("start") ?? "")) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(77);
    expect(days).toBeLessThan(84);
    expect(href.searchParams.get("tz")).toBeTruthy();
    expect(screen.getByText(/Covers the last 12 weeks/)).toBeTruthy();
  });

  // --- TASK-61: the opening range and the summary line --------------------------------------

  const progressCalls = (api: { calls: { path: string; search: URLSearchParams }[] }) =>
    api.calls.filter((c) => c.path === "/api/children/3/progress");
  /** Today as an ISO day on this device's calendar. */
  const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  it("keeps 12 weeks by week for a long history, in one request", async () => {
    const { api } = await open(full());
    expect((screen.getByRole("combobox", { name: /Show/ }) as HTMLSelectElement).value).toBe("12");
    expect(progressCalls(api).map((c) => c.search.get("group"))).toEqual(["week"]);
  });

  it.each([
    ["a first try today", todayIso()],
    ["no try yet", null],
  ])("opens on 4 weeks by day for %s", async (_label, first) => {
    const { api } = await open(empty({ first_practice: first }));
    await waitFor(() => expect((screen.getByRole("combobox", { name: /Show/ }) as HTMLSelectElement).value).toBe("4"));
    const calls = progressCalls(api);
    expect(calls.map((c) => c.search.get("group"))).toEqual(["week", "day"]);
    const last = calls.at(-1);
    const days = (Date.parse(last?.search.get("end") ?? "") - Date.parse(last?.search.get("start") ?? "")) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(21);
    expect(days).toBeLessThan(28);
    // The PDF link follows the range on screen.
    const href = new URL(
      screen.getByRole("link", { name: "Download a summary for the speech therapist (PDF)" }).getAttribute("href") ?? "",
      "https://app.test",
    );
    expect(href.searchParams.get("start")).toBe(last?.search.get("start"));
  });

  it("lets a range the parent picks win over the opening one", async () => {
    const { api } = await open(empty({ first_practice: todayIso() }));
    await waitFor(() => expect(progressCalls(api)).toHaveLength(2));
    fireEvent.change(screen.getByRole("combobox", { name: /Show/ }), { target: { value: "12" } });
    await waitFor(() => expect(progressCalls(api)).toHaveLength(3));
    expect(progressCalls(api).at(-1)?.search.get("group")).toBe("week");
    expect((screen.getByRole("combobox", { name: /Show/ }) as HTMLSelectElement).value).toBe("12");
  });

  it("picks the opening range from the first try's day", () => {
    const thursday = new Date(2026, 10, 5, 12); // the 4-week range starts Monday 2026-10-12
    expect(openingWeeks(null, thursday)).toBe(4);
    expect(openingWeeks(undefined, thursday)).toBe(4);
    expect(openingWeeks("2026-11-05", thursday)).toBe(4);
    expect(openingWeeks("2026-10-12", thursday)).toBe(4);
    expect(openingWeeks("2026-10-11", thursday)).toBe(12);
    expect(openingWeeks("2025-01-02", thursday)).toBe(12);
  });

  it("counts this week from Monday, by day or by week", () => {
    const thursday = new Date(2026, 10, 5, 12);
    const v = (period: string, sessions: number, scored_attempts: number) => ({ period, sessions, scored_attempts, exposures: 4 });
    expect(thisWeek([v("2026-10-26", 2, 10), v("2026-11-02", 3, 9)], thursday)).toEqual({ sessions: 3, tries: 9 });
    expect(thisWeek([v("2026-11-01", 5, 5), v("2026-11-02", 1, 2), v("2026-11-05", 1, 3)], thursday)).toEqual({
      sessions: 2,
      tries: 5,
    });
    expect(thisWeek([v("2026-10-26", 2, 10)], thursday)).toEqual({ sessions: 0, tries: 0 });
  });

  it("says this week's practice and what is being practiced before the charts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 5, 12)); // Thursday; this week starts 2026-11-02
    const learned = kTarget({ target_id: 22, phoneme_id: "g", status: "mastered" });
    await open({ ...full(), targets: [kTarget(), learned] });
    const title = within(screen.getByRole("region", { name: "How often it was right" })).getAllByRole("article")[0]?.getAttribute("aria-label");
    const line = screen.getByText(/^This week:/);
    expect(line.textContent).toBe(`This week: 3 sessions and 9 scored tries. Practicing ${title}.`);
    // Before the first chart.
    const first = screen.getByRole("region", { name: "How often it was right" });
    expect(line.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("words the summary for one of each and for nothing to practice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 5, 12));
    const one = WEEKS.map((period, i) => ({ period, sessions: i === 2 ? 1 : 0, scored_attempts: i === 2 ? 1 : 0, exposures: 0 }));
    await open(empty({ volume: one }));
    expect(screen.getByText(/^This week:/).textContent).toBe("This week: 1 session and 1 scored try. No sounds to practice yet.");
  });

  it("is linked from the child page", async () => {
    renderAt("/parent/children/3", signedInRoutes());
    // The targets panel's link; the quick actions have one too (TASK-65, child-hub.test.tsx).
    const targets = await screen.findByRole("region", { name: "Targets" });
    const link = within(targets).getByRole("link", { name: "See progress" });
    expect(link.getAttribute("href")).toBe(PAGE);
  });
});
