import type { ActivityProps } from "./types";

/** Placeholder until TASK-7 builds minimal pairs (SPEC 9.1). */
export function MinimalPairs({ round, onDone }: ActivityProps<"minimal_pairs">) {
  return (
    <section className="activity-stub">
      <p>Minimal pairs: {round.items.length} pairs. Practice screens arrive with kid mode.</p>
      <button type="button" onClick={onDone}>
        Done
      </button>
    </section>
  );
}
