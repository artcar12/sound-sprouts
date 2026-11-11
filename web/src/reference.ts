import type {
  AgeDefaultBand,
  Child,
  ChildSettings,
  GoalPick,
  GoalTarget,
  Level,
  Phoneme,
  Position,
  Reference,
  TargetKind,
} from "./api/types";
import type { Named, RefNameFn, Terms, TFn } from "./text";

/** Display helpers over the reference data (GET /api/reference). */

export const LEVELS: readonly Level[] = ["isolation", "syllable", "word", "phrase", "sentence"];
export const POSITIONS: readonly Position[] = ["initial", "medial", "final"];

export const TARGET_KINDS: readonly TargetKind[] = ["pattern", "sound", "sound_position"];
/**
 * Activity ids with a display name (`term.activity.*`). May be wider than the round union: the
 * planner may name an activity of the approach that has no round builder yet.
 */
export const ACTIVITY_NAMES = ["say_it", "minimal_pairs", "listening"] as const;
export type ActivityName = (typeof ACTIVITY_NAMES)[number];
export const isActivityName = (id: string): id is ActivityName => (ACTIVITY_NAMES as readonly string[]).includes(id);

/**
 * Scheduler ids and their config keys (each scheduler's Config in app/engine/schedulers/), each with a display
 * name (`term.scheduler.*`, `term.schedulerConfig.*`). The server validates approach configs at
 * startup, so an unknown id or key only shows if the two lists drift; it then shows as written.
 */
export const SCHEDULER_IDS = ["accuracy", "time_based"] as const;
export type SchedulerId = (typeof SCHEDULER_IDS)[number];
export const isSchedulerId = (id: string): id is SchedulerId => (SCHEDULER_IDS as readonly string[]).includes(id);
export const SCHEDULER_CONFIG_KEYS = [
  "threshold",
  "window_attempts",
  "step_back_threshold",
  "close_weight",
  "rotate_every_sessions",
  "probe_attempts",
  "resolved_threshold",
] as const;
export type SchedulerConfigKey = (typeof SCHEDULER_CONFIG_KEYS)[number];
export const isSchedulerConfigKey = (k: string): k is SchedulerConfigKey =>
  (SCHEDULER_CONFIG_KEYS as readonly string[]).includes(k);

/** Scheduler config values that are fractions of tries (0.8 = 80% right). */
const FRACTION_CONFIG_KEYS: ReadonlySet<SchedulerConfigKey> = new Set([
  "threshold",
  "step_back_threshold",
  "resolved_threshold",
  "close_weight",
]);

/**
 * A scheduler config value as a parent reads it (TASK-34.3): in everyday words a fraction shows
 * as a whole percentage (0.8 as "80%"); clinical terms show the value as configured.
 */
export function schedulerConfigValue(key: SchedulerConfigKey, value: unknown, terms: Terms): string {
  if (terms === "plain" && FRACTION_CONFIG_KEYS.has(key) && typeof value === "number") {
    return `${Math.round(value * 100)}%`;
  }
  return String(value);
}

/**
 * A scheduler's headline rate for the approach summary (TASK-57): in everyday words a rough
 * "8 in 10", in clinical terms a whole percentage. The exact value sits behind a detail.
 */
export function schedulerRate(value: number, terms: Terms): string {
  return terms === "plain" ? `${Math.round(value * 10)} in 10` : `${Math.round(value * 100)}%`;
}

/** Levels some activity in the approach can run (SPEC 9): the only levels a target may sit at. */
export function supportedLevels(reference: Reference, approachId: string): Level[] {
  const approach = reference.approaches[approachId];
  if (!approach) return [];
  const levels = new Set<Level>();
  for (const id of approach.activities) {
    for (const l of reference.activities[id]?.levels ?? []) levels.add(l);
  }
  return LEVELS.filter((l) => levels.has(l));
}

/** "4 years 2 months" from months. */
export function formatAge(t: TFn, months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const years = t("common.age.years", { count: y });
  if (m === 0) return years;
  return t("common.age.yearsMonths", { years, months: t("common.age.months", { count: m }) });
}

/** Age in whole months on `today` (the server computes the real one; this is for previews). */
export function ageInMonths(dob: string, today: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let months = (today.getFullYear() - y) * 12 + (today.getMonth() + 1 - mo);
  if (today.getDate() < d) months -= 1;
  return months;
}

/** The age band for an age, from age_defaults.yaml order (last band is open-ended). */
export function bandFor(bands: AgeDefaultBand[], months: number): AgeDefaultBand | undefined {
  return bands.find((b) => b.max_age_months === null || months <= b.max_age_months);
}

export function bandLabel(t: TFn, bands: AgeDefaultBand[], band: AgeDefaultBand): string {
  const i = bands.indexOf(band);
  const prev = i > 0 ? bands[i - 1] : undefined;
  const from = prev?.max_age_months != null ? prev.max_age_months + 1 : null;
  if (band.max_age_months === null) {
    return from === null ? t("common.band.allAges") : t("common.band.andUp", { age: formatAge(t, from) });
  }
  if (from === null) return t("common.band.under", { age: formatAge(t, band.max_age_months + 1) });
  return t("common.band.range", { from: formatAge(t, from), to: formatAge(t, band.max_age_months) });
}

/** Which band these settings equal, if any (to name the band an automatic move came from). */
export function matchBand(
  bands: AgeDefaultBand[],
  settings: ChildSettings,
): AgeDefaultBand | undefined {
  return bands.find((b) => sameSettings(b, settings));
}

export function sameSettings(a: ChildSettings, b: ChildSettings): boolean {
  return (
    a.session_minutes[0] === b.session_minutes[0] &&
    a.session_minutes[1] === b.session_minutes[1] &&
    a.attempt_goal[0] === b.attempt_goal[0] &&
    a.attempt_goal[1] === b.attempt_goal[1] &&
    a.show_text === b.show_text &&
    a.reward_every === b.reward_every &&
    a.listening_items === b.listening_items &&
    a.visual_complexity === b.visual_complexity
  );
}

export function settingsFromBand(band: AgeDefaultBand): ChildSettings {
  return {
    session_minutes: [...band.session_minutes],
    attempt_goal: [...band.attempt_goal],
    show_text: band.show_text,
    reward_every: band.reward_every,
    listening_items: band.listening_items,
    visual_complexity: band.visual_complexity,
  };
}

export function currentBand(reference: Reference, child: Child): AgeDefaultBand | undefined {
  return bandFor(reference.age_defaults, child.age_months);
}

/** A phoneme in both forms: clinical /ipa/, plain `plain_name` (vowels have none and show /ipa/). */
export function phonemeNamed(p: Phoneme): Named {
  return { name: `/${p.ipa}/`, plain_name: p.plain_name };
}

/** A phoneme's name under the active terms setting (pass `refName` from useText or useRefName). */
export function phonemeName(reference: Reference, id: string | null | undefined, refName: RefNameFn): string {
  if (!id) return "";
  const p = reference.phonemes[id];
  return p ? refName(phonemeNamed(p)) : id;
}

/**
 * A sound name inside a sentence (TASK-34.3): in everyday words the letters are quoted, so
 * "Record “s” on its own" and "“th” (as in thin) at the start" read clearly. Clinical names are
 * already marked (/s/) and stay as they are, as do plain names that aren't letters (a vowel's /i/).
 */
export function soundInText(t: TFn, name: string): string {
  const m = /^([a-z]+)(.*)$/.exec(name);
  if (!m) return name;
  return t("term.soundInText", { sound: m[1] ?? "" }) + (m[2] ?? "");
}

/** `phonemeName` for use inside a sentence (see `soundInText`). */
export function phonemeInText(t: TFn, reference: Reference, id: string | null | undefined, refName: RefNameFn): string {
  const name = phonemeName(reference, id, refName);
  return name ? soundInText(t, name) : name;
}

/** A sound in a select: "th (as in thin)" in everyday words, "/θ/ (th voiceless)" in clinical terms. */
export function soundChoice(p: Phoneme, terms: Terms, refName: RefNameFn): string {
  const name = refName(phonemeNamed(p));
  return terms === "clinical" ? `${name} (${p.id.replace(/_/g, " ")})` : name;
}

export function wordLabel(id: string): string {
  // Seed word ids are the word; household words are hw:<n> and arrive with their text elsewhere.
  return id.replace(/_/g, " ");
}

/** Anything shaped like a target: a pick, a draft target or a live target (all generated types). */
export type TargetLike = Pick<GoalPick, "kind" | "process_id" | "phoneme_id" | "position" | "in_cluster"> &
  Partial<Pick<GoalTarget, "process" | "phoneme">>;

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
