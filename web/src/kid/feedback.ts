import type { AttemptIn } from "../api/types";
import { defaultText, type TListFn } from "../text";

/**
 * Child-facing feedback (SPEC 10, Scoring): praise or neutral encouragement only. No word of
 * failure ever shows, and no sound plays for any result (kid mode plays sound only when a model
 * is tapped). The lines live in the text dictionary (kid.feedback.*); `FEEDBACK_BANNED` is what
 * the tests check every one of them against, in every set.
 */

export type Result = NonNullable<AttemptIn["result"]>;

export const FEEDBACK_BANNED = [
  "wrong",
  "no",
  "not",
  "incorrect",
  "fail",
  "bad",
  "oops",
  "uh oh",
  "mistake",
  "try harder",
  "nope",
  "missed",
  "error",
];

function linesFor(tList: TListFn, result: Result): readonly string[] {
  if (result === "correct") return tList("kid.feedback.praise");
  if (result === "close") return tList("kid.feedback.close");
  return tList("kid.feedback.not_yet");
}

export function feedbackFor(tList: TListFn, result: Result, n = 0): string {
  const list = linesFor(tList, result);
  return list[n % list.length] ?? tList("kid.feedback.praise")[0] ?? "";
}

/** Every message kid mode can show a child after a score (for the tests). */
export function allFeedback(tList: TListFn = defaultText.tList): string[] {
  return [...linesFor(tList, "correct"), ...linesFor(tList, "close"), ...linesFor(tList, "not_yet")];
}
