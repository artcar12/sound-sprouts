import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Child } from "../api/types";
import { child, suggestion, target } from "../test/fixtures";
import { badgesOn, clinicalTerms, renderAt, signedInRoutes } from "../test/render";

describe("child form", () => {
  it("creates a child with age-default settings and the picked approach", async () => {
    const { api } = renderAt("/parent/children/new", {
      ...signedInRoutes(),
      "POST /api/children": ({ body }) => ({ status: 201, body: child({ ...(body as Partial<Child>), id: 9 }) }),
      "GET /api/children/{child_id}": { body: child({ id: 9 }) },
    });
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Testy" } });
    fireEvent.change(screen.getByLabelText("Date of birth"), { target: { value: "2022-01-15" } });
    fireEvent.change(screen.getByLabelText(/other names/i), { target: { value: "Bug, T" } });
    fireEvent.change(screen.getByLabelText("Interests"), { target: { value: "dinosaurs, trains" } });
    // TASK-68: the first approach is marked suggested and the parent is asked to check it.
    const approach = screen.getByLabelText("Approach") as HTMLSelectElement;
    expect(approach.value).toBe("traditional");
    expect(approach.selectedOptions[0]?.textContent).toMatch(/\(suggested\)/);
    expect((approach.querySelector('option[value="minimal_pairs"]') as HTMLOptionElement).textContent).not.toMatch(/suggested/);
    expect(screen.getByText(/check how your child will practice/i).textContent).toMatch(/keep the suggested one/);
    fireEvent.change(approach, { target: { value: "minimal_pairs" } });
    // The settings preview names the age band the defaults come from.
    expect(screen.getByText(/start from the usual ones for children/i).textContent).toMatch(/years/);
    fireEvent.click(screen.getByRole("button", { name: "Add child" }));

    await waitFor(() => expect(api.callsTo("POST /api/children")).toHaveLength(1));
    expect(api.callsTo("POST /api/children")[0]?.body).toEqual({
      name: "Testy",
      dob: "2022-01-15",
      nicknames: ["Bug", "T"],
      interests: ["dinosaurs", "trains"],
      approach_id: "minimal_pairs",
      household_id: 7,
    });
    await waitFor(() => expect(window.location.pathname).toBe("/parent/children/9"));
  });

  it("shows the settings source and switches to custom when a setting is edited", async () => {
    const { api } = renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "PATCH /api/children/{child_id}": ({ body }) => ({
        body: child({ ...(body as Partial<Child>), settings_source: "custom" } as Partial<Child>),
      }),
    });
    await waitFor(() => expect(screen.getByTestId("settings-source").textContent).toMatch(/the usual settings for children/i));

    const triesHi = screen.getByLabelText("Most tries per session") as HTMLInputElement;
    fireEvent.change(triesHi, { target: { value: "30" } });
    await waitFor(() => expect(triesHi.value).toBe("30"));
    await waitFor(() => expect(screen.getByTestId("settings-source").textContent).toMatch(/become your own settings when you save/i));

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    const sent = api.callsTo("PATCH /api/children/{child_id}")[0]?.body as { settings: { attempt_goal: number[] } };
    expect(sent.settings.attempt_goal).toEqual([20, 30]);
  });

  it("edits the listening words per slot (TASK-11)", async () => {
    const { api } = renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "PATCH /api/children/{child_id}": ({ body }) => ({ body: child({ ...(body as Partial<Child>), settings_source: "custom" } as Partial<Child>) }),
    });
    const field = (await screen.findByLabelText("Words to listen to (each listening part)")) as HTMLInputElement;
    await waitFor(() => expect(field.value).toBe("8"));
    fireEvent.change(field, { target: { value: "5" } });
    await waitFor(() => expect(field.value).toBe("5"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    const sent = api.callsTo("PATCH /api/children/{child_id}")[0]?.body as { settings: { listening_items: number } };
    expect(sent.settings.listening_items).toBe(5);
  });

  it("lets a number field be cleared and retyped", async () => {
    const { api } = renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "PATCH /api/children/{child_id}": ({ body }) => ({ body: child({ ...(body as Partial<Child>), settings_source: "custom" } as Partial<Child>) }),
    });
    const longest = (await screen.findByLabelText("Longest session (minutes)")) as HTMLInputElement;
    fireEvent.change(longest, { target: { value: "" } });
    await waitFor(() => expect(longest.value).toBe(""));
    fireEvent.change(longest, { target: { value: "8" } });
    await waitFor(() => expect(longest.value).toBe("8"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    const sent = api.callsTo("PATCH /api/children/{child_id}")[0]?.body as { settings: { session_minutes: number[] } };
    expect(sent.settings.session_minutes).toEqual([5, 8]);
  });

  it("refuses an inverted range or an empty field instead of saving", async () => {
    const { api } = renderAt("/parent/children/3/edit", { ...signedInRoutes(), "PATCH /api/children/{child_id}": { body: child() } });
    const shortest = (await screen.findByLabelText("Shortest session (minutes)")) as HTMLInputElement;
    fireEvent.change(shortest, { target: { value: "14" } });
    fireEvent.change(screen.getByLabelText("Sticker every (tries, on average)"), { target: { value: "" } });
    await waitFor(() => expect(shortest.value).toBe("14"));
    await waitFor(() => expect((screen.getByLabelText("Sticker every (tries, on average)") as HTMLInputElement).value).toBe(""));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/fix the practice settings/i);
    const longest = screen.getByLabelText("Longest session (minutes)");
    expect(longest.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(longest.getAttribute("aria-describedby")!)?.textContent).toMatch(/at least the shortest/i);
    expect(screen.getByLabelText("Sticker every (tries, on average)").getAttribute("aria-invalid")).toBe("true");
    expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(0);

    fireEvent.change(shortest, { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Sticker every (tries, on average)"), { target: { value: "5" } });
    await waitFor(() => expect(screen.getByLabelText("Longest session (minutes)").getAttribute("aria-invalid")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
  });

  it("leaves settings out of the patch when only the profile changed", async () => {
    const { api } = renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "PATCH /api/children/{child_id}": { body: child() },
    });
    fireEvent.change(await screen.findByLabelText("Interests"), { target: { value: "trains" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    const sent = api.callsTo("PATCH /api/children/{child_id}")[0]?.body as Record<string, unknown>;
    expect(sent.interests).toEqual(["trains"]);
    expect("settings" in sent).toBe(false);
  });

  it("puts a custom child back on age defaults", async () => {
    const custom = child({ settings_source: "custom", settings: { ...child().settings, reward_every: 2 } });
    const { api } = renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: custom },
      "POST /api/children/{child_id}/age-defaults": { body: child() },
    });
    expect((await screen.findByTestId("settings-source")).textContent).toMatch(/changed by you/i);
    fireEvent.click(screen.getByRole("button", { name: /use the usual settings again/i }));
    await waitFor(() =>
      expect(api.callsTo("POST /api/children/{child_id}/age-defaults")[0]?.body).toEqual({ action: "apply" }),
    );
    await waitFor(() => expect(screen.getByTestId("settings-source").textContent).toMatch(/the usual settings for children/i));
  });
});

describe("age band crossing", () => {
  const offer = { session_minutes: [10, 15] as [number, number], attempt_goal: [30, 50] as [number, number], show_text: "optional" as const, reward_every: 8, visual_complexity: "game" as const, listening_items: 10 };

  it("offers new defaults to a custom child, applied or dismissed by the parent", async () => {
    const custom = child({ age_months: 60, settings_source: "custom", band_offer: offer });
    const { api } = renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: custom },
      "POST /api/children/{child_id}/age-defaults": ({ body }) => ({
        body: (body as { action: string }).action === "apply" ? child({ settings: offer, age_months: 60 }) : child({ ...custom, band_offer: null }),
      }),
    });
    const box = await screen.findByRole("region", { name: /usual settings for a new age group/i });
    expect(box.textContent).toMatch(/5 years and up/);
    expect(box.textContent).toMatch(/30 to 50/);
    fireEvent.click(within(box).getByRole("button", { name: "Keep my settings" }));
    await waitFor(() =>
      expect(api.callsTo("POST /api/children/{child_id}/age-defaults")[0]?.body).toEqual({ action: "dismiss" }),
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: /usual settings for a new age group/i })).toBeNull());
  });

  it("applies the offer", async () => {
    const custom = child({ age_months: 60, settings_source: "custom", band_offer: offer });
    const { api } = renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: custom },
      "POST /api/children/{child_id}/age-defaults": { body: child({ settings: offer, age_months: 60 }) },
    });
    const box = await screen.findByRole("region", { name: /usual settings for a new age group/i });
    fireEvent.click(within(box).getByRole("button", { name: "Use the usual settings" }));
    await waitFor(() =>
      expect(api.callsTo("POST /api/children/{child_id}/age-defaults")[0]?.body).toEqual({ action: "apply" }),
    );
  });

  it("tells the parent an age-default child's settings moved, until acknowledged", async () => {
    const moved = child({ settings_moved_from: { session_minutes: [3, 5], attempt_goal: [10, 20], show_text: false, reward_every: 3, visual_complexity: "simple", listening_items: 6 } });
    const { api } = renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: moved },
      "POST /api/children/{child_id}/age-defaults": { body: child() },
    });
    const notice = await screen.findByRole("region", { name: /settings changed for a new age group/i });
    expect(notice.textContent).toMatch(/under 4 years/);
    expect(notice.textContent).toMatch(/10 to 20/);
    fireEvent.click(within(notice).getByRole("button", { name: "OK" }));
    await waitFor(() =>
      expect(api.callsTo("POST /api/children/{child_id}/age-defaults")[0]?.body).toEqual({ action: "acknowledge" }),
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: /settings changed for a new age group/i })).toBeNull());
  });
});

describe("approach change", () => {
  it("previews kept, moved and archived targets before applying", async () => {
    const target = (id: number, kind: "sound" | "sound_position", level: "word" | "phrase") => ({
      id, child_id: 3, goal_id: 1, kind, level, status: "active" as const, in_cluster: null,
      position: kind === "sound" ? null : ("initial" as const), process: null, words: [],
      phoneme: { id: "k", name: "/k/", plain_name: "k", review_status: "unreviewed" as const },
    });
    const { api } = renderAt("/parent/children/3", {
      ...signedInRoutes(),
      ...badgesOn(),
      "GET /api/children/{child_id}/approach-change": {
        body: {
          approach: { id: "minimal_pairs", name: "Minimal pairs", plain_name: "Word pairs (key and tea)", review_status: "reviewed" },
          kept: [target(1, "sound_position", "phrase")],
          level_moves: [{ target_id: 1, from_level: "phrase", to_level: "word" }],
          unsupported: [target(2, "sound", "word")],
        },
      },
      "POST /api/children/{child_id}/approach": {
        body: child({ approach: { id: "minimal_pairs", name: "Minimal pairs", plain_name: "Word pairs (key and tea)", review_status: "reviewed" } }),
      },
    });
    // The current approach is unreviewed and labelled so.
    const section = await screen.findByRole("region", { name: "Approach" });
    expect(within(section).getByText("Unreviewed")).toBeTruthy();

    fireEvent.change(within(section).getByLabelText("Switch to"), { target: { value: "minimal_pairs" } });
    fireEvent.click(within(section).getByRole("button", { name: "Preview the change" }));
    const preview = await screen.findByRole("region", { name: /what changes/i });
    expect(api.callsTo("GET /api/children/{child_id}/approach-change")[0]?.search.get("approach_id")).toBe("minimal_pairs");
    expect(preview.textContent).toMatch(/moves from phrases to words/);
    expect(preview.textContent).toMatch(/put away/i);

    const apply = within(preview).getByRole("button", { name: "Switch approach" }) as HTMLButtonElement;
    expect(apply.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(within(preview).getByLabelText(/put away these 1 target/i));
    expect(apply.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(apply);
    await waitFor(() =>
      expect(api.callsTo("POST /api/children/{child_id}/approach")[0]?.body).toEqual({
        approach_id: "minimal_pairs",
        archive_unsupported: true,
        unsupported_ids: [2],
      }),
    );
  });

  // TASK-85: TargetName put a space before a hidden badge, so the kept list read "k sound : ...".
  async function keptLine(extra: Parameters<typeof renderAt>[1]) {
    const kept = {
      id: 1, child_id: 3, goal_id: 1, kind: "sound" as const, level: "word" as const, status: "active" as const,
      in_cluster: null, position: null, process: null, words: [],
      phoneme: { id: "k", name: "/k/", plain_name: "k", review_status: "unreviewed" as const },
    };
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      ...extra,
      "GET /api/children/{child_id}/approach-change": {
        body: {
          approach: { id: "minimal_pairs", name: "Minimal pairs", plain_name: "Word pairs (key and tea)", review_status: "reviewed" },
          kept: [kept],
          level_moves: [],
          unsupported: [],
        },
      },
    });
    const section = await screen.findByRole("region", { name: "Approach" });
    fireEvent.change(within(section).getByLabelText("Switch to"), { target: { value: "minimal_pairs" } });
    fireEvent.click(within(section).getByRole("button", { name: "Preview the change" }));
    const preview = await screen.findByRole("region", { name: /what changes/i });
    return within(preview).getAllByRole("listitem")[0]?.textContent ?? "";
  }

  it("kept target line has no space before the colon when the badge is hidden", async () => {
    const line = await keptLine({});
    expect(line).toMatch(/^\S.*\S: stays at/);
    expect(line).not.toMatch(/ :/);
  });

  it("kept target line has one space before a shown badge", async () => {
    const line = await keptLine(badgesOn());
    expect(line).toMatch(/\S Unreviewed: stays at/);
  });

  const MP = { id: "minimal_pairs", name: "Minimal pairs", plain_name: "Word pairs (key and tea)", review_status: "reviewed" as const };
  const movePreview = {
    approach: MP,
    kept: [target({ id: 1, level: "phrase" })],
    level_moves: [{ target_id: 1, from_level: "phrase" as const, to_level: "word" as const }],
    unsupported: [],
  };

  it("reloads the targets and the suggestions after a switch, so stale suggestions go", async () => {
    let switched = false;
    const { api } = renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}/targets": { body: [target({ id: 1, level: "phrase" })] },
      "GET /api/children/{child_id}/suggestions": () => ({ body: switched ? [] : [suggestion({ target_id: 1 })] }),
      "GET /api/children/{child_id}/approach-change": { body: movePreview },
      "POST /api/children/{child_id}/approach": () => {
        switched = true;
        return { body: child({ approach: MP }) };
      },
    });
    await screen.findByRole("region", { name: "Suggestions" });
    const targetsBefore = api.callsTo("GET /api/children/{child_id}/targets").length;
    const section = screen.getByRole("region", { name: "Approach" });
    fireEvent.change(within(section).getByLabelText("Switch to"), { target: { value: "minimal_pairs" } });
    fireEvent.click(within(section).getByRole("button", { name: "Preview the change" }));
    const preview = await screen.findByRole("region", { name: /what changes/i });
    expect(preview.textContent).toMatch(/moves from phrases to words, the nearest it can practise with the new approach/);
    fireEvent.click(within(preview).getByRole("button", { name: "Switch approach" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Suggestions" })).toBeNull());
    expect(api.callsTo("POST /api/children/{child_id}/approach")[0]?.body).toEqual({
      approach_id: "minimal_pairs",
      archive_unsupported: false,
      unsupported_ids: [],
    });
    expect(api.callsTo("GET /api/children/{child_id}/suggestions").length).toBe(2);
    expect(api.callsTo("GET /api/children/{child_id}/targets").length).toBe(targetsBefore + 1);
  });

  it("asks again with the new preview when the targets changed since it was shown", async () => {
    let previews = 0;
    const { api } = renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}/approach-change": () => {
        previews += 1;
        const unsupported = previews === 1 ? [target({ id: 2 })] : [target({ id: 2 }), target({ id: 4, level: "sentence" })];
        return { body: { ...movePreview, unsupported } };
      },
      "POST /api/children/{child_id}/approach": (c) =>
        (c.body as { unsupported_ids: number[] }).unsupported_ids.length === 2
          ? { body: child({ approach: MP }) }
          : { status: 409, body: { detail: "confirm", code: "approach_change_confirm", params: { count: 2, approach: "minimal_pairs" } } },
    });
    const section = await screen.findByRole("region", { name: "Approach" });
    fireEvent.change(within(section).getByLabelText("Switch to"), { target: { value: "minimal_pairs" } });
    fireEvent.click(within(section).getByRole("button", { name: "Preview the change" }));
    let preview = await screen.findByRole("region", { name: /what changes/i });
    fireEvent.click(within(preview).getByLabelText(/put away these 1 target/i));
    fireEvent.click(within(preview).getByRole("button", { name: "Switch approach" }));
    // The other tab added a target: the preview shows both and must be confirmed again.
    expect((await within(preview).findByRole("alert")).textContent).toMatch(/2 targets don't fit/);
    preview = screen.getByRole("region", { name: /what changes/i });
    const box = within(preview).getByLabelText(/put away these 2 targets/i) as HTMLInputElement;
    expect(box.checked).toBe(false);
    const apply = within(preview).getByRole("button", { name: "Switch approach" }) as HTMLButtonElement;
    expect(apply.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(box);
    fireEvent.click(apply);
    await waitFor(() => expect(screen.queryByRole("region", { name: /what changes/i })).toBeNull());
    expect(api.callsTo("POST /api/children/{child_id}/approach").map((c) => c.body)).toEqual([
      { approach_id: "minimal_pairs", archive_unsupported: true, unsupported_ids: [2] },
      { approach_id: "minimal_pairs", archive_unsupported: true, unsupported_ids: [2, 4] },
    ]);
  });

  it("words the preview in clinical terms when the household chose them", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      ...clinicalTerms(),
      "GET /api/children/{child_id}/approach-change": {
        body: { ...movePreview, unsupported: [target({ id: 2, level: "sentence" })] },
      },
    });
    const section = await screen.findByRole("region", { name: "Approach" });
    fireEvent.change(within(section).getByLabelText("Switch to"), { target: { value: "minimal_pairs" } });
    fireEvent.click(within(section).getByRole("button", { name: "Preview the change" }));
    const preview = await screen.findByRole("region", { name: /what changes/i });
    expect(preview.textContent).toMatch(/moves from phrase to word/);
    expect(preview.textContent).toMatch(/\(sentence\)/);
    expect(preview.textContent).toMatch(/Put away these 1 target/);
  });
});
