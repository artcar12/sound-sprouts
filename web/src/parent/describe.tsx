import type { ChildSettings, GoalPick, GoalTarget, Reference, ReviewStatus } from "../api/types";
import { formatAge, phonemeInText, soundInText } from "../reference";
import { type RefNameFn, type TFn, useText } from "../text";
import { ReviewBadge } from "../ui";

/** How targets, settings and norms read in parent mode. */

/** Anything shaped like a target: a pick, a draft target or a live target (all generated types). */
type TargetLike = Pick<GoalPick, "kind" | "process_id" | "phoneme_id" | "position" | "in_cluster"> &
  Partial<Pick<GoalTarget, "process" | "phoneme">>;

/** Review status of the process or phoneme a target is built on (SPEC 2, Clinical review). */
export function targetReview(reference: Reference, t: TargetLike): ReviewStatus {
  if (t.kind === "pattern") {
    const id = t.process?.id ?? t.process_id ?? "";
    return reference.processes[id]?.review.status ?? t.process?.review_status ?? "reviewed";
  }
  const id = t.phoneme?.id ?? t.phoneme_id ?? "";
  return reference.phonemes[id]?.review.status ?? t.phoneme?.review_status ?? "reviewed";
}

/** A target's title with its review label. */
export function TargetName({ reference, target }: { reference: Reference; target: TargetLike }) {
  const { t, refName } = useText();
  return (
    <>
      {targetTitle(t, refName, reference, target)} <ReviewBadge status={targetReview(reference, target)} />
    </>
  );
}

/**
 * The pattern's name, or the target's sound, under the active terms setting. A sound reads
 * inside a sentence, so its letters are quoted in everyday words (`soundInText`).
 */
export function targetSubject(t: TFn, refName: RefNameFn, reference: Reference, target: TargetLike): string {
  if (target.kind === "pattern") {
    const id = target.process?.id ?? target.process_id ?? "";
    const p = reference.processes[id] ?? target.process;
    return p ? refName(p) : id;
  }
  const pid = target.phoneme?.id ?? target.phoneme_id ?? "";
  if (reference.phonemes[pid]) return phonemeInText(t, reference, pid, refName);
  return target.phoneme ? soundInText(t, refName(target.phoneme)) : pid;
}

export function targetTitle(t: TFn, refName: RefNameFn, reference: Reference, target: TargetLike): string {
  if (target.kind === "pattern") return targetSubject(t, refName, reference, target);
  const sound = targetSubject(t, refName, reference, target);
  const where =
    target.kind === "sound_position" && target.position ? t(`term.where.${target.position}`) : t("term.where.anywhere");
  const cluster =
    target.in_cluster === true
      ? t("term.target.inClusters")
      : target.in_cluster === false
        ? t("term.target.notInClusters")
        : "";
  return t("term.target.sound", { sound, where, cluster });
}

/** The developmental norm behind a target, with its review label (SPEC 5.1, 5.2). */
export function NormLine({ reference, target }: { reference: Reference; target: TargetLike }) {
  const { t } = useText();
  if (target.kind === "pattern") {
    const p = reference.processes[target.process_id ?? target.process?.id ?? ""];
    if (!p) return null;
    return (
      <p className="norm" data-testid="norm">
        {p.elimination_age_months === null
          ? t("term.norm.none")
          : t("term.norm.goneBy", { age: formatAge(t, p.elimination_age_months) })}{" "}
        <ReviewBadge status={p.review.status} note={p.review.note} />
      </p>
    );
  }
  const ph = reference.phonemes[target.phoneme_id ?? target.phoneme?.id ?? ""];
  if (!ph) return null;
  return (
    <p className="norm" data-testid="norm">
      {ph.mastery_age_months === null
        ? t("term.norm.none")
        : t("term.norm.masteredBy", { age: formatAge(t, ph.mastery_age_months) })}{" "}
      <ReviewBadge status={ph.review.status} note={ph.review.note} />
    </p>
  );
}

function showText(t: TFn, v: ChildSettings["show_text"]): string {
  return v === "optional" ? t("parent.showText.optional") : v ? t("parent.showText.yes") : t("parent.showText.no");
}

export function SettingsList({ settings }: { settings: ChildSettings }) {
  const { t } = useText();
  return (
    <dl className="settings">
      <dt>{t("parent.settingsList.length")}</dt>
      <dd>{t("parent.settingsList.lengthValue", { min: settings.session_minutes[0], max: settings.session_minutes[1] })}</dd>
      <dt>{t("parent.settingsList.tries")}</dt>
      <dd>{t("parent.settingsList.triesValue", { min: settings.attempt_goal[0], max: settings.attempt_goal[1] })}</dd>
      <dt>{t("parent.settingsList.reward")}</dt>
      <dd>{t("parent.settingsList.rewardValue", { n: settings.reward_every })}</dd>
      <dt>{t("parent.settingsList.showText")}</dt>
      <dd>{showText(t, settings.show_text)}</dd>
      <dt>{t("parent.settingsList.look")}</dt>
      <dd>{t(`parent.settingsList.lookValue.${settings.visual_complexity}`)}</dd>
    </dl>
  );
}
