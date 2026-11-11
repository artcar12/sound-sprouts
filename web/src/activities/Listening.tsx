import { useEffect, useRef, useState } from "react";

import { playModel, speechAvailable, stopAudio } from "../kid/audio";
import { usePauseClock } from "../kid/pause";
import { useText } from "../text";
import { PictureView } from "../ui";
import type { ActivityProps } from "./types";

/**
 * Listening, or auditory bombardment (SPEC 9.3): the target's words with their pictures, played
 * one after another. The child only listens: no score bar, no feedback, no sticker count. One
 * tap on Listen starts the list (audio plays only after a tap, SPEC 17); each word then plays
 * (the parent's recording, else TTS), stays up for a short pause and moves on by itself. Each
 * word logs one exposure (`result: null`) once it has played, and kid mode counts it toward
 * neither the attempt goal nor the stickers.
 */

/** Pause after a word finishes before the next one starts. */
export const LISTEN_GAP_MS = 1200;
/** How long a word's picture stays up when no speech can play it. */
export const LISTEN_SILENT_MS = 2000;

export function Listening({ round, env, onAttempt, onItemEnd, onDone }: ActivityProps<"listening">) {
  const { t } = useText();
  const [index, setIndex] = useState<number | null>(null); // null: waiting for the Listen tap
  const [silent, setSilent] = useState(false);
  const item = index === null ? round.items[0] : round.items[index];
  const targetId = Number(round.target_id);
  const gap = env.listenGapMs ?? LISTEN_GAP_MS;
  // Kid mode's clock: the gap stops while the Grown-ups gate or menu is open (TASK-70).
  const clock = usePauseClock();

  // The latest callbacks, so the playing effect depends on the word only.
  const latest = useRef({ onAttempt, onItemEnd, onDone });
  latest.current = { onAttempt, onItemEnd, onDone };

  useEffect(() => {
    if (index === null) return;
    const word = round.items[index];
    if (!word) return;
    let cancelled = false;
    let cancelTimer: (() => void) | undefined;
    void playModel({ text: word.word, label: word.word, recordingKey: word.model_recording_key }).then((r) => {
      if (cancelled || r === "stopped") return;
      if (r === "unavailable") setSilent(true);
      cancelTimer = clock.setTimeout(
        () => {
          if (cancelled) return;
          const { onAttempt: log, onItemEnd: itemEnd, onDone: done } = latest.current;
          log({
            target_id: Number.isFinite(targetId) ? targetId : null,
            word_id: word.word_id,
            level: round.level,
            result: null,
            error_process_id: null,
          });
          itemEnd();
          if (index + 1 >= round.items.length) done();
          else setIndex(index + 1);
        },
        r === "unavailable" ? Math.max(gap, LISTEN_SILENT_MS) : gap,
      );
    });
    return () => {
      cancelled = true;
      cancelTimer?.();
    };
  }, [index, round, targetId, gap, clock]);

  useEffect(() => () => stopAudio(), []);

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
  const canPlay = round.items.some((i) => i.model_recording_key) || speechAvailable();
  return (
    <section className="activity listening" aria-label={t("term.activity.listening")}>
      <div className="stage">
        <PictureView picture={item.picture} label={item.word} size="xl" />
        {showText && <p className="kid-text">{item.word}</p>}
        {index === null ? (
          <button type="button" className="big-start" onClick={() => setIndex(0)}>
            <span aria-hidden="true">👂</span> {t("activity.listening.start")}
          </button>
        ) : (
          <p className="kid-subtext" aria-live="polite">
            {t("activity.listening.progress", { n: index + 1, total: round.items.length })}
          </p>
        )}
      </div>
      <div className="parent-zone">
        <p className="parent-line">{t("activity.listening.parentLine")}</p>
        {(silent || !canPlay) && (
          <p role="status" className="play-problem">
            {t("activity.noSpeech")}
          </p>
        )}
      </div>
    </section>
  );
}
