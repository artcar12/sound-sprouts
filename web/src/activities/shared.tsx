import { useEffect, useRef, useState } from "react";

import { feedbackFor, type Result } from "../kid/feedback";
import { type Model, playModel, speechAvailable } from "../kid/audio";
import { useText } from "../text";
import type { ErrorChoice } from "./types";

/** Pieces every activity uses: the play control, the parent's score bar, child feedback. */

export const SECOND_TAP_MS = 6000;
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

const SCORES: { result: Result; icon: string }[] = [
  { result: "correct", icon: "✓" },
  { result: "close", icon: "≈" },
  { result: "not_yet", icon: "↻" },
];

/** Parent scoring: three big buttons along the bottom edge, in thumb reach (SPEC 10). */
export function ScoreBar({ onScore, disabled = false }: { onScore: (r: Result) => void; disabled?: boolean }) {
  const { t } = useText();
  return (
    <div className="scorebar" role="group" aria-label={t("activity.score.label")}>
      {SCORES.map((s) => (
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
 * the timeout logs the attempt without an error type.
 */
export function SecondTap({
  options,
  onPick,
  onSkip,
  ms = SECOND_TAP_MS,
}: {
  options: SecondTapOption[];
  onPick: (choice: SecondTapOption) => void;
  onSkip: () => void;
  ms?: number;
}) {
  const { t } = useText();
  const skip = useRef(onSkip);
  skip.current = onSkip;
  useEffect(() => {
    const timer = setTimeout(() => skip.current(), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return (
    <div className="second-tap" role="group" aria-label={t("activity.secondTap.title")}>
      <p className="second-tap-title">{t("activity.secondTap.title")}</p>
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
      <span className="second-tap-timer" style={{ ["--ms" as string]: `${ms}ms` }} aria-hidden="true" />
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

/** Calls `fn` after `ms` while `active`; cancelled when it goes inactive or unmounts. */
export function useAfter(active: boolean, ms: number, fn: () => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => ref.current(), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
}
