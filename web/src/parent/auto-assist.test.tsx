import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Child } from "../api/types";
import { agreement, child } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

const ROUTE = "GET /api/children/{child_id}/auto-assist/agreement" as const;

const pair = (id: number, parent: "correct" | "close" | "not_yet", suggested: "correct" | "close" | "not_yet") => ({
  attempt_id: id,
  session_id: 5,
  created_at: "2026-11-05T12:00:00Z",
  word_id: "key",
  word: "key",
  level: "word" as const,
  parent_result: parent,
  suggested_result: suggested,
  score: 65,
});

describe("auto-assist panel on the child page (SPEC 15, TASK-20)", () => {
  it("is not shown, and not loaded, while the child has not opted in", async () => {
    const { api } = renderAt("/parent/children/3", signedInRoutes());
    await screen.findByRole("heading", { name: "Testy" });
    expect(screen.queryByRole("region", { name: "Scoring helper" })).toBeNull();
    expect(api.callsTo(ROUTE)).toHaveLength(0);
  });

  it("leads with percent agreement in plain words, kappa behind a detail, and the suggestions beside the parent's score", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child({ auto_assist: true }) },
      [ROUTE]: {
        body: agreement({ enabled: true, provider: "fake", ready: true, n: 24, agreed: 18, percent_agreement: 0.75, kappa: 0.5083, recent: [pair(1, "correct", "close"), pair(2, "not_yet", "not_yet")] }),
      },
    });
    const panel = await screen.findByRole("region", { name: "Scoring helper" });
    expect((await within(panel).findByTestId("agreement")).textContent).toBe("It agrees with you 75% of the time, over 24 tries.");
    const kappa = within(panel).getByTestId("kappa");
    expect(kappa.closest("details")?.querySelector("summary")?.textContent).toBe("What about lucky matches?");
    expect(kappa.textContent).toBe(
      "Some of those matches would happen by luck. Leaving those out, it's a fair match (kappa 0.51, where 1 is a perfect match and 0 is no better than luck).",
    );
    const rows = within(panel).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual(["WordYour scoreSuggested", "keyCorrectClose", "keyNot yetNot yet"]);
    expect(within(panel).queryByText(/isn't set up/)).toBeNull();
  });

  it("says when there are too few pairs, and when no provider is set up", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child({ auto_assist: true }) },
      [ROUTE]: { body: agreement({ enabled: true, n: 3 }) },
    });
    const panel = await screen.findByRole("region", { name: "Scoring helper" });
    expect((await within(panel).findByTestId("agreement")).textContent).toBe("Not enough tries to compare yet: 3 of the 20 needed.");
    expect(await within(panel).findByText(/isn't set up in this app yet/)).toBeTruthy();
    expect(within(panel).getByText("No suggested scores yet.")).toBeTruthy();
  });

  it("explains an undefined kappa", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child({ auto_assist: true }) },
      [ROUTE]: { body: agreement({ enabled: true, ready: true, provider: "fake", n: 20, agreed: 20, percent_agreement: 1, kappa: null }) },
    });
    const panel = await screen.findByRole("region", { name: "Scoring helper" });
    expect((await within(panel).findByTestId("agreement")).textContent).toBe("It agrees with you 100% of the time, over 20 tries.");
    expect(within(panel).getByTestId("kappa").textContent).toBe(
      "Every score so far was the same, so the app can't tell yet how many of the matches were luck.",
    );
  });

  it("uses clinical terms when the household picked them", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      ...clinicalTerms(),
      "GET /api/children/{child_id}": { body: child({ auto_assist: true }) },
      [ROUTE]: { body: agreement({ enabled: true, ready: true, provider: "fake", n: 40, agreed: 34, percent_agreement: 0.85, kappa: 0.81 }) },
    });
    const panel = await screen.findByRole("region", { name: "Auto-assist scoring" });
    expect((await within(panel).findByTestId("agreement")).textContent).toBe("Percent agreement 85% (n = 40). Cohen's kappa 0.81 (almost perfect).");
    expect(within(panel).queryByTestId("kappa")).toBeNull();
  });
});

describe("auto-assist opt-in in the child form (TASK-20)", () => {
  it("is off by default and sends only auto_assist, so the settings stay the age defaults", async () => {
    const { api } = renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "PATCH /api/children/{child_id}": ({ body }) => ({ body: child({ ...(body as Partial<Child>) }) }),
    });
    const box = (await screen.findByRole("checkbox", { name: /suggest a score from a recording/i })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(screen.getByTestId("settings-source").textContent).toMatch(/the usual settings for children/i);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    expect(api.callsTo("PATCH /api/children/{child_id}")[0]?.body).toEqual({ auto_assist: true });
  });

  it("turns it off again", async () => {
    const { api } = renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child({ auto_assist: true }) },
      "PATCH /api/children/{child_id}": ({ body }) => ({ body: child({ ...(body as Partial<Child>) }) }),
    });
    const box = (await screen.findByRole("checkbox", { name: /suggest a score from a recording/i })) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    expect(api.callsTo("PATCH /api/children/{child_id}")[0]?.body).toEqual({ auto_assist: false });
  });

  it("is not offered when adding a child", async () => {
    renderAt("/parent/children/new", signedInRoutes());
    await screen.findByLabelText("Name");
    expect(screen.queryByRole("checkbox", { name: /suggest a score/i })).toBeNull();
  });
});
