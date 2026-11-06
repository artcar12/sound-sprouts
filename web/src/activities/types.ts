import type { ComponentType } from "react";

import type { ActivityId, AttemptIn, RoundOf } from "../api/types";

/**
 * What an activity component reports per item (SPEC 9). Kid mode (TASK-7) adds the session,
 * client_id and created_at before batching it to POST /sessions/{id}/attempts.
 */
export type AttemptEvent = Omit<AttemptIn, "client_id" | "created_at" | "activity_id" | "scorer">;

export type ActivityProps<K extends ActivityId> = {
  round: RoundOf<K>;
  onAttempt: (event: AttemptEvent) => void;
  onDone: () => void;
};

export type ActivityComponent<K extends ActivityId> = ComponentType<ActivityProps<K>>;

/** One component per backend activity id; a missing or extra id fails `tsc` (TASK-6 AC6). */
export type ActivityRegistry = { [K in ActivityId]: ActivityComponent<K> };
