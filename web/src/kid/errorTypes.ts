import type { ErrorChoice } from "../activities/types";
import type { Reference, Target } from "../api/types";
import { phonemeInText } from "../reference";
import type { RefNameFn, Terms, TFn } from "../text";

/** What the error-type labels need from the active text (useText()). */
export type ErrorText = { t: TFn; refName: RefNameFn; terms: Terms };

type Process = Reference["processes"][string];

/**
 * A process as the "What did you hear?" panel names it (SPEC 10, TASK-34.3). Clinical terms
 * show the process name. Everyday words say what you would hear: for a sound target, when the
 * process has a substitution for exactly that sound (and turns it into a consonant or drops it),
 * a line built from it ("Says “t” for “s”"); otherwise the process's `plain_heard`.
 */
function heardLabel(text: ErrorText, reference: Reference, p: Process, target: Target | undefined): string {
  const { t, refName, terms } = text;
  if (terms === "clinical") return refName(p);
  const sound = target?.phoneme?.id;
  const sub = sound ? p.substitutions.find((s) => s.from === sound) : undefined;
  if (sub && sound) {
    const from = phonemeInText(t, reference, sound, refName);
    if (sub.to === null) {
      return sub.in_cluster === true ? t("activity.heardDropBlend", { from }) : t("activity.heardDrop", { from });
    }
    if (reference.phonemes[sub.to]?.kind === "consonant") {
      return t("activity.heardSwap", { from, to: phonemeInText(t, reference, sub.to, refName) });
    }
  }
  return p.plain_heard;
}

/**
 * Error types for the optional second tap (SPEC 10, Scoring): the processes relevant to this
 * target first, then distortion and other. A pattern target's own process is relevant; for a
 * sound target, every process with a substitution whose `from` covers the sound (its id, place
 * or manner) is.
 */
export function errorChoices(text: ErrorText, reference: Reference, target: Target | undefined): ErrorChoice[] {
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
export function processNames(text: ErrorText, reference: Reference, target: Target | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.values(reference.processes).map((p) => [p.id, heardLabel(text, reference, p, target)]),
  );
}
