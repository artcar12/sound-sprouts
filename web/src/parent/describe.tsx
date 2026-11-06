import type { ChildSettings, Position, Reference, ReviewRef } from "../api/types";
import { formatAge } from "../reference";
import { ReviewBadge } from "../ui";

/** How targets, settings and norms read in parent mode. */

const POSITION_TEXT: Record<Position, string> = {
  initial: "at the start",
  medial: "in the middle",
  final: "at the end",
};

export const POSITION_LABEL: Record<Position, string> = {
  initial: "At the start of words",
  medial: "In the middle of words",
  final: "At the end of words",
};

type TargetLike = {
  kind: "pattern" | "sound" | "sound_position";
  process_id?: string | null;
  phoneme_id?: string | null;
  process?: ReviewRef | null;
  phoneme?: ReviewRef | null;
  position?: Position | null;
  in_cluster?: boolean | null;
};

export function targetTitle(reference: Reference, t: TargetLike): string {
  if (t.kind === "pattern") {
    const id = t.process?.id ?? t.process_id ?? "";
    return reference.processes[id]?.name ?? t.process?.name ?? id;
  }
  const pid = t.phoneme?.id ?? t.phoneme_id ?? "";
  const sound = reference.phonemes[pid] ? `/${reference.phonemes[pid].ipa}/` : pid;
  const where = t.kind === "sound_position" && t.position ? POSITION_TEXT[t.position] : "anywhere in the word";
  const cluster = t.in_cluster === true ? ", in clusters" : t.in_cluster === false ? ", not in clusters" : "";
  return `${sound} ${where}${cluster}`;
}

/** The developmental norm behind a target, with its review label (SPEC 5.1, 5.2). */
export function NormLine({ reference, target }: { reference: Reference; target: TargetLike }) {
  if (target.kind === "pattern") {
    const p = reference.processes[target.process_id ?? target.process?.id ?? ""];
    if (!p) return null;
    return (
      <p className="norm" data-testid="norm">
        {p.elimination_age_months === null
          ? "No typical age to compare with"
          : `Usually gone by ${formatAge(p.elimination_age_months)}`}{" "}
        <ReviewBadge status={p.review.status} note={p.review.note} />
      </p>
    );
  }
  const ph = reference.phonemes[target.phoneme_id ?? target.phoneme?.id ?? ""];
  if (!ph) return null;
  return (
    <p className="norm" data-testid="norm">
      {ph.mastery_age_months === null
        ? "No typical age to compare with"
        : `Usually mastered by ${formatAge(ph.mastery_age_months)}`}{" "}
      <ReviewBadge status={ph.review.status} note={ph.review.note} />
    </p>
  );
}

const SHOW_TEXT = (v: ChildSettings["show_text"]) => (v === "optional" ? "optional" : v ? "yes" : "no");

export function SettingsList({ settings }: { settings: ChildSettings }) {
  return (
    <dl className="settings">
      <dt>Session length</dt>
      <dd>
        {settings.session_minutes[0]} to {settings.session_minutes[1]} minutes
      </dd>
      <dt>Tries per session</dt>
      <dd>
        {settings.attempt_goal[0]} to {settings.attempt_goal[1]}
      </dd>
      <dt>Reward</dt>
      <dd>every {settings.reward_every} tries</dd>
      <dt>Show words as text</dt>
      <dd>{SHOW_TEXT(settings.show_text)}</dd>
      <dt>Look</dt>
      <dd>{settings.visual_complexity}</dd>
    </dl>
  );
}
