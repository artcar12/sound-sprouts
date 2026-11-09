import { api } from "../api/client";
import { serverCode, unwrap, useAction } from "../api/hooks";
import { useServerText } from "../api/serverText";
import type { Level, Reference, Suggestion, Target } from "../api/types";
import { LEVELS } from "../reference";
import { type TFn, useText } from "../text";
import { ErrorBanner } from "../ui";
import { TargetName } from "./describe";

/**
 * Suggestions for the parent (SPEC 11, 14, TASK-13): what the scheduler or the confusion
 * analysis noticed, each with Approve and Dismiss. Nothing changes until the parent approves.
 * Used on the child page (the open ones) and in kid mode's parent menu behind the gate (the ones
 * the session's end raised). A suggestion that is no longer open shows its outcome instead of
 * the buttons, also when approving or dismissing answers 409 suggestion_stale or
 * suggestion_resolved (TASK-40).
 */
/**
 * Called with the suggestion as it now stands. `elsewhere` is true when the answer was a 409:
 * it was resolved, or stopped applying, somewhere else, so this card's action changed nothing.
 */
export type Resolved = (updated: Suggestion, elsewhere?: boolean) => void;

export function SuggestionList({
  suggestions,
  targets,
  reference,
  onResolved,
}: {
  suggestions: Suggestion[];
  targets: Target[] | undefined;
  reference: Reference;
  onResolved: Resolved;
}) {
  return (
    <ul className="list suggestions">
      {suggestions.map((s) => (
        <SuggestionItem
          key={s.id}
          suggestion={s}
          target={targets?.find((tg) => tg.id === s.target_id)}
          reference={reference}
          onResolved={onResolved}
        />
      ))}
    </ul>
  );
}

function isLevel(v: unknown): v is Level {
  return typeof v === "string" && (LEVELS as readonly string[]).includes(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** The headline for a suggestion, from the active term set. */
export function suggestionHeadline(t: TFn, s: Suggestion): string {
  const to = s.detail.to_level;
  switch (s.kind) {
    case "level_up":
      return isLevel(to) ? t("term.suggestion.levelUp", { level: t(`term.levelShort.${to}`) }) : t("term.suggestion.mastered");
    case "step_back":
      return isLevel(to) ? t("term.suggestion.stepBack", { level: t(`term.levelShort.${to}`) }) : t("term.suggestion.mastered");
    case "resolved":
      return t("term.suggestion.resolved");
    case "mention_to_slp":
      return t("term.suggestion.mentionToSlp");
  }
}

/** What a scheduler suggestion was judged on, or null. */
function judgedLine(t: TFn, s: Suggestion): string | null {
  const accuracy = num(s.detail.accuracy);
  const attempts = num(s.detail.attempts);
  if (accuracy === null || attempts === null) return null;
  const percent = `${Math.round(accuracy * 100)}%`;
  const cycle = num(s.detail.cycle);
  if (s.kind === "resolved" && cycle !== null) return t("parent.suggestions.probe", { percent, cycle });
  return t("parent.suggestions.judged", { percent, count: attempts });
}

function statusText(t: TFn, status: Suggestion["status"]): string {
  switch (status) {
    case "approved":
      return t("parent.suggestions.status.approved");
    case "dismissed":
      return t("parent.suggestions.status.dismissed");
    case "stale":
    case "open":
      return t("parent.suggestions.status.stale");
  }
}

/** The status a 409 suggestion_resolved names; stale when it names none the app knows. */
function resolvedStatus(v: unknown): Suggestion["status"] {
  return v === "approved" || v === "dismissed" ? v : "stale";
}

function SuggestionItem({
  suggestion: s,
  target,
  reference,
  onResolved,
}: {
  suggestion: Suggestion;
  target: Target | undefined;
  reference: Reference;
  onResolved: Resolved;
}) {
  const { t } = useText();
  const server = useServerText();
  const path = { params: { path: { suggestion_id: s.id } } };
  const act = useAction(async (action: "approve" | "dismiss") => {
    const call =
      action === "approve"
        ? api.POST("/api/suggestions/{suggestion_id}/approve", path)
        : api.POST("/api/suggestions/{suggestion_id}/dismiss", path);
    try {
      onResolved(await unwrap(call));
    } catch (e) {
      // Resolved elsewhere (another tab, the other screen) or no longer applying: the card shows
      // the outcome instead of its buttons, and the error says why nothing changed here.
      const coded = serverCode(e);
      if (coded?.code === "suggestion_stale") onResolved({ ...s, status: "stale" }, true);
      if (coded?.code === "suggestion_resolved") onResolved({ ...s, status: resolvedStatus(coded.params.status) }, true);
      throw e;
    }
  });
  const judged = judgedLine(t, s);
  const mention = s.kind === "mention_to_slp" && typeof s.detail.text === "string" ? s.detail : null;
  return (
    <li className="suggestion" aria-label={suggestionHeadline(t, s)}>
      <p>
        <strong>{suggestionHeadline(t, s)}</strong>
        {s.target_id !== null && (
          <>
            {" · "}
            {target ? <TargetName reference={reference} target={target} /> : t("parent.suggestions.someTarget")}
          </>
        )}
      </p>
      {judged && <p className="hint">{judged}</p>}
      {mention && (
        <p className="hint">
          {server({ code: typeof mention.code === "string" ? mention.code : null, params: (mention.params as Record<string, unknown>) ?? {} }, String(mention.text))}
        </p>
      )}
      {/* No dismiss on the banner: it would sit beside the suggestion's own Dismiss. */}
      <ErrorBanner message={act.error} />
      {s.status === "open" ? (
        <div className="row">
          <button type="button" className="primary small" disabled={act.busy} onClick={() => void act.run("approve")}>
            {s.kind === "mention_to_slp" ? t("parent.suggestions.noted") : t("parent.suggestions.approve")}
          </button>
          <button type="button" className="secondary small" disabled={act.busy} onClick={() => void act.run("dismiss")}>
            {t("parent.suggestions.dismiss")}
          </button>
        </div>
      ) : (
        <p className="hint">{statusText(t, s.status)}</p>
      )}
    </li>
  );
}
