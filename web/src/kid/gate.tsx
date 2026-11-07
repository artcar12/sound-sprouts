import { type FormEvent, type KeyboardEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";

import { navigate } from "../router";
import { useText } from "../text";

/**
 * The parent gate (SPEC 10): a 2-second press-and-hold, then a simple adult question. Kid mode
 * shows no navigation; leaving, ending early and the browser back button all go through here.
 */

export const HOLD_MS = 2000;

/**
 * A button that fires only after being held down for `ms`. Letting go early does nothing.
 *
 * On a phone the press must survive the finger drifting a little (TASK-33): `.hold` sets
 * `touch-action: none`, so the browser never claims the touch as a pan and sends pointercancel,
 * and the pointer is captured, so sliding off the button doesn't end the hold either. Only the
 * pointer that started the hold can end it.
 */
export function HoldButton({
  label,
  onHeld,
  ms = HOLD_MS,
  className = "",
}: {
  label: string;
  onHeld: () => void;
  ms?: number;
  className?: string;
}) {
  const { t } = useText();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [holding, setHolding] = useState(false);
  // The pointer holding the button, and whether it is captured to it.
  const pointer = useRef<number | null>(null);
  const captured = useRef(false);
  const start = () => {
    if (timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onHeld();
    }, ms);
  };
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pointer.current = null;
    captured.current = false;
    setHolding(false);
  };
  useEffect(() => stop, []);

  const ours = (e: PointerEvent) => pointer.current !== null && e.pointerId === pointer.current;
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || timer.current) return; // primary button only; a second finger is ignored
    pointer.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
      captured.current = true;
    } catch {
      captured.current = false; // no capture: sliding off the button ends the hold instead
    }
    start();
  };
  const end = (e: PointerEvent) => {
    if (ours(e)) stop();
  };
  const leave = (e: PointerEvent) => {
    if (ours(e) && !captured.current) stop();
  };
  const lost = (e: PointerEvent) => {
    if (ours(e)) captured.current = false;
  };
  const key = (e: KeyboardEvent, down: boolean) => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (down && !e.repeat) start();
    if (!down) stop();
  };
  return (
    <button
      type="button"
      className={`hold ${holding ? "holding" : ""} ${className}`}
      style={{ ["--hold-ms" as string]: `${ms}ms` }}
      onPointerDown={down}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerLeave={leave}
      onLostPointerCapture={lost}
      onKeyDown={(e) => key(e, true)}
      onKeyUp={(e) => key(e, false)}
      onContextMenu={(e) => e.preventDefault()}
      aria-description={t("kid.gate.holdFor", { seconds: ms / 1000 })}
    >
      <span className="hold-fill" aria-hidden="true" />
      <span className="hold-label">{label}</span>
    </button>
  );
}

function newQuestion(): { a: number; b: number } {
  const n = () => 6 + Math.floor(Math.random() * 7); // 6..12: easy for an adult, not for a 4-year-old
  return { a: n(), b: n() };
}

/**
 * The gate itself. `held` skips the hold step when the hold already happened on the kid-mode
 * corner button; the back button opens it at the hold step.
 */
export function GateDialog({
  held = false,
  onPass,
  onCancel,
}: {
  held?: boolean;
  onPass: () => void;
  onCancel: () => void;
}) {
  const { t } = useText();
  const [stage, setStage] = useState<"hold" | "question">(held ? "question" : "hold");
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
    <div className="gate-backdrop">
      <div role="dialog" aria-modal="true" aria-label={t("kid.gate.title")} className="gate">
        <h2>{t("kid.gate.title")}</h2>
        {stage === "hold" ? (
          <>
            <p>{t("kid.gate.holdHint")}</p>
            <HoldButton label={t("kid.gate.holdHere")} onHeld={() => setStage("question")} className="primary" />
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
      </div>
    </div>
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
