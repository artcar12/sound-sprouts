import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPauseClock, PauseProvider, usePausableTimeout, usePauseClock } from "./pause";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("pause clock (TASK-70)", () => {
  it("runs a timer like setTimeout while not paused", () => {
    const clock = createPauseClock();
    const fn = vi.fn();
    clock.setTimeout(fn, 1000);
    vi.advanceTimersByTime(999);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("stops the time left while paused and goes on from there on resume", () => {
    const clock = createPauseClock();
    const fn = vi.fn();
    clock.setTimeout(fn, 1000);
    vi.advanceTimersByTime(600);
    clock.setPaused(true);
    vi.advanceTimersByTime(60_000);
    expect(fn).not.toHaveBeenCalled();
    clock.setPaused(false);
    vi.advanceTimersByTime(399);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("pauses again and again, counting only the time running", () => {
    const clock = createPauseClock();
    const fn = vi.fn();
    clock.setTimeout(fn, 1000);
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(200);
      clock.setPaused(true);
      vi.advanceTimersByTime(5000);
      clock.setPaused(false);
    }
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("a timer set while paused starts on resume", () => {
    const clock = createPauseClock();
    clock.setPaused(true);
    const fn = vi.fn();
    clock.setTimeout(fn, 500);
    vi.advanceTimersByTime(10_000);
    expect(fn).not.toHaveBeenCalled();
    clock.setPaused(false);
    vi.advanceTimersByTime(500);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("cancel stops a running or paused timer; a fired timer is not called again on resume", () => {
    const clock = createPauseClock();
    const running = vi.fn();
    const paused = vi.fn();
    const fired = vi.fn();
    clock.setTimeout(fired, 100);
    vi.advanceTimersByTime(100);
    clock.setTimeout(running, 1000)();
    const cancelPaused = clock.setTimeout(paused, 1000);
    clock.setPaused(true);
    cancelPaused();
    clock.setPaused(false);
    vi.advanceTimersByTime(5000);
    expect(running).not.toHaveBeenCalled();
    expect(paused).not.toHaveBeenCalled();
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it("tells subscribers about each change, once", () => {
    const clock = createPauseClock();
    const seen: boolean[] = [];
    const off = clock.subscribe((p) => seen.push(p));
    clock.setPaused(true);
    clock.setPaused(true);
    clock.setPaused(false);
    off();
    clock.setPaused(true);
    expect(seen).toEqual([true, false]);
    expect(clock.paused()).toBe(true);
  });
});

describe("usePausableTimeout (TASK-70)", () => {
  it("outside kid mode the clock never pauses", () => {
    const { result } = renderHook(() => usePauseClock());
    expect(result.current.paused()).toBe(false);
  });

  it("follows the provided clock: pauses with it and restarts when active turns on again", () => {
    const clock = createPauseClock();
    const fn = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => <PauseProvider clock={clock}>{children}</PauseProvider>;
    const { rerender, unmount } = renderHook(({ active }) => usePausableTimeout(active, 1000, fn), {
      wrapper,
      initialProps: { active: true },
    });
    act(() => vi.advanceTimersByTime(500));
    act(() => clock.setPaused(true));
    act(() => vi.advanceTimersByTime(10_000));
    expect(fn).not.toHaveBeenCalled();
    act(() => clock.setPaused(false));
    act(() => vi.advanceTimersByTime(500));
    expect(fn).toHaveBeenCalledTimes(1);

    rerender({ active: false });
    rerender({ active: true });
    act(() => vi.advanceTimersByTime(999));
    expect(fn).toHaveBeenCalledTimes(1);
    unmount();
    act(() => vi.advanceTimersByTime(10));
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
