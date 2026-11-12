import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TextProvider } from "./text";
import { ConfirmButton } from "./ui";

/** TASK-84: a quiet danger variant for per-row deletes; the confirm step itself stays solid red. */
function show(danger?: "quiet" | "solid") {
  const onConfirm = vi.fn();
  render(
    <TextProvider>
      <ConfirmButton label="Delete" question="Delete this?" confirmLabel="Delete it" {...(danger && { danger })} onConfirm={onConfirm} />
    </TextProvider>,
  );
  return onConfirm;
}

describe("ConfirmButton variants", () => {
  it.each([
    ["quiet", "danger-quiet"],
    ["solid", "danger"],
    [undefined, "secondary"],
  ] as const)("starts as %s (class %s)", (danger, className) => {
    show(danger);
    expect(screen.getByRole("button", { name: "Delete" }).className).toBe(className);
  });

  it.each(["quiet", "solid"] as const)("keeps the confirm step for %s, with a solid red confirm", (danger) => {
    const onConfirm = show(danger);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).not.toHaveBeenCalled();
    const group = screen.getByRole("group", { name: "Delete" });
    expect(within(group).getByText("Delete this?")).toBeTruthy();
    const confirm = within(group).getByRole("button", { name: "Delete it" });
    expect(confirm.className).toBe("danger");
    expect(within(group).getByRole("button", { name: "Cancel" }).className).toBe("secondary");
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("uses a primary confirm when danger is omitted", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(within(screen.getByRole("group", { name: "Delete" })).getByRole("button", { name: "Delete it" }).className).toBe("primary");
  });

  it("cancel goes back to the quiet button without acting", () => {
    const onConfirm = show("quiet");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete" }).className).toBe("danger-quiet");
  });
});
