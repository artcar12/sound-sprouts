import {
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { navigate } from "../router";
import { useText } from "../text";

/**
 * The parent gate (SPEC 10): three quick taps, then a simple adult question. Kid mode shows no
 * navigation; leaving, ending early and the browser back button all go through here.
 */

/** Taps that open the gate. Two is too easy for a four-year-old to hit by accident (TASK-45). */
export const TAPS = 3;
/** The longest gap between one tap and the next; a longer pause starts the count again. */
export const TAP_GAP_MS = 700;
/** A click this soon after a pointerdown belongs to that tap, which is already counted. */
const SAME_TAP_MS = 1000;
/** Give the browser's pointerup click time to arrive before opening as a no-click fallback. */
const CLICK_FALLBACK_MS = 400;

/**
 * A button that fires on the third tap when each tap follows the last within `TAP_GAP_MS`.
 * One or two taps only tint the button faintly (`data-taps`), then fade back after the gap.
 *
 * Replaces the 2-second hold (TASK-33, TASK-45), which never worked reliably on the owner's phone.
 * Pointerdowns count (finger, mouse, pen; primary button and primary pointer only), but the
 * third tap completes on the click following the same pointer's release over the button. Keep
 * the old DOM in place until that click has been delivered, so it cannot hit the new question;
 * open after a short fallback if a browser sends no click. A click counts only when no
 * pointerdown came just before it: the keyboard (Enter or Space) and browsers without pointer
 * events. `.taps` sets `touch-action: none`, so the browser never claims a tap as a pan or zoom.
 */
export function TapButton({
  label,
  onTapped,
  className = "",
}: {
  label: string;
  onTapped: () => void;
  className?: string;
}) {
  const { t } = useText();
  const [count, setCount] = useState(0);
  const taps = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDown = useRef(-Infinity);
  const pointer = useRef<number | null>(null);
  const armed = useRef(false);
  const reset = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    taps.current = 0;
    pointer.current = null;
    armed.current = false;
    setCount(0);
  };
  useEffect(() => reset, []);

  const tap = (complete: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    taps.current += 1;
    if (taps.current >= TAPS && complete) {
      reset();
      onTapped();
      return;
    }
    setCount(taps.current);
    timer.current = setTimeout(reset, TAP_GAP_MS);
  };
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (armed.current || e.button !== 0 || !e.isPrimary || pointer.current !== null) return;
    // Suppress touch's compatibility mousedown/up so they cannot blur the question input.
    // Click is handled separately below; mouse focus and keyboard activation stay native.
    if (e.pointerType === "touch") e.preventDefault();
    pointer.current = e.pointerId;
    lastDown.current = Date.now();
    tap(false);
  };
  const up = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || pointer.current !== e.pointerId) return;
    pointer.current = null;
    // Touch's implicit capture can deliver pointerup here even after a slide outside.
    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
      reset();
      return;
    }
    if (taps.current === TAPS) {
      // Preventing touch pointerdown does not cancel click. Keep this button (and therefore the
      // hit target) mounted through that click, with a no-click fallback for browsers that omit it.
      armed.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (!armed.current) return;
        reset();
        onTapped();
      }, CLICK_FALLBACK_MS);
    }
  };
  const cancel = (e: PointerEvent<HTMLButtonElement>) => {
    if (pointer.current === e.pointerId) reset();
  };
  const click = () => {
    if (armed.current) {
      reset();
      onTapped();
      return;
    }
    if (Date.now() - lastDown.current < SAME_TAP_MS) return;
    tap(true);
  };
  return (
    <button
      type="button"
      className={`taps ${className}`}
      data-taps={count}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onClick={click}
      onContextMenu={(e) => e.preventDefault()}
      aria-description={t("kid.gate.tapThrice")}
    >
      <span className="taps-fill" aria-hidden="true" />
      <span className="taps-label">{label}</span>
    </button>
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/**
 * Make a dialog a real modal (TASK-70): on open it remembers what had focus and moves focus
 * into the dialog (the dialog itself, unless something inside already took it); Tab and
 * Shift+Tab cycle inside it; Escape calls `onEscape`; on close focus goes back where it was,
 * if that element is still on the page. Spread the returned `onKeyDown` on the dialog element,
 * which needs `tabIndex={-1}`.
 */
export function useModal(dialog: RefObject<HTMLElement | null>, onEscape: () => void): { onKeyDown: (e: KeyboardEvent) => void } {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = dialog.current;
    if (box && !box.contains(document.activeElement)) box.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, [dialog]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      escape.current();
      return;
    }
    const box = dialog.current;
    if (e.key !== "Tab" || !box) return;
    const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      e.preventDefault();
      box.focus();
      return;
    }
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === box || !box.contains(at))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (at === last || !box.contains(at))) {
      e.preventDefault();
      first.focus();
    }
  };
  return { onKeyDown };
}

/** A kid-mode dialog (the gate, the parent menu) on its backdrop, as a real modal (`useModal`). */
export function Modal({ label, onEscape, children }: { label: string; onEscape: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const { onKeyDown } = useModal(box, onEscape);
  return (
    <div className="gate-backdrop">
      <div ref={box} role="dialog" aria-modal="true" aria-label={label} className="gate" tabIndex={-1} onKeyDown={onKeyDown}>
        {children}
      </div>
    </div>
  );
}

function newQuestion(): { a: number; b: number } {
  const n = () => 6 + Math.floor(Math.random() * 7); // 6..12: easy for an adult, not for a 4-year-old
  return { a: n(), b: n() };
}

/**
 * The gate itself. `tapped` skips the tap step when the taps already happened on the kid-mode
 * corner button; the back button opens it at the tap step.
 */
export function GateDialog({
  tapped = false,
  onPass,
  onCancel,
}: {
  tapped?: boolean;
  onPass: () => void;
  onCancel: () => void;
}) {
  const { t } = useText();
  const [stage, setStage] = useState<"taps" | "question">(tapped ? "question" : "taps");
  const [q, setQ] = useState(newQuestion);
  const [answer, setAnswer] = useState("");
  const [wrong, setWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (stage === "question") input.current?.focus();
  }, [stage, q]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (Number(answer.trim()) === q.a + q.b && answer.trim() !== "") {
      onPass();
      return;
    }
    setWrong(true);
    setAnswer("");
    setQ(newQuestion());
  };

  return (
    <Modal label={t("kid.gate.title")} onEscape={onCancel}>
      <h2>{t("kid.gate.title")}</h2>
      {stage === "taps" ? (
        <>
          <p>{t("kid.gate.tapHint")}</p>
          <TapButton label={t("kid.gate.tapHere")} onTapped={() => setStage("question")} className="primary" />
        </>
      ) : (
        <form onSubmit={submit} className="stack">
          <label>
            {t("kid.gate.question", { a: q.a, b: q.b })}
            <input
              ref={input}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </label>
          {wrong && <p className="gate-hint">{t("kid.gate.wrong")}</p>}
          <button type="submit" className="primary">
            {t("kid.gate.continue")}
          </button>
        </form>
      )}
      <button type="button" className="secondary" onClick={onCancel}>
        {t("kid.gate.back")}
      </button>
    </Modal>
  );
}

type GuardState = { kidGuard?: boolean; kidBase?: boolean } | null;

/**
 * Keep the browser back button inside kid mode. On mount the kid entry is marked as the base
 * and a guard entry with the same URL is pushed on top, so the guard always sits directly on
 * its base. Back pops to the base, which is still kid mode, so the router never leaves; the
 * handler pushes the guard again and calls `onBack` to open the gate. (After a reload the page
 * is already on the guard, and its base is still below it.)
 *
 * `leaveTo(url)` leaves on purpose: it steps back off the guard and replaces the base with
 * `url`, so the parent area's Back goes wherever it went before kid mode, not into it again.
 */
export function useHistoryGuard(onBack: () => void): { leaveTo: (url: string) => void } {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const released = useRef(false);

  useEffect(() => {
    released.current = false;
    const here = window.location.href;
    if (!(window.history.state as GuardState)?.kidGuard) {
      window.history.replaceState({ kidBase: true }, "", here);
      window.history.pushState({ kidGuard: true }, "", here);
    }
    const onPop = (e: PopStateEvent) => {
      if (released.current) return;
      if ((e.state as GuardState)?.kidGuard) return;
      // URL kept from mount: should the entry below ever be another page, the location
      // already shows it by now.
      window.history.pushState({ kidGuard: true }, "", here);
      onBackRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const leaveTo = useCallback((url: string) => {
    released.current = true;
    if (!(window.history.state as GuardState)?.kidGuard) {
      navigate(url, { replace: true });
      return;
    }
    let done = false;
    const land = () => {
      if (done) return;
      done = true;
      window.removeEventListener("popstate", land);
      navigate(url, { replace: true });
    };
    window.addEventListener("popstate", land);
    window.history.back();
    setTimeout(land, 1000); // a browser that never reports the step back
  }, []);

  return { leaveTo };
}
