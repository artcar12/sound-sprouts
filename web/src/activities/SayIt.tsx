import type { ActivityProps } from "./types";

/** Placeholder until TASK-7 builds say-it (SPEC 9.2). */
export function SayIt({ round, onDone }: ActivityProps<"say_it">) {
  return (
    <section className="activity-stub">
      <p>Say it: {round.items.length} words. Practice screens arrive with kid mode.</p>
      <button type="button" onClick={onDone}>
        Done
      </button>
    </section>
  );
}
