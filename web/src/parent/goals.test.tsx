import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { goal } from "../test/fixtures";
import { badgesOn, clinicalTerms, displaySettings, renderAt, signedInRoutes } from "../test/render";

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
    expect(warnings.textContent).toMatch(/taken out again when you send/i);
    expect(warnings.textContent).toMatch(/can't undo that here/i);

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

  it("keeps Send enabled for a retry after a 502 or a 503 from a configured server", async () => {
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

    // A 503 after a configured preview is a provider failure, not "not set up": retry stays possible.
    status = 503;
    fireEvent.click(send);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/not configured/i));
    expect(screen.queryByRole("status")).toBeNull();
    expect(send.disabled).toBe(false);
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

// These goal-review tests check the clinical names (/k/, Velar fronting); the plain default is
// covered in terms.test.tsx (TASK-34.2).
const CLINICAL_WITH_BADGES = displaySettings({ show_review_badges: true, terms: "clinical" });

describe("goal review", () => {
  it("shows targets, flags, unmapped items, notes and the suggested approach with review labels", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), ...CLINICAL_WITH_BADGES, "GET /api/goals/{goal_id}": { body: goal() } });
    const target = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    expect(within(target).getAllByText("Unreviewed").length).toBeGreaterThanOrEqual(2); // phoneme norm + flag
    expect(within(target).getByText(/past the typical age/i)).toBeTruthy();
    expect(within(target).getByText("key")).toBeTruthy();
    expect(within(target).getByText(/needs a picture/i).closest("section")?.textContent).toMatch(/kite/);

    const unmapped = screen.getByRole("region", { name: /not turned into practice/i });
    expect(unmapped.textContent).toMatch(/Improve narrative retell/);
    expect(unmapped.textContent).toMatch(/Language goal, not a speech sound/);

    expect(screen.getByRole("region", { name: /what the app changed/i }).textContent).toMatch(/Moved \/s\//);

    const suggested = screen.getByRole("region", { name: /suggested approach/i });
    expect(suggested.textContent).toMatch(/Minimal pairs/);
    expect(suggested.textContent).toMatch(/nothing has been changed/i);
    expect(within(suggested).queryByRole("button")).toBeNull();

    // The child's current approach is unreviewed.
    expect(within(screen.getByTestId("goal-approach")).getByText("Unreviewed")).toBeTruthy();
  });

  it("edits a level and a word list, then approves", async () => {
    const { api } = renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      ...clinicalTerms(),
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

    fireEvent.click(await screen.findByRole("button", { name: "Approve and add to practice" }));
    await waitFor(() => expect(api.callsTo("POST /api/goals/{goal_id}/approve")).toHaveLength(1));
    expect(await screen.findByText(/approved/i, { selector: ".status" })).toBeTruthy();
  });

  it("approves with unsaved edits by saving them first, in one tap (TASK-54)", async () => {
    const { api } = renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      ...clinicalTerms(),
      "GET /api/goals/{goal_id}": { body: goal() },
      "PUT /api/goals/{goal_id}/targets": ({ body }) => ({ body: goal({ targets: [{ ...goal().targets[0]!, ...((body as { targets: object[] }).targets[0] as object) }] }) }),
      "POST /api/goals/{goal_id}/approve": { body: goal({ status: "approved", approved_at: "2026-11-02T10:00:00Z", target_ids: [5] }) },
    });
    const target = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    fireEvent.change(within(target).getByLabelText("Level"), { target: { value: "phrase" } });
    expect(screen.getByText(/approving saves them first/i)).toBeTruthy();
    const approve = screen.getByRole("button", { name: "Approve and add to practice" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    expect(await screen.findByText(/approved/i, { selector: ".status" })).toBeTruthy();
    const order = api.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`);
    expect(order).toEqual(["PUT /api/goals/11/targets", "POST /api/goals/11/approve"]);
    const sent = api.callsTo("PUT /api/goals/{goal_id}/targets")[0]?.body as { targets: { level: string }[] };
    expect(sent.targets[0]?.level).toBe("phrase");
  });

  it("approves without edits with no save call (TASK-54)", async () => {
    const { api } = renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      ...clinicalTerms(),
      "GET /api/goals/{goal_id}": { body: goal() },
      "POST /api/goals/{goal_id}/approve": { body: goal({ status: "approved", approved_at: "2026-11-02T10:00:00Z", target_ids: [5] }) },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Approve and add to practice" }));
    expect(await screen.findByText(/approved/i, { selector: ".status" })).toBeTruthy();
    expect(api.callsTo("POST /api/goals/{goal_id}/approve")).toHaveLength(1);
    expect(api.callsTo("PUT /api/goals/{goal_id}/targets")).toHaveLength(0);
  });

  it("leaves the goal a draft and shows the error when the save before approving fails (TASK-54)", async () => {
    const { api } = renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      ...clinicalTerms(),
      "GET /api/goals/{goal_id}": { body: goal() },
      "PUT /api/goals/{goal_id}/targets": { status: 409, body: { detail: "goal is not a draft", code: "save_refused_for_test", params: {} } },
      "POST /api/goals/{goal_id}/approve": { body: goal({ status: "approved", approved_at: "2026-11-02T10:00:00Z", target_ids: [5] }) },
    });
    const target = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    fireEvent.change(within(target).getByLabelText("Level"), { target: { value: "phrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve and add to practice" }));
    await waitFor(() => expect(api.callsTo("PUT /api/goals/{goal_id}/targets")).toHaveLength(1));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(api.callsTo("POST /api/goals/{goal_id}/approve")).toHaveLength(0);
    expect(screen.getByText(/draft/i, { selector: ".status" })).toBeTruthy();
    // The edit is still on screen to try again.
    expect((within(target).getByLabelText("Level") as HTMLSelectElement).value).toBe("phrase");
  });

  it("keeps each target's own words after removing an earlier target", async () => {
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
    const { api } = renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      ...clinicalTerms(),
      "GET /api/goals/{goal_id}": { body: goal({ targets: [k, s] }) },
      "PUT /api/goals/{goal_id}/targets": { body: goal({ targets: [s] }) },
    });
    const first = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    fireEvent.click(within(first).getByRole("button", { name: "Remove this target" }));
    const remaining = screen.getByRole("article", { name: /\/s\/ anywhere/i });
    expect(within(remaining).queryByRole("checkbox", { name: "key" })).toBeNull();
    fireEvent.click(within(remaining).getByRole("checkbox", { name: "sun" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.callsTo("PUT /api/goals/{goal_id}/targets")).toHaveLength(1));
    const sent = api.callsTo("PUT /api/goals/{goal_id}/targets")[0]?.body as { targets: { phoneme_id?: string; words: { word_id: string }[] }[] };
    expect(sent.targets).toHaveLength(1);
    expect(sent.targets[0]?.phoneme_id).toBe("s");
    expect(sent.targets[0]?.words.map((w) => w.word_id)).toEqual(["bus"]);
  });

  it("labels an unreviewed process on a minimal pair", async () => {
    const k = goal().targets[0]!;
    const withPair = {
      ...k,
      words: [...k.words, { word_id: "tea", role: "contrast" as const, pair_set_id: "p1" }],
      pair_sets: [{ id: "p1", word_a: "key", word_b: "tea", contrast: { from: "k", to: "t" }, position: "initial" as const, in_cluster: false, process_id: "fronting", source: "manual" as const }],
    };
    renderAt("/parent/goals/11", { ...signedInRoutes(), ...CLINICAL_WITH_BADGES, "GET /api/goals/{goal_id}": { body: goal({ targets: [withPair] }) } });
    const target = await screen.findByRole("article", { name: /\/k\/ at the start/i });
    const pair = within(target).getByText(/Velar fronting/).closest("li")!;
    expect(within(pair).getByText("Unreviewed")).toBeTruthy();
  });

  it("asks before making a new draft and says the old one is put away", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal() } });
    fireEvent.click(await screen.findByRole("button", { name: "Make a new draft" }));
    const confirm = screen.getByRole("group", { name: "Make a new draft" });
    expect(confirm.textContent).toMatch(/put away/i);
    fireEvent.click(within(confirm).getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/parent/children/3/goals/paste?replaces=11"));
  });

  it("shows Throw away draft as a quiet button that still asks first (TASK-84)", async () => {
    const { api } = renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal() } });
    const start = await screen.findByRole("button", { name: "Throw away draft" });
    expect(start.className).toBe("danger-quiet");
    expect(screen.getByRole("button", { name: "Approve and add to practice" }).className).toBe("primary");
    fireEvent.click(start);
    const confirm = screen.getByRole("group", { name: "Throw away draft" });
    expect(within(confirm).getByRole("button", { name: "Throw away" }).className).toBe("danger");
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Throw away draft" })).toBeTruthy();
    expect(api.callsTo("POST /api/goals/{goal_id}/archive")).toHaveLength(0);
  });
});

describe("goal from lists", () => {
  it("shows the sound first, keeps the rest behind More specific options, and adds the usual pick (TASK-68)", async () => {
    const { api } = renderAt("/parent/children/3/goals/new", {
      ...signedInRoutes(),
      "POST /api/children/{child_id}/goals/from-lists": { status: 201, body: goal({ source: "lists" }) },
      "GET /api/goals/{goal_id}": { body: goal({ source: "lists" }) },
    });
    const sound = (await screen.findByLabelText("Sound")) as HTMLSelectElement;
    const fieldset = screen.getByRole("group", { name: "Add something to practise" });
    const details = fieldset.querySelector("details") as HTMLDetailsElement;
    // The sound picker comes before the disclosure, which starts closed.
    expect(sound.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(details.open).toBe(false);
    expect(within(details).getByText("More specific options").tagName).toBe("SUMMARY");
    for (const label of ["What to practise", /^Blends/, "Starting level"]) {
      expect(details.contains(within(fieldset).getByLabelText(label))).toBe(true);
    }
    fireEvent.change(within(details).getByLabelText("What to practise"), { target: { value: "sound_position" } });
    expect(details.contains(within(fieldset).getByLabelText("Where in the word"))).toBe(true);
    fireEvent.change(within(details).getByLabelText("What to practise"), { target: { value: "sound" } });
    // Without opening it: choose the sound and make the draft in one tap (TASK-55).
    fireEvent.change(sound, { target: { value: "s" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add .*s.*, then make a draft$/ }));
    await waitFor(() => expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")).toHaveLength(1));
    expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")[0]?.body).toEqual({
      picks: [{ kind: "sound", phoneme_id: "s", level: "word" }],
    });
  });

  it("builds picks from the reference lists with norms labelled unreviewed", async () => {
    const { api } = renderAt("/parent/children/3/goals/new", {
      ...signedInRoutes(),
      ...badgesOn(),
      "POST /api/children/{child_id}/goals/from-lists": { status: 201, body: goal({ source: "lists" }) },
      "GET /api/goals/{goal_id}": { body: goal({ source: "lists" }) },
    });
    // Traditional takes sound and sound_position, not pattern; the kind is a more specific option (TASK-68).
    fireEvent.click(await screen.findByText("More specific options"));
    const kind = screen.getByLabelText("What to practise") as HTMLSelectElement;
    expect((kind.querySelector('option[value="pattern"]') as HTMLOptionElement).disabled).toBe(true);
    fireEvent.change(kind, { target: { value: "sound_position" } });
    const sound = screen.getByLabelText("Sound") as HTMLSelectElement;
    fireEvent.change(sound, { target: { value: "k" } });
    expect(screen.getByTestId("norm").textContent).toMatch(/3 years 6 months/);
    expect(within(screen.getByTestId("norm")).getByText("Unreviewed")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Where in the word"), { target: { value: "final" } });
    fireEvent.change(screen.getByLabelText(/^Blends/), { target: { value: "false" } });
    // One tap: the primary button takes the current selection, no Add needed (TASK-55).
    fireEvent.click(screen.getByRole("button", { name: /^Add .*k.*, then make a draft$/ }));
    await waitFor(() => expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")).toHaveLength(1));
    expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")[0]?.body).toEqual({
      picks: [{ kind: "sound_position", phoneme_id: "k", position: "final", in_cluster: false, level: "word" }],
    });
  });

  const listsRoutes = () => ({
    ...signedInRoutes(),
    "POST /api/children/{child_id}/goals/from-lists": { status: 201, body: goal({ source: "lists" }) },
    "GET /api/goals/{goal_id}": { body: goal({ source: "lists" }) },
  });
  const inGoal = () => screen.getByRole("region", { name: "Targets in this goal" });

  it("keeps the draft button off until something is chosen", async () => {
    renderAt("/parent/children/3/goals/new", listsRoutes());
    await screen.findByLabelText("What to practise");
    expect(screen.getByRole("button", { name: "Make a draft" }).getAttribute("aria-disabled")).toBe("true");
    expect((screen.getByRole("button", { name: "Add, then pick another" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("adds several targets, then sends them with the one still chosen", async () => {
    const { api } = renderAt("/parent/children/3/goals/new", listsRoutes());
    const sound = (await screen.findByLabelText("Sound")) as HTMLSelectElement;
    fireEvent.change(sound, { target: { value: "k" } });
    fireEvent.click(screen.getByRole("button", { name: "Add, then pick another" }));
    // The choice clears for the next one; the list holds the first.
    expect(sound.value).toBe("");
    expect(within(inGoal()).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Make a draft" })).toBeTruthy();
    fireEvent.change(sound, { target: { value: "s" } });
    fireEvent.click(screen.getByRole("button", { name: "Add, then pick another" }));
    // Same sound, other kind: a different target.
    fireEvent.change(screen.getByLabelText("What to practise"), { target: { value: "sound_position" } });
    fireEvent.change(screen.getByLabelText("Sound"), { target: { value: "k" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add .*, then make a draft$/ }));
    await waitFor(() => expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")).toHaveLength(1));
    expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")[0]?.body).toEqual({
      picks: [
        { kind: "sound", phoneme_id: "k", level: "word" },
        { kind: "sound", phoneme_id: "s", level: "word" },
        { kind: "sound_position", phoneme_id: "k", position: "initial", level: "word" },
      ],
    });
  });

  it("won't add the same target twice, at any level", async () => {
    const { api } = renderAt("/parent/children/3/goals/new", listsRoutes());
    const sound = (await screen.findByLabelText("Sound")) as HTMLSelectElement;
    fireEvent.change(sound, { target: { value: "k" } });
    fireEvent.click(screen.getByRole("button", { name: "Add, then pick another" }));
    fireEvent.change(sound, { target: { value: "k" } });
    const levelSelect = screen.getByLabelText("Starting level") as HTMLSelectElement;
    const otherLevel = Array.from(levelSelect.options).find((o) => o.value !== "word")!;
    fireEvent.change(levelSelect, { target: { value: otherLevel.value } });
    expect(levelSelect.value).not.toBe("word");
    expect(screen.getByText(/already in the goal/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Add, then pick another" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(inGoal()).getAllByRole("listitem")).toHaveLength(1);
    // The draft button doesn't offer it again either.
    fireEvent.click(screen.getByRole("button", { name: "Make a draft" }));
    await waitFor(() => expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")).toHaveLength(1));
    expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")[0]?.body).toEqual({
      picks: [{ kind: "sound", phoneme_id: "k", level: "word" }],
    });
  });
});
