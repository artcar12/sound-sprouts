import { useEffect, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { RedactionKind, RedactionTermIn } from "../api/types";
import { useHousehold } from "../session";
import { ErrorBanner, Loading } from "../ui";

const KINDS: { value: RedactionKind; label: string }[] = [
  { value: "slp", label: "SLP" },
  { value: "clinic", label: "Clinic" },
  { value: "school", label: "School or daycare" },
  { value: "sibling", label: "Sibling" },
  { value: "other", label: "Other (surname, parent)" },
];

/** The household redaction list (SPEC 16): stripped from pasted SLP text before anything is sent. */
export function PrivacyPage() {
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
      <h1>Redaction list</h1>
      <p>
        Before pasted SLP text goes to the language model, the app takes out the child's name and nicknames, dates, emails, phone
        numbers, and every name on this list.
      </p>
      <div role="note" className="banner info">
        The app stores only your child's first name. Add the child's surname and the parents' names here (kind "Other"), along with
        the SLP, clinic, school and siblings, so they are removed too.
      </div>
      <ErrorBanner message={terms.error} />
      {terms.loading && <Loading />}
      {!terms.loading && (
        <>
          <ul className="term-rows">
            {rows.map((r, i) => (
              <li key={i} className="term-row">
                <label>
                  Kind
                  <select value={r.kind} onChange={(e) => edit(i, { ...r, kind: e.target.value as RedactionKind })}>
                    {KINDS.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Name or word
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
                  Remove
                </button>
              </li>
            ))}
          </ul>
          {rows.length === 0 && <p>The list is empty.</p>}
          <div className="row wrap">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setRows((all) => [...all, { kind: all.length === 0 ? "other" : "slp", text: "" }]);
                setSaved(false);
              }}
            >
              Add a name
            </button>
            <button type="button" className="primary" disabled={save.busy} onClick={() => void save.run()}>
              Save the list
            </button>
          </div>
          <ErrorBanner message={save.error} />
          {saved && <p className="banner ok">Saved.</p>}
        </>
      )}
    </div>
  );
}
