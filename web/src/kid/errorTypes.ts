import type { ErrorChoice } from "../activities/types";
import type { Position, Reference, Target } from "../api/types";
import { phonemeInText } from "../reference";
import { either, type RefNameFn, type Terms, type TFn } from "../text";

/** What the error-type labels need from the active text (useText()). */
export type LabelText = { t: TFn; refName: RefNameFn; terms: Terms };

type Process = Reference["processes"][string];

/**
 * A process as the "What did you hear?" panel names it (SPEC 10, TASK-34.3). Clinical terms
 * show the process name. Everyday words say what you would hear: for a sound target, the
 * process's substitutions for exactly that sound that turn it into a consonant or drop it. All
 * swaps give one line naming every sound it becomes ("Says “w” or “y” for “l”"); all drops of
 * one kind give the drop line; anything else (none, or swaps mixed with drops) the process's
 * `plain_heard`. When every substitution in the line is limited to the same positions, the line
 * keeps them ("Says “z” for “s” at the start"), so a process that only acts at the start isn't
 * picked for a swap heard at the end (TASK-42, builder decision on the owner's behalf).
 */
function heardLabel(text: LabelText, reference: Reference, p: Process, target: Target | undefined): string {
  const { t, refName, terms } = text;
  if (terms === "clinical") return refName(p);
  const sound = target?.phoneme?.id;
  if (!sound) return p.plain_heard;
  const subs = p.substitutions.filter(
    (s) => s.from === sound && (s.to === null || reference.phonemes[s.to]?.kind === "consonant"),
  );
  const from = () => phonemeInText(t, reference, sound, refName);
  const at = (line: string) => {
    const where = sharedPositions(subs);
    return where ? t("activity.heardAt", { heard: line, where: either(t, where.map((p) => t(`term.where.${p}`))) }) : line;
  };
  const swaps = [...new Set(subs.flatMap((s) => (s.to === null ? [] : [s.to])))];
  if (subs.length > 0 && swaps.length > 0 && subs.every((s) => s.to !== null)) {
    const to = either(t, swaps.map((id) => phonemeInText(t, reference, id, refName)));
    return at(t("activity.heardSwap", { from: from(), to }));
  }
  const blend = new Set(subs.map((s) => s.in_cluster === true));
  if (subs.length > 0 && swaps.length === 0 && blend.size === 1) {
    return at(blend.has(true) ? t("activity.heardDropBlend", { from: from() }) : t("activity.heardDrop", { from: from() }));
  }
  return p.plain_heard;
}

const POSITION_ORDER: readonly Position[] = ["initial", "medial", "final"];

/** The positions every substitution is limited to, when they all share one limit; else null. */
function sharedPositions(subs: Process["substitutions"]): Position[] | null {
  const sets = subs.map((s) => POSITION_ORDER.filter((p) => s.positions?.includes(p)));
  const first = sets[0];
  if (!first || first.length === 0) return null;
  return sets.every((set) => set.length === first.length && set.every((p, i) => p === first[i])) ? first : null;
}

/**
 * Error types for the optional second tap (SPEC 10, Scoring): the processes relevant to this
 * target first, then distortion and other. A pattern target's own process is relevant; for a
 * sound target, every process with a substitution whose `from` covers the sound (its id, place
 * or manner) is.
 */
export function errorChoices(text: LabelText, reference: Reference, target: Target | undefined): ErrorChoice[] {
  const { t } = text;
  const ids: string[] = [];
  if (target?.process) ids.push(target.process.id);
  const phoneme = target?.phoneme ? reference.phonemes[target.phoneme.id] : undefined;
  if (phoneme) {
    for (const p of Object.values(reference.processes)) {
      const covers = p.substitutions.some(
        (s) => s.from === phoneme.id || s.from === phoneme.place || s.from === phoneme.manner,
      );
      if (covers && !ids.includes(p.id)) ids.push(p.id);
    }
  }
  return [
    ...ids.map((id) => {
      const p = reference.processes[id];
      return { id, label: p ? heardLabel(text, reference, p, target) : id };
    }),
    { id: "distortion", label: t("term.errorType.distortion") },
    { id: "other", label: t("term.errorType.other") },
  ];
}

/** Every process's panel label for this target (a word pair's own process, SPEC 9.1). */
export function processNames(text: LabelText, reference: Reference, target: Target | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.values(reference.processes).map((p) => [p.id, heardLabel(text, reference, p, target)]),
  );
}
