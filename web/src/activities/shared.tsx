import { useEffect, useRef, useState } from "react";

import { feedbackFor, type Result } from "../kid/feedback";
import { type Model, playModel, speechAvailable } from "../kid/audio";
import { usePausableTimeout, usePauseClock } from "../kid/pause";
import { useText } from "../text";
import type { ErrorChoice } from "./types";

/** Pieces every activity uses: the play control, the parent's score bar, child feedback. */

/**
 * How long the "What did you hear?" panel waits before it skips by itself (TASK-62: 12 s, was 6;
 * owner to confirm). It never runs out while the parent is touching or focused on the panel.
 */
export const SECOND_TAP_MS = 12000;
export const FEEDBACK_MS = 1400;

/**
 * One play-model control per item (SPEC 17). Plays only on tap: the recording when there is
 * one, else browser TTS; says so visibly when neither can play.
 */
export function PlayButton({ model, label }: { model: Model; label?: string }) {
  const { t } = useText();
  const noSpeech = t("activity.noSpeech");
  const canPlay = Boolean(model.recordingKey) || speechAvailable();
  const [problem, setProblem] = useState<string | null>(canPlay ? null : noSpeech);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    setProblem(canPlay ? null : noSpeech);
    return () => {
      live.current = false;
    };
  }, [model.text, model.recordingKey, canPlay, noSpeech]);
  return (
    <div className="play">
      <button
        type="button"
        className="play-button"
        aria-label={label ?? t("activity.hearIt")}
        onClick={() => {
          void playModel(model).then((r) => {
            if (live.current && r === "unavailable") setProblem(noSpeech);
          });
        }}
      >
        <span aria-hidden="true">🔊</span>
      </button>
      {problem && (
        <p role="status" className="play-problem">
          {problem}
        </p>
      )}
    </div>
  );
}

/** The score buttons in order, with their icons; the kid-mode scoring tips show the same (TASK-32.2). */
export const SCORE_BUTTONS: readonly { result: Result; icon: string }[] = [
  { result: "correct", icon: "✓" },
  { result: "close", icon: "≈" },
  { result: "not_yet", icon: "↻" },
];

/** Parent scoring: three big buttons along the bottom edge, in thumb reach (SPEC 10). */
export function ScoreBar({ onScore, disabled = false }: { onScore: (r: Result) => void; disabled?: boolean }) {
  const { t } = useText();
  return (
    <div className="scorebar" role="group" aria-label={t("activity.score.label")}>
      {SCORE_BUTTONS.map((s) => (
        <button
          key={s.result}
          type="button"
          className={`score score-${s.result}`}
          disabled={disabled}
          onClick={() => onScore(s.result)}
        >
          <span aria-hidden="true" className="score-icon">
            {s.icon}
          </span>
          {t(`activity.score.${s.result}`)}
        </button>
      ))}
    </div>
  );
}

export type SecondTapOption = ErrorChoice & { onPick?: () => void };

/**
 * The optional error-type second tap. It replaces the score bar in the same thumb area; Skip or
 * the timeout logs the attempt without an error type. With `tip` on when it opens (the first
 * panel of the session the scoring tips were shown for, TASK-32.2) it says it is optional and
 * waits instead of timing out, then reports through `onTipShown` so later panels don't.
 * The countdown pauses while a pointer is down on the panel or focus is inside it, and starts
 * again from the full `ms` once both end (TASK-62), so a parent reading it is never cut off.
 */
export function SecondTap({
  options,
  onPick,
  onSkip,
  ms = SECOND_TAP_MS,
  tip = false,
  onTipShown,
}: {
  options: SecondTapOption[];
  onPick: (choice: SecondTapOption) => void;
  onSkip: () => void;
  ms?: number;
  tip?: boolean | undefined;
  onTipShown?: (() => void) | undefined;
}) {
  const { t } = useText();
  // Fixed for this panel: the hint stays even after kid mode lets go of it.
  const [explained] = useState(tip);
  const skip = useRef(onSkip);
  skip.current = onSkip;
  const shown = useRef(onTipShown);
  shown.current = onTipShown;
  const [held, setHeld] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = held || focused;
  // Bumped when a pause starts, so the timer bar restarts full (and stays still while paused).
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (paused) setRun((n) => n + 1);
  }, [paused]);
  useEffect(() => {
    if (explained) shown.current?.();
  }, [explained]);
  // Kid mode's clock: while the Grown-ups gate or menu is open the timeout also stops, keeping
  // its time left (TASK-70); a hold or focus here restarts it in full when it ends (TASK-62).
  const clock = usePauseClock();
  const [gatePaused, setGatePaused] = useState(clock.paused);
  useEffect(() => clock.subscribe(setGatePaused), [clock]);
  useEffect(() => {
    if (explained || paused) return;
    return clock.setTimeout(() => skip.current(), ms);
  }, [ms, explained, paused, clock]);
  // The release can land outside the panel (a finger or mouse sliding off), so listen on window.
  useEffect(() => {
    if (!held) return;
    const release = () => setHeld(false);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, [held]);
  return (
    <div
      className="second-tap"
      role="group"
      aria-label={t("activity.secondTap.title")}
      onPointerDown={() => setHeld(true)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <p className="second-tap-title">{t("activity.secondTap.title")}</p>
      {explained && <p className="second-tap-tip">{t("activity.secondTap.tip", { skip: t("activity.secondTap.skip") })}</p>}
      <div className="second-tap-options">
        {options.map((o) => (
          <button key={o.id} type="button" onClick={() => onPick(o)}>
            {o.label}
          </button>
        ))}
        <button type="button" className="skip" onClick={onSkip}>
          {t("activity.secondTap.skip")}
        </button>
      </div>
      {!explained && (
        <span
          key={run}
          className="second-tap-timer"
          style={{ ["--ms" as string]: `${ms}ms`, animationPlayState: paused || gatePaused ? "paused" : "running" }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

/** Child-facing feedback: praise or neutral encouragement only (SPEC 10). No sound. */
export function Feedback({ result, n }: { result: Result; n: number }) {
  const { tList } = useText();
  return (
    <div className={`feedback feedback-${result === "correct" ? "praise" : "encourage"}`} role="status" aria-live="polite">
      <span className="feedback-icon" aria-hidden="true">
        {result === "correct" ? "🎉" : "🙂"}
      </span>
      <span className="feedback-text">{feedbackFor(tList, result, n)}</span>
    </div>
  );
}

/**
 * Calls `fn` after `ms` while `active`; cancelled when it goes inactive or unmounts. Time while
 * kid mode is paused (Grown-ups gate or menu open, TASK-70) does not count.
 */
export function useAfter(active: boolean, ms: number, fn: () => void): void {
  usePausableTimeout(active, ms, fn);
}
