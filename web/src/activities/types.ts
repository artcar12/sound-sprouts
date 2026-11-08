import type { ComponentType } from "react";

import type { ActivityId, AttemptIn, ChildSettings, RoundOf } from "../api/types";

/**
 * What an activity component reports per item (SPEC 9). Kid mode (TASK-7) adds the session,
 * client_id and created_at before batching it to POST /sessions/{id}/attempts.
 */
export type AttemptEvent = Omit<AttemptIn, "client_id" | "created_at" | "activity_id" | "scorer">;

/** An error type the parent can pick on the optional second tap (SPEC 10, Scoring). */
export type ErrorChoice = { id: string; label: string };

/** What kid mode gives every activity besides its round. */
export type ActivityEnv = {
  showText: ChildSettings["show_text"];
  /** This round's target: relevant processes first, then distortion and other. */
  errorChoices: ErrorChoice[];
  /** Display names of every process, for an item's own process (a minimal pair's). */
  processNames: Record<string, string>;
  /** How long the optional error-type second tap waits before it logs without one. */
  secondTapMs?: number;
  /**
   * The next second tap says it is optional and waits instead of timing out: on for the
   * session started while the kid-mode scoring tips showed, until a panel has shown it (TASK-32.2).
   */
  secondTapTip?: boolean;
  /** A second tap has shown that hint; kid mode turns `secondTapTip` off. */
  onSecondTapTip?: () => void;
  /** How long child-facing feedback shows before the next item. */
  feedbackMs?: number;
  /** Listening: the pause after each word before the next one plays. */
  listenGapMs?: number;
};

export type ActivityProps<K extends ActivityId> = {
  round: RoundOf<K>;
  env: ActivityEnv;
  onAttempt: (event: AttemptEvent) => void;
  /**
   * An item finished showing its result (feedback, or the minimal-pairs mismatch picture).
   * Kid mode ends the session here when the attempt goal or time limit was reached, so the
   * child always sees the response to their last try.
   */
  onItemEnd: () => void;
  onDone: () => void;
};

export type ActivityComponent<K extends ActivityId> = ComponentType<ActivityProps<K>>;

/** One component per backend activity id; a missing or extra id fails `tsc` (TASK-6 AC6). */
export type ActivityRegistry = { [K in ActivityId]: ActivityComponent<K> };
