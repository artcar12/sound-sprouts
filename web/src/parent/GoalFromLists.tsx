import { useEffect, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { GoalPick, Level, Position, TargetKind } from "../api/types";
import { formatAge, KIND_LABEL, LEVEL_LABEL, POSITIONS, supportedLevels } from "../reference";
import { navigate, useLocation } from "../router";
import { useHousehold } from "../session";
import { ErrorBanner, Loading, RefLabel, useReviewSuffix } from "../ui";
import { NormLine, POSITION_LABEL, TargetName } from "./describe";
import { isSoundLevel, levelOptionLabel, pickNeed, RecordingWarning } from "./soundModels";

const KINDS: TargetKind[] = ["sound", "sound_position", "pattern"];

/** Goal source 1 (SPEC 8): pick processes, sounds or sound + position; no LLM. */
export function GoalFromLists({ childId }: { childId: number }) {
  const { reference, household } = useHousehold();
  const reviewSuffix = useReviewSuffix();
  const { search } = useLocation();
  const replaces = Number(search.get("replaces")) || null;
  const child = useLoad(() => unwrap(api.GET("/api/children/{child_id}", { params: { path: { child_id: childId } } })), [childId]);

  // Isolation and syllable need the parent's recording of the sound (SPEC 9.2): warn, don't hide.
  const recordings = useLoad(
    () => unwrap(api.GET("/api/households/{household_id}/recordings", { params: { path: { household_id: household.id } } })),
    [household.id],
  );

  const approach = child.data ? reference.approaches[child.data.approach.id] : undefined;
  const allowed = approach?.target_kinds ?? [];
  const levels = child.data ? supportedLevels(reference, child.data.approach.id) : [];

  const [kind, setKind] = useState<TargetKind | "">("");
  const [processId, setProcessId] = useState("");
  const [phonemeId, setPhonemeId] = useState("");
  const [position, setPosition] = useState<Position>("initial");
  const [cluster, setCluster] = useState<"" | "true" | "false">("");
  const [level, setLevel] = useState<Level | "">("");
  const [picks, setPicks] = useState<GoalPick[]>([]);

  // Regenerate starts from the old draft's targets, for the parent to change.
  const old = useLoad(
    () => (replaces ? unwrap(api.GET("/api/goals/{goal_id}", { params: { path: { goal_id: replaces } } })) : Promise.resolve(null)),
    [replaces],
  );
  useEffect(() => {
    if (!old.data) return;
    setPicks(
      old.data.targets.map((t) => ({
        kind: t.kind,
        level: t.level,
        ...(t.process_id ? { process_id: t.process_id } : {}),
        ...(t.phoneme_id ? { phoneme_id: t.phoneme_id } : {}),
        ...(t.position ? { position: t.position } : {}),
        ...(t.in_cluster != null ? { in_cluster: t.in_cluster } : {}),
      })),
    );
  }, [old.data]);

  const create = useAction(async () => {
    const goal = await unwrap(
      api.POST("/api/children/{child_id}/goals/from-lists", {
        params: { path: { child_id: childId } },
        body: replaces ? { picks, replaces_goal_id: replaces } : { picks },
      }),
    );
    navigate(`/parent/goals/${goal.id}`);
  });

  if (child.loading) return <Loading />;
  if (!child.data) return <ErrorBanner message={child.error} />;

  const effectiveKind: TargetKind | "" = kind || (KINDS.find((k) => allowed.includes(k)) ?? "");
  const effectiveLevel: Level | "" = level || (levels.includes("word") ? "word" : (levels[0] ?? ""));
  const consonants = Object.values(reference.phonemes).filter((p) => p.kind === "consonant");
  const processes = Object.values(reference.processes);

  const current: GoalPick | null = (() => {
    if (!effectiveKind || !effectiveLevel) return null;
    if (effectiveKind === "pattern") {
      return processId ? { kind: "pattern", process_id: processId, level: effectiveLevel } : null;
    }
    if (!phonemeId) return null;
    return {
      kind: effectiveKind,
      phoneme_id: phonemeId,
      ...(effectiveKind === "sound_position" ? { position } : {}),
      ...(cluster ? { in_cluster: cluster === "true" } : {}),
      level: effectiveLevel,
    };
  })();

  const subject = effectiveKind === "pattern" ? { process_id: processId } : { phoneme_id: phonemeId };
  const chosen = effectiveKind === "pattern" ? processId : phonemeId;
  const need = chosen && effectiveLevel ? pickNeed(reference, subject, effectiveLevel, recordings.data) : null;

  return (
    <div className="stack form">
      <h1>Pick goals for {child.data.name}</h1>
      {replaces && <p className="banner info">This replaces the current draft; that draft is archived once the new one is saved.</p>}
      <p>
        Approach: <RefLabel entry={child.data.approach} />. It practises{" "}
        {allowed.map((k) => KIND_LABEL[k].toLowerCase()).join("; ")}.
      </p>

      <fieldset className="stack">
        <legend>Add a target</legend>
        <label>
          What to practise
          <select value={effectiveKind} onChange={(e) => setKind(e.target.value as TargetKind)}>
            {KINDS.map((k) => (
              <option key={k} value={k} disabled={!allowed.includes(k)}>
                {KIND_LABEL[k]}
                {allowed.includes(k) ? "" : " (not in this approach)"}
              </option>
            ))}
          </select>
        </label>

        {effectiveKind === "pattern" ? (
          <label>
            Pattern
            <select value={processId} onChange={(e) => setProcessId(e.target.value)}>
              <option value="">Choose a pattern</option>
              {processes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.elimination_age_months !== null ? `, usually gone by ${formatAge(p.elimination_age_months)}` : ""}
                  {reviewSuffix(p.review.status)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            Sound
            <select value={phonemeId} onChange={(e) => setPhonemeId(e.target.value)}>
              <option value="">Choose a sound</option>
              {consonants.map((p) => (
                <option key={p.id} value={p.id}>
                  /{p.ipa}/ ({p.id.replace(/_/g, " ")})
                  {reviewSuffix(p.review.status)}
                </option>
              ))}
            </select>
          </label>
        )}
        {effectiveKind === "pattern" && processId && (
          <>
            <p className="hint">{reference.processes[processId]?.description}</p>
            <NormLine reference={reference} target={{ kind: "pattern", process_id: processId }} />
          </>
        )}
        {effectiveKind !== "pattern" && phonemeId && (
          <NormLine reference={reference} target={{ kind: "sound", phoneme_id: phonemeId }} />
        )}

        {effectiveKind === "sound_position" && (
          <label>
            Position
            <select value={position} onChange={(e) => setPosition(e.target.value as Position)}>
              {POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {POSITION_LABEL[p]}
                </option>
              ))}
            </select>
          </label>
        )}
        {effectiveKind !== "pattern" && (
          <label>
            Clusters
            <select value={cluster} onChange={(e) => setCluster(e.target.value as "" | "true" | "false")}>
              <option value="">Either (sun and stop)</option>
              <option value="false">Not in clusters (sun)</option>
              <option value="true">Only in clusters (stop)</option>
            </select>
          </label>
        )}
        <label>
          Starting level
          <select value={effectiveLevel} onChange={(e) => setLevel(e.target.value as Level)}>
            {levels.map((l) => (
              <option key={l} value={l}>
                {chosen ? levelOptionLabel(l, pickNeed(reference, subject, l, recordings.data) !== null) : LEVEL_LABEL[l]}
              </option>
            ))}
          </select>
        </label>
        {need && <RecordingWarning reference={reference} need={need} />}
        {!chosen && effectiveLevel && isSoundLevel(effectiveLevel) && (
          <p className="hint">This level needs your own recording of the sound. Choose the sound to see which.</p>
        )}
        <button
          type="button"
          className="secondary"
          disabled={!current}
          onClick={() => {
            if (current) setPicks((p) => [...p, current]);
          }}
        >
          Add to the goal
        </button>
      </fieldset>

      <section aria-label="Targets in this goal" className="panel">
        <h2>In this goal</h2>
        {picks.length === 0 && <p>Nothing added yet.</p>}
        <ul className="list">
          {picks.map((p, i) => (
            <li key={i} className="row between">
              <span>
                <TargetName reference={reference} target={p} /> · {p.level}
                {pickNeed(reference, p, p.level, recordings.data) && <span className="hint"> · needs your recording first</span>}
              </span>
              <button type="button" className="link" onClick={() => setPicks((all) => all.filter((_, j) => j !== i))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      </section>
      <ErrorBanner message={create.error} />
      <div className="row">
        <button type="button" className="primary" disabled={picks.length === 0 || create.busy} onClick={() => void create.run()}>
          Make a draft
        </button>
        <button type="button" className="secondary" onClick={() => navigate(`/parent/children/${childId}`)}>
          Cancel
        </button>
      </div>
      <p className="hint">Word lists come from the word bank. You review the draft before anything is practised.</p>
    </div>
  );
}
