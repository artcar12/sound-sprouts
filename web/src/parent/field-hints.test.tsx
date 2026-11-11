import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Phoneme, Reference } from "../api/types";
import { useFieldHints } from "../fieldHints";
import { goal, reference } from "../test/fixtures";
import { renderAt, signedInRoutes } from "../test/render";
import { TextProvider } from "../text";

/**
 * TASK-49: a form held back by missing input names the fields that block it, once the parent
 * tries to go on, and the names go away as the fields are filled. Fake data only.
 */

/** The message tied to a field by aria-describedby, or null. */
function messageFor(el: HTMLElement): string | null {
  const ids = (el.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  const errors = ids.map((id) => document.getElementById(id)).filter((n) => n?.classList.contains("field-error"));
  return errors[0]?.textContent ?? null;
}

const blocked = (button: HTMLElement) => button.getAttribute("aria-disabled") === "true";

describe("mix-up quick-add", () => {
  it("shows examples as hints, flags the empty fields on Save, and clears each once filled", async () => {
    const { api } = renderAt("/parent/children/3/confusion", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}/confusion": { body: [] },
    });
    const meant = (await screen.findByLabelText("What they meant")) as HTMLInputElement;
    const heard = screen.getByLabelText("What it sounded like") as HTMLInputElement;
    // Inputs start empty: the examples are lines under the labels, not placeholders.
    expect(meant.value).toBe("");
    expect(meant.placeholder).toBe("");
    expect(heard.placeholder).toBe("");
    expect(document.getElementById(meant.getAttribute("aria-describedby")!)?.textContent).toBe("Example: cookie");
    expect(document.getElementById(heard.getAttribute("aria-describedby")!)?.textContent).toBe("Example: tootie");
    expect(screen.getByText("Type the word your child meant, then how it came out.")).toBeTruthy();

    // Nothing flagged on first load.
    const save = screen.getByRole("button", { name: "Save" });
    expect(blocked(save)).toBe(true);
    expect(meant.getAttribute("aria-invalid")).toBeNull();
    expect(messageFor(meant)).toBeNull();

    fireEvent.click(save);
    expect(meant.getAttribute("aria-invalid")).toBe("true");
    expect(messageFor(meant)).toBe("Type the word your child meant.");
    expect(messageFor(heard)).toBe("Type what it sounded like.");
    expect(document.activeElement).toBe(meant);
    expect(api.callsTo("POST /api/children/{child_id}/confusion")).toHaveLength(0);

    fireEvent.change(meant, { target: { value: "cookie" } });
    expect(meant.getAttribute("aria-invalid")).toBeNull();
    expect(messageFor(meant)).toBeNull();
    expect(messageFor(heard)).toBe("Type what it sounded like.");

    fireEvent.change(heard, { target: { value: "tootie" } });
    expect(messageFor(heard)).toBeNull();
    expect(blocked(save)).toBe(false);
  });
});

describe("goal from lists", () => {
  it("says what Make a draft needs and clears once a target is in the goal", async () => {
    const { api } = renderAt("/parent/children/3/goals/new", {
      ...signedInRoutes(),
      "POST /api/children/{child_id}/goals/from-lists": { status: 201, body: goal({ source: "lists" }) },
      "GET /api/goals/{goal_id}": { body: goal({ source: "lists" }) },
    });
    const sound = (await screen.findByLabelText("Sound")) as HTMLSelectElement;
    const make = screen.getByRole("button", { name: "Make a draft" });
    expect(blocked(make)).toBe(true);
    expect(messageFor(sound)).toBeNull();

    fireEvent.click(make);
    expect(sound.getAttribute("aria-invalid")).toBe("true");
    expect(messageFor(sound)).toBe("Choose what to practice, then add it to the goal.");
    expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")).toHaveLength(0);

    fireEvent.change(sound, { target: { value: "k" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to the goal" }));
    expect(sound.getAttribute("aria-invalid")).toBeNull();
    expect(messageFor(sound)).toBeNull();
    expect(blocked(make)).toBe(false);
    fireEvent.click(make);
    await waitFor(() => expect(api.callsTo("POST /api/children/{child_id}/goals/from-lists")).toHaveLength(1));
  });
});

describe("household words", () => {
  const vowel: Phoneme = {
    id: "aa",
    ipa: "ɑ",
    plain_name: null,
    kind: "vowel",
    manner: null,
    place: null,
    voiced: true,
    shriberg: null,
    mastery_age_months: null,
    source: "test",
    review: { status: "unreviewed" },
  };
  const withVowel: Reference = { ...reference, phonemes: { ...reference.phonemes, aa: vowel } };

  it("names the word and then the sounds as the missing parts, and clears them once given", async () => {
    const { api } = renderAt("/parent/words", {
      ...signedInRoutes(),
      "GET /api/reference": { body: withVowel },
      "GET /api/households/{household_id}/household-words": { body: [] },
      "POST /api/households/{household_id}/household-words/transcription": { body: { word: "Mota", route: "manual", ipa: null, confirmed: false } },
    });
    const region = await screen.findByRole("region", { name: /your own words|household words/i });
    const word = within(region).getByLabelText("Word");
    const find = within(region).getByRole("button", { name: "Find the sounds" });
    expect(blocked(find)).toBe(true);
    fireEvent.click(find);
    expect(word.getAttribute("aria-invalid")).toBe("true");
    expect(messageFor(word)).toBe("Type a word first.");
    expect(api.callsTo("POST /api/households/{household_id}/household-words/transcription")).toHaveLength(0);

    fireEvent.change(word, { target: { value: "Mota" } });
    expect(messageFor(word)).toBeNull();
    fireEvent.click(find);
    const add = await within(region).findByRole("button", { name: "Add the word" });
    const picker = within(region).getByRole("group", { name: "Sounds" });
    expect(messageFor(picker)).toBeNull();

    fireEvent.click(add);
    expect(picker.classList.contains("field-invalid")).toBe(true);
    expect(messageFor(picker)).toBe("Add the word's sounds, one beat at a time.");
    expect(api.callsTo("POST /api/households/{household_id}/household-words")).toHaveLength(0);

    fireEvent.change(within(region).getByLabelText("Add a sound"), { target: { value: "aa" } });
    expect(picker.classList.contains("field-invalid")).toBe(false);
    expect(messageFor(picker)).toBeNull();
    expect(blocked(add)).toBe(false);
  });
});

/** The hook on its own: busy is not a field problem, and focusing the held-back button reveals. */
function Probe({ value, busy }: { value: string; busy: boolean }) {
  const hints = useFieldHints({ name: !value && "Type a name." });
  return (
    <form onSubmit={(e) => (e.preventDefault(), hints.stop())}>
      <label>
        Name
        <input readOnly value={value} {...hints.input("name")} />
      </label>
      {hints.error("name")}
      <button type="submit" {...hints.button(busy)}>
        Go
      </button>
    </form>
  );
}

describe("useFieldHints", () => {
  const show = (value: string, busy: boolean) =>
    render(
      <TextProvider>
        <Probe value={value} busy={busy} />
      </TextProvider>,
    );

  it("shows no field message while a request is in flight", () => {
    show("", true);
    const go = screen.getByRole("button", { name: "Go" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    expect(go.getAttribute("aria-disabled")).toBeNull();
    act(() => go.focus());
    expect(screen.queryByText("Type a name.")).toBeNull();
  });

  it("reveals the messages when the held-back button gets focus, and forgets once nothing blocks", () => {
    const view = show("", false);
    const go = screen.getByRole("button", { name: "Go" });
    expect(screen.queryByText("Type a name.")).toBeNull();
    act(() => go.focus());
    expect(screen.getByText("Type a name.")).toBeTruthy();
    expect(messageFor(go)).toBe("Type a name.");
    view.rerender(
      <TextProvider>
        <Probe value="Pip" busy={false} />
      </TextProvider>,
    );
    view.rerender(
      <TextProvider>
        <Probe value="" busy={false} />
      </TextProvider>,
    );
    // Emptied again (a form cleared after a save): quiet until the next try.
    expect(screen.queryByText("Type a name.")).toBeNull();
  });
});
