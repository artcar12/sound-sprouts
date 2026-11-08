import { Listening } from "./Listening";
import { MinimalPairs } from "./MinimalPairs";
import { SayIt } from "./SayIt";
import type { ActivityRegistry } from "./types";

/**
 * The frontend half of the activity registry (SPEC 9). ActivityId is the `activity_id` tag of
 * the session rounds union in the generated schema, so when the backend registers a new round
 * builder and `make types` runs, this object stops satisfying ActivityRegistry until the new
 * activity has a component.
 */
export const activityRegistry = {
  say_it: SayIt,
  minimal_pairs: MinimalPairs,
  listening: Listening,
} satisfies ActivityRegistry;
