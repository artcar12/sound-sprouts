import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";

/**
 * Pausing kid mode while the Grown-ups gate or the parent menu is open (TASK-70, SPEC 10).
 * Kid mode owns one `PauseClock` and provides it; every timer that paces the child's session
 * (the time limit, the sticker, feedback, the "What did you hear?" panel, the gap between
 * listening words) starts through the clock instead of plain `setTimeout`, so it stops with
 * the time it had left and goes on from there when the dialog closes. Outside a provider the
 * clock never pauses, so activities behave as before wherever they render.
 */

export type PauseClock = {
  paused: () => boolean;
  setPaused: (paused: boolean) => void;
  /** Called with the new state on every change. Returns the unsubscribe. */
  subscribe: (listener: (paused: boolean) => void) => () => void;
  /** Like `setTimeout`, but the time spent paused does not count. Returns the cancel. */
  setTimeout: (fn: () => void, ms: number) => () => void;
};

export function createPauseClock(now: () => number = () => Date.now()): PauseClock {
  let paused = false;
  const listeners = new Set<(paused: boolean) => void>();
  return {
    paused: () => paused,
    setPaused(next) {
      if (next === paused) return;
      paused = next;
      listeners.forEach((l) => l(paused));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setTimeout(fn, ms) {
      let left = ms;
      let since = 0;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const run = () => {
        since = now();
        timer = setTimeout(() => {
          timer = null;
          listeners.delete(onChange);
          fn();
        }, left);
      };
      const onChange = (p: boolean) => {
        if (p && timer !== null) {
          clearTimeout(timer);
          timer = null;
          left = Math.max(0, left - (now() - since));
        } else if (!p && timer === null) run();
      };
      listeners.add(onChange);
      if (!paused) run();
      return () => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        listeners.delete(onChange);
      };
    },
  };
}

const NEVER_PAUSED = createPauseClock();
const PauseContext = createContext<PauseClock>(NEVER_PAUSED);

export function PauseProvider({ clock, children }: { clock: PauseClock; children: ReactNode }) {
  return <PauseContext.Provider value={clock}>{children}</PauseContext.Provider>;
}

export function usePauseClock(): PauseClock {
  return useContext(PauseContext);
}

/**
 * Calls `fn` after `ms` while `active`, not counting time paused; cancelled when it goes
 * inactive or unmounts. Restarts from `ms` when `active` turns on again or `ms` changes.
 */
export function usePausableTimeout(active: boolean, ms: number, fn: () => void): void {
  const clock = usePauseClock();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    return clock.setTimeout(() => ref.current(), ms);
  }, [active, ms, clock]);
}
