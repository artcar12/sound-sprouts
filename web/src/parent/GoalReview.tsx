import { useEffect, useRef, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import { useServerText } from "../api/serverText";
import type { Goal, GoalTarget, Level, ProposalTarget, Word } from "../api/types";
import { useFieldHints } from "../fieldHints";
import { supportedLevels, targetSubject, targetTitle } from "../reference";
import { Link, navigate, useLeaveGuard } from "../router";
import { useHousehold } from "../session";
import { useText } from "../text";
import { ConfirmButton, ErrorBanner, FlagView, Loading, PictureView, RefLabel, ReviewBadge } from "../ui";
import { WalkthroughTip } from "../walkthrough";
import { NormLine, targetReview } from "./describe";
import { levelOptionLabel, NeedWarning } from "./soundModels";
import { useWords } from "./words";

/** Strip a reviewed target back to what PUT /goals/{id}/targets takes (no derived fields). */
function toProposal(tg: GoalTarget): ProposalTarget {
  return {
    kind: tg.kind,
    level: tg.level,
    words: tg.words,
    ...(tg.process_id != null ? { process_id: tg.process_id } : {}),
    ...(tg.phoneme_id != null ? { phoneme_id: tg.phoneme_id } : {}),
    ...(tg.position != null ? { position: tg.position } : {}),
    ...(tg.in_cluster != null ? { in_cluster: tg.in_cluster } : {}),
  };
}

/**
 * A draft target with a key fixed when the goal loads, so removing one card never shifts another's
 * state, and the target's full word list as loaded, so unticked words can be ticked again even
 * after the card is removed and put back (TASK-67).
 */
type Entry = { key: string; target: GoalTarget; allWords: GoalTarget["words"] };

/** How long a removed target can be put back (TASK-67). */
export const UNDO_MS = 8000;
/** The last removed target, where it was, and whether the draft had unsaved edits before it went. */
type Removed = { entry: Entry; at: number; dirty: boolean };

/** SPEC 8 review screen: targets, levels, words, flags, unmapped items; edit, approve, regenerate. */
export function GoalReview({ goalId }: { goalId: number }) {
  const goal = useLoad(() => unwrap(api.GET("/api/goals/{goal_id}", { params: { path: { goal_id: goalId } } })), [goalId]);
  const words = useWords();
  if (goal.loading) return <Loading />;
  if (!goal.data) return <ErrorBanner message={goal.error} />;
  return <GoalBody goal={goal.data} words={words.data} onChange={goal.setData} />;
}

function GoalBody({ goal, words, onChange }: { goal: Goal; words: Map<string, Word> | undefined; onChange: (g: Goal) => void }) {
  const { reference } = useHousehold();
  const { t, tRich, refName } = useText();
  const server = useServerText();
  // Every load (first render, save, approve) gets fresh keys, so cards remount with the server's words.
  const loads = useRef(0);
  const entries = (g: Goal): Entry[] => {
    loads.current += 1;
    return g.targets.map((target, i) => ({ key: `${g.id}.${loads.current}.${i}`, target, allWords: target.words }));
  };
  const [draft, setDraft] = useState<Entry[]>(() => entries(goal));
  const [dirty, setDirty] = useState(false);
  const [removed, setRemoved] = useState<Removed | null>(null);
  const first = useRef(goal);
  useEffect(() => {
    if (goal === first.current) return;
    setDraft(entries(goal));
    setDirty(false);
    setRemoved(null);
  }, [goal]);
  useLeaveGuard(dirty);
  const removedKey = removed?.entry.key;
  useEffect(() => {
    if (!removedKey) return;
    const timer = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removedKey]);

  const editable = goal.status === "draft";
  const levels = supportedLevels(reference, goal.approach.id);
  const path = { params: { path: { goal_id: goal.id } } };

  const saveDraft = async () =>
    onChange(await unwrap(api.PUT("/api/goals/{goal_id}/targets", { ...path, body: { targets: draft.map((e) => toProposal(e.target)) } })));
  const save = useAction(saveDraft);
  // TASK-54: Approve saves pending edits first. A failed save throws before the approve call, so the
  // goal stays a draft and the error shows; a failed approve after a good save keeps the saved edits.
  const approve = useAction(async () => {
    if (dirty) await saveDraft();
    onChange(await unwrap(api.POST("/api/goals/{goal_id}/approve", path)));
  });
  // One banner shows both errors, so each button clears the other's stale one.
  const onSave = () => {
    approve.clearError();
    void save.run();
  };
  const onApprove = () => {
    save.clearError();
    void approve.run();
  };
  const archive = useAction(async () => onChange(await unwrap(api.POST("/api/goals/{goal_id}/archive", path))));
  // Approve needs a target (TASK-49): the button says so instead of only greying out.
  const hints = useFieldHints({ targets: draft.length === 0 && t("parent.fieldHint.goalReview.noTargets") });

  const update = (key: string, target: GoalTarget) => {
    setDraft((all) => all.map((e) => (e.key === key ? { ...e, target } : e)));
    setDirty(true);
    // An edit after a remove stays unsaved even if the remove is undone.
    setRemoved((r) => (r && !r.dirty ? { ...r, dirty: true } : r));
  };
  const remove = (key: string) => {
    const at = draft.findIndex((e) => e.key === key);
    const entry = draft[at];
    if (!entry) return;
    setRemoved({ entry, at, dirty });
    setDraft(draft.filter((e) => e.key !== key));
    setDirty(true);
  };
  const undoRemove = () => {
    if (!removed) return;
    setDraft((all) => [...all.slice(0, removed.at), removed.entry, ...all.slice(removed.at)]);
    setDirty(removed.dirty);
    setRemoved(null);
  };

  const regeneratePath =
    goal.source === "slp_text"
      ? `/parent/children/${goal.child_id}/goals/paste?replaces=${goal.id}`
      : goal.source === "confusion"
        ? `/parent/children/${goal.child_id}/confusion?replaces=${goal.id}`
        : goal.source === "intelligibility"
          ? `/parent/children/${goal.child_id}/intelligibility?replaces=${goal.id}`
          : `/parent/children/${goal.child_id}/goals/new?replaces=${goal.id}`;
  // Source 4 (SPEC 8) explains each target from the listeners' answers: shown on their own.
  const reasons = goal.notes.filter((n) => n.code === "intelligibility_reason");
  const changes = goal.notes.filter((n) => n.code !== "intelligibility_reason");

  return (
    <div className="stack">
      <p>
        <Link to={`/parent/children/${goal.child_id}`} className="tap-link">
          {t("parent.goalReview.backToChild")}
        </Link>
      </p>
      <div className="page-head">
        <h1>
          {goal.status === "draft"
            ? t("parent.goalReview.title.draft")
            : goal.status === "approved"
              ? t("parent.goalReview.title.approved")
              : t("parent.goalReview.title.archived")}
        </h1>
        <span className={`status ${goal.status}`}>{t(`parent.goalStatus.${goal.status}`)}</span>
      </div>
      <p data-testid="goal-approach">
        {tRich("parent.goalReview.approach", { ref: <RefLabel entry={goal.approach} /> })}
      </p>
      {goal.status === "draft" && (
        <p className="hint">{t("parent.goalReview.draftHint")}</p>
      )}

      {goal.input_text && (
        <details>
          <summary>{t("parent.goalReview.textSent")}</summary>
          <p className="quote">{goal.input_text}</p>
        </details>
      )}

      {goal.suggested_approach && (
        <section aria-label={t("parent.goalReview.suggested.title")} className="panel">
          <h2>{t("parent.goalReview.suggested.title")}</h2>
          <p>
            {tRich("parent.goalReview.suggested.body", { ref: <RefLabel entry={goal.suggested_approach} /> })}
            {goal.suggested_approach.id !== goal.approach.id && (
              <>
                {" "}
                {tRich("parent.goalReview.suggested.switch", {
                  link: <Link to={`/parent/children/${goal.child_id}`}>{t("parent.goalReview.suggested.childPage")}</Link>,
                })}
              </>
            )}
          </p>
        </section>
      )}

      {reasons.length > 0 && (
        <section aria-label={t("parent.goalReview.why")} className="panel">
          <h2>{t("parent.goalReview.why")}</h2>
          <ul>
            {reasons.map((n, i) => (
              <li key={i}>{server(n, n.text)}</li>
            ))}
          </ul>
        </section>
      )}

      {changes.length > 0 && (
        <section aria-label={t("parent.goalReview.changed")} className="panel">
          <h2>{t("parent.goalReview.changed")}</h2>
          <ul>
            {changes.map((n, i) => (
              <li key={i}>{server(n, n.text)}</li>
            ))}
          </ul>
        </section>
      )}

      {goal.unmapped.length > 0 && (
        <section aria-label={t("parent.goalReview.unmapped.title")} className="panel">
          <h2>{t("parent.goalReview.unmapped.title")}</h2>
          <p className="hint">{t("parent.goalReview.unmapped.hint")}</p>
          <ul>
            {goal.unmapped.map((u, i) => (
              <li key={i}>
                <q>{u.text}</q>
                {u.reason && <span className="hint"> · {server(u, u.reason)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2>{t("parent.goalReview.targets")}</h2>
      {removed && (
        <p role="status" className="banner info">
          {t("parent.goalReview.removed", { title: targetTitle(t, refName, reference, removed.entry.target) })}{" "}
          <button type="button" className="link" onClick={undoRemove}>
            {t("parent.goalReview.undoRemove")}
          </button>
        </p>
      )}
      {draft.length === 0 && (
        <p {...hints.group("targets")}>
          {t("parent.goalReview.noTargets")}
          {editable ? t("parent.goalReview.noTargetsEditable") : ""}
        </p>
      )}
      {hints.error("targets")}
      {draft.map(({ key, target, allWords }) => (
        <TargetCard
          key={key}
          target={target}
          allWords={allWords}
          words={words}
          levels={levels}
          editable={editable}
          goalId={goal.id}
          onChange={(nt) => update(key, nt)}
          onRemove={() => remove(key)}
        />
      ))}

      {goal.unpicturable_words.length > 0 && (
        <p className="hint">
          {tRich(
            "parent.goalReview.unpicturable",
            { link: <Link to={`/parent/words?goal=${goal.id}`}>{t("parent.goalReview.addPictures")}</Link> },
            { count: goal.unpicturable_words.length },
          )}
        </p>
      )}

      <ErrorBanner message={save.error ?? approve.error ?? archive.error} />
      {editable && (
        <div className="row wrap sticky-actions">
          <button type="button" className="secondary" disabled={!dirty || save.busy || approve.busy} onClick={onSave}>
            {t("parent.goalReview.save")}
          </button>
          <button type="button" className="primary" {...hints.button(approve.busy || save.busy)} onClick={hints.guard(onApprove)}>
            {t("parent.goalReview.approve")}
          </button>
          <ConfirmButton
            label={t("parent.goalReview.regenerate.label")}
            question={t("parent.goalReview.regenerate.question")}
            confirmLabel={t("parent.goalReview.regenerate.confirm")}
            onConfirm={() => navigate(regeneratePath, { force: true })}
          />
          <ConfirmButton
            label={t("parent.goalReview.archive.label")}
            question={t("parent.goalReview.archive.question")}
            confirmLabel={t("parent.goalReview.archive.confirm")}
            danger="quiet"
            onConfirm={() => void archive.run()}
          />
        </div>
      )}
      {editable && dirty && <p className="hint">{t("parent.goalReview.approveSaves")}</p>}
      {goal.status === "approved" && (
        // Right after Approve and whenever an approved goal is opened: point on to practice (TASK-32).
        <section aria-label={t("parent.walkthrough.nextAria")} className="banner info next-step">
          <p>{t("parent.goalReview.approvedNote", { count: goal.target_ids.length })}</p>
          <h2>{t("parent.walkthrough.next.startPractice.title")}</h2>
          <WalkthroughTip>{t("parent.walkthrough.next.startPractice.tip")}</WalkthroughTip>
          <div className="row wrap">
            <Link to={`/kid/${goal.child_id}`} className="button primary">
              {t("parent.walkthrough.next.startPractice.link")}
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

function TargetCard({
  target,
  words,
  allWords,
  levels,
  editable,
  goalId,
  onChange,
  onRemove,
}: {
  target: GoalTarget;
  /** The full original list, so unticking and re-ticking a word restores it. */
  allWords: GoalTarget["words"];
  words: Map<string, Word> | undefined;
  levels: Level[];
  editable: boolean;
  goalId: number;
  onChange: (tg: GoalTarget) => void;
  onRemove: () => void;
}) {
  const { reference } = useHousehold();
  const { t, refName } = useText();
  const title = targetTitle(t, refName, reference, target);
  const subject =
    targetSubject(t, refName, reference, target) ||
    (target.kind === "pattern" ? t("parent.goalReview.thisPattern") : t("parent.goalReview.thisSound"));
  const processName = (id: string) => {
    const p = reference.processes[id];
    return p ? refName(p) : id;
  };
  const targetWords = target.words.filter((w) => w.role === "target");
  // Levels that need the parent's recording first (SPEC 9.2); the server lists every such level.
  const needs = new Map(target.recording_needs.map((n) => [n.level, n]));
  const need = needs.get(target.level);
  const label = (id: string) => words?.get(id)?.word ?? id;
  // Unticked practice words: those in the original list but not in the target now. Derived from
  // props, so a card put back by Undo shows exactly what it had (TASK-67).
  const kept = new Set(targetWords.map((w) => w.word_id));
  const removed = new Set(allWords.filter((w) => w.role === "target" && !kept.has(w.word_id)).map((w) => w.word_id));

  const toggleWord = (wordId: string) => {
    const next = new Set(removed);
    if (next.has(wordId)) next.delete(wordId);
    else next.add(wordId);
    // A removed practice word takes its pair's contrast word with it.
    const droppedPairs = new Set(
      allWords.filter((w) => w.role === "target" && next.has(w.word_id) && w.pair_set_id).map((w) => w.pair_set_id),
    );
    onChange({
      ...target,
      words: allWords.filter((w) =>
        w.role === "target" ? !next.has(w.word_id) : !(w.pair_set_id && droppedPairs.has(w.pair_set_id)),
      ),
    });
  };

  return (
    <article aria-label={title} className="panel target">
      <div className="panel-head">
        <h3>
          {title} <ReviewBadge status={targetReview(reference, target)} />
        </h3>
        {editable && (
          <button type="button" className="link" onClick={onRemove}>
            {t("parent.goalReview.removeTarget")}
          </button>
        )}
      </div>
      <NormLine reference={reference} target={target} />
      {target.flags.map((f, i) => (
        <FlagView key={i} flag={f} subject={subject} />
      ))}
      {editable ? (
        <label>
          {t("parent.goalReview.level")}
          <select value={target.level} onChange={(e) => onChange({ ...target, level: e.target.value as Level })}>
            {levels.map((l) => (
              <option key={l} value={l}>
                {levelOptionLabel(t, l, needs.get(l))}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>{t("parent.goalReview.levelLine", { level: t(`term.level.${target.level}`) })}</p>
      )}
      {need && <NeedWarning reference={reference} need={need} goalId={goalId} />}

      <h4>{t("parent.goalReview.words")}</h4>
      <ul className="word-grid">
        {(editable ? allWords.filter((w) => w.role === "target") : targetWords).map((w) => (
          <li key={w.word_id}>
            {editable ? (
              <label className="word-pick">
                <input type="checkbox" checked={!removed.has(w.word_id)} onChange={() => toggleWord(w.word_id)} />
                <PictureView picture={words?.get(w.word_id)?.picture} label={label(w.word_id)} size="sm" decorative />
                <span>{label(w.word_id)}</span>
              </label>
            ) : (
              <span className="word-pick">
                <PictureView picture={words?.get(w.word_id)?.picture} label={label(w.word_id)} size="sm" decorative />
                <span>{label(w.word_id)}</span>
              </span>
            )}
          </li>
        ))}
      </ul>

      {target.pair_sets.length > 0 && (
        <>
          <h4>{t("parent.goalReview.pairs")}</h4>
          <ul className="list">
            {target.pair_sets.map((p) => (
              <li key={p.id}>
                {label(p.word_a)} / {label(p.word_b)}
                {p.process_id && (
                  <span className="hint">
                    {" "}
                    · {processName(p.process_id)}{" "}
                    <ReviewBadge status={reference.processes[p.process_id]?.review.status ?? "reviewed"} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {target.pairs_needing_picture.length > 0 && (
        <section className="needs-picture">
          <h4>{t("parent.goalReview.pairsNeedPicture")}</h4>
          <ul className="list">
            {target.pairs_needing_picture.map((p) => (
              <li key={p.id}>
                {label(p.word_a)} / {label(p.word_b)}
              </li>
            ))}
          </ul>
          <Link to={`/parent/words?goal=${goalId}`}>{t("parent.goalReview.addPictures")}</Link>
        </section>
      )}
    </article>
  );
}
