import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Child } from "../api/types";
import { child, sayItRound, sessionStart } from "../test/fixtures";
import { mockMediaPlay, mockSpeech } from "../test/media";
import { renderAt, signedInRoutes } from "../test/render";
import { resetAudioForTests } from "./audio";
import { KID_COLOR_IDS, kidColorsOf } from "./colors";
import { resetOutboxForTests } from "./outbox";
import { themeFor } from "./themes";

/** Kid mode's per-child color scheme (SPEC 10, TASK-51). The fake child likes dinosaurs. */

const dinosaurs = themeFor(["dinosaurs"]);

function kidAt(stored: Omit<Partial<Child>, "kid_colors"> & { kid_colors?: string }) {
  return renderAt("/kid/3", {
    ...signedInRoutes(),
    "GET /api/children/{child_id}": { body: child(stored as Partial<Child>) },
    "GET /api/children/{child_id}/targets": { body: [] },
    "POST /api/children/{child_id}/sessions": { status: 201, body: sessionStart([sayItRound()]) },
  });
}

async function kidMain(): Promise<HTMLElement> {
  const start = await screen.findByRole("button", { name: /let's play/i });
  return start.closest("main") as HTMLElement;
}

beforeEach(() => {
  localStorage.clear();
  resetAudioForTests();
  mockMediaPlay();
});
afterEach(() => {
  resetOutboxForTests();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("kidColorsOf", () => {
  it("keeps a known scheme and reads anything else as theme", () => {
    for (const id of KID_COLOR_IDS) expect(kidColorsOf(id)).toBe(id);
    expect(kidColorsOf("neon")).toBe("theme");
    expect(kidColorsOf("")).toBe("theme");
    expect(kidColorsOf(undefined)).toBe("theme");
    expect(kidColorsOf(null)).toBe("theme");
  });

  it("offers at least five pastel schemes besides theme, pastel blue and pink among them", () => {
    const pastel = KID_COLOR_IDS.filter((id) => id !== "theme");
    expect(pastel.length).toBeGreaterThanOrEqual(5);
    expect(pastel).toEqual(expect.arrayContaining(["blue", "pink", "mint", "lavender", "sunny"]));
  });
});

describe("kid mode colors", () => {
  it("uses the interest theme's colors by default", async () => {
    kidAt({});
    const main = await kidMain();
    expect(main.dataset.kidColors).toBeUndefined();
    expect(main.style.getPropertyValue("--theme-bg")).toBe(dinosaurs.colors[0]);
    expect(main.style.getPropertyValue("--theme-accent")).toBe(dinosaurs.colors[1]);
  });

  it("applies the parent's scheme on every screen and keeps the interest stickers", async () => {
    mockSpeech();
    kidAt({ kid_colors: "pink" });
    const main = await kidMain();
    expect(main.dataset.kidColors).toBe("pink");
    // No inline colors, so the scheme's token block is what kid mode shows.
    expect(main.style.getPropertyValue("--theme-bg")).toBe("");
    expect(main.style.getPropertyValue("--theme-accent")).toBe("");
    expect(within(main).getByRole("button", { name: /let's play/i }).textContent).toContain(dinosaurs.stickers[0]);

    fireEvent.click(within(main).getByRole("button", { name: /let's play/i }));
    await screen.findByRole("group", { name: /score/i });
    expect((screen.getByRole("main") as HTMLElement).dataset.kidColors).toBe("pink");
  });

  it("falls back to the theme colors for a scheme it does not know", async () => {
    kidAt({ kid_colors: "neon" });
    const main = await kidMain();
    expect(main.dataset.kidColors).toBeUndefined();
    expect(main.style.getPropertyValue("--theme-bg")).toBe(dinosaurs.colors[0]);
  });
});

describe("kid mode colors in the child form", () => {
  function formAt(stored: Omit<Partial<Child>, "kid_colors"> & { kid_colors?: string } = {}) {
    return renderAt("/parent/children/3/edit", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { body: child(stored as Partial<Child>) },
      "PATCH /api/children/{child_id}": ({ body }) => ({ body: child({ ...stored, ...(body as Partial<Child>) } as Partial<Child>) }),
    });
  }

  it("starts on Match interests and lists every scheme with a swatch and a hint", async () => {
    formAt();
    const group = (await screen.findByRole("group", { name: "Colors in kid mode" })) as HTMLElement;
    const radios = within(group).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => r.value)).toEqual([...KID_COLOR_IDS]);
    expect((within(group).getByRole("radio", { name: /match interests/i }) as HTMLInputElement).checked).toBe(true);
    for (const name of [/baby blue/i, /soft pink/i, /mint/i, /lavender/i, /sunny yellow/i, /peach/i])
      expect(within(group).getByRole("radio", { name })).toBeTruthy();
    expect(within(group).getByText(/colors of testy's sticker theme/i)).toBeTruthy();
    // Each pastel swatch carries its scheme; the theme swatch shows this child's interest colors.
    for (const id of KID_COLOR_IDS.filter((x) => x !== "theme"))
      expect(within(group).getByTestId(`kid-swatch-${id}`).dataset.kidColors).toBe(id);
    const theme = within(group).getByTestId("kid-swatch-theme");
    expect(theme.dataset.kidColors).toBeUndefined();
    expect(theme.style.getPropertyValue("--theme-bg")).toBe(dinosaurs.colors[0]);
  });

  it("the theme swatch follows the interests as they are typed", async () => {
    formAt();
    const interests = await screen.findByLabelText("Interests");
    fireEvent.change(interests, { target: { value: "trains" } });
    expect(screen.getByTestId("kid-swatch-theme").style.getPropertyValue("--theme-bg")).toBe(themeFor(["trains"]).colors[0]);
  });

  it("saves a picked scheme and only that", async () => {
    const { api } = formAt();
    fireEvent.click(await screen.findByRole("radio", { name: /soft pink/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    expect(api.callsTo("PATCH /api/children/{child_id}")[0]?.body).toEqual({ kid_colors: "pink" });
  });

  it("shows a saved scheme as picked and sends nothing when it is unchanged", async () => {
    const { api } = formAt({ kid_colors: "mint" });
    expect(((await screen.findByRole("radio", { name: /mint/i })) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.callsTo("PATCH /api/children/{child_id}")).toHaveLength(1));
    expect(api.callsTo("PATCH /api/children/{child_id}")[0]?.body).toEqual({});
  });

  it("shows an unknown stored scheme as Match interests", async () => {
    formAt({ kid_colors: "neon" });
    expect(((await screen.findByRole("radio", { name: /match interests/i })) as HTMLInputElement).checked).toBe(true);
  });
});
