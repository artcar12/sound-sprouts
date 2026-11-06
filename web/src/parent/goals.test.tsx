import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { goal } from "../test/fixtures";
import { renderAt, signedInRoutes } from "../test/render";

const preview = {
  text: "[CHILD] fronts /k/ at the start of words. [CHILD] sees [SLP] weekly.",
  replacements: [
    { label: "CHILD", count: 2 },
    { label: "SLP", count: 1 },
  ],
  age_months: 50,
  llm_configured: true,
};

describe("paste SLP goals: redaction preview", () => {
  it("shows the redacted text with counts, lets the parent edit it, and sends the edited text", async () => {
    const { api } = renderAt("/parent/children/3/goals/paste", {
      ...signedInRoutes(),
      "POST /api/children/{child_id}/goals/redact": { body: preview },
      "POST /api/children/{child_id}/goals/from-slp-text": { status: 201, body: goal() },
      "GET /api/goals/{goal_id}": { body: goal() },
    });
    fireEvent.change(await screen.findByLabelText(/paste the slp's goals/i), {
      target: { value: "Testy fronts /k/ at the start of words. Testy sees Dr Example weekly." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check what will be sent" }));

    const editor = (await screen.findByLabelText(/text that will be sent/i)) as HTMLTextAreaElement;
    expect(editor.value).toBe(preview.text);
    const counts = screen.getByRole("list", { name: /removed/i });
    expect(counts.textContent).toMatch(/\[CHILD\]\s*×\s*2/);
    expect(counts.textContent).toMatch(/\[SLP\]\s*×\s*1/);
    // Nothing is sent before this step; the age goes instead of the birth date.
    expect(screen.getByText(/4 years 2 months/)).toBeTruthy();

    // Re-redaction warning, and the over-redaction caveat.
    const warnings = screen.getByRole("note");
    expect(warnings.textContent).toMatch(/redacted again/i);
    expect(warnings.textContent).toMatch(/can't be un-redacted/i);

    fireEvent.change(editor, { target: { value: "[CHILD] fronts /k/ at the start of words." } });
    fireEvent.click(screen.getByRole("button", { name: "Send to make a draft" }));
    await waitFor(() => expect(api.callsTo("POST /api/children/{child_id}/goals/from-slp-text")).toHaveLength(1));
    expect(api.callsTo("POST /api/children/{child_id}/goals/from-slp-text")[0]?.body).toEqual({
      text: "[CHILD] fronts /k/ at the start of words.",
    });
    await waitFor(() => expect(window.location.pathname).toBe("/parent/goals/11"));
  });

  it("turns the paste path off when the LLM isn't configured", async () => {
    renderAt("/parent/children/3/goals/paste", {
      ...signedInRoutes(),
      "POST /api/children/{child_id}/goals/redact": { body: { ...preview, llm_configured: false } },
    });
    fireEvent.change(await screen.findByLabelText(/paste the slp's goals/i), { target: { value: "Testy fronts /k/." } });
    fireEvent.click(screen.getByRole("button", { name: "Check what will be sent" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/isn't set up/i);
    expect((screen.getByRole("button", { name: "Send to make a draft" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("link", { name: /pick from the lists/i })).toBeTruthy();
  });

  it("turns the paste path off after a 503 and keeps the text on a 502", async () => {
    let status = 502;
    renderAt("/parent/children/3/goals/paste", {
      ...signedInRoutes(),
      "POST /api/children/{child_id}/goals/redact": { body: preview },
      "POST /api/children/{child_id}/goals/from-slp-text": () => ({
        status,
        body: { detail: status === 502 ? "The replies didn't validate. Try again." : "The LLM is not configured on this server." },
      }),
    });
    fireEvent.change(await screen.findByLabelText(/paste the slp's goals/i), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Check what will be sent" }));
    const send = (await screen.findByRole("button", { name: "Send to make a draft" })) as HTMLButtonElement;
    fireEvent.click(send);
    expect((await screen.findByRole("alert")).textContent).toMatch(/didn't validate/);
    expect(send.disabled).toBe(false);

    status = 503;
    fireEvent.click(send);
    expect((await screen.findByRole("status")).textContent).toMatch(/not configured/i);
    expect(send.disabled).toBe(true);
  });

  it("regenerates: sends replaces_goal_id with the old draft's text", async () => {
    const { api } = renderAt("/parent/children/3/goals/paste?replaces=11", {
      ...signedInRoutes(),
      "GET /api/goals/{goal_id}": { body: goal() },
      "POST /api/children/{child_id}/goals/redact": { body: preview },
      "POST /api/children/{child_id}/goals/from-slp-text": { status: 201, body: goal({ id: 12 }) },
    });
    const input = (await screen.findByLabelText(/paste the slp's goals/i)) as HTMLTextAreaElement;
    await waitFor(() => expect(input.value).toBe(goal().input_text));
    expect(screen.getByText(/replaces the draft/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check what will be sent" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send to make a draft" }));
    await waitFor(() =>
      expect(api.callsTo("POST /api/children/{child_id}/goals/from-slp-text")[0]?.body).toEqual({
        text: preview.text,
        replaces_goal_id: 11,
      }),
    );
  });
});

describe("goal review", () => {
  it("shows targets, flags, unmapped items, notes and the suggested approach with review labels", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal() } });
    const target = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    expect(within(target).getAllByText("Unreviewed").length).toBeGreaterThanOrEqual(2); // phoneme norm + flag
    expect(within(target).getByText(/past the typical age/i)).toBeTruthy();
    expect(within(target).getByText("key")).toBeTruthy();
    expect(within(target).getByText(/needs a picture/i).closest("section")?.textContent).toMatch(/kite/);

    const unmapped = screen.getByRole("region", { name: /not mapped/i });
    expect(unmapped.textContent).toMatch(/Improve narrative retell/);
    expect(unmapped.textContent).toMatch(/Language goal, not a speech sound/);

    expect(screen.getByRole("region", { name: /what the app changed/i }).textContent).toMatch(/Moved \/s\//);

    const suggested = screen.getByRole("region", { name: /suggested approach/i });
    expect(suggested.textContent).toMatch(/Minimal pairs/);
    expect(suggested.textContent).toMatch(/not applied/i);
    expect(within(suggested).queryByRole("button")).toBeNull();

    // The child's current approach is unreviewed.
    expect(within(screen.getByTestId("goal-approach")).getByText("Unreviewed")).toBeTruthy();
  });

  it("edits a level and a word list, then approves", async () => {
    const { api } = renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      "GET /api/goals/{goal_id}": { body: goal() },
      "PUT /api/goals/{goal_id}/targets": ({ body }) => ({ body: goal({ targets: [{ ...goal().targets[0]!, ...((body as { targets: object[] }).targets[0] as object) }] }) }),
      "POST /api/goals/{goal_id}/approve": { body: goal({ status: "approved", approved_at: "2026-11-02T10:00:00Z", target_ids: [5] }) },
    });
    const target = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    fireEvent.change(within(target).getByLabelText("Level"), { target: { value: "phrase" } });
    fireEvent.click(within(target).getByRole("checkbox", { name: "cup" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.callsTo("PUT /api/goals/{goal_id}/targets")).toHaveLength(1));
    const sent = api.callsTo("PUT /api/goals/{goal_id}/targets")[0]?.body as { targets: { level: string; words: { word_id: string }[] }[] };
    expect(sent.targets[0]?.level).toBe("phrase");
    expect(sent.targets[0]?.words.map((w) => w.word_id)).toEqual(["key"]);

    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(api.callsTo("POST /api/goals/{goal_id}/approve")).toHaveLength(1));
    expect(await screen.findByText(/approved/i, { selector: ".status" })).toBeTruthy();
  });

  it("asks before regenerating and says the old draft is archived", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal() } });
    fireEvent.click(await screen.findByRole("button", { name: "Regenerate" }));
    const confirm = screen.getByRole("group", { name: "Regenerate" });
    expect(confirm.textContent).toMatch(/archived/i);
    fireEvent.click(within(confirm).getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/parent/children/3/goals/paste?replaces=11"));
  });
});

describe("goal from lists", () => {
  it("builds picks from the reference lists with norms labelled unreviewed", async () => {
    const { api } = renderAt("/parent/children/3/goals/new", {
      ...signedInRoutes(),
      "POST /api/children/{child_id}/goals/from-lists": { status: 201, body: goal({ source: "lists" }) },
      "GET /api/goals/{goal_id}": { body: goal({ source: "lists" }) },
    });
    // Traditional takes sound and sound_position, not pattern.
    const kind = (await screen.findByLabelText("What to practise")) as HTMLSelectElement;
    expect((kind.querySelector('option[value="pattern"]') as HTMLOptionElement).disabled).toBe(true);
    fireEvent.change(kind, { target: { value: "sound_position" } });
    const sound = screen.getByLabelText("Sound") as HTMLSelectElement;
    fireEvent.change(sound, { target: { value: "k" } });
    expect(screen.getByTestId("norm").textContent).toMatch(/3 years 6 months/);
    expect(within(screen.getByTestId("norm")).getByText("Unreviewed")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Position"), { target: { value: "final" } });
    fireEvent.change(screen.getByLabelText("Clusters"), { target: { value: "false" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to the goal" }));
    fireEvent.click(screen.getByRole("button", { name: "Make a draft" }));
    await waitFor(() => expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")).toHaveLength(1));
    expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")[0]?.body).toEqual({
      picks: [{ kind: "sound_position", phoneme_id: "k", position: "final", in_cluster: false, level: "word" }],
    });
  });
});
