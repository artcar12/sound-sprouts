import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TAP_GAP_MS, TAPS, TapButton } from "./gate";

function setup() {
  const onTapped = vi.fn();
  render(<TapButton label="Grown-ups" onTapped={onTapped} />);
  return { onTapped, button: screen.getByRole("button", { name: "Grown-ups" }) };
}

const finger = { pointerId: 7, pointerType: "touch", button: 0, isPrimary: true };
const mouse = { pointerId: 1, pointerType: "mouse", button: 0, isPrimary: true };
const pen = { pointerId: 3, pointerType: "pen", button: 0, isPrimary: true };

async function wait(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

/** One tap as a browser sends it: pointerdown, pointerup, then the click. */
function tap(button: HTMLElement, pointer: object = finger) {
  fireEvent.pointerDown(button, pointer);
  fireEvent.pointerUp(button, pointer);
  fireEvent.click(button, { detail: 1 });
}

describe("TapButton (TASK-45)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks for three taps", () => {
    expect(TAPS).toBe(3);
    expect(TAP_GAP_MS).toBe(700);
  });

  it("fires on the third quick tap, once", async () => {
    const { onTapped, button } = setup();
    tap(button);
    await wait(TAP_GAP_MS - 100);
    tap(button);
    await wait(TAP_GAP_MS - 100);
    expect(onTapped).not.toHaveBeenCalled();
    tap(button);
    expect(onTapped).toHaveBeenCalledTimes(1);
    // The count starts again: a fourth and fifth tap do nothing.
    tap(button);
    tap(button);
    await wait(TAP_GAP_MS * 2);
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it("does nothing on one or two taps, beyond a faint acknowledgement", async () => {
    const { onTapped, button } = setup();
    expect(button.dataset.taps).toBe("0");
    tap(button);
    expect(button.dataset.taps).toBe("1");
    tap(button);
    expect(button.dataset.taps).toBe("2");
    await wait(TAP_GAP_MS * 3);
    expect(onTapped).not.toHaveBeenCalled();
    expect(button.dataset.taps).toBe("0");
  });

  it("starts the count again when the gap between taps is too long", async () => {
    const { onTapped, button } = setup();
    tap(button);
    tap(button);
    await wait(TAP_GAP_MS);
    tap(button);
    expect(onTapped).not.toHaveBeenCalled();
    tap(button);
    await wait(TAP_GAP_MS - 1);
    tap(button);
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["touch", finger],
    ["mouse", mouse],
    ["pen", pen],
  ])("works the same with a %s pointer", (_, pointer) => {
    const { onTapped, button } = setup();
    tap(button, pointer);
    tap(button, pointer);
    tap(button, pointer);
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it("counts a tap once when only the pointerdown or only the click arrives", () => {
    const { onTapped, button } = setup();
    fireEvent.pointerDown(button, finger); // the browser never sent the click
    fireEvent.pointerDown(button, finger);
    expect(onTapped).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 1 }); // the click of the second tap: already counted
    expect(onTapped).not.toHaveBeenCalled();
    fireEvent.pointerDown(button, finger);
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it("counts clicks with no pointer events (keyboard, or a browser without pointer events)", () => {
    const { onTapped, button } = setup();
    fireEvent.click(button, { detail: 0 });
    fireEvent.click(button, { detail: 0 });
    expect(onTapped).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 0 });
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it("ignores the right mouse button and a second finger", () => {
    const { onTapped, button } = setup();
    for (let i = 0; i < 3; i++) fireEvent.pointerDown(button, { ...mouse, button: 2 });
    expect(onTapped).not.toHaveBeenCalled();
    expect(button.dataset.taps).toBe("0");
    tap(button);
    fireEvent.pointerDown(button, { ...finger, pointerId: 8, isPrimary: false });
    tap(button);
    expect(onTapped).not.toHaveBeenCalled();
    tap(button);
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it("tells assistive tech to tap three times", () => {
    const { button } = setup();
    expect(button.getAttribute("aria-description")).toBe("Tap three times quickly");
  });
});
