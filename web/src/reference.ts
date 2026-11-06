import type {
  AgeDefaultBand,
  Child,
  ChildSettings,
  Level,
  Position,
  Reference,
  TargetKind,
} from "./api/types";

/** Display helpers over the reference data (GET /api/reference). */

export const LEVELS: readonly Level[] = ["isolation", "syllable", "word", "phrase", "sentence"];
export const POSITIONS: readonly Position[] = ["initial", "medial", "final"];

export const KIND_LABEL: Record<TargetKind, string> = {
  pattern: "A pattern (phonological process)",
  sound: "A sound, anywhere in the word",
  sound_position: "A sound at one position",
};

export const LEVEL_LABEL: Record<Level, string> = {
  isolation: "Isolation (the sound alone)",
  syllable: "Syllable",
  word: "Word",
  phrase: "Phrase",
  sentence: "Sentence",
};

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
export function formatAge(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const years = y === 1 ? "1 year" : `${y} years`;
  if (m === 0) return years;
  return `${years} ${m === 1 ? "1 month" : `${m} months`}`;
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

export function bandLabel(bands: AgeDefaultBand[], band: AgeDefaultBand): string {
  const i = bands.indexOf(band);
  const prev = i > 0 ? bands[i - 1] : undefined;
  const from = prev?.max_age_months != null ? prev.max_age_months + 1 : null;
  if (band.max_age_months === null) return from === null ? "all ages" : `${formatAge(from)} and up`;
  if (from === null) return `under ${formatAge(band.max_age_months + 1)}`;
  return `${formatAge(from)} to ${formatAge(band.max_age_months)}`;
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
    a.visual_complexity === b.visual_complexity
  );
}

export function settingsFromBand(band: AgeDefaultBand): ChildSettings {
  return {
    session_minutes: [...band.session_minutes],
    attempt_goal: [...band.attempt_goal],
    show_text: band.show_text,
    reward_every: band.reward_every,
    visual_complexity: band.visual_complexity,
  };
}

export function currentBand(reference: Reference, child: Child): AgeDefaultBand | undefined {
  return bandFor(reference.age_defaults, child.age_months);
}

export function phonemeName(reference: Reference, id: string | null | undefined): string {
  if (!id) return "";
  const p = reference.phonemes[id];
  return p ? `/${p.ipa}/` : id;
}

export function wordLabel(id: string): string {
  // Seed word ids are the word; household words are hw:<n> and arrive with their text elsewhere.
  return id.replace(/_/g, " ");
}
