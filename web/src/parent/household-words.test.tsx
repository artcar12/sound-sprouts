import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema";
import type { Phoneme, Reference } from "../api/types";
import type { Handler, Reply, RouteKey } from "../test/api";
import { reference } from "../test/fixtures";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";
import { VOWEL_IDS } from "./HouseholdWords";

/** Household words on the words page (SPEC 5.4, TASK-15). Words are invented. */

type HouseholdWord = components["schemas"]["HouseholdWordOut"];

const unreviewed = { status: "unreviewed" as const };
const vowel = (id: string, ipa: string): Phoneme => ({
  id,
  ipa,
  plain_name: null,
  kind: "vowel",
  manner: null,
  place: null,
  voiced: true,
  shriberg: null,
  mastery_age_months: null,
  source: "test",
  review: unreviewed,
});
const consonant = (id: string, ipa: string, manner: Phoneme["manner"], place: Phoneme["place"]): Phoneme => ({
  id,
  ipa,
  plain_name: id,
  kind: "consonant",
  manner,
  place,
  voiced: false,
  shriberg: "middle",
  mastery_age_months: 42,
  source: "test",
  review: unreviewed,
});

const withSounds: Reference = {
  ...reference,
  phonemes: {
    ...reference.phonemes,
    t: consonant("t", "t", "stop", "alveolar"),
    r: consonant("r", "ɹ", "liquid", "alveolar"),
    m: consonant("m", "m", "nasal", "bilabial"),
    aa: vowel("aa", "ɑ"),
    iy: vowel("iy", "i"),
    ow: vowel("ow", "oʊ"),
  },
};

const tar: HouseholdWord = {
  id: 5,
  word_id: "hw:5",
  word: "Tar",
  ipa: [["t", "aa", "r"]],
  ipa_source: "dictionary",
  categories: ["pets"],
  min_age_months: null,
  picture_key: "",
  picture: null,
};

const LIST = "GET /api/households/{household_id}/household-words" as const;
const PREVIEW = "POST /api/households/{household_id}/household-words/transcription" as const;
const ADD = "POST /api/households/{household_id}/household-words" as const;
const PATCH = "PATCH /api/households/{household_id}/household-words/{household_word_id}" as const;
const DELETE = "DELETE /api/households/{household_id}/household-words/{household_word_id}" as const;
const PICTURE = "PUT /api/households/{household_id}/pictures/{word_id}" as const;
const png = () => new File([new Uint8Array([137, 80, 78, 71])], "tar.png", { type: "image/png" });

function routes(extra: Partial<Record<RouteKey, Handler | Reply>> = {}): Partial<Record<RouteKey, Handler | Reply>> {
  return {
    ...signedInRoutes(),
    "GET /api/reference": { body: withSounds },
    [LIST]: { body: [] },
    ...extra,
  };
}

async function panel() {
  return screen.findByRole("region", { name: /your own words|household words/i });
}

async function findSounds(region: HTMLElement, word: string) {
  fireEvent.change(within(region).getByLabelText("Word"), { target: { value: word } });
  fireEvent.click(within(region).getByRole("button", { name: "Find the sounds" }));
}

describe("VOWEL_IDS", () => {
  it("is exactly the vowels of content/phonemes.yaml, in file order", () => {
    // The reference data the backend loads (tests/engine/test_cmudict.py does the same there).
    const yaml = readFileSync(join(__dirname, "../../../content/phonemes.yaml"), "utf8");
    const vowels = yaml
      .split(/^(?=- id: )/m)
      .filter((block) => /^\s+kind: vowel$/m.test(block))
      .map((block) => /^- id: (\S+)$/m.exec(block)?.[1]);
    expect(vowels.length).toBeGreaterThan(10);
    expect([...VOWEL_IDS]).toEqual(vowels);
  });
});

describe("household words", () => {
  it("adds a word with its sounds from the dictionary, the picker collapsed, and reloads the word lists", async () => {
    let saved: HouseholdWord[] = [];
    const { api } = renderAt(
      "/parent/words",
      routes({
        [LIST]: () => ({ body: saved }),
        [PREVIEW]: ({ body }) => ({
          body: { word: (body as { word: string }).word, route: "dictionary", ipa: [["t", "aa", "r"]], confirmed: true },
        }),
        [ADD]: () => {
          saved = [tar];
          return { status: 201, body: tar };
        },
      }),
    );
    const region = await panel();
    expect(await within(region).findByText("No words of your own yet.")).toBeTruthy();
    await findSounds(region, "Tar");
    expect((await within(region).findByRole("status")).textContent).toBe("These sounds are from the dictionary.");
    expect(api.callsTo(PREVIEW)[0]?.body).toEqual({ word: "Tar" });
    // A dictionary hit shows its sounds in a line; the picker opens only when asked for (TASK-69).
    expect(within(region).queryByRole("group", { name: "Beat 1" })).toBeNull();
    expect(within(region).getByText("t ah r")).toBeTruthy();
    fireEvent.click(within(region).getByRole("button", { name: "Change the sounds" }));
    const beat = within(region).getByRole("group", { name: "Beat 1" });
    expect(within(beat).getAllByRole("button").map((b) => b.textContent)).toEqual(["t", "ah (hot)", "r"]);

    fireEvent.change(within(region).getByLabelText(/Topics/), { target: { value: "pets, toys" } });
    fireEvent.change(within(region).getByLabelText(/emoji picture/), { target: { value: "🛢️" } });
    fireEvent.click(within(region).getByRole("button", { name: "Add the word" }));
    await waitFor(() => expect(api.callsTo(ADD)).toHaveLength(1));
    expect(api.callsTo(ADD)[0]?.body).toEqual({
      word: "Tar",
      ipa: [["t", "aa", "r"]],
      categories: ["pets", "toys"],
      min_age_months: null,
      picture_key: "emoji:🛢️",
    });
    const row = await within(region).findByRole("listitem", { name: "Tar" });
    expect(row.textContent).toMatch(/t ah r/);
    expect(row.textContent).toMatch(/from the dictionary/);
    expect(row.textContent).toMatch(/No picture yet, so it can't appear in pictured practice/);
    expect((await within(region).findByRole("status")).textContent).toBe(
      "Tar is added. It has no picture yet, so it can't appear in pictured practice: add one in its row below.",
    );
    // The page's lists reload, so the new word shows under the words needing a picture.
    expect(api.callsTo("GET /api/households/{household_id}/words/unpicturable").length).toBeGreaterThan(1);
  });

  it("says the assistant's sounds need checking, in both term sets", async () => {
    const assistant: Reply = { body: { word: "Mochi", route: "assistant", ipa: [["m", "ow"], ["t", "iy"]], confirmed: false } };
    renderAt("/parent/words", routes({ [PREVIEW]: assistant }));
    const region = await panel();
    await findSounds(region, "Mochi");
    expect((await within(region).findByRole("status")).textContent).toBe(
      "These sounds were suggested by the assistant: check them before you save.",
    );
    // The assistant's suggestion needs checking, so the picker is open without asking.
    expect(within(region).getByRole("group", { name: "Beat 2" })).toBeTruthy();
  });

  it("uses clinical wording for the routes and the picker", async () => {
    renderAt(
      "/parent/words",
      routes({
        ...clinicalTerms(),
        [PREVIEW]: { body: { word: "Mochi", route: "assistant", ipa: [["m", "ow"]], confirmed: false } },
      }),
    );
    const region = await screen.findByRole("region", { name: "Household words" });
    await findSounds(region, "Mochi");
    expect((await within(region).findByRole("status")).textContent).toBe("Transcription suggested by the LLM: check it before saving.");
    const syllable = within(region).getByRole("group", { name: "Syllable 1" });
    expect(within(syllable).getAllByRole("button").map((b) => b.textContent)).toEqual(["/m/ (m)", "/oʊ/ (go)"]);
    expect(within(region).getByRole("button", { name: "Syllable break" })).toBeTruthy();
  });

  it("enters the sounds by hand with the picker when the dictionary lacks the word", async () => {
    const { api } = renderAt(
      "/parent/words",
      routes({
        [PREVIEW]: { body: { word: "Mota", route: "manual", ipa: null, confirmed: false } },
        [ADD]: { status: 201, body: { ...tar, word: "Mota" } },
      }),
    );
    const region = await panel();
    await findSounds(region, "Mota");
    expect((await within(region).findByRole("status")).textContent).toBe(
      "The dictionary doesn't have this word. Enter the sounds below, one beat at a time.",
    );
    const save = within(region).getByRole("button", { name: "Add the word" }) as HTMLButtonElement;
    expect(save.getAttribute("aria-disabled")).toBe("true");
    const next = within(region).getByRole("button", { name: "Next beat" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true); // nothing in this beat yet
    const pick = within(region).getByLabelText("Add a sound");
    fireEvent.change(pick, { target: { value: "m" } });
    expect(within(region).getByText("Beat 1 has no vowel sound yet. Each beat needs exactly one.")).toBeTruthy();
    fireEvent.change(pick, { target: { value: "ow" } });
    expect(within(region).queryByText(/Beat 1 has/)).toBeNull();
    fireEvent.click(next);
    fireEvent.change(pick, { target: { value: "t" } });
    fireEvent.change(pick, { target: { value: "iy" } });
    fireEvent.change(pick, { target: { value: "aa" } }); // two vowels in beat 2
    expect(save.getAttribute("aria-disabled")).toBe("true");
    const beat2 = within(region).getByRole("group", { name: "Beat 2" });
    // The beat that breaks the rule is marked and named, beat 1 is not (TASK-69).
    const message = within(region).getByText("Beat 2 has 2 vowel sounds. Each beat needs exactly one.");
    expect(beat2.getAttribute("aria-describedby")).toBe(message.id);
    expect(beat2.closest("li")?.classList.contains("invalid")).toBe(true);
    expect(within(region).getByRole("group", { name: "Beat 1" }).closest("li")?.classList.contains("invalid")).toBe(false);
    fireEvent.click(within(beat2).getByRole("button", { name: "Take out ee (see)" }));
    expect(save.getAttribute("aria-disabled")).toBeNull();
    expect(beat2.closest("li")?.classList.contains("invalid")).toBe(false);
    expect(within(region).queryByText(/vowel sounds?\b.*Each beat/)).toBeNull();
    fireEvent.click(save);
    await waitFor(() => expect(api.callsTo(ADD)).toHaveLength(1));
    expect((api.callsTo(ADD)[0]?.body as { ipa: string[][] }).ipa).toEqual([
      ["m", "ow"],
      ["t", "aa"],
    ]);
  });

  it("names the syllable that breaks the vowel rule in clinical terms", async () => {
    renderAt("/parent/words", routes({ ...clinicalTerms(), [PREVIEW]: { body: { word: "Mota", route: "manual", ipa: null, confirmed: false } } }));
    const region = await screen.findByRole("region", { name: "Household words" });
    await findSounds(region, "Mota");
    fireEvent.change(await within(region).findByLabelText("Add a sound"), { target: { value: "t" } });
    expect(within(region).getByText("Syllable 1 has no vowel. Each syllable needs exactly one.")).toBeTruthy();
  });

  it("uploads a photo chosen in the add form once the word is saved", async () => {
    let saved: HouseholdWord[] = [];
    const pictured = { ...tar, picture: { kind: "upload" as const, value: "abcdefghijklmnop" } };
    const { api } = renderAt(
      "/parent/words",
      routes({
        [LIST]: () => ({ body: saved }),
        [PREVIEW]: { body: { word: "Tar", route: "dictionary", ipa: [["t", "aa", "r"]], confirmed: true } },
        [ADD]: () => {
          saved = [tar];
          return { status: 201, body: tar };
        },
        [PICTURE]: () => {
          saved = [pictured];
          return { body: { id: "hw:5", word: "Tar", picture: pictured.picture } };
        },
      }),
    );
    const region = await panel();
    await findSounds(region, "Tar");
    const picture = await within(region).findByRole("group", { name: "Picture" });
    expect(picture.textContent).toMatch(/can't appear in pictured practice/);
    fireEvent.change(within(picture).getByLabelText(/Or a photo/), { target: { files: [png()] } });
    fireEvent.click(within(region).getByRole("button", { name: "Add the word" }));
    await waitFor(() => expect(api.callsTo(PICTURE)).toHaveLength(1));
    expect(api.callsTo(ADD)[0]?.body).toMatchObject({ picture_key: "" });
    expect(api.callsTo(PICTURE)[0]?.params.word_id).toBe("hw:5");
    expect((await within(region).findByRole("status")).textContent).toBe("Tar is added.");
    const row = await within(region).findByRole("listitem", { name: "Tar" });
    await waitFor(() => expect(row.textContent).not.toMatch(/No picture yet/));
  });

  it("adds a picture from the row of a word that has none", async () => {
    let saved: HouseholdWord[] = [tar];
    const { api } = renderAt(
      "/parent/words",
      routes({
        [LIST]: () => ({ body: saved }),
        [PICTURE]: () => {
          saved = [{ ...tar, picture_key: "emoji:🛢️", picture: { kind: "emoji", value: "🛢️" } }];
          return { body: { id: "hw:5", word: "Tar", picture: { kind: "emoji", value: "🛢️" } } };
        },
      }),
    );
    const row = await within(await panel()).findByRole("listitem", { name: "Tar" });
    expect(row.textContent).toMatch(/No picture yet, so it can't appear in pictured practice/);
    fireEvent.change(within(row).getByLabelText("Upload a picture for Tar"), { target: { files: [png()] } });
    await waitFor(() => expect(api.callsTo(PICTURE)).toHaveLength(1));
    expect(api.callsTo(PICTURE)[0]?.params.word_id).toBe("hw:5");
    await waitFor(() => expect(within(row).queryByText(/No picture yet/)).toBeNull());
  });

  it("shows why a word can't be added", async () => {
    renderAt(
      "/parent/words",
      routes({
        [PREVIEW]: { status: 409, body: { detail: "'key' is already a word", code: "household_word_duplicate", params: { word: "key" } } },
      }),
    );
    const region = await panel();
    await findSounds(region, "key");
    expect(await within(region).findByText("That word is already in the app's words.")).toBeTruthy();
  });

  it("changes a word's sounds", async () => {
    const { api } = renderAt(
      "/parent/words",
      routes({
        [LIST]: { body: [tar] },
        [PATCH]: ({ body }) => ({ body: { ...tar, ...(body as object), ipa_source: "parent" } }),
      }),
    );
    const row = await within(await panel()).findByRole("listitem", { name: "Tar" });
    fireEvent.click(within(row).getByRole("button", { name: "Change the sounds" }));
    fireEvent.click(within(row).getByRole("button", { name: "Take out ah (hot)" }));
    expect(within(row).getByRole("button", { name: "Save the sounds" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(within(row).getByLabelText("Add a sound"), { target: { value: "iy" } });
    fireEvent.click(within(row).getByRole("button", { name: "Save the sounds" }));
    await waitFor(() => expect(api.callsTo(PATCH)).toHaveLength(1));
    expect(api.callsTo(PATCH)[0]?.params.household_word_id).toBe("5");
    expect(api.callsTo(PATCH)[0]?.body).toEqual({ ipa: [["t", "r", "iy"]] });
  });

  it("deletes a word, and says when it is still being practised", async () => {
    let inUse = true;
    const { api } = renderAt(
      "/parent/words",
      routes({
        [LIST]: () => ({ body: inUse ? [tar] : [] }),
        [DELETE]: () =>
          inUse
            ? {
                status: 409,
                body: { detail: "in use", code: "household_word_in_use", params: { targets: 1, drafts: 0 } },
              }
            : { status: 204 },
      }),
    );
    const region = await panel();
    let row = await within(region).findByRole("listitem", { name: "Tar" });
    // TASK-84: the per-word Delete is the quiet outline variant.
    expect(within(row).getByRole("button", { name: "Delete" }).className).toBe("danger-quiet");
    fireEvent.click(within(row).getByRole("button", { name: "Delete" }));
    expect(within(row).getByText("Delete Tar? Practice already done with it is kept.")).toBeTruthy();
    fireEvent.click(within(within(row).getByRole("group", { name: "Delete" })).getByRole("button", { name: "Delete" }));
    expect(
      await within(row).findByText(
        "This word is still being practised (1 active, 0 in goals not yet approved). Change those first, then delete it.",
      ),
    ).toBeTruthy();

    inUse = false;
    row = within(region).getByRole("listitem", { name: "Tar" });
    fireEvent.click(within(row).getByRole("button", { name: "Delete" }));
    fireEvent.click(within(within(row).getByRole("group", { name: "Delete" })).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(api.callsTo(DELETE)).toHaveLength(2));
    await waitFor(() => expect(within(region).queryByRole("listitem", { name: "Tar" })).toBeNull());
  });
});
