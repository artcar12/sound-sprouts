import { useEffect, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { GoalPick, Level, Position, TargetKind } from "../api/types";
import { useFieldHints } from "../fieldHints";
import { formatAge, POSITIONS, soundChoice, supportedLevels, targetTitle } from "../reference";
import { navigate, useLocation } from "../router";
import { useHousehold } from "../session";
import { useText } from "../text";
import { ErrorBanner, Loading, RefLabel, useReviewSuffix } from "../ui";
import { NormLine, TargetName } from "./describe";
import { canRecord, isSoundLevel, levelOptionLabel, pickNeed, RecordingWarning } from "./soundModels";

const KINDS: TargetKind[] = ["sound", "sound_position", "pattern"];

/** Two picks are the same target whatever their level: one target can't start at two levels. */
function samePick(a: GoalPick, b: GoalPick): boolean {
  return (
    a.kind === b.kind &&
    (a.process_id ?? null) === (b.process_id ?? null) &&
    (a.phoneme_id ?? null) === (b.phoneme_id ?? null) &&
    (a.position ?? null) === (b.position ?? null) &&
    (a.in_cluster ?? null) === (b.in_cluster ?? null)
  );
}

/** Goal source 1 (SPEC 8): pick processes, sounds or sound + position; no LLM. */
export function GoalFromLists({ childId }: { childId: number }) {
  const { reference, household } = useHousehold();
  const { t, tRich, terms, refName, refDescription } = useText();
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
      old.data.targets.map((tg) => ({
        kind: tg.kind,
        level: tg.level,
        ...(tg.process_id ? { process_id: tg.process_id } : {}),
        ...(tg.phoneme_id ? { phoneme_id: tg.phoneme_id } : {}),
        ...(tg.position ? { position: tg.position } : {}),
        ...(tg.in_cluster != null ? { in_cluster: tg.in_cluster } : {}),
      })),
    );
  }, [old.data]);

  const create = useAction(async (draftPicks: GoalPick[]) => {
    const goal = await unwrap(
      api.POST("/api/children/{child_id}/goals/from-lists", {
        params: { path: { child_id: childId } },
        body: replaces ? { picks: draftPicks, replaces_goal_id: replaces } : { picks: draftPicks },
      }),
    );
    navigate(`/parent/goals/${goal.id}`);
  });

  // Make a draft needs something to put in the goal (TASK-49); the message sits under the sound
  // or pattern list. Worked out here, before the loading returns, from the same state as `chosen`.
  const chosenNow = (kind || KINDS.find((k) => allowed.includes(k))) === "pattern" ? processId : phonemeId;
  // Make a draft takes the current selection too (TASK-55), so only an empty goal with nothing
  // chosen holds it back.
  const hints = useFieldHints({ choose: picks.length === 0 && !chosenNow && t("parent.fieldHint.goalFromLists.choose") });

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

  const duplicate = current !== null && picks.some((p) => samePick(p, current));
  const pending = duplicate ? null : current;
  // Make a draft takes the current selection too, so the parent never needs a separate Add tap (TASK-55).
  const draftPicks = pending ? [...picks, pending] : picks;

  const subject = effectiveKind === "pattern" ? { process_id: processId } : { phoneme_id: phonemeId };
  const chosen = effectiveKind === "pattern" ? processId : phonemeId;
  const need = chosen && effectiveLevel ? pickNeed(reference, subject, effectiveLevel, recordings.data) : null;

  return (
    <div className="stack form">
      <h1>{t("parent.goalFromLists.title", { name: child.data.name })}</h1>
      {replaces && <p className="banner info">{t("parent.goalFromLists.replaces")}</p>}
      <p>
        {tRich(
          "parent.goalFromLists.approach",
          { ref: <RefLabel entry={child.data.approach} /> },
          { kinds: allowed.map((k) => t(`term.kind.${k}`).toLowerCase()).join("; ") },
        )}
      </p>

      <fieldset className="stack">
        <legend>{t("parent.goalFromLists.addTarget")}</legend>
        {/* The common choice (a sound) comes first; the rest is behind More specific options (TASK-68). */}
        {effectiveKind === "pattern" ? (
          <label>
            {t("parent.goalFromLists.pattern")}
            <select value={processId} onChange={(e) => setProcessId(e.target.value)} {...hints.input("choose")}>
              <option value="">{t("parent.goalFromLists.choosePattern")}</option>
              {processes.map((p) => (
                <option key={p.id} value={p.id}>
                  {refName(p)}
                  {p.elimination_age_months !== null ? t("term.norm.goneByInline", { age: formatAge(t, p.elimination_age_months) }) : ""}
                  {reviewSuffix(p.review.status)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            {t("parent.goalFromLists.sound")}
            <select value={phonemeId} onChange={(e) => setPhonemeId(e.target.value)} {...hints.input("choose")}>
              <option value="">{t("parent.goalFromLists.chooseSound")}</option>
              {consonants.map((p) => (
                <option key={p.id} value={p.id}>
                  {soundChoice(p, terms, refName)}
                  {reviewSuffix(p.review.status)}
                </option>
              ))}
            </select>
          </label>
        )}
        {hints.error("choose")}
        {effectiveKind === "pattern" && processId && (
          <>
            {reference.processes[processId] && <p className="hint">{refDescription(reference.processes[processId])}</p>}
            <NormLine reference={reference} target={{ kind: "pattern", process_id: processId }} />
          </>
        )}
        {effectiveKind !== "pattern" && phonemeId && (
          <NormLine reference={reference} target={{ kind: "sound", phoneme_id: phonemeId }} />
        )}

        <details open={replaces !== null}>
          <summary>{t("parent.goalFromLists.moreOptions")}</summary>
          <div className="stack">
            <p className="hint">{t("parent.goalFromLists.moreOptionsHint")}</p>
            <label>
              {t("parent.goalFromLists.whatToPractise")}
              <select value={effectiveKind} onChange={(e) => setKind(e.target.value as TargetKind)}>
                {KINDS.map((k) => (
                  <option key={k} value={k} disabled={!allowed.includes(k)}>
                    {allowed.includes(k)
                      ? t(`term.kind.${k}`)
                      : t("parent.goalFromLists.kindNotInApproach", { kind: t(`term.kind.${k}`) })}
                  </option>
                ))}
              </select>
            </label>
            {effectiveKind === "sound_position" && (
              <label>
                {t("parent.goalFromLists.position")}
                <select value={position} onChange={(e) => setPosition(e.target.value as Position)}>
                  {POSITIONS.map((p) => (
                    <option key={p} value={p}>
                      {t(`term.position.${p}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {effectiveKind !== "pattern" && (
              <label>
                {t("parent.goalFromLists.clusters")}
                <select value={cluster} onChange={(e) => setCluster(e.target.value as "" | "true" | "false")}>
                  <option value="">{t("parent.goalFromLists.clusterEither")}</option>
                  <option value="false">{t("parent.goalFromLists.clusterNot")}</option>
                  <option value="true">{t("parent.goalFromLists.clusterOnly")}</option>
                </select>
              </label>
            )}
            <label>
              {t("parent.goalFromLists.startingLevel")}
              <select value={effectiveLevel} onChange={(e) => setLevel(e.target.value as Level)}>
                {levels.map((l) => (
                  <option key={l} value={l}>
                    {chosen ? levelOptionLabel(t, l, pickNeed(reference, subject, l, recordings.data)) : t(`term.level.${l}`)}
                  </option>
                ))}
              </select>
            </label>
            {!chosen && effectiveLevel && isSoundLevel(effectiveLevel) && (
              <p className="hint">{t("parent.goalFromLists.needsRecordingHint")}</p>
            )}
          </div>
        </details>
        {need && <RecordingWarning reference={reference} need={need} />}
        {duplicate && <p className="hint">{t("parent.goalFromLists.alreadyInGoal")}</p>}
        <button
          type="button"
          className="secondary"
          disabled={!pending}
          onClick={() => {
            if (!pending) return;
            setPicks((p) => [...p, pending]);
            setPhonemeId("");
            setProcessId("");
          }}
        >
          {t("parent.goalFromLists.addAnother")}
        </button>
      </fieldset>

      <section aria-label={t("parent.goalFromLists.targetsInGoal")} className="panel">
        <h2>{t("parent.goalFromLists.inGoal")}</h2>
        {picks.length === 0 && <p>{t("parent.goalFromLists.nothingAdded")}</p>}
        <ul className="list">
          {picks.map((p, i) => (
            <li key={i} className="row between">
              <span>
                <TargetName reference={reference} target={p} /> · {t(`term.levelShort.${p.level}`)}
                <PickNeedHint need={pickNeed(reference, p, p.level, recordings.data)} />
              </span>
              <button type="button" className="link" onClick={() => setPicks((all) => all.filter((_, j) => j !== i))}>
                {t("parent.goalFromLists.remove")}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <ErrorBanner message={create.error} />
      <div className="row">
        <button type="button" className="primary" {...hints.button(create.busy || (!hints.blocked && draftPicks.length === 0))}
          onClick={hints.guard(() => void create.run(draftPicks))}>
          {pending
            ? t("parent.goalFromLists.addAndMakeDraft", { target: targetTitle(t, refName, reference, pending) })
            : t("parent.goalFromLists.makeDraft")}
        </button>
        <button type="button" className="secondary" onClick={() => navigate(`/parent/children/${childId}`)}>
          {t("parent.goalFromLists.cancel")}
        </button>
      </div>
      <p className="hint">{t("parent.goalFromLists.footer")}</p>
    </div>
  );
}

/** After a pick in the list: record the sound first, or (no sound to record) use words. */
function PickNeedHint({ need }: { need: { sounds: string[] } | null }) {
  const { t } = useText();
  if (!need) return null;
  return <span className="hint">{canRecord(need) ? t("parent.goalFromLists.needsRecordingFirst") : t("parent.goalFromLists.useWordsLevel")}</span>;
}
