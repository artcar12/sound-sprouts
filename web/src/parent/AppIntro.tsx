import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { useAction } from "../api/hooks";
import { useSession } from "../session";
import { useText } from "../text";
import { ErrorBanner } from "../ui";

/** The intro's steps, in order (SPEC 18, TASK-50). */
export const INTRO_STEPS = ["welcome", "children", "childPage", "words", "settings", "kid", "gate"] as const;
type Step = (typeof INTRO_STEPS)[number];

/**
 * The app intro (TASK-50): a short step-by-step tour of parent mode, kid mode and the Grown-ups
 * gate, shown by ParentLayout while the signed-in user's `intro_seen` is false (their first
 * sign-in, or after Settings' Show the intro again). A modal dialog over the page: the layout
 * behind it is inert, focus moves to the step's heading, and Escape skips. Finishing or
 * skipping saves `intro_seen: true` on the server; a failed save keeps it open with the error.
 * ParentLayout puts focus back where it was when the dialog closes.
 */
export function AppIntro() {
  const { setIntroSeen } = useSession();
  const { t } = useText();
  const [index, setIndex] = useState(0);
  const close = useAction(() => setIntroSeen(true));
  const heading = useRef<HTMLHeadingElement>(null);
  const step = INTRO_STEPS[index] as Step;
  const last = index === INTRO_STEPS.length - 1;

  useEffect(() => heading.current?.focus(), [index]);

  const { title, body } = stepText(step, t);
  const end = () => {
    if (!close.busy) void close.run();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      end();
    }
  };

  return (
    <div className="intro-backdrop">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("parent.intro.label")}
        aria-describedby="intro-body"
        className="intro stack"
        onKeyDown={onKeyDown}
      >
        <p className="hint intro-progress">{t("parent.intro.progress", { step: index + 1, total: INTRO_STEPS.length })}</p>
        <h2 id="intro-title" ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <p id="intro-body">{body}</p>
        <ol className="intro-dots" aria-hidden="true">
          {INTRO_STEPS.map((s, i) => (
            <li key={s} className={i === index ? "current" : undefined} />
          ))}
        </ol>
        <ErrorBanner message={close.error} onDismiss={close.clearError} />
        <div className="intro-actions">
          {index > 0 && (
            <button type="button" className="secondary" onClick={() => setIndex(index - 1)}>
              {t("parent.intro.back")}
            </button>
          )}
          <button
            type="button"
            className="primary"
            disabled={last && close.busy}
            onClick={last ? end : () => setIndex(index + 1)}
          >
            {last ? t("parent.intro.done") : t("parent.intro.next")}
          </button>
        </div>
        <button type="button" className="link intro-skip" onClick={end} disabled={close.busy}>
          {t("parent.intro.skip")}
        </button>
      </div>
    </div>
  );
}

function stepText(step: Step, t: ReturnType<typeof useText>["t"]): { title: ReactNode; body: ReactNode } {
  switch (step) {
    case "welcome":
      return {
        title: t("parent.intro.welcome.title", { app: t("common.appName") }),
        body: t("parent.intro.welcome.body"),
      };
    case "children":
      return { title: t("parent.intro.children.title"), body: t("parent.intro.children.body") };
    case "childPage":
      // Two area names are term-bearing (SPEC 3.1), so they come from the active term set.
      return {
        title: t("parent.intro.childPage.title"),
        body: t("parent.intro.childPage.body", {
          confusion: t("term.confusionLog"),
          intelligibility: t("term.intelligibility"),
        }),
      };
    case "words":
      return { title: t("parent.intro.words.title"), body: t("parent.intro.words.body") };
    case "settings":
      return { title: t("parent.intro.settings.title"), body: t("parent.intro.settings.body") };
    case "kid":
      return { title: t("parent.intro.kid.title"), body: t("parent.intro.kid.body") };
    case "gate":
      return {
        title: t("parent.intro.gate.title"),
        body: t("parent.intro.gate.body", { grownUps: t("kid.grownUps") }),
      };
  }
}
