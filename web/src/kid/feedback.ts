import type { AttemptIn } from "../api/types";

/**
 * Child-facing feedback (SPEC 10, Scoring): praise or neutral encouragement only. No word of
 * failure ever shows, and no sound plays for any result (kid mode plays sound only when a model
 * is tapped). `FEEDBACK_BANNED` is what the tests check every message against.
 */

export type Result = NonNullable<AttemptIn["result"]>;

const PRAISE = ["Great job!", "You did it!", "Super saying!", "Wonderful!", "Brilliant!"];
const ENCOURAGE: Record<Exclude<Result, "correct">, string[]> = {
  close: ["Nice try! Let's say it again."],
  not_yet: ["Good try! Let's say it again."],
};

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

export function feedbackFor(result: Result, n = 0): string {
  const list = result === "correct" ? PRAISE : ENCOURAGE[result];
  return list[n % list.length] ?? "Great job!";
}

/** Every message kid mode can show a child after a score (for the tests). */
export function allFeedback(): string[] {
  return [...PRAISE, ...ENCOURAGE.close, ...ENCOURAGE.not_yet];
}
