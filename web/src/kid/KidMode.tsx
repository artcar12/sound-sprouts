import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { activityRegistry } from "../activities/registry";
import { SCORE_BUTTONS } from "../activities/shared";
import type { ActivityComponent, ActivityEnv, ActivityRegistry, AttemptEvent } from "../activities/types";
import { api } from "../api/client";
import { ApiError, errorText, unwrap, useAction, useErrorText, useLoad } from "../api/hooks";
import { type Coded, type ServerTextFn, useServerText } from "../api/serverText";
import type { ActivityId, Child, Round, RoundOf, Suggestion, Target } from "../api/types";
import { SuggestionList } from "../parent/suggestions";
import { setupPath, setupStepOf } from "../practiceReady";
import { isActivityName } from "../reference";
import { useReference } from "../session";
import { type TFn, useText } from "../text";
import { ErrorBanner } from "../ui";
import { useWalkthrough } from "../walkthrough";
import { pauseAudio, primeAudio, resumeAudio, stopAudio } from "./audio";
import { keepMediaOffline, mediaKeysOf, releaseMedia } from "../offline/media";
import type { AttemptQueue } from "./attemptQueue";
import { finishSession, queueFor } from "./outbox";
import { SyncStatus } from "./SyncStatus";
import { errorChoices, processNames } from "./errorTypes";
import { GateDialog, Modal, TapButton, useHistoryGuard } from "./gate";
import { kidColorProps, kidColorsOf } from "./colors";
import { createPauseClock, PauseProvider } from "./pause";
import { type StickerSchedule, stickerSchedule } from "./stickerSchedule";
import { stickerFor, type Theme, themeFor } from "./themes";

/**
 * Kid mode (SPEC 10): start screen -> rounds in plan order -> end-of-session reward -> start
 * screen. The start tap primes audio and starts the session. Every scored attempt goes into
 * the session's AttemptQueue; a small reward shows on average every `reward_every` attempts
 * (a random schedule, stickerSchedule.ts). Listening exposures (result null, SPEC 9.3) go into the same queue but count toward neither the attempt
 * goal, the progress bar nor the stickers. The session ends at the plan's attempt goal, when
 * every round is done, at the time limit (the item in progress is finished first), or when a
 * parent ends it through the gate; the queue is drained before POST /sessions/{id}/end. When the
 * goal or the time limit is reached in a scored round followed by listening for the same target
 * (cycles' closing bombardment), those listening rounds play before the end; the next target's
 * opening listening never does. Navigation, ending early and the
 * back button are behind the parent gate. While the gate or the parent menu is open the session
 * is paused (TASK-70): every pacing timer runs on the PauseClock provided here, and playback is
 * held where it was.
 *
 * Offline (SPEC 19.1): starting needs the server, and offline the start screen says so. Once a
 * session has started its pictures and recordings are copied into memory, so it plays to the
 * end without a network; the tries wait in the queue, and the parent menu shows the tally
 * counted here until the server's summary arrives.
 */

export const REWARD_MS = 2500;

type Session = { id: number; rounds: Round[]; attemptGoal: number; timeLimitMinutes: number };
type Summary = { attempts: number; exposures: number; correct: number; close: number; notYet: number; suggestions: Suggestion[] };
/** What this device counted, shown until the server's summary arrives (offline, SPEC 19.1). */
type Tally = { attempts: number; exposures: number; correct: number; close: number; notYet: number };
const NO_TALLY: Tally = { attempts: 0, exposures: 0, correct: 0, close: 0, notYet: 0 };
type Screen =
  | { kind: "start" }
  | { kind: "starting" }
  | { kind: "offline" }
  | { kind: "empty"; skipped: Skip[] }
  | { kind: "error"; error: ApiError }
  | { kind: "play" }
  | { kind: "done" };

/** A planner skip as the server sends it (SPEC 10): English `reason`, plus `code` and `params`. */
type Skip = Coded & { activity_id?: unknown; reason?: unknown };

function skipsOf(error: unknown): Skip[] {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  const skipped = (detail as { skipped?: unknown } | undefined)?.skipped;
  return Array.isArray(skipped) ? (skipped as Skip[]) : [];
}

/**
 * The plan's skip reasons for the parent (no activity ids, TASK-30), worded from the
 * dictionary in the active term set at render time (TASK-34.4).
 */
function emptyReasons(t: TFn, server: ServerTextFn, skipped: Skip[]): string[] {
  const reasons = skipped
    .map((s) => {
      if (typeof s.reason !== "string") return "";
      const reason = server(s, s.reason);
      const id = typeof s.activity_id === "string" && s.activity_id !== "*" ? s.activity_id : null;
      if (!id) return reason;
      const activity = isActivityName(id) ? t(`term.activity.${id}`) : id.replace(/_/g, " ");
      return t("kid.empty.reason", { activity, reason });
    })
    .filter(Boolean);
  return [...new Set(reasons)];
}

/**
 * The one-time scoring tips (TASK-32.2): a card for the parent on the start screen, above
 * Let's play and not in its way, that explains the score buttons with their own labels and
 * icons, the optional "What did you hear?" choice, and that the child only hears praise.
 */
function ScoringTips() {
  const { t } = useText();
  const walkthrough = useWalkthrough();
  const gotIt = useAction(() => walkthrough.markSeen("scoring"));
  const hide = useAction(walkthrough.hide);
  const score = (result: (typeof SCORE_BUTTONS)[number]["result"]) => t(`activity.score.${result}`);
  return (
    <section className="scoring-tips" aria-label={t("kid.scoringTips.label")}>
      <h2>{t("kid.scoringTips.title")}</h2>
      <p>{t("kid.scoringTips.intro")}</p>
      <ul>
        {SCORE_BUTTONS.map((s) => (
          <li key={s.result}>
            <span aria-hidden="true" className="score-icon">{s.icon}</span>{" "}
            {t(`kid.scoringTips.score.${s.result}`, { label: score(s.result) })}
          </li>
        ))}
      </ul>
      <p>
        {t("kid.scoringTips.heard", {
          close: score("close"),
          notYet: score("not_yet"),
          skip: t("activity.secondTap.skip"),
        })}
      </p>
      <p>{t("kid.scoringTips.praiseOnly")}</p>
      <div className="scoring-tips-actions">
        <button type="button" className="secondary" disabled={gotIt.busy || hide.busy} onClick={() => void gotIt.run()}>
          {t("kid.scoringTips.gotIt")}
        </button>
        <button type="button" className="link" disabled={gotIt.busy || hide.busy} onClick={() => void hide.run()}>
          {t("kid.scoringTips.hideTips")}
        </button>
      </div>
      <ErrorBanner message={gotIt.error ?? hide.error} onDismiss={() => { gotIt.clearError(); hide.clearError(); }} />
    </section>
  );
}

function RoundView<K extends ActivityId>({
  round,
  env,
  onAttempt,
  onItemEnd,
  onDone,
}: {
  round: RoundOf<K>;
  env: ActivityEnv;
  onAttempt: (e: AttemptEvent) => void;
  onItemEnd: () => void;
  onDone: () => void;
}) {
  const registry: ActivityRegistry = activityRegistry;
  const Component: ActivityComponent<K> = registry[round.activity_id as K];
  return <Component round={round} env={env} onAttempt={onAttempt} onItemEnd={onItemEnd} onDone={onDone} />;
}

export function KidMode({ childId }: { childId: number }) {
  const reference = useReference();
  const { t, refName, terms } = useText();
  const server = useServerText();
  const sayError = useErrorText();
  const walkthrough = useWalkthrough();
  const scoringTips = walkthrough.on && !walkthrough.seen("scoring");
  const child = useLoad(
    () => unwrap(api.GET("/api/children/{child_id}", { params: { path: { child_id: childId } } })),
    [childId],
  );
  const targets = useLoad(
    () =>
      unwrap(api.GET("/api/children/{child_id}/targets", { params: { path: { child_id: childId } } })).catch(
        () => [] as Target[], // only used for error-type labels; practice works without them
      ),
    [childId],
  );

  const [screen, setScreen] = useState<Screen>({ kind: "start" });
  const [session, setSession] = useState<Session | null>(null);
  const [roundIndex, setRoundIndex] = useState(0);
  const [count, setCount] = useState(0);
  const [stickers, setStickers] = useState<string[]>([]);
  const [reward, setReward] = useState<string | null>(null);
  const [timeUp, setTimeUp] = useState(false);
  // `to`: the gate leads straight to where a grown-up fixes an empty plan (TASK-63), not the menu.
  const [gate, setGate] = useState<null | { tapped: boolean; to?: string }>(null);
  const [menu, setMenu] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [tally, setTally] = useState<Tally>(NO_TALLY);
  const [leaving, setLeaving] = useState(false);
  const queue = useRef<AttemptQueue | null>(null);
  /** This session's sticker schedule and the reward_every it was made for (TASK-47). */
  const schedule = useRef<{ every: number; due: StickerSchedule } | null>(null);
  const ending = useRef(false);
  // Set when the attempt goal or the time limit is reached; the session ends when the activity
  // finishes showing that item (feedback, or the minimal-pairs mismatch picture).
  const endDue = useRef(false);
  // The target of the scored round the goal or time limit was reached in, while its listening
  // rounds straight after it play (the closing bombardment); null otherwise.
  const closingTarget = useRef<string | null>(null);
  const live = useRef(true);
  // The scoring tips showed when Let's play was tapped: the session that starts gets the
  // waiting, explained first "What did you hear?" panel (TASK-32.2). Kept across a failed start.
  const explainNext = useRef(false);
  const [secondTapTip, setSecondTapTip] = useState(false);
  const onSecondTapTip = useCallback(() => setSecondTapTip(false), []);

  // Paused while the gate or the parent menu is open (TASK-70): timers keep their time left and
  // playback is held, both go on when the dialog closes. A stop in between (End now, leaving)
  // forgets the held playback, so closing never restarts it.
  const [clock] = useState(createPauseClock);
  const paused = gate !== null || menu;
  useLayoutEffect(() => {
    clock.setPaused(paused);
    if (paused) pauseAudio();
    else resumeAudio();
  }, [paused, clock]);

  const { leaveTo } = useHistoryGuard(() => {
    setMenu(false);
    setGate({ tapped: false });
  });

  // Queues belong to the outbox, not this screen: unmounting never stops a delivery.
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      stopAudio();
    };
  }, []);

  const theme: Theme = useMemo(() => themeFor(child.data?.interests ?? []), [child.data]);
  const env: ActivityEnv | null = useMemo(() => {
    const round = session?.rounds[roundIndex];
    if (!round) return null;
    const target = targets.data?.find((tg) => String(tg.id) === round.target_id);
    return {
      showText: child.data?.settings.show_text ?? false,
      errorChoices: errorChoices({ t, refName, terms }, reference, target),
      processNames: processNames({ t, refName, terms }, reference, target),
      secondTapTip,
      onSecondTapTip,
    };
  }, [session, roundIndex, targets.data, child.data, reference, t, refName, terms, secondTapTip, onSecondTapTip]);

  const finish = useCallback(async (q: AttemptQueue | null) => {
    if (!q) return;
    // Runs in the outbox until delivered, even after the next session starts or kid mode closes.
    const data = await finishSession(q.sessionId);
    if (data && live.current && queue.current === q) {
      setSummary({
        attempts: data.attempt_count,
        exposures: data.exposure_count,
        correct: data.scored.correct,
        close: data.scored.close,
        notYet: data.scored.not_yet,
        suggestions: data.suggestions,
      });
    }
  }, []);

  const endSession = useCallback(() => {
    if (ending.current) return;
    ending.current = true;
    stopAudio();
    setReward(null);
    setScreen({ kind: "done" });
    void finish(queue.current);
  }, [finish]);

  // Time limit: the item in progress is finished, then the session ends. Time paused behind the
  // gate does not count (TASK-70).
  useEffect(() => {
    if (!session || screen.kind !== "play") return;
    return clock.setTimeout(() => setTimeUp(true), session.timeLimitMinutes * 60_000);
  }, [session, screen.kind, clock]);

  useEffect(() => {
    if (!reward) return;
    return clock.setTimeout(() => setReward(null), REWARD_MS);
  }, [reward, clock]);

  const start = async () => {
    // Same gesture, before any await: iOS Safari only speaks after a user gesture (SPEC 17).
    primeAudio();
    if (scoringTips) {
      // Starting counts as seen: the session's first panel explains itself instead.
      explainNext.current = true;
      void walkthrough.markSeen("scoring").catch(() => undefined); // shows again next time
    }
    // Planning happens on the server: offline, say so instead of trying (SPEC 19.1).
    const offline = () => globalThis.navigator?.onLine === false;
    if (offline()) {
      setScreen({ kind: "offline" });
      return;
    }
    setScreen({ kind: "starting" });
    let result;
    try {
      result = await api.POST("/api/children/{child_id}/sessions", { params: { path: { child_id: childId } } });
    } catch {
      setScreen(offline() ? { kind: "offline" } : { kind: "error", error: new ApiError(0, { kind: "key", key: "unreachable" }) });
      return;
    }
    const { data, error, response } = result;
    if (response.status === 409) {
      setScreen({ kind: "empty", skipped: skipsOf(error) });
      return;
    }
    if (!data) {
      setScreen({ kind: "error", error: new ApiError(response.status, errorText(error, response)) });
      return;
    }
    // Copy the session's pictures and recordings into memory before the first round, so the
    // rest of the session plays offline (waits at most a few seconds; SPEC 19.1).
    releaseMedia();
    await keepMediaOffline(mediaKeysOf(data.rounds));
    if (!live.current) return;
    // The previous session's queue keeps draining in the outbox; only this screen lets go of it.
    const q = queueFor(data.id);
    queue.current = q;
    ending.current = false;
    endDue.current = false;
    closingTarget.current = null;
    setSession({
      id: data.id,
      rounds: data.rounds,
      attemptGoal: data.plan.attempt_goal,
      timeLimitMinutes: data.plan.time_limit_minutes,
    });
    setRoundIndex(0);
    setCount(0);
    setStickers([]);
    schedule.current = null;
    setSummary(null);
    setTally(NO_TALLY);
    setTimeUp(false);
    setSecondTapTip(explainNext.current);
    explainNext.current = false;
    setScreen({ kind: "play" });
  };

  const onAttempt = (round: Round) => (event: AttemptEvent) => {
    if (!session || ending.current) return;
    if (event.result === null) {
      // A listening exposure: logged, never counted toward the goal or a sticker.
      queue.current?.add({ ...event, activity_id: round.activity_id, scorer: null });
      setTally((x) => ({ ...x, exposures: x.exposures + 1 }));
      return;
    }
    if (endDue.current) return;
    queue.current?.add({ ...event, activity_id: round.activity_id, scorer: "parent" });
    setTally((x) => ({
      ...x,
      attempts: x.attempts + 1,
      correct: x.correct + (event.result === "correct" ? 1 : 0),
      close: x.close + (event.result === "close" ? 1 : 0),
      notYet: x.notYet + (event.result === "not_yet" ? 1 : 0),
    }));
    const n = count + 1;
    setCount(n);
    const every = child.data?.settings.reward_every ?? 0;
    if (n >= session.attemptGoal || timeUp) {
      endDue.current = true; // after this item's feedback or mismatch picture
      return;
    }
    // A variable schedule: random gaps that average reward_every (stickerSchedule.ts).
    if (schedule.current?.every !== every) schedule.current = { every, due: stickerSchedule(every) };
    if (schedule.current.due(n)) {
      const sticker = stickerFor(theme, stickers.length);
      setStickers([...stickers, sticker]);
      setReward(sticker);
    }
  };

  /** The next round is listening for this target (rounds are planned target by target, so the
   * listening after another target's round is that target's opening bombardment). */
  const nextIsListeningFor = (targetId: string | null) => {
    const next = session?.rounds[roundIndex + 1];
    return next?.activity_id === "listening" && targetId !== null && next.target_id === targetId;
  };

  const onItemEnd = () => {
    if (!session) return;
    const current = session.rounds[roundIndex];
    if (current?.activity_id === "listening") {
      // A closing bombardment plays to its end; any other listening stops at the time limit.
      if (timeUp && closingTarget.current === null) endSession();
      return;
    }
    if (!endDue.current) return;
    if (current && nextIsListeningFor(current.target_id)) {
      closingTarget.current = current.target_id;
      setRoundIndex(roundIndex + 1);
    } else endSession();
  };

  const onRoundDone = () => {
    if (!session || ending.current) return;
    const last = roundIndex + 1 >= session.rounds.length;
    if (last || (closingTarget.current !== null && !nextIsListeningFor(closingTarget.current))) endSession();
    else setRoundIndex(roundIndex + 1);
  };

  const leave = async () => {
    setLeaving(true);
    if (screen.kind === "play" && queue.current && !ending.current) {
      ending.current = true;
      stopAudio();
      // Wait up to 5 s for delivery; if offline the outbox keeps going in the parent area.
      const done = finishSession(queue.current.sessionId);
      await Promise.race([done, new Promise((r) => setTimeout(r, 5_000))]);
    }
    leaveTo(`/parent/children/${childId}`);
  };

  const backToStart = () => {
    setSession(null);
    setScreen({ kind: "start" });
  };

  if (child.loading) return <main className="kid kid-center"><p className="loading">{t("kid.gettingReady")}</p></main>;
  if (!child.data) {
    return (
      <main className="kid kid-center">
        <p role="alert" className="banner error">{child.error ?? t("kid.childNotFound")}</p>
        <button type="button" onClick={() => leaveTo("/parent")}>{t("app.backToParent")}</button>
      </main>
    );
  }
  const c: Child = child.data;
  const round = session?.rounds[roundIndex];
  // The parent's color scheme (TASK-51); theme keeps the interest colors.
  const colors = kidColorProps(kidColorsOf(c.kid_colors), theme);

  const reasons = screen.kind === "empty" ? emptyReasons(t, server, screen.skipped) : [];
  const setup = screen.kind === "empty" ? setupStepOf(screen.skipped) : null;
  // Goals are fixed from the child page, whose next-step panel knows about drafts (TASK-32).
  const fixPath = !setup || setup.step === "makeGoal" ? `/parent/children/${childId}` : setupPath(childId, setup);

  return (
    <PauseProvider clock={clock}>
    <main className={`kid theme-${theme.id}`} {...colors}>
      <header className="kid-top">
        {screen.kind === "play" && session && (
          <div className="progress" aria-label={t("kid.progress", { count, goal: session.attemptGoal })}>
            <span className="progress-bar" style={{ width: `${Math.min(100, (100 * count) / session.attemptGoal)}%` }} />
          </div>
        )}
        {timeUp && screen.kind === "play" && <p className="last-one">{t("kid.lastOne")}</p>}
        <TapButton label={t("kid.grownUps")} className="corner" onTapped={() => setGate({ tapped: true })} />
      </header>

      {screen.kind === "start" && (
        <section className="kid-center start-screen">
          <h1 className="kid-hello">{t("kid.hello", { name: c.name })}</h1>
          {scoringTips && <ScoringTips />}
          <button type="button" className="big-start" onClick={() => void start()}>
            <span aria-hidden="true">{theme.stickers[0]}</span> {t("kid.letsPlay")}
          </button>
        </section>
      )}
      {screen.kind === "starting" && <section className="kid-center"><p className="loading">{t("kid.gettingReady")}</p></section>}
      {screen.kind === "offline" && (
        <section className="kid-center empty-screen">
          <p className="kid-text">{t("kid.offline.title")}</p>
          <p>{t("kid.offline.body")}</p>
          <button type="button" className="big-start" onClick={() => void start()}>{t("common.tryAgain")}</button>
        </section>
      )}
      {screen.kind === "error" && (
        <section className="kid-center">
          <p role="alert" className="banner error">{sayError(screen.error)}</p>
          <button type="button" className="big-start" onClick={() => void start()}>{t("common.tryAgain")}</button>
        </section>
      )}
      {screen.kind === "empty" && (
        <section className="kid-center empty-screen">
          <p className="kid-text">{t("kid.empty.title")}</p>
          <p>{t("kid.empty.body")}</p>
          <button type="button" className="secondary" onClick={() => setGate({ tapped: false, to: fixPath })}>
            {t("kid.empty.fix")}
          </button>
          {reasons.length > 0 && (
            <details className="parent-details">
              <summary>{t("kid.empty.why")}</summary>
              <ul>{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </details>
          )}
        </section>
      )}
      {screen.kind === "play" && round && env && (
        <RoundView key={roundIndex} round={round} env={env} onAttempt={onAttempt(round)} onItemEnd={onItemEnd} onDone={onRoundDone} />
      )}
      {screen.kind === "done" && (
        <section className="kid-center end-screen" aria-label={t("kid.done.label")}>
          <p className="end-trophy" aria-hidden="true">🏆</p>
          <p className="kid-text">{t("kid.done.text")}</p>
          <p className="sticker-row" aria-label={t("kid.done.stickers")}>
            {[...stickers, stickerFor(theme, stickers.length)].map((s, i) => (
              <span key={i} className="sticker" style={{ animationDelay: `${i * 120}ms` }}>{s}</span>
            ))}
          </p>
          <button type="button" className="big-start" onClick={backToStart}>{t("kid.done.finish")}</button>
          <p className="hint end-hint">{t("kid.done.grownUps")}</p>
        </section>
      )}

      {reward && (
        <button type="button" className="reward" aria-label={`${t("kid.reward.text")} ${t("kid.reward.prompt")}`} onClick={() => setReward(null)}>
          <span className="reward-card">
            <span className="reward-sticker" aria-hidden="true">{reward}</span>
            <span className="reward-text">{t("kid.reward.text")}</span>
            <span className="reward-prompt">{t("kid.reward.prompt")}</span>
          </span>
        </button>
      )}

      {gate && (
        <GateDialog
          tapped={gate.tapped}
          onCancel={() => setGate(null)}
          onPass={() => {
            setGate(null);
            if (gate.to) leaveTo(gate.to);
            else setMenu(true);
          }}
        />
      )}
      {menu && (
        <Modal label={t("kid.menu.title")} onEscape={() => setMenu(false)}>
            <h2>{t("kid.menu.title")}</h2>
            {screen.kind === "done" && (
              summary ? (
                <p>
                  {t("kid.menu.summary", {
                    attempts: summary.attempts,
                    correct: summary.correct,
                    close: summary.close,
                    notYet: summary.notYet,
                  })}
                  {summary.exposures > 0 && <> {t("kid.menu.heard", { count: summary.exposures })}</>}
                </p>
              ) : (
                <>
                  <p>
                    {t("kid.menu.localSummary", {
                      attempts: tally.attempts,
                      correct: tally.correct,
                      close: tally.close,
                      notYet: tally.notYet,
                    })}
                    {tally.exposures > 0 && <> {t("kid.menu.heard", { count: tally.exposures })}</>}
                  </p>
                  <p>{globalThis.navigator?.onLine === false ? t("kid.menu.syncLater") : t("kid.menu.saving")}</p>
                </>
              )
            )}
            {screen.kind === "done" && summary && summary.suggestions.length > 0 && (
              // What this session's end raised (SPEC 10): approve or dismiss here, behind the gate.
              <section aria-label={t("parent.suggestions.sessionTitle")} className="menu-suggestions">
                <h3>{t("parent.suggestions.sessionTitle")}</h3>
                <SuggestionList
                  suggestions={summary.suggestions}
                  targets={targets.data}
                  reference={reference}
                  onResolved={(updated) =>
                    // Functional: two answers in flight each update the summary they land on.
                    setSummary((cur) => cur && { ...cur, suggestions: cur.suggestions.map((x) => (x.id === updated.id ? updated : x)) })
                  }
                />
              </section>
            )}
            <SyncStatus where="kid" />
            {screen.kind === "play" ? (
              // The action the grown-up came for is first and primary; going on is the dismiss (TASK-89).
              <>
                <button type="button" className="primary" disabled={leaving} onClick={() => { setMenu(false); endSession(); }}>
                  {t("kid.menu.finish")}
                </button>
                <button type="button" className="secondary" disabled={leaving} onClick={() => void leave()}>
                  {leaving ? t("kid.menu.savingShort") : t("kid.menu.saveAndLeave")}
                </button>
                <button type="button" className="secondary" onClick={() => setMenu(false)}>
                  {t("kid.menu.keepPracticing")}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="secondary" disabled={leaving} onClick={() => void leave()}>
                  {leaving ? t("kid.menu.savingShort") : t("app.backToParent")}
                </button>
                <button type="button" className="primary" onClick={() => setMenu(false)}>
                  {t("kid.menu.close")}
                </button>
              </>
            )}
        </Modal>
      )}
    </main>
    </PauseProvider>
  );
}
