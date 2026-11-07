import { useEffect, useRef, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { Goal, GoalTarget, Level, ProposalTarget, Word } from "../api/types";
import { LEVEL_LABEL, supportedLevels } from "../reference";
import { Link, navigate } from "../router";
import { useHousehold } from "../session";
import { ConfirmButton, ErrorBanner, FlagView, Loading, PictureView, RefLabel, ReviewBadge } from "../ui";
import { NormLine, targetReview, targetTitle } from "./describe";
import { levelOptionLabel, NeedWarning } from "./soundModels";
import { useWords } from "./words";

const STATUS_TITLE: Record<Goal["status"], string> = {
  draft: "Goal draft",
  approved: "Approved goal",
  archived: "Archived goal",
};

/** Strip a reviewed target back to what PUT /goals/{id}/targets takes (no derived fields). */
function toProposal(t: GoalTarget): ProposalTarget {
  return {
    kind: t.kind,
    level: t.level,
    words: t.words,
    ...(t.process_id != null ? { process_id: t.process_id } : {}),
    ...(t.phoneme_id != null ? { phoneme_id: t.phoneme_id } : {}),
    ...(t.position != null ? { position: t.position } : {}),
    ...(t.in_cluster != null ? { in_cluster: t.in_cluster } : {}),
  };
}

/** A draft target with a key fixed when the goal loads, so removing one card never shifts another's state. */
type Entry = { key: string; target: GoalTarget };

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
  // Every load (first render, save, approve) gets fresh keys, so cards remount with the server's words.
  const loads = useRef(0);
  const entries = (g: Goal): Entry[] => {
    loads.current += 1;
    return g.targets.map((target, i) => ({ key: `${g.id}.${loads.current}.${i}`, target }));
  };
  const [draft, setDraft] = useState<Entry[]>(() => entries(goal));
  const [dirty, setDirty] = useState(false);
  const first = useRef(goal);
  useEffect(() => {
    if (goal === first.current) return;
    setDraft(entries(goal));
    setDirty(false);
  }, [goal]);

  const editable = goal.status === "draft";
  const levels = supportedLevels(reference, goal.approach.id);
  const path = { params: { path: { goal_id: goal.id } } };

  const save = useAction(async () => {
    onChange(await unwrap(api.PUT("/api/goals/{goal_id}/targets", { ...path, body: { targets: draft.map((e) => toProposal(e.target)) } })));
  });
  const approve = useAction(async () => onChange(await unwrap(api.POST("/api/goals/{goal_id}/approve", path))));
  const archive = useAction(async () => onChange(await unwrap(api.POST("/api/goals/{goal_id}/archive", path))));

  const update = (key: string, target: GoalTarget) => {
    setDraft((all) => all.map((e) => (e.key === key ? { key, target } : e)));
    setDirty(true);
  };
  const remove = (key: string) => {
    setDraft((all) => all.filter((e) => e.key !== key));
    setDirty(true);
  };

  const regeneratePath =
    goal.source === "slp_text"
      ? `/parent/children/${goal.child_id}/goals/paste?replaces=${goal.id}`
      : `/parent/children/${goal.child_id}/goals/new?replaces=${goal.id}`;

  return (
    <div className="stack">
      <p>
        <Link to={`/parent/children/${goal.child_id}`} className="tap-link">
          ← Back to the child
        </Link>
      </p>
      <div className="page-head">
        <h1>{STATUS_TITLE[goal.status]}</h1>
        <span className={`status ${goal.status}`}>{goal.status}</span>
      </div>
      <p data-testid="goal-approach">
        Approach: <RefLabel entry={goal.approach} />
      </p>
      {goal.status === "draft" && (
        <p className="hint">Nothing is practised until you approve. Check every target against what your SLP asked for.</p>
      )}

      {goal.input_text && (
        <details>
          <summary>Text that was sent</summary>
          <p className="quote">{goal.input_text}</p>
        </details>
      )}

      {goal.suggested_approach && (
        <section aria-label="Suggested approach" className="panel">
          <h2>Suggested approach</h2>
          <p>
            The text suggests <RefLabel entry={goal.suggested_approach} />. This is information only and is not applied.
            {goal.suggested_approach.id !== goal.approach.id && (
              <>
                {" "}
                To switch, use the approach section on the <Link to={`/parent/children/${goal.child_id}`}>child's page</Link>, which
                previews what happens to current targets.
              </>
            )}
          </p>
        </section>
      )}

      {goal.notes.length > 0 && (
        <section aria-label="What the app changed" className="panel">
          <h2>What the app changed</h2>
          <ul>
            {goal.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </section>
      )}

      {goal.unmapped.length > 0 && (
        <section aria-label="Not mapped" className="panel">
          <h2>Not mapped</h2>
          <p className="hint">Parts of the text the app couldn't turn into a target. Nothing here is practised; talk them over with your SLP.</p>
          <ul>
            {goal.unmapped.map((u, i) => (
              <li key={i}>
                <q>{u.text}</q>
                {u.reason && <span className="hint"> · {u.reason}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2>Targets</h2>
      {draft.length === 0 && <p>No targets. {editable ? "Regenerate, or pick from the lists." : ""}</p>}
      {draft.map(({ key, target }) => (
        <TargetCard
          key={key}
          target={target}
          words={words}
          levels={levels}
          editable={editable}
          onChange={(nt) => update(key, nt)}
          onRemove={() => remove(key)}
        />
      ))}

      {goal.unpicturable_words.length > 0 && (
        <p className="hint">
          {goal.unpicturable_words.length} word{goal.unpicturable_words.length === 1 ? " has" : "s have"} no picture yet and can't be
          used. <Link to="/parent/words">Add pictures</Link>
        </p>
      )}

      <ErrorBanner message={save.error ?? approve.error ?? archive.error} />
      {editable && (
        <div className="row wrap sticky-actions">
          <button type="button" className="secondary" disabled={!dirty || save.busy} onClick={() => void save.run()}>
            Save changes
          </button>
          <button type="button" className="primary" disabled={dirty || approve.busy || draft.length === 0} onClick={() => void approve.run()}>
            Approve
          </button>
          <ConfirmButton
            label="Regenerate"
            question="Make a new draft? This draft is archived once the new one is saved; your edits here are not carried over."
            confirmLabel="Continue"
            onConfirm={() => navigate(regeneratePath)}
          />
          <ConfirmButton
            label="Archive draft"
            question="Archive this draft? It won't be practised and can't be approved later."
            confirmLabel="Archive"
            danger
            onConfirm={() => void archive.run()}
          />
        </div>
      )}
      {editable && dirty && <p className="hint">Save your changes before approving.</p>}
      {goal.status === "approved" && (
        <p className="banner info">
          Approved. {goal.target_ids.length} target{goal.target_ids.length === 1 ? " is" : "s are"} now in practice.
        </p>
      )}
    </div>
  );
}

function TargetCard({
  target,
  words,
  levels,
  editable,
  onChange,
  onRemove,
}: {
  target: GoalTarget;
  words: Map<string, Word> | undefined;
  levels: Level[];
  editable: boolean;
  onChange: (t: GoalTarget) => void;
  onRemove: () => void;
}) {
  const { reference } = useHousehold();
  const title = targetTitle(reference, target);
  const subject = target.kind === "pattern" ? (target.process?.name ?? "this pattern") : title.split(" ")[0] ?? "this sound";
  const targetWords = target.words.filter((w) => w.role === "target");
  // Levels that need the parent's recording first (SPEC 9.2); the server lists every such level.
  const needs = new Map(target.recording_needs.map((n) => [n.level, n]));
  const need = needs.get(target.level);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const label = (id: string) => words?.get(id)?.word ?? id;

  // The full original list, so unticking and re-ticking a word restores it.
  const [allWords] = useState(target.words);

  const toggleWord = (wordId: string) => {
    const next = new Set(removed);
    if (next.has(wordId)) next.delete(wordId);
    else next.add(wordId);
    setRemoved(next);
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
            Remove this target
          </button>
        )}
      </div>
      <NormLine reference={reference} target={target} />
      {target.flags.map((f, i) => (
        <FlagView key={i} flag={f} subject={subject} />
      ))}
      {editable ? (
        <label>
          Level
          <select value={target.level} onChange={(e) => onChange({ ...target, level: e.target.value as Level })}>
            {levels.map((l) => (
              <option key={l} value={l}>
                {levelOptionLabel(l, needs.has(l))}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>Level: {LEVEL_LABEL[target.level]}</p>
      )}
      {need && <NeedWarning reference={reference} need={need} />}

      <h4>Words to practise</h4>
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
          <h4>Minimal pairs</h4>
          <ul className="list">
            {target.pair_sets.map((p) => (
              <li key={p.id}>
                {label(p.word_a)} / {label(p.word_b)}
                {p.process_id && (
                  <span className="hint">
                    {" "}
                    · {reference.processes[p.process_id]?.name ?? p.process_id}{" "}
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
          <h4>Pairs not used yet: each needs a picture</h4>
          <ul className="list">
            {target.pairs_needing_picture.map((p) => (
              <li key={p.id}>
                {label(p.word_a)} / {label(p.word_b)}
              </li>
            ))}
          </ul>
          <Link to="/parent/words">Add pictures</Link>
        </section>
      )}
    </article>
  );
}
