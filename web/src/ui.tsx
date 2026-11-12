import { type ReactNode, useState } from "react";

import { mediaUrl } from "./api/client";
import type { AgeNormFlag, Picture, ReviewRef, ReviewStatus } from "./api/types";
import { formatAge } from "./reference";
import { useDisplaySettings } from "./session";
import { useRefName, useText } from "./text";

/** Shared parent-mode building blocks. */

export function ErrorBanner({ message, onDismiss }: { message: string | null; onDismiss?: () => void }) {
  const { t } = useText();
  if (!message) return null;
  return (
    <div role="alert" className="banner error">
      <span>{message}</span>
      {onDismiss && (
        <button type="button" className="link" onClick={onDismiss} aria-label={t("common.dismiss")}>
          ✕
        </button>
      )}
    </div>
  );
}

export function Loading({ what }: { what?: string }) {
  const { t } = useText();
  return <p className="loading">{t("common.ellipsis", { what: what ?? t("common.loading") })}</p>;
}

/**
 * The one label for reference data the SLP hasn't checked yet (SPEC 2, Clinical review; TASK-6
 * AC4). Every norm, process, approach default and age-norm flag in parent mode passes its
 * review status through here. Shown only when the household turns review labels on in Settings
 * (off by default, TASK-31).
 *
 * `spaced` puts a space before the badge, inside the same condition, so a label followed by a
 * hidden badge leaves no stray space before the punctuation after it (TASK-85).
 */
export function ReviewBadge({
  status,
  note,
  spaced = false,
}: {
  status: ReviewStatus;
  note?: string | null | undefined;
  spaced?: boolean;
}) {
  const { show_review_badges } = useDisplaySettings();
  const { t } = useText();
  if (!show_review_badges || status === "reviewed") return null;
  const unreviewed = status === "unreviewed";
  const title = unreviewed
    ? t("review.unreviewedTitle")
    : note
      ? t("review.changedTitleNote", { note })
      : t("review.changedTitle");
  const badge = (
    <span className={`badge ${unreviewed ? "unreviewed" : "changed"}`} title={title}>
      {unreviewed ? t("review.unreviewed") : t("review.changed")}
    </span>
  );
  return spaced ? <>{" "}{badge}</> : badge;
}

/**
 * The plain-text form of ReviewBadge, for places that can only hold text (a select's options).
 * Returns a function giving " (unreviewed)" for an unreviewed entry while the household shows
 * review labels, and "" otherwise, so every text label follows the same setting (TASK-31).
 */
export function useReviewSuffix(): (status: ReviewStatus | null | undefined) => string {
  const { show_review_badges } = useDisplaySettings();
  const { t } = useText();
  return (status) => (show_review_badges && status === "unreviewed" ? t("review.suffix") : "");
}

/** A reference entry's name with its review label. */
export function RefLabel({ entry }: { entry: ReviewRef | null | undefined }) {
  const refName = useRefName();
  if (!entry) return null;
  return (
    <span className="ref">
      {refName(entry)}
      <ReviewBadge status={entry.review_status} spaced />
    </span>
  );
}

export function FlagView({ flag, subject }: { flag: AgeNormFlag; subject: string }) {
  const { t } = useText();
  const text = t(`term.flag.${flag.kind}`, {
    subject,
    norm: t(`term.flag.${flag.norm}`),
    normAge: formatAge(t, flag.norm_age_months),
    childAge: formatAge(t, flag.child_age_months),
  });
  return (
    <p className={`flag ${flag.kind}`}>
      {text} <ReviewBadge status={flag.review_status} note={flag.review_note} />
    </p>
  );
}

/** A word's picture. `decorative` when the word's text is right beside it (no double reading). */
export function PictureView({
  picture,
  label,
  size = "md",
  decorative = false,
}: {
  picture: Picture | null | undefined;
  label: string;
  size?: "sm" | "md" | "lg" | "xl";
  decorative?: boolean;
}) {
  const { t } = useText();
  const a11y = decorative
    ? { "aria-hidden": true }
    : { role: "img", "aria-label": picture ? label : t("picture.missing", { label }) };
  if (!picture) {
    return (
      <span className={`pic pic-${size} pic-missing`} {...a11y}>
        ?
      </span>
    );
  }
  if (picture.kind === "emoji") {
    return (
      <span className={`pic pic-${size}`} {...a11y}>
        {picture.value}
      </span>
    );
  }
  return <img className={`pic pic-${size}`} src={mediaUrl(picture.value)} alt={decorative ? "" : label} />;
}

/**
 * A button that asks before doing something hard to undo (archive, regenerate, delete).
 * `danger` marks a destructive action: "quiet" is an outline button for per-row deletes and the
 * like, "solid" a filled red one kept for the weightiest (Remove child). Either way the confirm
 * step's own button is solid red (TASK-84).
 */
export function ConfirmButton({
  label,
  question,
  confirmLabel,
  onConfirm,
  disabled,
  danger,
}: {
  label: string;
  question: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  disabled?: boolean;
  danger?: "quiet" | "solid";
}) {
  const { t } = useText();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    const className = danger === "solid" ? "danger" : danger === "quiet" ? "danger-quiet" : "secondary";
    return (
      <button type="button" className={className} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <div className="confirm" role="group" aria-label={label}>
      <p>{question}</p>
      <div className="row">
        <button
          type="button"
          className={danger ? "danger" : "primary"}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {confirmLabel ?? t("common.yes")}
        </button>
        <button type="button" className="secondary" onClick={() => setAsking(false)}>
          {t("common.cancel")}
        </button>
      </div>
    </div>
  );
}

export function splitList(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
