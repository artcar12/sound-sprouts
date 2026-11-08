import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, expectTypeOf, it } from "vitest";

import type { ActivityId } from "../api/types";
import { Listening } from "./Listening";
import { MinimalPairs } from "./MinimalPairs";
import { activityRegistry } from "./registry";
import { SayIt } from "./SayIt";
import type { ActivityComponent, ActivityRegistry } from "./types";

describe("activity registry", () => {
  it("has a component for every activity id in the generated rounds union", () => {
    // Type-level: the registry's keys are exactly the schema's activity ids (checked by tsc).
    expectTypeOf<keyof typeof activityRegistry>().toEqualTypeOf<ActivityId>();
    expectTypeOf(activityRegistry.say_it).toExtend<ActivityComponent<"say_it">>();
    // Run-time: the same set as the backend's activity classes (`id = "..."` in app/engine/activities).
    const dir = join(__dirname, "../../../app/engine/activities");
    const backendIds = readdirSync(dir)
      .filter((f) => f.endsWith(".py"))
      .flatMap((f) => [...readFileSync(join(dir, f), "utf8").matchAll(/^\s+id = "([a-z_]+)"$/gm)].map((m) => m[1]));
    expect(backendIds.length).toBeGreaterThan(0);
    expect(Object.keys(activityRegistry).sort()).toEqual(backendIds.sort());
  });

  it("refuses a registry with a missing or mistyped activity at compile time", () => {
    // @ts-expect-error listening has no component: a backend activity without a React one
    const missing = { say_it: SayIt, minimal_pairs: MinimalPairs } satisfies ActivityRegistry;
    // @ts-expect-error a component typed for another activity's round
    const swapped = { say_it: SayIt, minimal_pairs: MinimalPairs, listening: SayIt } satisfies ActivityRegistry;
    // @ts-expect-error an activity id the backend doesn't have
    const extra = { say_it: SayIt, minimal_pairs: MinimalPairs, listening: Listening, juggling: SayIt } satisfies ActivityRegistry;
    expect([missing, swapped, extra]).toHaveLength(3);
  });
});
