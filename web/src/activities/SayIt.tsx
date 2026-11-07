import { useState } from "react";

import type { Result } from "../kid/feedback";
import { useText } from "../text";
import { PictureView } from "../ui";
import { FEEDBACK_MS, Feedback, PlayButton, ScoreBar, SECOND_TAP_MS, SecondTap, useAfter } from "./shared";
import type { ActivityProps } from "./types";

/**
 * Say it (SPEC 9.2): a picture and a model, the child says it, the parent scores it. Word level
 * shows the word's picture; phrase and sentence levels show the same picture and the model says
 * the carrier phrase. Isolation and syllable items are recorded sound models (the planner only
 * offers them with a recording) and show the sound instead of a picture.
 */

type Phase = { kind: "ask" } | { kind: "second"; result: Result } | { kind: "feedback"; result: Result };

export function SayIt({ round, env, onAttempt, onItemEnd, onDone }: ActivityProps<"say_it">) {
  const { t, tRich } = useText();
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: "ask" });
  const [scored, setScored] = useState(0);
  const item = round.items[index];
  const soundLevel = round.level === "isolation" || round.level === "syllable";
  const targetId = Number(round.target_id);

  const log = (result: Result, error: string | null) => {
    if (!item) return;
    onAttempt({
      target_id: Number.isFinite(targetId) ? targetId : null,
      word_id: item.word_id,
      level: round.level,
      result,
      error_process_id: error,
    });
    setScored((n) => n + 1);
    setPhase({ kind: "feedback", result });
  };

  useAfter(phase.kind === "feedback", env.feedbackMs ?? FEEDBACK_MS, () => {
    onItemEnd();
    if (index + 1 >= round.items.length) onDone();
    else {
      setIndex(index + 1);
      setPhase({ kind: "ask" });
    }
  });

  if (!item) {
    return (
      <section className="activity">
        <button type="button" className="primary" onClick={onDone}>
          {t("activity.next")}
        </button>
      </section>
    );
  }

  const showText = env.showText === true || env.showText === "optional";
  return (
    <section className="activity say-it" aria-label={t("term.activity.say_it")}>
      <div className="stage">
        {soundLevel || !item.picture ? (
          <span className="sound-bubble" aria-label={t("activity.sound", { label: item.label })} role="img">
            {item.label}
          </span>
        ) : (
          <PictureView picture={item.picture} label={item.label} size="xl" />
        )}
        {showText && <p className="kid-text">{item.text}</p>}
        <PlayButton key={`${index}`} model={{ text: item.text, label: item.label, recordingKey: item.model_recording_key }} />
        {phase.kind === "feedback" && <Feedback result={phase.result} n={scored} />}
      </div>
      <div className="parent-zone">
        {!showText && (
          <p className="parent-line">{tRich("activity.model", { text: <q>{item.text}</q> })}</p>
        )}
        {phase.kind === "second" ? (
          <SecondTap
            options={env.errorChoices}
            ms={env.secondTapMs ?? SECOND_TAP_MS}
            tip={env.secondTapTip}
            onTipShown={env.onSecondTapTip}
            onPick={(c) => log(phase.result, c.id)}
            onSkip={() => log(phase.result, null)}
          />
        ) : (
          <ScoreBar
            disabled={phase.kind !== "ask"}
            onScore={(r) => (r === "correct" ? log(r, null) : setPhase({ kind: "second", result: r }))}
          />
        )}
      </div>
    </section>
  );
}
