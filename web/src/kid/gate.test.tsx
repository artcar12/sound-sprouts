import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOLD_MS, HoldButton } from "./gate";

// jsdom has no pointer capture. `capture()` stands in for a browser that has it (every current
// phone browser does); without it HoldButton falls back to cancelling on pointerleave.
function capture() {
  const captured = new Set<number>();
  const set = vi.fn(function (this: Element, id: number) {
    captured.add(id);
  });
  Object.assign(HTMLElement.prototype, {
    setPointerCapture: set,
    releasePointerCapture: (id: number) => captured.delete(id),
    hasPointerCapture: (id: number) => captured.has(id),
  });
  return set;
}

function setup() {
  const onHeld = vi.fn();
  render(<HoldButton label="Grown-ups" onHeld={onHeld} />);
  return { onHeld, button: screen.getByRole("button", { name: "Grown-ups" }) };
}

const finger = { pointerId: 7, pointerType: "touch", button: 0, isPrimary: true };

async function wait(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

describe("HoldButton (TASK-33)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const k of ["setPointerCapture", "releasePointerCapture", "hasPointerCapture"]) {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
    }
  });

  it("fires after a full 2-second hold, once", async () => {
    capture();
    const { onHeld, button } = setup();
    fireEvent.pointerDown(button, finger);
    expect(button.className).toContain("holding");
    await wait(HOLD_MS - 1);
    expect(onHeld).not.toHaveBeenCalled();
    await wait(1);
    expect(onHeld).toHaveBeenCalledTimes(1);
    expect(button.className).not.toContain("holding");
    fireEvent.pointerUp(button, finger);
    await wait(HOLD_MS);
    expect(onHeld).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the finger lifts before 2 seconds", async () => {
    capture();
    const { onHeld, button } = setup();
    fireEvent.pointerDown(button, finger);
    await wait(1500);
    fireEvent.pointerUp(button, finger);
    expect(button.className).not.toContain("holding");
    await wait(HOLD_MS);
    expect(onHeld).not.toHaveBeenCalled();
  });

  it("captures the pointer so a drifting finger keeps the hold", async () => {
    const set = capture();
    const { onHeld, button } = setup();
    fireEvent.pointerDown(button, finger);
    expect(set).toHaveBeenCalledWith(7);
    await wait(500);
    fireEvent.pointerMove(button, { ...finger, clientX: 40, clientY: 30 });
    fireEvent.pointerLeave(button, finger); // a browser without implicit touch capture
    fireEvent.pointerOut(button, finger);
    await wait(HOLD_MS - 500);
    expect(onHeld).toHaveBeenCalledTimes(1);
  });

  it("stops on pointercancel during a captured hold: the pointer will never send pointerup", async () => {
    capture();
    const { onHeld, button } = setup();
    fireEvent.pointerDown(button, finger);
    await wait(1000);
    fireEvent.pointerCancel(button, finger);
    expect(button.className).not.toContain("holding");
    await wait(HOLD_MS);
    expect(onHeld).not.toHaveBeenCalled();
  });

  it("stops when the finger slides off and pointer capture is not available", async () => {
    const { onHeld, button } = setup();
    fireEvent.pointerDown(button, finger);
    await wait(500);
    fireEvent.pointerLeave(button, finger);
    await wait(HOLD_MS);
    expect(onHeld).not.toHaveBeenCalled();
  });

  it("stops on pointerleave once capture is lost without a pointerup", async () => {
    capture();
    const { onHeld, button } = setup();
    fireEvent.pointerDown(button, finger);
    await wait(500);
    fireEvent.lostPointerCapture(button, finger);
    fireEvent.pointerLeave(button, finger);
    await wait(HOLD_MS);
    expect(onHeld).not.toHaveBeenCalled();
  });

  it("ignores a second finger and the right mouse button", async () => {
    capture();
    const { onHeld, button } = setup();
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: "mouse", button: 2, isPrimary: true });
    await wait(HOLD_MS);
    expect(onHeld).not.toHaveBeenCalled();

    fireEvent.pointerDown(button, finger);
    await wait(500);
    fireEvent.pointerDown(button, { ...finger, pointerId: 8, isPrimary: false });
    fireEvent.pointerUp(button, { ...finger, pointerId: 8, isPrimary: false });
    fireEvent.pointerCancel(button, { ...finger, pointerId: 8, isPrimary: false });
    await wait(HOLD_MS - 500);
    expect(onHeld).toHaveBeenCalledTimes(1);
  });

  it("still works from the keyboard", async () => {
    const { onHeld, button } = setup();
    fireEvent.keyDown(button, { key: " " });
    await wait(1000);
    fireEvent.keyUp(button, { key: " " });
    await wait(HOLD_MS);
    expect(onHeld).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: "Enter" });
    await wait(HOLD_MS);
    expect(onHeld).toHaveBeenCalledTimes(1);
  });
});
