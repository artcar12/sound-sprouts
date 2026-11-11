import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { child, goal } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";
import { UNDO_MS } from "./GoalReview";

/** TASK-67: unsaved edits ask before leaving, a removed target can be put back, detours lead back. */

const refuse = () => {
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  return confirm;
};

const k = goal().targets[0]!;
const s = {
  ...k,
  kind: "sound" as const,
  phoneme_id: "s",
  phoneme: { id: "s", name: "/s/", plain_name: "s", review_status: "reviewed" as const },
  position: null,
  in_cluster: null,
  words: [
    { word_id: "sun", role: "target" as const },
    { word_id: "bus", role: "target" as const },
  ],
  pairs_needing_picture: [],
  flags: [],
};
const twoTargets = () => ({ ...signedInRoutes(), ...clinicalTerms(), "GET /api/goals/{goal_id}": { body: goal({ targets: [k, s] }) } });
const titles = () => screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"));

afterEach(() => {
  vi.useRealTimers();
});

describe("goal review: leave guard", () => {
  it("asks before leaving an edited draft, and not once it is saved", async () => {
    renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      "GET /api/goals/{goal_id}": { body: goal() },
      "PUT /api/goals/{goal_id}/targets": { body: goal() },
    });
    const card = await screen.findByRole("article");
    fireEvent.click(within(card).getByRole("checkbox", { name: "cup" }));
    const confirm = refuse();
    fireEvent.click(screen.getByRole("link", { name: "← Back to the child" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe("/parent/goals/11");
    // The picture detour asks too.
    fireEvent.click(within(card).getByRole("link", { name: "Add pictures" }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(window.location.pathname).toBe("/parent/goals/11");

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    // The unsaved-changes hint goes once the save has landed.
    await waitFor(() => expect(screen.queryByText(/You have unsaved changes/)).toBeNull());
    fireEvent.click(screen.getByRole("link", { name: "← Back to the child" }));
    expect(confirm).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(window.location.pathname).toBe("/parent/children/3"));
  });
});

describe("goal review: undo a removed target", () => {
  it("puts the target back in its place and leaves the draft as it was", async () => {
    renderAt("/parent/goals/11", twoTargets());
    const first = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    expect(titles()).toHaveLength(2);
    fireEvent.click(within(first).getByRole("button", { name: "Remove this target" }));
    expect(titles()).toHaveLength(1);
    const status = screen.getByRole("status");
    expect(status.textContent).toMatch(/Removed \/k\/ at the start/i);

    fireEvent.click(within(status).getByRole("button", { name: "Undo" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(titles()[0]).toMatch(/\/k\/ at the start/i);
    expect(titles()[1]).toMatch(/\/s\/ anywhere/i);
    // Nothing else had changed, so there is nothing to save and leaving does not ask.
    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("puts the target back exactly, with its unticked words still unticked and able to come back", async () => {
    const { api } = renderAt("/parent/goals/11", { ...twoTargets(), "PUT /api/goals/{goal_id}/targets": { body: goal({ targets: [k, s] }) } });
    const kCard = () => screen.getByRole("article", { name: /\/k\/ at the start/i });
    await screen.findByRole("article", { name: /\/k\/ at the start/i });
    fireEvent.click(within(kCard()).getByRole("checkbox", { name: "cup" }));
    fireEvent.click(within(kCard()).getByRole("button", { name: "Remove this target" }));
    fireEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "Undo" }));

    const cup = within(kCard()).getByRole("checkbox", { name: "cup" }) as HTMLInputElement;
    expect(cup.checked).toBe(false);
    expect((within(kCard()).getByRole("checkbox", { name: "key" }) as HTMLInputElement).checked).toBe(true);
    // Saving now sends the target without the unticked word.
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.callsTo("PUT /api/goals/{goal_id}/targets")).toHaveLength(1));
    const sent = api.callsTo("PUT /api/goals/{goal_id}/targets")[0]?.body as { targets: { phoneme_id?: string; words: { word_id: string }[] }[] };
    expect(sent.targets.map((tg) => tg.phoneme_id)).toEqual(["k", "s"]);
    expect(sent.targets[0]?.words.map((w) => w.word_id)).toEqual(["key"]);
  });

  it("lets a word unticked before the remove be ticked again after the undo", async () => {
    renderAt("/parent/goals/11", twoTargets());
    const kCard = () => screen.getByRole("article", { name: /\/k\/ at the start/i });
    await screen.findByRole("article", { name: /\/k\/ at the start/i });
    fireEvent.click(within(kCard()).getByRole("checkbox", { name: "cup" }));
    fireEvent.click(within(kCard()).getByRole("button", { name: "Remove this target" }));
    fireEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "Undo" }));
    fireEvent.click(within(kCard()).getByRole("checkbox", { name: "cup" }));
    expect((within(kCard()).getByRole("checkbox", { name: "cup" }) as HTMLInputElement).checked).toBe(true);
  });

  it("keeps earlier unsaved edits unsaved after an undo", async () => {
    renderAt("/parent/goals/11", twoTargets());
    const sCard = await screen.findByRole("article", { name: /\/s\/ anywhere/i });
    fireEvent.click(within(sCard).getByRole("checkbox", { name: "sun" }));
    fireEvent.click(within(screen.getByRole("article", { name: /\/k\/ at the start/i })).getByRole("button", { name: "Remove this target" }));
    fireEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "Undo" }));
    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("offers the undo for a few seconds only", async () => {
    renderAt("/parent/goals/11", twoTargets());
    const first = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    vi.useFakeTimers();
    fireEvent.click(within(first).getByRole("button", { name: "Remove this target" }));
    expect(screen.getByRole("status")).toBeTruthy();
    act(() => vi.advanceTimersByTime(UNDO_MS - 100));
    expect(screen.getByRole("status")).toBeTruthy();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole("status")).toBeNull();
    expect(titles()).toHaveLength(1);
  });
});

describe("goal review: detours lead back", () => {
  it("adds a way back to the goal on the pictures page, kept while searching", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal() } });
    const card = await screen.findByRole("article");
    fireEvent.click(within(card).getByRole("link", { name: "Add pictures" }));
    await waitFor(() => expect(window.location.search).toBe("?goal=11"));
    const back = await screen.findByRole("link", { name: "← Back to the goal" });
    expect(back.getAttribute("href")).toBe("/parent/goals/11");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "key" } });
    expect(new URLSearchParams(window.location.search).get("goal")).toBe("11");
    fireEvent.click(screen.getByRole("link", { name: "← Back to the goal" }));
    await waitFor(() => expect(window.location.pathname).toBe("/parent/goals/11"));
    expect(await screen.findByRole("article")).toBeTruthy();
  });

  it("shows no way back when the pictures page was opened on its own", async () => {
    renderAt("/parent/words", signedInRoutes());
    await screen.findByRole("searchbox");
    expect(screen.queryByRole("link", { name: "← Back to the goal" })).toBeNull();
  });
});

describe("paste SLP goals: leave guard", () => {
  it("asks before leaving pasted text", async () => {
    renderAt("/parent/children/3/goals/paste", signedInRoutes());
    fireEvent.change(await screen.findByLabelText(/paste the slp's goals/i), { target: { value: "Testy fronts /k/." } });
    const confirm = refuse();
    fireEvent.click(screen.getByRole("link", { name: "list of names to take out" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe("/parent/children/3/goals/paste");
  });

  it("does not ask when regenerating from the old text unchanged", async () => {
    renderAt("/parent/children/3/goals/paste?replaces=11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal() } });
    await waitFor(() =>
      expect((screen.getByLabelText(/paste the slp's goals/i) as HTMLTextAreaElement).value).toBe(goal().input_text),
    );
    const confirm = refuse();
    fireEvent.click(screen.getByRole("link", { name: "list of names to take out" }));
    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(window.location.pathname).toBe("/parent/privacy"));
  });
});

describe("child form: leave guard", () => {
  it("asks before Cancel drops an edit, and a save goes without asking", async () => {
    const { api } = renderAt("/parent/children/3/edit", { ...signedInRoutes(), "PATCH /api/children/{child_id}": { body: child() } });
    fireEvent.change(await screen.findByLabelText("Interests"), { target: { value: "trains" } });
    const confirm = refuse();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe("/parent/children/3/edit");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    await waitFor(() => expect(window.location.pathname).toBe("/parent/children/3"));
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("leaves an untouched form without asking", async () => {
    renderAt("/parent/children/new", signedInRoutes());
    await screen.findByLabelText("Interests");
    const confirm = refuse();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(window.location.pathname).toBe("/parent"));
  });

  it("asks before leaving a half-filled new child", async () => {
    renderAt("/parent/children/new", signedInRoutes());
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Testy" } });
    const confirm = refuse();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe("/parent/children/new");
  });
});
