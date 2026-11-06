import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { activityRegistry } from "../activities/registry";
import type { ActivityComponent, ActivityEnv, ActivityRegistry, AttemptEvent } from "../activities/types";
import { api } from "../api/client";
import { errorMessage, unwrap, useLoad } from "../api/hooks";
import type { ActivityId, Child, Round, RoundOf, Target } from "../api/types";
import { navigate } from "../router";
import { useReference } from "../session";
import { primeAudio, stopAudio } from "./audio";
import { AttemptQueue, type QueueStatus, storedSessionIds } from "./attemptQueue";
import { errorChoices, processNames } from "./errorTypes";
import { GateDialog, HoldButton, useHistoryGuard } from "./gate";
import { stickerFor, type Theme, themeFor } from "./themes";

/**
 * Kid mode (SPEC 10): start screen -> rounds in plan order -> end-of-session reward -> start
 * screen. The start tap primes audio and starts the session. Every scored attempt goes into
 * the session's AttemptQueue; a small reward shows every `reward_every` attempts. The session
 * ends at the plan's attempt goal, when every round is done, at the time limit (the item in
 * progress is finished first), or when a parent ends it through the gate; the queue is drained
 * before POST /sessions/{id}/end. Navigation, ending early and the back button are behind the
 * parent gate.
 */

export const REWARD_MS = 2500;

type Session = { id: number; rounds: Round[]; attemptGoal: number; timeLimitMinutes: number };
type Summary = { attempts: number; correct: number; close: number; notYet: number };
type Screen =
  | { kind: "start" }
  | { kind: "starting" }
  | { kind: "empty"; reasons: string[] }
  | { kind: "error"; message: string }
  | { kind: "play" }
  | { kind: "done" };

function emptyReasons(error: unknown): string[] {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  const skipped = (detail as { skipped?: unknown } | undefined)?.skipped;
  if (!Array.isArray(skipped)) return [];
  return skipped
    .map((s: { reason?: unknown; activity_id?: unknown }) =>
      typeof s.reason === "string" ? (s.activity_id && s.activity_id !== "*" ? `${String(s.activity_id)}: ${s.reason}` : s.reason) : "",
    )
    .filter(Boolean);
}

function RoundView<K extends ActivityId>({
  round,
  env,
  onAttempt,
  onDone,
}: {
  round: RoundOf<K>;
  env: ActivityEnv;
  onAttempt: (e: AttemptEvent) => void;
  onDone: () => void;
}) {
  const registry: ActivityRegistry = activityRegistry;
  const Component: ActivityComponent<K> = registry[round.activity_id as K];
  return <Component round={round} env={env} onAttempt={onAttempt} onDone={onDone} />;
}

export function KidMode({ childId }: { childId: number }) {
  const reference = useReference();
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
  const [gate, setGate] = useState<null | { held: boolean }>(null);
  const [menu, setMenu] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [queueStatus, setQueueStatus] = useState<QueueStatus>({ pending: 0, dropped: 0, retrying: false });
  const [leaving, setLeaving] = useState(false);
  const queue = useRef<AttemptQueue | null>(null);
  const ending = useRef(false);
  const live = useRef(true);

  const release = useHistoryGuard(() => {
    setMenu(false);
    setGate({ held: false });
  });

  // Attempts left in this tab's storage by a reload mid-session: send them and close that session.
  useEffect(() => {
    live.current = true;
    const leftovers = storedSessionIds().map((id) => new AttemptQueue(id));
    for (const q of leftovers) {
      void q.drain(60_000).then(async (ok) => {
        q.close();
        if (ok) await api.POST("/api/sessions/{session_id}/end", { params: { path: { session_id: q.sessionId } } }).catch(() => undefined);
      });
    }
    return () => {
      live.current = false;
      leftovers.forEach((q) => q.close());
      queue.current?.close();
      stopAudio();
    };
  }, []);

  const theme: Theme = useMemo(() => themeFor(child.data?.interests ?? []), [child.data]);
  const env: ActivityEnv | null = useMemo(() => {
    const round = session?.rounds[roundIndex];
    if (!round) return null;
    const target = targets.data?.find((t) => String(t.id) === round.target_id);
    return {
      showText: child.data?.settings.show_text ?? false,
      errorChoices: errorChoices(reference, target),
      processNames: processNames(reference),
    };
  }, [session, roundIndex, targets.data, child.data, reference]);

  const finish = useCallback(async (q: AttemptQueue | null) => {
    if (!q) return;
    let ok = await q.drain();
    while (!ok && live.current) ok = await q.drain(60_000); // offline: keep trying while open
    if (!ok) return; // left kid mode: the rest stays stored and is sent next time
    const { data } = await api
      .POST("/api/sessions/{session_id}/end", { params: { path: { session_id: q.sessionId } } })
      .catch(() => ({ data: undefined }));
    q.close();
    if (data && live.current) {
      setSummary({
        attempts: data.attempt_count,
        correct: data.scored.correct,
        close: data.scored.close,
        notYet: data.scored.not_yet,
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

  // Time limit: the item in progress is finished, then the session ends.
  useEffect(() => {
    if (!session || screen.kind !== "play") return;
    const t = setTimeout(() => setTimeUp(true), session.timeLimitMinutes * 60_000);
    return () => clearTimeout(t);
  }, [session, screen.kind]);

  useEffect(() => {
    if (!reward) return;
    const t = setTimeout(() => setReward(null), REWARD_MS);
    return () => clearTimeout(t);
  }, [reward]);

  const start = async () => {
    // Same gesture, before any await: iOS Safari only speaks after a user gesture (SPEC 17).
    primeAudio();
    setScreen({ kind: "starting" });
    let result;
    try {
      result = await api.POST("/api/children/{child_id}/sessions", { params: { path: { child_id: childId } } });
    } catch {
      setScreen({ kind: "error", message: "Can't reach the server. Check the connection and try again." });
      return;
    }
    const { data, error, response } = result;
    if (response.status === 409) {
      setScreen({ kind: "empty", reasons: emptyReasons(error) });
      return;
    }
    if (!data) {
      setScreen({ kind: "error", message: errorMessage(error, response) });
      return;
    }
    queue.current?.close();
    const q = new AttemptQueue(data.id);
    q.subscribe(setQueueStatus);
    queue.current = q;
    ending.current = false;
    setSession({
      id: data.id,
      rounds: data.rounds,
      attemptGoal: data.plan.attempt_goal,
      timeLimitMinutes: data.plan.time_limit_minutes,
    });
    setRoundIndex(0);
    setCount(0);
    setStickers([]);
    setSummary(null);
    setTimeUp(false);
    setScreen({ kind: "play" });
  };

  const onAttempt = (round: Round) => (event: AttemptEvent) => {
    if (!session || ending.current) return;
    queue.current?.add({ ...event, activity_id: round.activity_id, scorer: "parent" });
    const n = count + 1;
    setCount(n);
    const every = child.data?.settings.reward_every ?? 0;
    if (n >= session.attemptGoal || timeUp) {
      endSession();
      return;
    }
    if (every > 0 && n % every === 0) {
      const sticker = stickerFor(theme, stickers.length);
      setStickers([...stickers, sticker]);
      setReward(sticker);
    }
  };

  const onRoundDone = () => {
    if (!session) return;
    if (roundIndex + 1 >= session.rounds.length) endSession();
    else setRoundIndex(roundIndex + 1);
  };

  const leave = async () => {
    setLeaving(true);
    if (screen.kind === "play" && queue.current && !ending.current) {
      ending.current = true;
      stopAudio();
      const q = queue.current;
      if (await q.drain(5_000)) {
        await api.POST("/api/sessions/{session_id}/end", { params: { path: { session_id: q.sessionId } } }).catch(() => undefined);
      }
    }
    release();
    navigate(`/parent/children/${childId}`);
  };

  const backToStart = () => {
    setSession(null);
    setScreen({ kind: "start" });
  };

  if (child.loading) return <main className="kid kid-center"><p className="loading">Getting ready…</p></main>;
  if (!child.data) {
    return (
      <main className="kid kid-center">
        <p role="alert" className="banner error">{child.error ?? "Child not found."}</p>
        <button type="button" onClick={() => { release(); navigate("/parent"); }}>Back to the parent area</button>
      </main>
    );
  }
  const c: Child = child.data;
  const round = session?.rounds[roundIndex];
  const style = { ["--theme-bg" as string]: theme.colors[0], ["--theme-accent" as string]: theme.colors[1] };

  return (
    <main className={`kid theme-${theme.id}`} style={style}>
      <header className="kid-top">
        {screen.kind === "play" && session && (
          <div className="progress" aria-label={`${count} of ${session.attemptGoal} tries`}>
            <span className="progress-bar" style={{ width: `${Math.min(100, (100 * count) / session.attemptGoal)}%` }} />
          </div>
        )}
        {timeUp && screen.kind === "play" && <p className="last-one">Last one!</p>}
        <HoldButton label="Grown-ups" className="corner" onHeld={() => setGate({ held: true })} />
      </header>

      {screen.kind === "start" && (
        <section className="kid-center start-screen">
          <h1 className="kid-hello">Hi {c.name}!</h1>
          <button type="button" className="big-start" onClick={() => void start()}>
            <span aria-hidden="true">{theme.stickers[0]}</span> Let's play!
          </button>
        </section>
      )}
      {screen.kind === "starting" && <section className="kid-center"><p className="loading">Getting ready…</p></section>}
      {screen.kind === "error" && (
        <section className="kid-center">
          <p role="alert" className="banner error">{screen.message}</p>
          <button type="button" className="big-start" onClick={() => void start()}>Try again</button>
        </section>
      )}
      {screen.kind === "empty" && (
        <section className="kid-center empty-screen">
          <p className="kid-text">Nothing to practise yet!</p>
          <p>A grown-up needs to set up practice words first. Press and hold “Grown-ups” to go back.</p>
          {screen.reasons.length > 0 && (
            <details className="parent-details">
              <summary>Why (for grown-ups)</summary>
              <ul>{screen.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </details>
          )}
        </section>
      )}
      {screen.kind === "play" && round && env && (
        <RoundView key={roundIndex} round={round} env={env} onAttempt={onAttempt(round)} onDone={onRoundDone} />
      )}
      {screen.kind === "done" && (
        <section className="kid-center end-screen" aria-label="All done">
          <p className="end-trophy" aria-hidden="true">🏆</p>
          <p className="kid-text">All done! Amazing work!</p>
          <p className="sticker-row" aria-label="Stickers">
            {[...stickers, stickerFor(theme, stickers.length)].map((s, i) => (
              <span key={i} className="sticker" style={{ animationDelay: `${i * 120}ms` }}>{s}</span>
            ))}
          </p>
          <button type="button" className="big-start" onClick={backToStart}>Finish</button>
        </section>
      )}

      {reward && (
        <button type="button" className="reward" aria-label="Sticker! Tap to keep going" onClick={() => setReward(null)}>
          <span className="reward-sticker" aria-hidden="true">{reward}</span>
          <span className="reward-text">Sticker!</span>
        </button>
      )}

      {gate && (
        <GateDialog
          held={gate.held}
          onCancel={() => setGate(null)}
          onPass={() => {
            setGate(null);
            setMenu(true);
          }}
        />
      )}
      {menu && (
        <div className="gate-backdrop">
          <div role="dialog" aria-modal="true" aria-label="Parent menu" className="gate">
            <h2>Parent menu</h2>
            {screen.kind === "done" && (
              summary ? (
                <p>
                  {summary.attempts} tries: {summary.correct} correct, {summary.close} close, {summary.notYet} not yet.
                </p>
              ) : (
                <p>Saving the session…</p>
              )
            )}
            {queueStatus.pending > 0 && (
              <p className="banner warn">
                {queueStatus.pending} {queueStatus.pending === 1 ? "try is" : "tries are"} waiting to be saved. They'll
                be sent when the connection is back.
              </p>
            )}
            {queueStatus.dropped > 0 && (
              <p className="banner error">{queueStatus.dropped} tries couldn't be saved.</p>
            )}
            {screen.kind === "play" && (
              <button type="button" className="secondary" onClick={() => { setMenu(false); endSession(); }}>
                End the session now
              </button>
            )}
            <button type="button" className="secondary" disabled={leaving} onClick={() => void leave()}>
              {leaving ? "Saving…" : "Back to the parent area"}
            </button>
            <button type="button" className="primary" onClick={() => setMenu(false)}>
              {screen.kind === "play" ? "Keep practising" : "Close"}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
