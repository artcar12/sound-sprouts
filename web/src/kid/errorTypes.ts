import type { ErrorChoice } from "../activities/types";
import type { Reference, Target } from "../api/types";
import type { TFn } from "../text";

/**
 * Error types for the optional second tap (SPEC 10, Scoring): the processes relevant to this
 * target first, then distortion and other. A pattern target's own process is relevant; for a
 * sound target, every process with a substitution whose `from` covers the sound (its id, place
 * or manner) is.
 */
export function errorChoices(t: TFn, reference: Reference, target: Target | undefined): ErrorChoice[] {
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
    ...ids.map((id) => ({ id, label: reference.processes[id]?.name ?? id })),
    { id: "distortion", label: t("term.errorType.distortion") },
    { id: "other", label: t("term.errorType.other") },
  ];
}

export function processNames(reference: Reference): Record<string, string> {
  return Object.fromEntries(Object.values(reference.processes).map((p) => [p.id, p.name]));
}
