import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Link, navigate, Router, useLeaveGuard } from "./router";

/** A page with one unsaved-edits switch, under the real router (TASK-67). */
function Editor() {
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);
  return (
    <div>
      <button type="button" onClick={() => setDirty(true)}>
        edit
      </button>
      <button type="button" onClick={() => setDirty(false)}>
        save
      </button>
      <Link to="/elsewhere">away</Link>
    </div>
  );
}

function renderEditor() {
  window.history.replaceState(null, "", "/edit");
  return render(
    <Router
      routes={[
        { path: "/edit", render: () => <Editor /> },
        { path: "/elsewhere", render: () => <p>elsewhere page</p> },
      ]}
      fallback={null}
    />,
  );
}

const refuse = () => {
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  return confirm;
};

describe("leave guard", () => {
  it("lets a clean page go without asking", () => {
    renderEditor();
    fireEvent.click(screen.getByRole("link", { name: "away" }));
    expect(window.confirm).not.toHaveBeenCalled();
    expect(screen.getByText("elsewhere page")).toBeTruthy();
  });

  it("asks before an in-app link leaves unsaved edits, and stays if the parent says no", () => {
    renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    const confirm = refuse();
    fireEvent.click(screen.getByRole("link", { name: "away" }));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/aren't saved/));
    expect(window.location.pathname).toBe("/edit");
    expect(screen.getByRole("button", { name: "edit" })).toBeTruthy();
  });

  it("leaves when the parent agrees, and a forced navigation never asks", () => {
    renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    fireEvent.click(screen.getByRole("link", { name: "away" }));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByText("elsewhere page")).toBeTruthy();

    act(() => navigate("/edit"));
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    const confirm = refuse();
    act(() => navigate("/elsewhere", { force: true }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByText("elsewhere page")).toBeTruthy();
  });

  it("stops asking once the edits are saved", () => {
    renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    const confirm = refuse();
    fireEvent.click(screen.getByRole("link", { name: "away" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/elsewhere");
  });

  it("asks the browser to confirm a close or reload only while edits are unsaved", () => {
    renderEditor();
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it("puts the page back when the back button is refused", () => {
    renderEditor();
    act(() => navigate("/edit"));
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const confirm = refuse();
    // The browser has already moved back one entry when popstate fires.
    const backTo = window.history.state as { ssIdx: number };
    act(() => {
      window.history.replaceState({ ssIdx: backTo.ssIdx - 1 }, "", "/elsewhere");
      window.dispatchEvent(new PopStateEvent("popstate", { state: { ssIdx: backTo.ssIdx - 1 } }));
    });
    expect(confirm).toHaveBeenCalled();
    expect(go).toHaveBeenCalledWith(1);
    // The refused move never reached the router.
    expect(screen.getByRole("button", { name: "edit" })).toBeTruthy();
    // The move forward again is let through without asking twice.
    act(() => {
      window.history.replaceState(backTo, "", "/edit");
      window.dispatchEvent(new PopStateEvent("popstate", { state: backTo }));
    });
    expect(confirm).toHaveBeenCalledTimes(1);
    go.mockRestore();
  });
});
