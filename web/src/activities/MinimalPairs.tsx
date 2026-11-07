import { useState } from "react";

import type { Result } from "../kid/feedback";
import { useText } from "../text";
import { PictureView } from "../ui";
import {
  FEEDBACK_MS,
  Feedback,
  PlayButton,
  ScoreBar,
  SECOND_TAP_MS,
  SecondTap,
  type SecondTapOption,
  useAfter,
} from "./shared";
import type { ActivityProps, ErrorChoice } from "./types";

/**
 * Minimal pairs (SPEC 9.1). Both pictures show, the intended one highlighted; the play control
 * says the intended word; the child says it (or points) and the parent scores what they heard.
 *
 * The pictures are not buttons: the child points at them, and only the parent scores (SPEC 9.1,
 * 10), through the three-button bar.
 *
 * Correct = the intended word. Close or Not yet open the optional second tap. On Not yet its
 * first option is the other word of the pair ("Heard tea"): that is the mismatch path, logged
 * as not_yet with heard_word_id = the other word and the error type from the pair's process,
 * and the screen shows the picture the child asked for ("You said tea!") before one retry of
 * the same pair. Other choices, Skip or the timeout log not_yet or close without a heard word.
 */

type Phase =
  | { kind: "ask" }
  | { kind: "second"; result: Exclude<Result, "correct"> }
  | { kind: "feedback"; result: Result }
  | { kind: "mismatch" };

export const MISMATCH_MS = 3000;

export function MinimalPairs({ round, env, onAttempt, onItemEnd, onDone }: ActivityProps<"minimal_pairs">) {
  const { t, tRich, terms } = useText();
  const [index, setIndex] = useState(0);
  const [retried, setRetried] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "ask" });
  const [scored, setScored] = useState(0);
  const item = round.items[index];
  const targetId = Number(round.target_id);
  const feedbackMs = env.feedbackMs ?? FEEDBACK_MS;

  const intended = item?.words.find((w) => w.word_id === item.intended_word_id) ?? item?.words[0];
  const other = item?.words.find((w) => w.word_id !== intended?.word_id);

  const next = () => {
    setRetried(false);
    if (index + 1 >= round.items.length) onDone();
    else {
      setIndex(index + 1);
      setPhase({ kind: "ask" });
    }
  };

  const log = (result: Result, heard: string | null, error: string | null) => {
    if (!item || !intended) return;
    onAttempt({
      target_id: Number.isFinite(targetId) ? targetId : null,
      word_id: intended.word_id,
      level: round.level,
      heard_word_id: heard,
      result,
      error_process_id: error,
    });
    setScored((n) => n + 1);
  };

  useAfter(phase.kind === "feedback", feedbackMs, () => {
    onItemEnd();
    next();
  });
  useAfter(phase.kind === "mismatch", env.feedbackMs === undefined ? MISMATCH_MS : feedbackMs * 2, () => {
    onItemEnd();
    if (retried) next();
    else {
      setRetried(true);
      setPhase({ kind: "ask" });
    }
  });

  if (!item || !intended || !other) {
    return (
      <section className="activity">
        <button type="button" className="primary" onClick={onDone}>
          {t("activity.next")}
        </button>
      </section>
    );
  }

  const heardIntended = () => {
    log("correct", intended.word_id, null);
    setPhase({ kind: "feedback", result: "correct" });
  };
  function heardOther() {
    if (!other) return;
    log("not_yet", other.word_id, item?.process_id ?? null);
    setPhase({ kind: "mismatch" });
  }

  // The pair's process goes first in the error list (SPEC 10: relevant processes first).
  const pairProcess = item.process_id;
  const choices: ErrorChoice[] =
    pairProcess && !env.errorChoices.some((c) => c.id === pairProcess)
      ? [{ id: pairProcess, label: env.processNames[pairProcess] ?? pairProcess }, ...env.errorChoices]
      : env.errorChoices;
  const options = (result: Exclude<Result, "correct">): SecondTapOption[] => {
    const rest = choices.map((c) => ({ ...c }));
    if (result === "close") return rest;
    // Everyday words leave the process out of "Heard tea": what you would hear for it is
    // already the next button (TASK-34.3). Clinical terms keep "Heard tea (Velar fronting)".
    const processLabel =
      pairProcess && terms === "clinical" ? choices.find((c) => c.id === pairProcess)?.label : undefined;
    return [
      {
        id: `heard:${other.word_id}`,
        label: processLabel
          ? t("activity.heardProcess", { word: other.word, process: processLabel })
          : t("activity.heard", { word: other.word }),
        onPick: heardOther,
      },
      ...rest,
    ];
  };

  const mismatch = phase.kind === "mismatch";
  return (
    <section className="activity minimal-pairs" aria-label={t("term.activity.minimal_pairs")}>
      <div className="stage">
        {mismatch ? (
          <div className="mismatch" role="status" aria-live="polite">
            <PictureView picture={other.picture} label={other.word} size="xl" />
            <p className="kid-text">{t("activity.youSaid", { word: other.word })}</p>
            <p className="kid-subtext">
              {tRich(
                "activity.letsSay",
                { picture: <PictureView picture={intended.picture} label={intended.word} size="md" decorative /> },
                { word: intended.word },
              )}
            </p>
          </div>
        ) : (
          <div className="pair">
            {item.words.map((w) => {
              const isIntended = w.word_id === intended.word_id;
              return (
                <figure key={w.word_id} className={`pair-card ${isIntended ? "intended" : ""}`}>
                  <PictureView picture={w.picture} label={isIntended ? t("activity.sayThisOne", { word: w.word }) : w.word} size="xl" />
                  {isIntended && (
                    <span className="intended-mark" aria-hidden="true">
                      ⭐
                    </span>
                  )}
                  {(env.showText === true || env.showText === "optional") && <figcaption>{w.word}</figcaption>}
                </figure>
              );
            })}
          </div>
        )}
        <PlayButton
          key={`${index}:${retried}`}
          model={{ text: intended.word, label: intended.word, recordingKey: intended.model_recording_key }}
          label={t("activity.hearWord", { word: intended.word })}
        />
        {phase.kind === "feedback" && <Feedback result={phase.result} n={scored} />}
      </div>
      <div className="parent-zone">
        <p className="parent-line">
          {tRich("activity.say", { intended: <q>{intended.word}</q>, other: <q>{other.word}</q> })}
        </p>
        {phase.kind === "second" ? (
          <SecondTap
            options={options(phase.result)}
            ms={env.secondTapMs ?? SECOND_TAP_MS}
            tip={env.secondTapTip}
            onTipShown={env.onSecondTapTip}
            onPick={(c) => {
              if (c.onPick) c.onPick();
              else {
                log(phase.result, null, c.id);
                setPhase({ kind: "feedback", result: phase.result });
              }
            }}
            onSkip={() => {
              log(phase.result, null, null);
              setPhase({ kind: "feedback", result: phase.result });
            }}
          />
        ) : (
          <ScoreBar
            disabled={phase.kind !== "ask"}
            onScore={(r) => {
              if (r === "correct") heardIntended();
              else setPhase({ kind: "second", result: r });
            }}
          />
        )}
      </div>
    </section>
  );
}
