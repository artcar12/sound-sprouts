import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { goal, words } from "../test/fixtures";
import { renderAt, signedInRoutes } from "../test/render";

describe("words, pictures and recordings", () => {
  it("lists unpicturable words and pairs needing a picture, and drops a word once its picture is uploaded", async () => {
    let uploaded = false;
    const { api } = renderAt("/parent/words", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}/goals": { body: [goal()] },
      "GET /api/households/{household_id}/words/unpicturable": () => ({
        body: uploaded ? [] : words.filter((w) => w.id === "kite"),
      }),
      "PUT /api/households/{household_id}/pictures/{word_id}": () => {
        uploaded = true;
        return { body: { ...words[3]!, picture: { kind: "upload", value: "abcdefghijklmnop" } } };
      },
    });
    const missing = await screen.findByRole("region", { name: /words without a picture/i });
    expect(await within(missing).findByText("kite")).toBeTruthy();
    const pairs = screen.getByRole("region", { name: /pairs that need a picture/i });
    expect((await within(pairs).findByText(/kite/)).textContent).toMatch(/tight/);

    const file = new File([new Uint8Array([137, 80, 78, 71])], "kite.png", { type: "image/png" });
    fireEvent.change(within(missing).getByLabelText("Upload a picture for kite"), { target: { files: [file] } });
    await waitFor(() => expect(api.callsTo("PUT /api/households/{household_id}/pictures/{word_id}")).toHaveLength(1));
    const call = api.callsTo("PUT /api/households/{household_id}/pictures/{word_id}")[0]!;
    expect(call.params.word_id).toBe("kite");
    expect(call.headers.get("content-type")).toMatch(/^multipart\/form-data/);
    // (jsdom's File loses its name crossing into Node's FormData; the browser keeps it.)
    expect(call.body as string).toMatch(/name="file"; filename=[^\r]*\r\nContent-Type: image\/png/);
    expect(call.headers.get("X-Requested-With")).toBeTruthy();
    await waitFor(() => expect(within(missing).queryByText("kite")).toBeNull());
  });

  it("plays a word's model recording through the media endpoint and deletes it", async () => {
    const { api } = renderAt("/parent/words?q=key", {
      ...signedInRoutes(),
      "GET /api/households/{household_id}/recordings": {
        body: [{ id: 4, word_id: "key", recording_key: "rec0000000000000001", created_at: "2026-11-01T10:00:00Z" }],
      },
      "DELETE /api/households/{household_id}/recordings/{recording_id}": { status: 204 },
    });
    const row = await screen.findByRole("article", { name: "key" });
    const audio = await waitFor(() => {
      const a = row.querySelector("audio");
      if (!a) throw new Error("no audio yet");
      return a;
    });
    expect(audio.getAttribute("src")).toBe("/api/media/rec0000000000000001");
    fireEvent.click(within(row).getByRole("button", { name: "Delete recording" }));
    fireEvent.click(within(row).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(api.callsTo("DELETE /api/households/{household_id}/recordings/{recording_id}")[0]?.params.recording_id).toBe("4"),
    );
  });
});

describe("household redaction list", () => {
  it("prompts for the surname and parents' names and saves the whole list", async () => {
    const { api } = renderAt("/parent/privacy", {
      ...signedInRoutes(),
      "GET /api/households/{household_id}/redaction-terms": { body: [{ id: 1, kind: "slp", text: "Dr Example" }] },
      "PUT /api/households/{household_id}/redaction-terms": ({ body }) => ({
        body: (body as { terms: { kind: string; text: string }[] }).terms.map((t, i) => ({ id: i + 1, ...t })),
      }),
    });
    expect((await screen.findByRole("note")).textContent).toMatch(/surname/i);
    expect(screen.getByRole("note").textContent).toMatch(/parents' names/i);
    expect(((await screen.findByDisplayValue("Dr Example")) as HTMLInputElement).value).toBe("Dr Example");

    fireEvent.click(screen.getByRole("button", { name: "Add a name" }));
    const texts = screen.getAllByLabelText("Name or word");
    fireEvent.change(texts[1]!, { target: { value: "Sibling Example" } });
    const kinds = screen.getAllByLabelText("Kind");
    fireEvent.change(kinds[1]!, { target: { value: "sibling" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the list" }));
    await waitFor(() =>
      expect(api.callsTo("PUT /api/households/{household_id}/redaction-terms")[0]?.body).toEqual({
        terms: [
          { kind: "slp", text: "Dr Example" },
          { kind: "sibling", text: "Sibling Example" },
        ],
      }),
    );
  });
});
