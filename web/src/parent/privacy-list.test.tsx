import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderAt, signedInRoutes } from "../test/render";

/** TASK-86: the privacy list's Save is held back, with a reason, while there is nothing to save. */

const GET = "GET /api/households/{household_id}/redaction-terms" as const;
const PUT = "PUT /api/households/{household_id}/redaction-terms" as const;
const echo = ({ body }: { body?: unknown }) => ({
  body: (body as { terms: { kind: string; text: string }[] }).terms.map((t, i) => ({ id: i + 1, ...t })),
});

const saveButton = () => screen.getByRole("button", { name: "Save the list" });
const addButton = () => screen.getByRole("button", { name: "Add a name" });
const reason = () => {
  const id = saveButton().getAttribute("aria-describedby");
  return id ? document.getElementById(id)?.textContent : undefined;
};

describe("privacy list save", () => {
  it("leads with Add a name while the list is empty, and Save says why it is held back", async () => {
    const { api } = renderAt("/parent/privacy", { ...signedInRoutes(), [PUT]: echo });
    await screen.findByText("The list is empty.");
    expect(addButton().className).toBe("primary");
    expect(saveButton().className).toBe("secondary");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    // Quiet until tried; trying shows the reason and sends nothing.
    expect(reason()).toBeUndefined();
    fireEvent.click(saveButton());
    expect(reason()).toBe("Nothing new to save: add a name first.");
    expect(api.callsTo(PUT)).toHaveLength(0);

    // A blank new row still has nothing to save, and says so.
    fireEvent.click(addButton());
    expect(addButton().className).toBe("secondary");
    expect(saveButton().className).toBe("primary");
    fireEvent.click(saveButton());
    expect(reason()).toBe("Type a name or word in the new row first.");
    // The try moves to the blank row, which is marked and says what it needs.
    const blank = screen.getByLabelText("Name or word");
    expect(document.activeElement).toBe(blank);
    expect(blank.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(blank.getAttribute("aria-describedby")!)?.textContent).toBe(
      "Type a name or word in the new row first.",
    );
    expect(api.callsTo(PUT)).toHaveLength(0);

    // Typing a name lets it save; once saved it is held back again.
    fireEvent.change(screen.getByLabelText("Name or word"), { target: { value: "Sibling Example" } });
    expect(saveButton().getAttribute("aria-disabled")).toBeNull();
    expect(reason()).toBeUndefined();
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.callsTo(PUT)).toHaveLength(1));
    expect(api.callsTo(PUT)[0]?.body).toEqual({ terms: [{ kind: "other", text: "Sibling Example" }] });
    await screen.findByText(/saved/i, { selector: ".banner.ok" });
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
  });

  it("holds Save back on an unchanged saved list and lets it go once something changes", async () => {
    const { api } = renderAt("/parent/privacy", {
      ...signedInRoutes(),
      [GET]: { body: [{ id: 1, kind: "slp", text: "Dr Example" }] },
      [PUT]: echo,
    });
    const input = await screen.findByDisplayValue("Dr Example");
    expect(saveButton().className).toBe("primary");
    expect(addButton().className).toBe("secondary");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");

    // Trailing spaces are trimmed on save, so they are not a change.
    fireEvent.change(input, { target: { value: "Dr Example " } });
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");

    // Removing the only name is a change: saving an empty list is allowed.
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByText("The list is empty.")).toBeTruthy();
    expect(saveButton().getAttribute("aria-disabled")).toBeNull();
    // Saving the now-empty list is the next step, so Save keeps the lead.
    expect(saveButton().className).toBe("primary");
    expect(addButton().className).toBe("secondary");
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.callsTo(PUT)[0]?.body).toEqual({ terms: [] }));
  });

  it("keeps Save open after a failed save, so it can be tried again", async () => {
    const { api } = renderAt("/parent/privacy", {
      ...signedInRoutes(),
      [PUT]: { status: 500, body: { detail: "boom", code: "server_error", params: {} } },
    });
    await screen.findByText("The list is empty.");
    fireEvent.click(addButton());
    fireEvent.change(screen.getByLabelText("Name or word"), { target: { value: "Sibling Example" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.callsTo(PUT)).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(saveButton().getAttribute("aria-disabled")).toBeNull();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.callsTo(PUT)).toHaveLength(2));
  });
});
