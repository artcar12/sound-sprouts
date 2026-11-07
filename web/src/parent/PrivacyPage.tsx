import { useEffect, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { RedactionKind, RedactionTermIn } from "../api/types";
import { useHousehold } from "../session";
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

  const save = useAction(async () => {
    const clean = rows.map((r) => ({ kind: r.kind, text: r.text.trim() })).filter((r) => r.text);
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
                  <input value={r.text} maxLength={200} autoComplete="off" onChange={(e) => edit(i, { ...r, text: e.target.value })} />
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
              className="secondary"
              onClick={() => {
                setRows((all) => [...all, { kind: all.length === 0 ? "other" : "slp", text: "" }]);
                setSaved(false);
              }}
            >
              {t("parent.privacyPage.add")}
            </button>
            <button type="button" className="primary" disabled={save.busy} onClick={() => void save.run()}>
              {t("parent.privacyPage.save")}
            </button>
          </div>
          <ErrorBanner message={save.error} />
          {saved && <p className="banner ok">{t("parent.privacyPage.saved")}</p>}
        </>
      )}
    </div>
  );
}
