import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Recording, RecordingNeed } from "../api/types";
import { child, goal, target } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";

/** TASK-30: isolation and syllable levels need the parent's recording of the sound (SPEC 9.2). */

const S_ISO_NEED: RecordingNeed = {
  level: "isolation",
  sounds: [{ id: "s", name: "/s/", plain_name: "s", review_status: "reviewed" }],
  message: "Isolation level for /s/ needs your own recording of /s/ said on its own: the computer voice can't say a sound by itself. Record one in Words & pictures, under Sounds on their own, or choose the word level.",
  code: "needs_recording",
  params: {
    target: { kind: "sound", process_id: null, phoneme_id: "s", position: null, in_cluster: null },
    level: "isolation",
    sounds: ["s"],
  },
};
const S_SYL_NEED: RecordingNeed = {
  ...S_ISO_NEED,
  level: "syllable",
  message: "Syllable level for /s/ needs your own recording.",
  params: { ...S_ISO_NEED.params, level: "syllable" },
};
// Clinical terms word the server's need from the dictionary (server.needs_recording, TASK-34.4).
const S_ISO_CLINICAL =
  "The isolation level for /s/ anywhere in the word needs your own recording of /s/ said on its own: the computer voice can't say a sound by itself. Record one in Words & pictures, under Sounds on their own, or choose the word level.";

const sModel: Recording = { id: 8, word_id: "model:isolation:s:sss", recording_key: "rec0000000000000008", created_at: "2026-11-01T10:00:00Z" };

function recordLink(container: HTMLElement): string | null {
  return within(container).getByRole("link", { name: /record/i }).getAttribute("href");
}

describe("pick from lists: levels that need a recording", () => {
  it("labels the level, warns with what to record and where, and still lets the draft be made", async () => {
    const { api } = renderAt("/parent/children/3/goals/new", {
      ...signedInRoutes(),
      "POST /api/children/{child_id}/goals/from-lists": { status: 201, body: goal({ source: "lists" }) },
      "GET /api/goals/{goal_id}": { body: goal({ source: "lists" }) },
    });
    fireEvent.change(await screen.findByLabelText("Sound"), { target: { value: "s" } });
    const level = screen.getByLabelText("Starting level") as HTMLSelectElement;
    expect((level.querySelector('option[value="isolation"]') as HTMLOptionElement).textContent).toMatch(/record the sound first/);
    expect((level.querySelector('option[value="word"]') as HTMLOptionElement).textContent).not.toMatch(/record the sound first/);
    fireEvent.change(level, { target: { value: "isolation" } });

    const warning = screen.getByRole("note");
    expect(warning.textContent).toBe(
      "To practise “s” on its own, first record yourself saying it. The computer voice can't say a sound by itself. Or choose the Words level instead.Record “s” on its own",
    );
    expect(recordLink(warning)).toBe("/parent/words?level=isolation&sound=s#sound-models");

    fireEvent.click(screen.getByRole("button", { name: "Add, then pick another" }));
    expect(screen.getByRole("region", { name: /targets in this goal/i }).textContent).toMatch(/record the sound first/);
    fireEvent.click(screen.getByRole("button", { name: "Make a draft" }));
    await waitFor(() => expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")).toHaveLength(1));
    expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")[0]?.body).toEqual({
      picks: [{ kind: "sound", phoneme_id: "s", level: "isolation" }],
    });
  });

  it("doesn't warn once the sound is recorded at that level", async () => {
    renderAt("/parent/children/3/goals/new", { ...signedInRoutes(), "GET /api/households/{household_id}/recordings": { body: [sModel] } });
    fireEvent.change(await screen.findByLabelText("Sound"), { target: { value: "s" } });
    const level = screen.getByLabelText("Starting level") as HTMLSelectElement;
    await waitFor(() => expect((level.querySelector('option[value="isolation"]') as HTMLOptionElement).textContent).not.toMatch(/record the sound first/));
    expect((level.querySelector('option[value="syllable"]') as HTMLOptionElement).textContent).toMatch(/record the sound first/);
    fireEvent.change(level, { target: { value: "isolation" } });
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("names a pattern's sounds", async () => {
    renderAt("/parent/children/3/goals/new", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child({ approach: { id: "cycles", name: "Cycles", plain_name: "Taking turns through sound patterns", review_status: "unreviewed" } }) },
      "GET /api/reference": {
        body: await import("../test/fixtures").then(({ reference }) => ({
          ...reference,
          approaches: {
            ...reference.approaches,
            cycles: { ...reference.approaches.traditional!, id: "cycles", name: "Cycles", target_kinds: ["pattern"] },
          },
        })),
      },
    });
    fireEvent.change(await screen.findByLabelText("Sound pattern"), { target: { value: "fronting" } });
    fireEvent.change(screen.getByLabelText("Starting level"), { target: { value: "syllable" } });
    const warning = screen.getByRole("note");
    expect(warning.textContent).toMatch(/To practise “k” with a vowel, first record yourself saying it\./);
    expect(recordLink(warning)).toBe("/parent/words?level=syllable&sound=k#sound-models");
  });
});

describe("goal review: levels that need a recording", () => {
  it("warns in everyday words (or with the server's text in clinical terms), links, and labels the other levels", async () => {
    const s = { ...goal().targets[0]!, kind: "sound" as const, phoneme_id: "s", phoneme: { id: "s", name: "/s/", plain_name: "s", review_status: "reviewed" as const }, position: null, level: "isolation" as const, flags: [], pairs_needing_picture: [], recording_needs: [S_ISO_NEED, S_SYL_NEED] };
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: goal({ targets: [s] }) } });
    const card = await screen.findByRole("article");
    const warning = within(card).getByRole("note");
    // Everyday words: the dictionary sentence with plain names, not the server's /ipa/ text (TASK-34.3).
    expect(warning.textContent).toMatch(/^To practise “s” on its own, first record yourself saying it\./);
    expect(warning.textContent).not.toContain("/s/");
    expect(recordLink(warning)).toBe("/parent/words?level=isolation&sound=s&goal=11#sound-models");
    expect(within(warning).getByRole("link").textContent).toBe("Record “s” on its own");
    const level = within(card).getByLabelText("Level") as HTMLSelectElement;
    expect((level.querySelector('option[value="syllable"]') as HTMLOptionElement).textContent).toMatch(/record the sound first/);
    expect((level.querySelector('option[value="word"]') as HTMLOptionElement).textContent).toBe("Words");
    cleanup();

    renderAt("/parent/goals/11", { ...signedInRoutes(), ...clinicalTerms(), "GET /api/goals/{goal_id}": { body: goal({ targets: [s] }) } });
    const clinical = within(await screen.findByRole("article")).getByRole("note");
    expect(clinical.textContent).toContain(S_ISO_CLINICAL);
    expect(recordLink(clinical)).toBe("/parent/words?level=isolation&sound=s&goal=11#sound-models");
    // The sound is named in the active terms in the sentence and the link alike (TASK-42).
    expect(within(clinical).getByRole("link").textContent).toBe("Record /s/ on its own");
    expect(clinical.textContent).not.toContain("“s”");
  });

  it("shows the server's plain refusal when approving too early", async () => {
    const s = { ...goal().targets[0]!, level: "isolation" as const, recording_needs: [S_ISO_NEED] };
    renderAt("/parent/goals/11", {
      ...signedInRoutes(),
      "GET /api/goals/{goal_id}": { body: goal({ targets: [s] }) },
      "POST /api/goals/{goal_id}/approve": { status: 422, body: { detail: S_ISO_NEED.message } },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Approve and add to practice" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Words & pictures");
  });
});

/** TASK-42: a pattern with no sound to record (consonant harmony, weak syllable deletion). */
const HARMONY = { id: "consonant_harmony", name: "Consonant harmony", plain_name: "Copying one sound onto another (gog for dog)", review_status: "unreviewed" as const };
const NO_SOUND_NEED: RecordingNeed = {
  level: "isolation",
  sounds: [],
  message: "Isolation level practises one sound said on its own, and Consonant harmony has no single sound to say: choose the word level.",
  code: "sound_level_no_sound",
  params: {
    target: { kind: "pattern", process_id: "consonant_harmony", phoneme_id: null, position: null, in_cluster: null },
    level: "isolation",
    sounds: [],
  },
};
const NO_SOUND_SYL: RecordingNeed = { ...NO_SOUND_NEED, level: "syllable", params: { ...NO_SOUND_NEED.params, level: "syllable" } };

describe("a pattern with no sound to record", () => {
  async function harmonyReference() {
    const { reference } = await import("../test/fixtures");
    return {
      ...reference,
      process_sounds: { ...reference.process_sounds, consonant_harmony: [] },
      processes: { ...reference.processes, consonant_harmony: { ...reference.processes.fronting!, ...HARMONY, substitutions: [] } },
      approaches: {
        ...reference.approaches,
        cycles: { ...reference.approaches.traditional!, id: "cycles", name: "Cycles", target_kinds: ["pattern" as const] },
      },
    };
  }
  const harmonyTarget = (needs: RecordingNeed[]) => ({
    ...goal().targets[0]!,
    kind: "pattern" as const,
    process_id: "consonant_harmony",
    process: HARMONY,
    phoneme_id: null,
    phoneme: null,
    position: null,
    level: "isolation" as const,
    flags: [],
    pairs_needing_picture: [],
    recording_needs: needs,
  });

  it("says to use the word level, with no record link, in both term sets on goal review", async () => {
    const routes = { ...signedInRoutes(), "GET /api/reference": { body: await harmonyReference() }, "GET /api/goals/{goal_id}": { body: goal({ targets: [harmonyTarget([NO_SOUND_NEED, NO_SOUND_SYL])] }) } };
    renderAt("/parent/goals/11", routes);
    const card = await screen.findByRole("article");
    const warning = within(card).getByRole("note");
    expect(warning.textContent).toBe("This has no single sound to say by itself, so it can't be practised a sound at a time. Choose the Words level instead.");
    expect(within(warning).queryByRole("link")).toBeNull();
    const level = within(card).getByLabelText("Level") as HTMLSelectElement;
    expect((level.querySelector('option[value="syllable"]') as HTMLOptionElement).textContent).toBe("The sound with a vowel (see, sa) (choose words instead)");
    expect(card.textContent).not.toMatch(/record the sound first/);
    cleanup();

    renderAt("/parent/goals/11", { ...routes, ...clinicalTerms() });
    const clinical = within(await screen.findByRole("article")).getByRole("note");
    expect(clinical.textContent).toBe("The isolation level practises one sound said on its own, and Consonant harmony has no single sound to say: choose the word level.");
    expect(within(clinical).queryByRole("link")).toBeNull();
  });

  it("says to use words when picking it from the lists, with no record link", async () => {
    renderAt("/parent/children/3/goals/new", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child({ approach: { id: "cycles", name: "Cycles", plain_name: "Taking turns through sound patterns", review_status: "unreviewed" } }) },
      "GET /api/reference": { body: await harmonyReference() },
    });
    fireEvent.change(await screen.findByLabelText("Sound pattern"), { target: { value: "consonant_harmony" } });
    const level = screen.getByLabelText("Starting level") as HTMLSelectElement;
    expect((level.querySelector('option[value="isolation"]') as HTMLOptionElement).textContent).toMatch(/\(choose words instead\)$/);
    expect((level.querySelector('option[value="word"]') as HTMLOptionElement).textContent).toBe("Words");
    fireEvent.change(level, { target: { value: "isolation" } });
    const warning = screen.getByRole("note");
    expect(warning.textContent).toMatch(/^This has no single sound to say by itself/);
    expect(within(warning).queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add, then pick another" }));
    const list = screen.getByRole("region", { name: /targets in this goal/i });
    expect(list.textContent).toMatch(/choose words instead/);
    expect(list.textContent).not.toMatch(/record the sound first/);
  });

  it("marks an active target at such a level on the child page without a record link", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/reference": { body: await harmonyReference() },
      "GET /api/children/{child_id}/targets": { body: [target({ kind: "pattern", process: HARMONY, phoneme: null, position: null, level: "isolation", recording_needs: [NO_SOUND_NEED, NO_SOUND_SYL] })] },
    });
    const section = await screen.findByRole("region", { name: "Targets" });
    const note = await within(section).findByRole("note");
    expect(section.textContent).toMatch(/Skipped in practice at this level\./);
    expect(section.textContent).not.toMatch(/until you record/);
    expect(within(note).queryByRole("link")).toBeNull();
  });
});

describe("child page: targets that can't run", () => {
  it("marks a target in practice whose level needs a recording", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}/targets": {
        body: [target({ level: "isolation", phoneme: { id: "s", name: "/s/", plain_name: "s", review_status: "reviewed" }, recording_needs: [S_ISO_NEED, S_SYL_NEED] }), target({ id: 22, recording_needs: [S_ISO_NEED] })],
      },
    });
    const section = await screen.findByRole("region", { name: "Targets" });
    await waitFor(() => expect(within(section).getAllByRole("note")).toHaveLength(1)); // the word-level target runs
    expect(section.textContent).toMatch(/skipped in practice until you record the sound/i);
    expect(recordLink(within(section).getByRole("note"))).toBe("/parent/words?level=isolation&sound=s#sound-models");
  });
});

describe("words & pictures: sounds on their own", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (navigator as { mediaDevices?: unknown }).mediaDevices;
  });

  it("lists sound recordings and records one for the sound and level in the link", async () => {
    class FakeRecorder {
      static isTypeSupported = () => true;
      state = "inactive";
      mimeType = "audio/webm";
      stream = { getTracks: () => [] };
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["x"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) } });

    const { api } = renderAt("/parent/words?level=syllable&sound=s", {
      ...signedInRoutes(),
      "GET /api/households/{household_id}/recordings": { body: [sModel] },
      "POST /api/households/{household_id}/recordings": { status: 201, body: { ...sModel, id: 9, word_id: "model:syllable:s:see" } },
    });
    const section = await screen.findByRole("region", { name: "Sounds on their own" });
    expect(await within(section).findByText(/^“s” on its own/)).toBeTruthy();
    expect((within(section).getByLabelText("Sound") as HTMLSelectElement).value).toBe("s");
    expect((within(section).getByLabelText("Level") as HTMLSelectElement).value).toBe("syllable");
    fireEvent.change(within(section).getByLabelText(/what you say/i), { target: { value: " see " } });

    fireEvent.click(within(section).getByRole("button", { name: "Record it yourself" }));
    fireEvent.click(await within(section).findByRole("button", { name: "Stop recording" }));
    expect(within(section).getByText("Records your voice.")).toBeTruthy();
    fireEvent.click(await within(section).findByRole("button", { name: "Save the recording" }));
    await waitFor(() => expect(api.callsTo("POST /api/households/{household_id}/recordings")).toHaveLength(1));
    expect(api.callsTo("POST /api/households/{household_id}/recordings")[0]?.body as string).toMatch(/model:syllable:s:see/);
  });
});
