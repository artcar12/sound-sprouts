import { requireSignIn } from "../api/client";
import { useText } from "../text";
import { ConfirmButton } from "../ui";
import { discardRefused, retryRefused, useSyncState } from "./outbox";

/**
 * The parent's view of practice delivery (SPEC 19.1): how many tries wait to be sent and why,
 * when tries last reached the server, and tries the server refused, with Try again and Discard.
 * Shows nothing when everything is sent. `where="kid"` is the kid-mode parent menu: no Sign in
 * button there, since signing in leaves kid mode.
 */
export function SyncStatus({ where }: { where: "parent" | "kid" }) {
  const { t } = useText();
  const s = useSyncState();
  const waiting = s.queued > 0 || s.ending > 0 || s.authNeeded;
  if (!waiting && s.refused === 0) return null;

  const why = s.authNeeded
    ? where === "kid"
      ? t("sync.signInFromParent")
      : t("sync.signIn")
    : !s.online
      ? t("sync.offline")
      : s.retrying
        ? t("sync.retrying")
        : t("sync.sending");
  const last = s.lastSyncAt ? new Date(s.lastSyncAt) : null;
  const lastText =
    last && !Number.isNaN(last.getTime())
      ? t("sync.lastSync", { time: last.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) })
      : null;

  return (
    <div className="sync-status stack" aria-label={t("sync.label")}>
      {waiting && (
        <p role="status" className="banner warn">
          {s.queued > 0 ? t("sync.waiting", { count: s.queued }) : t("sync.finishing")} {why}
          {lastText && <> {lastText}</>}
          {s.authNeeded && where === "parent" && (
            <>
              {" "}
              <button type="button" className="secondary small" onClick={requireSignIn}>
                {t("sync.signInButton")}
              </button>
            </>
          )}
        </p>
      )}
      {s.refused > 0 && (
        <div role="alert" className="banner error">
          <p>{t("sync.refused", { count: s.refused })}</p>
          <div className="row">
            <button type="button" className="secondary small" onClick={retryRefused}>
              {t("sync.refusedRetry")}
            </button>
            <ConfirmButton
              label={t("sync.refusedDiscard")}
              question={t("sync.refusedDiscardConfirm", { count: s.refused })}
              confirmLabel={t("sync.refusedDiscard")}
              onConfirm={discardRefused}
              danger="quiet"
            />
          </div>
        </div>
      )}
    </div>
  );
}
