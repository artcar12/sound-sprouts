import { useCallback, type ReactNode } from "react";

import { useAction } from "./api/hooks";
import type { DisplaySettings } from "./api/types";
import { useHousehold } from "./session";
import { useText } from "./text";
import { ErrorBanner } from "./ui";

/** A one-time getting-started tip that records itself once seen (SPEC 6, `walkthrough_seen`). */
export type WalkthroughStep = DisplaySettings["walkthrough_seen"][number];

export type Walkthrough = {
  /** Getting-started tips are on for this household (`walkthrough`). */
  on: boolean;
  /** This one-time tip has been seen already. */
  seen: (step: WalkthroughStep) => boolean;
  /** Record a one-time tip as seen; does nothing if it already is. Rejects with an ApiError. */
  markSeen: (step: WalkthroughStep) => Promise<void>;
  /** Turn every tip off (the Hide tips link). Rejects with an ApiError. */
  hide: () => Promise<void>;
};

/**
 * The getting-started walkthrough (TASK-32) over the household display settings: tips follow
 * the household across devices, and a change applies on every screen at once. Needs the
 * HouseholdProvider (parent mode and kid mode both sit inside it).
 */
export function useWalkthrough(): Walkthrough {
  const { display, updateDisplay } = useHousehold();
  const seenList = display.walkthrough_seen;
  const seen = useCallback((step: WalkthroughStep) => seenList.includes(step), [seenList]);
  const markSeen = useCallback(
    async (step: WalkthroughStep) => {
      if (seenList.includes(step)) return;
      await updateDisplay({ walkthrough_seen: [...seenList, step] });
    },
    [seenList, updateDisplay],
  );
  const hide = useCallback(() => updateDisplay({ walkthrough: false }), [updateDisplay]);
  return { on: display.walkthrough, seen, markSeen, hide };
}

/**
 * A getting-started tip: the line that says why a step is needed, with a Hide tips link that
 * turns every tip off. Renders nothing while tips are off. The prompt it sits under (title,
 * links) is not part of it and always shows.
 */
export function WalkthroughTip({ children, hideLabel }: { children: ReactNode; hideLabel?: string }) {
  const walkthrough = useWalkthrough();
  const hide = useAction(walkthrough.hide);
  const { t } = useText();
  if (!walkthrough.on) return null;
  return (
    <div role="note" aria-label={t("parent.walkthrough.tipAria")} className="tip">
      <p className="hint">{children}</p>
      <button type="button" className="link" onClick={() => void hide.run()} disabled={hide.busy}>
        {hideLabel ?? t("parent.walkthrough.hideTips")}
      </button>
      <ErrorBanner message={hide.error} onDismiss={hide.clearError} />
    </div>
  );
}
