import { type FormEvent, useEffect, useState } from "react";

import { api } from "../api/client";
import { check, unwrap, useAction, useLoad } from "../api/hooks";
import type { AuditEvent, RedactionKind, RedactionTermIn } from "../api/types";
import { useFieldHints } from "../fieldHints";
import { navigate } from "../router";
import { forgetSessions, householdSessionsOnDevice } from "../kid/outbox";
import { useHousehold, useSession } from "../session";
import { useText } from "../text";
import { ErrorBanner, Loading } from "../ui";

/** The household redaction list (SPEC 16): stripped from pasted SLP text before anything is sent. */
export function PrivacyPage() {
  const { t } = useText();
  const { household } = useHousehold();
  const hh = { params: { path: { household_id: household.id } } };
  const terms = useLoad(() => unwrap(api.GET("/api/households/{household_id}/redaction-terms", hh)), [household.id]);
  const [rows, setRows] = useState<RedactionTermIn[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (terms.data) setRows(terms.data.map(({ kind, text }) => ({ kind, text })));
  }, [terms.data]);

  // What Save would send: trimmed, blank rows dropped. Save is held back while that matches the
  // list as last loaded or saved (TASK-86), with a reason in place of a bare disabled button.
  const clean = rows.map((r) => ({ kind: r.kind, text: r.text.trim() })).filter((r) => r.text);
  const stored = (terms.data ?? []).map(({ kind, text }) => ({ kind, text }));
  const changed = JSON.stringify(clean) !== JSON.stringify(stored);
  const blankRow = changed ? -1 : rows.findIndex((r) => !r.text.trim());
  const hints = useFieldHints({
    changes:
      !changed &&
      (blankRow >= 0
        ? t("parent.fieldHint.privacyPage.blank")
        : rows.length === 0
          ? t("parent.fieldHint.privacyPage.unchangedEmpty")
          : t("parent.fieldHint.privacyPage.unchanged")),
  });
  // Nothing listed and nothing to save: adding a name is the next step. Once the parent has
  // removed every name, saving that empty list is the next step, so Save keeps the lead.
  const empty = rows.length === 0 && !changed;

  const save = useAction(async () => {
    terms.setData(await unwrap(api.PUT("/api/households/{household_id}/redaction-terms", { ...hh, body: { terms: clean } })));
    setSaved(true);
  });

  const edit = (i: number, row: RedactionTermIn) => {
    setRows((all) => all.map((r, j) => (j === i ? row : r)));
    setSaved(false);
  };

  return (
    <div className="stack form">
      <h1>{t("parent.privacyPage.title")}</h1>
      <p>{t("parent.privacyPage.intro")}</p>
      <div role="note" className="banner info">
        {t("parent.privacyPage.note")}
      </div>
      <ErrorBanner message={terms.error} />
      {terms.loading && <Loading />}
      {!terms.loading && (
        <>
          <ul className="term-rows">
            {rows.map((r, i) => (
              <li key={i} className="term-row">
                <label>
                  {t("parent.privacyPage.kind")}
                  <select value={r.kind} onChange={(e) => edit(i, { ...r, kind: e.target.value as RedactionKind })}>
                    <option value="slp">{t("parent.privacyPage.kindSlp")}</option>
                    <option value="clinic">{t("parent.privacyPage.kindClinic")}</option>
                    <option value="school">{t("parent.privacyPage.kindSchool")}</option>
                    <option value="sibling">{t("parent.privacyPage.kindSibling")}</option>
                    <option value="other">{t("parent.privacyPage.kindOther")}</option>
                  </select>
                </label>
                <label>
                  {t("parent.privacyPage.nameOrWord")}
                  <input
                    value={r.text}
                    maxLength={200}
                    autoComplete="off"
                    onChange={(e) => edit(i, { ...r, text: e.target.value })}
                    {...(i === blankRow ? hints.input("changes") : {})}
                  />
                </label>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setRows((all) => all.filter((_, j) => j !== i));
                    setSaved(false);
                  }}
                >
                  {t("parent.privacyPage.remove")}
                </button>
              </li>
            ))}
          </ul>
          {rows.length === 0 && <p>{t("parent.privacyPage.empty")}</p>}
          <div className="row wrap">
            <button
              type="button"
              className={empty ? "primary" : "secondary"}
              onClick={() => {
                setRows((all) => [...all, { kind: all.length === 0 ? "other" : "slp", text: "" }]);
                setSaved(false);
              }}
            >
              {t("parent.privacyPage.add")}
            </button>
            <button
              type="button"
              className={empty ? "secondary" : "primary"}
              {...hints.button(save.busy)}
              onClick={hints.guard(() => void save.run())}
            >
              {t("parent.privacyPage.save")}
            </button>
          </div>
          {hints.error("changes")}
          <ErrorBanner message={save.error} />
          {saved && <p className="banner ok">{t("parent.privacyPage.saved")}</p>}
        </>
      )}
      <HouseholdData />
    </div>
  );
}

/** Export and delete for the whole household, and the policy links (SPEC 18, TASK-22). */
function HouseholdData() {
  const { t, tRich } = useText();
  const { household } = useHousehold();
  return (
    <>
      <section aria-labelledby="household-data" className="panel stack">
        <h2 id="household-data">{t("parent.dataRights.householdTitle")}</h2>
        <p>
          {tRich("parent.dataRights.policyLinks", {
            privacy: <a href="/privacy">{t("parent.dataRights.privacyLink")}</a>,
            terms: <a href="/terms">{t("parent.dataRights.termsLink")}</a>,
          })}
        </p>
        <p className="hint">{t("parent.dataRights.householdExportHint")}</p>
        {/* A plain link: the browser downloads the zip with the login cookie. */}
        <a className="button secondary" href={`/api/households/${household.id}/export`} download>
          {t("parent.dataRights.householdExport")}
        </a>
      </section>
      {household.role === "owner" && <AuditLog householdId={household.id} />}
      {household.role === "owner" && <DeleteHousehold householdId={household.id} />}
    </>
  );
}

/** Who downloaded or deleted what, and when (SPEC 18, TASK-36). Owner only, like delete. */
function AuditLog({ householdId }: { householdId: number }) {
  const { t } = useText();
  const events = useLoad(
    () => unwrap(api.GET("/api/households/{household_id}/audit-events", { params: { path: { household_id: householdId } } })),
    [householdId],
  );
  const windowLabel = (w: AuditEvent["recording_retention"]) =>
    w === "30_days"
      ? t("parent.dataRights.retention30")
      : w === "90_days"
        ? t("parent.dataRights.retention90")
        : w === "1_year"
          ? t("parent.dataRights.retention365")
          : t("parent.dataRights.retentionKeep");
  const action = (e: AuditEvent) => {
    const name = e.child_name ?? t("parent.dataRights.auditRemovedChild");
    switch (e.action) {
      case "export_child":
        return t("parent.dataRights.auditAction.export_child", { name });
      case "delete_child":
        return t("parent.dataRights.auditAction.delete_child", { name });
      case "export_household":
        return t("parent.dataRights.auditAction.export_household");
      case "delete_household":
        return t("parent.dataRights.auditAction.delete_household");
      case "retention_change":
        return t("parent.dataRights.auditAction.retention_change", { window: windowLabel(e.recording_retention) });
      case "add_member":
        return e.target_email
          ? t("parent.dataRights.auditAction.add_member_named", { email: e.target_email })
          : t("parent.dataRights.auditAction.add_member");
      default:
        return e.action;
    }
  };
  return (
    <section aria-labelledby="household-audit" className="panel stack">
      <h2 id="household-audit">{t("parent.dataRights.auditTitle")}</h2>
      <p className="hint">{t("parent.dataRights.auditHint")}</p>
      <ErrorBanner message={events.error} />
      {events.loading && <Loading />}
      {events.data && events.data.length === 0 && <p>{t("parent.dataRights.auditEmpty")}</p>}
      {events.data && events.data.length > 0 && (
        <ul className="list">
          {events.data.map((e) => (
            <li key={e.id}>
              {t("parent.dataRights.auditBy", { action: action(e), who: e.by ?? t("parent.dataRights.auditFormerMember") })}{" "}
              <time className="hint" dateTime={e.created_at}>
                {new Date(e.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Deleting the household asks twice: a button opens the confirmation, which says what goes and
 * that it can't be undone, and the owner's password is checked again on the server.
 */
function DeleteHousehold({ householdId }: { householdId: number }) {
  const { t } = useText();
  const { logout } = useSession();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const hints = useFieldHints({ password: !password && t("parent.fieldHint.dataRights.password") });
  const del = useAction(async () => {
    // Which unsent tries on this device are this household's: asked first, while the login
    // still works (the keys name only a session id).
    const onDevice = await householdSessionsOnDevice(householdId);
    await check(
      api.DELETE("/api/households/{household_id}", {
        params: { path: { household_id: householdId } },
        body: { password },
      }),
    );
    // Those tries can never reach the server now: they go from the device too.
    forgetSessions(onDevice);
    // The server ended the login with the household; clear the app's state too.
    await logout();
    navigate("/parent", { replace: true });
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!hints.stop() && !del.busy) void del.run();
  };
  return (
    <section aria-labelledby="household-delete" className="panel danger-zone stack">
      <h2 id="household-delete">{t("parent.dataRights.deleteTitle")}</h2>
      <p className="hint">{t("parent.dataRights.deleteHint")}</p>
      {!asking ? (
        <button type="button" className="danger" onClick={() => setAsking(true)}>
          {t("parent.dataRights.deleteButton")}
        </button>
      ) : (
        <form className="confirm stack" role="group" aria-label={t("parent.dataRights.deleteButton")} onSubmit={submit} noValidate>
          <p>{t("parent.dataRights.deleteQuestion")}</p>
          <label>
            {t("parent.dataRights.deletePassword")}
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              {...hints.input("password")}
            />
          </label>
          {hints.error("password")}
          <ErrorBanner message={del.error} onDismiss={del.clearError} />
          <div className="row">
            <button type="submit" className="danger" {...hints.button(del.busy)}>
              {t("parent.dataRights.deleteConfirm")}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setAsking(false);
                setPassword("");
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
