import { type ReactNode, useState } from "react";

import { mediaUrl } from "./api/client";
import type { AgeNormFlag, Picture, ReviewRef, ReviewStatus } from "./api/types";
import { formatAge } from "./reference";
import { useDisplaySettings } from "./session";

/** Shared parent-mode building blocks. */

export function ErrorBanner({ message, onDismiss }: { message: string | null; onDismiss?: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" className="banner error">
      <span>{message}</span>
      {onDismiss && (
        <button type="button" className="link" onClick={onDismiss} aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return <p className="loading">{what}…</p>;
}

/**
 * The one label for reference data the SLP hasn't checked yet (SPEC 2, Clinical review; TASK-6
 * AC4). Every norm, process, approach default and age-norm flag in parent mode passes its
 * review status through here. Shown only when the household turns review labels on in Settings
 * (off by default, TASK-31).
 */
export function ReviewBadge({ status, note }: { status: ReviewStatus; note?: string | null | undefined }) {
  const { show_review_badges } = useDisplaySettings();
  if (!show_review_badges || status === "reviewed") return null;
  const unreviewed = status === "unreviewed";
  const title = unreviewed
    ? "Seed reference data your SLP hasn't reviewed yet. Treat it as a starting point."
    : `Changed after SLP review${note ? `: ${note}` : ""}`;
  return (
    <span className={`badge ${unreviewed ? "unreviewed" : "changed"}`} title={title}>
      {unreviewed ? "Unreviewed" : "SLP changed"}
    </span>
  );
}

/**
 * The plain-text form of ReviewBadge, for places that can only hold text (a select's options).
 * Returns a function giving " (unreviewed)" for an unreviewed entry while the household shows
 * review labels, and "" otherwise, so every text label follows the same setting (TASK-31).
 */
export function useReviewSuffix(): (status: ReviewStatus | null | undefined) => string {
  const { show_review_badges } = useDisplaySettings();
  return (status) => (show_review_badges && status === "unreviewed" ? " (unreviewed)" : "");
}

/** A reference entry's name with its review label. */
export function RefLabel({ entry }: { entry: ReviewRef | null | undefined }) {
  if (!entry) return null;
  return (
    <span className="ref">
      {entry.name} <ReviewBadge status={entry.review_status} />
    </span>
  );
}

export function FlagView({ flag, subject }: { flag: AgeNormFlag; subject: string }) {
  const norm = flag.norm === "mastery" ? "usually mastered by" : "usually gone by";
  const text =
    flag.kind === "typical_for_age"
      ? `Typical for age: ${subject} is ${norm} ${formatAge(flag.norm_age_months)}, and the child is ${formatAge(flag.child_age_months)}. Many children this age still do this.`
      : `Past the typical age: ${subject} is ${norm} ${formatAge(flag.norm_age_months)}; the child is ${formatAge(flag.child_age_months)}.`;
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
  const a11y = decorative ? { "aria-hidden": true } : { role: "img", "aria-label": picture ? label : `${label}: no picture` };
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

/** A button that asks before doing something hard to undo (archive, regenerate, delete). */
export function ConfirmButton({
  label,
  question,
  confirmLabel = "Yes",
  onConfirm,
  disabled,
  danger,
}: {
  label: string;
  question: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={danger ? "danger" : "secondary"} disabled={disabled} onClick={() => setAsking(true)}>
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
          {confirmLabel}
        </button>
        <button type="button" className="secondary" onClick={() => setAsking(false)}>
          Cancel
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
