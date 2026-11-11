import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Suggestion } from "../api/types";
import type { Handler, Reply, RouteKey } from "../test/api";
import { suggestion, target } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

/** TASK-13: open suggestions on the child page, with Approve and Dismiss (SPEC 11, 14). */

const MENTION = suggestion({
  id: 52,
  kind: "mention_to_slp",
  target_id: null,
  detail: {
    from_level: null,
    to_level: null,
    analysis_id: 4,
    code: "mention_to_slp",
    params: { words: 1 },
    text: "Some words come out differently each time.",
    words: ["cookie"],
  },
});

function page(list: Suggestion[], extra: Partial<Record<RouteKey, Handler | Reply>> = {}) {
  return renderAt("/parent/children/3", {
    ...signedInRoutes(),
    "GET /api/children/{child_id}/targets": { body: [target()] },
    "GET /api/children/{child_id}/suggestions": { body: list },
    ...extra,
  });
}

async function panel(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Suggestions" });
}

describe("child page: suggestions", () => {
  it("shows nothing when there are no open suggestions", async () => {
    page([]);
    await screen.findByRole("region", { name: "Targets" });
    expect(screen.queryByRole("region", { name: "Suggestions" })).toBeNull();
  });

  it("words each kind in everyday words, with its target and what it was judged on", async () => {
    page([
      suggestion(),
      suggestion({ id: 53, kind: "step_back", detail: { from_level: "word", to_level: "syllable", accuracy: 0.2, attempts: 20 } }),
      suggestion({ id: 54, kind: "level_up", detail: { from_level: "sentence", to_level: null, to_status: "mastered", accuracy: 0.9, attempts: 20 } }),
      suggestion({ id: 55, kind: "resolved", detail: { from_level: "word", to_level: null, to_status: "mastered", accuracy: 0.8, attempts: 5, cycle: 2 } }),
      MENTION,
    ]);
    const items = within(await panel()).getAllByRole("listitem");
    const text = items.map((li) => li.textContent ?? "");
    expect(text[0]).toContain("Ready to try phrases?");
    expect(text[0]).toContain("“k” at the start");
    expect(text[0]).toContain("85% right over the last 20 tries.");
    expect(text[1]).toContain("Step back to sound with a vowel?");
    expect(text[2]).toContain("Looks learned. Mark it as learned?");
    expect(text[3]).toContain("Looks resolved");
    expect(text[3]).toContain("80% right on the check tries in round 2.");
    expect(text[4]).toContain("Mention to your speech therapist (SLP)");
    expect(text[4]).toContain("Some words come out differently each time.");
    expect(within(items[4] as HTMLElement).getByRole("button", { name: "Got it" })).toBeTruthy();
  });

  it("uses clinical terms when the household chose them", async () => {
    page([suggestion()], clinicalTerms());
    expect((await panel()).textContent).toContain("Advance to the phrase level?");
  });

  it("approve applies it, reloads the targets and takes it off the list", async () => {
    const { api } = page([suggestion(), MENTION], {
      "POST /api/suggestions/{suggestion_id}/approve": (c) => ({
        body: suggestion({ id: Number(c.params.suggestion_id), status: "approved", resolved_at: "2026-11-05T11:00:00Z" }),
      }),
    });
    const section = await panel();
    await waitFor(() => expect(within(section).getAllByRole("listitem")).toHaveLength(2));
    const before = api.callsTo("GET /api/children/{child_id}/targets").length;
    fireEvent.click(within(section).getAllByRole("button", { name: "Approve" })[0] as HTMLElement);
    await waitFor(() => expect(within(section).getAllByRole("listitem")).toHaveLength(1));
    expect(api.callsTo("POST /api/suggestions/{suggestion_id}/approve").map((c) => c.params.suggestion_id)).toEqual(["51"]);
    await waitFor(() => expect(api.callsTo("GET /api/children/{child_id}/targets").length).toBe(before + 1));
  });

  it("dismiss takes it off without reloading the targets; the panel goes when empty", async () => {
    const { api } = page([suggestion()], {
      "POST /api/suggestions/{suggestion_id}/dismiss": { body: suggestion({ status: "dismissed", resolved_at: "2026-11-05T11:00:00Z" }) },
    });
    const section = await panel();
    const before = api.callsTo("GET /api/children/{child_id}/targets").length;
    fireEvent.click(within(section).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Suggestions" })).toBeNull());
    expect(api.callsTo("POST /api/suggestions/{suggestion_id}/dismiss")).toHaveLength(1);
    expect(api.callsTo("GET /api/children/{child_id}/targets").length).toBe(before);
  });

  it("after 409 suggestion_stale keeps the card with its reason, without buttons, and reloads the targets", async () => {
    const { api } = page([suggestion(), MENTION], {
      "POST /api/suggestions/{suggestion_id}/approve": {
        status: 409,
        body: { detail: "no longer applies", code: "suggestion_stale", params: {} },
      },
    });
    const section = await panel();
    const before = api.callsTo("GET /api/children/{child_id}/targets").length;
    const card = within(section).getAllByRole("listitem")[0] as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Approve" }));
    expect((await within(card).findByRole("alert")).textContent).toContain("This suggestion no longer fits");
    expect(within(card).getByText("No longer applies.")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Dismiss" })).toBeNull();
    expect(within(section).getAllByRole("listitem")).toHaveLength(2);
    await waitFor(() => expect(api.callsTo("GET /api/children/{child_id}/targets").length).toBe(before + 1));
  });

  it("after 409 suggestion_resolved shows the outcome it was given elsewhere, without buttons", async () => {
    page([suggestion()], {
      "POST /api/suggestions/{suggestion_id}/dismiss": {
        status: 409,
        body: { detail: "already", code: "suggestion_resolved", params: { status: "approved" } },
      },
    });
    const section = await panel();
    fireEvent.click(within(section).getByRole("button", { name: "Dismiss" }));
    expect((await within(section).findByRole("alert")).textContent).toContain("already been dealt with");
    expect(within(section).getByText("Approved.")).toBeTruthy();
    expect(within(section).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(within(section).queryByRole("button", { name: "Dismiss" })).toBeNull();
  });

  it("another error keeps the buttons so the parent can try again", async () => {
    page([suggestion()], {
      "POST /api/suggestions/{suggestion_id}/approve": {
        status: 409,
        body: { detail: "record first", code: "needs_recording", params: { phoneme: "k", level: "syllable", what: "a syllable" } },
      },
    });
    const section = await panel();
    fireEvent.click(within(section).getByRole("button", { name: "Approve" }));
    await within(section).findByRole("alert");
    expect(within(section).getByRole("button", { name: "Approve" })).toBeTruthy();
  });
});
