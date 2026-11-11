import type { Level } from "./api/types";
import { recordPath } from "./parent/soundModels";
import { LEVELS } from "./reference";

/**
 * The setup step that keeps practice from running (TASK-63), worked out from the planner's
 * coded skips (GET /practice-check on the child page, Start's 409 in kid mode) and, on the child
 * page, the goals' next step (TASK-32). Null when nothing is known to block practice: then Start
 * practice shows and the server decides.
 */
export type SetupStep =
  | { step: "makeGoal" }
  | { step: "approveDraft"; goalId: number }
  | { step: "addRecording"; sound: string; level: Level }
  | { step: "addPicture" };

/** A planner skip as the server sends it; only `code` and `params` are read here. */
export type CodedSkip = { code?: unknown; params?: unknown };

const PICTURE_CODES = new Set(["no_picturable_words", "no_pair_pictures"]);

/** The first fixable step among a plan's skips, goals first (nothing else runs without one). */
export function setupStepOf(skipped: readonly CodedSkip[]): SetupStep | null {
  if (skipped.some((s) => s.code === "no_active_targets")) return { step: "makeGoal" };
  for (const s of skipped) {
    if (s.code !== "needs_recording") continue;
    const params = (s.params ?? {}) as { level?: unknown; sounds?: unknown };
    const level = LEVELS.find((l) => l === params.level);
    const sound = Array.isArray(params.sounds) && typeof params.sounds[0] === "string" ? params.sounds[0] : null;
    // A pattern with no sound to record can't be fixed by recording (TASK-42): not named here.
    if (level && sound) return { step: "addRecording", sound, level };
  }
  if (skipped.some((s) => PICTURE_CODES.has(String(s.code)))) return { step: "addPicture" };
  return null;
}

/** Where a step is fixed. Goal steps go to the child page in kid mode (its next-step panel). */
export function setupPath(childId: number, step: SetupStep): string {
  switch (step.step) {
    case "makeGoal":
      return `/parent/children/${childId}/goals/new`;
    case "approveDraft":
      return `/parent/goals/${step.goalId}`;
    case "addRecording":
      return recordPath(step.sound, step.level);
    case "addPicture":
      // Missing pictures is the first section of Words & pictures.
      return "/parent/words";
  }
}
