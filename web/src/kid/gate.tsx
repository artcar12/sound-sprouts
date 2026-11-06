import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

/**
 * The parent gate (SPEC 10): a 2-second press-and-hold, then a simple adult question. Kid mode
 * shows no navigation; leaving, ending early and the browser back button all go through here.
 */

export const HOLD_MS = 2000;

/** A button that fires only after being held down for `ms`. Letting go early does nothing. */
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [holding, setHolding] = useState(false);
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
    setHolding(false);
  };
  useEffect(() => stop, []);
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
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => key(e, true)}
      onKeyUp={(e) => key(e, false)}
      onContextMenu={(e) => e.preventDefault()}
      aria-description={`Press and hold for ${ms / 1000} seconds`}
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
      <div role="dialog" aria-modal="true" aria-label="For grown-ups" className="gate">
        <h2>For grown-ups</h2>
        {stage === "hold" ? (
          <>
            <p>Press and hold the button for 2 seconds.</p>
            <HoldButton label="Hold here" onHeld={() => setStage("question")} className="primary" />
          </>
        ) : (
          <form onSubmit={submit} className="stack">
            <label>
              What is {q.a} + {q.b}?
              <input
                ref={input}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
              />
            </label>
            {wrong && <p className="gate-hint">That's not it. Here's another one.</p>}
            <button type="submit" className="primary">
              Continue
            </button>
          </form>
        )}
        <button type="button" className="secondary" onClick={onCancel}>
          Back to practice
        </button>
      </div>
    </div>
  );
}

/**
 * Keep the browser back button inside kid mode. On mount a guard history entry (same URL) is
 * pushed on top; pressing back pops to the entry below it, which is still kid mode, so the
 * router never leaves. The handler pushes the guard again and calls `onBack` to open the gate.
 * Returns `release`, to call before navigating away on purpose.
 */
export function useHistoryGuard(onBack: () => void): () => void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const released = useRef(false);

  useEffect(() => {
    released.current = false;
    const guard = { kidGuard: true };
    // Kept from mount: after a reload the entry below may be another page, and by the time
    // popstate fires the location already shows it.
    const here = window.location.href;
    if (!(window.history.state as { kidGuard?: boolean } | null)?.kidGuard) {
      window.history.pushState(guard, "", here);
    }
    const onPop = (e: PopStateEvent) => {
      if (released.current) return;
      if ((e.state as { kidGuard?: boolean } | null)?.kidGuard) return;
      window.history.pushState(guard, "", here);
      onBackRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return () => {
    released.current = true;
  };
}
