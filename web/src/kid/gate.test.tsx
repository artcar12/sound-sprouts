import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GateDialog, TAP_GAP_MS, TAPS, TapButton } from "./gate";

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

  it("waits for the third pointer's release and uses its following click only once", () => {
    const { onTapped, button } = setup();
    tap(button);
    tap(button);
    fireEvent.pointerDown(button, finger);
    expect(onTapped).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 1 });
    expect(onTapped).not.toHaveBeenCalled();
    fireEvent.pointerUp(button, { ...finger, pointerId: 8 });
    expect(onTapped).not.toHaveBeenCalled();
    fireEvent.pointerUp(button, finger);
    expect(onTapped).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 1 });
    expect(onTapped).toHaveBeenCalledTimes(1);
    fireEvent.click(button, { detail: 1 });
    expect(button.dataset.taps).toBe("0");
  });

  it("keeps the tap button in place through pointerup and opens on the following click", async () => {
    const { onTapped, button } = setup();
    tap(button);
    tap(button);
    fireEvent.pointerDown(button, finger);
    expect(button.dataset.taps).toBe("3");
    fireEvent.pointerUp(button, finger);
    expect(onTapped).not.toHaveBeenCalled();
    expect(button.isConnected).toBe(true);
    fireEvent.click(button, { detail: 1 });
    expect(onTapped).toHaveBeenCalledTimes(1);
    await wait(500);
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it("opens after the click fallback when the third pointerup produces no click", async () => {
    const { onTapped, button } = setup();
    tap(button);
    tap(button);
    fireEvent.pointerDown(button, finger);
    fireEvent.pointerUp(button, finger);
    expect(onTapped).not.toHaveBeenCalled();
    await wait(399);
    expect(onTapped).not.toHaveBeenCalled();
    await wait(1);
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it("does not open when the third pointer is cancelled before release", () => {
    const { onTapped, button } = setup();
    tap(button);
    tap(button);
    fireEvent.pointerDown(button, finger);
    fireEvent.pointerCancel(button, finger);
    fireEvent.pointerUp(button, finger);
    fireEvent.click(button, { detail: 1 });
    expect(onTapped).not.toHaveBeenCalled();
    expect(button.dataset.taps).toBe("0");
    tap(button);
    expect(onTapped).not.toHaveBeenCalled();
  });

  it("requires release over the button even with implicit touch capture", () => {
    const { onTapped, button } = setup();
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 50));
    tap(button);
    tap(button);
    fireEvent.pointerDown(button, finger);
    // Touch capture can deliver pointerup to this button after the finger slides outside.
    fireEvent.pointerUp(button, { ...finger, clientX: 150, clientY: 25 });
    expect(onTapped).not.toHaveBeenCalled();
    expect(button.dataset.taps).toBe("0");
  });

  it("keeps the 1000 ms click rule after a pointerdown", async () => {
    const { onTapped, button } = setup();
    tap(button);
    await wait(400);
    fireEvent.click(button, { detail: 0 });
    expect(button.dataset.taps).toBe("1");
    await wait(599);
    fireEvent.click(button, { detail: 0 });
    expect(button.dataset.taps).toBe("0");
    await wait(1);
    fireEvent.click(button, { detail: 0 });
    expect(button.dataset.taps).toBe("1");
    fireEvent.click(button, { detail: 0 });
    fireEvent.click(button, { detail: 0 });
    expect(onTapped).toHaveBeenCalledTimes(1);
  });

  it("prevents touch compatibility mouse events from blurring the newly focused question", () => {
    const { button } = setup();
    expect(fireEvent.pointerDown(button, finger)).toBe(false);
    fireEvent.pointerUp(button, finger);
    expect(fireEvent.pointerDown(button, mouse)).toBe(true);
  });

  it("keeps the question hidden through the third pointerup so its click cannot submit the new question", () => {
    const onPass = vi.fn();
    const onCancel = vi.fn();
    render(<GateDialog onPass={onPass} onCancel={onCancel} />);
    const button = screen.getByRole("button", { name: "Tap here" });
    tap(button);
    tap(button);
    fireEvent.pointerDown(button, finger);
    expect(button.dataset.taps).toBe("3");
    fireEvent.pointerUp(button, finger);
    // Continue is not mounted yet, so the compatibility click cannot hit the new question.
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(button, { detail: 1 });
    expect(screen.queryByText(/another one/)).toBeNull();
    expect(onPass).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toBe(document.activeElement);
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
    expect(onPass).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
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
