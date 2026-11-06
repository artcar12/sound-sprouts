import { useEffect, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { RedactionPreview } from "../api/types";
import { formatAge } from "../reference";
import { Link, navigate, useLocation } from "../router";
import { ErrorBanner, Loading } from "../ui";

/**
 * Goal source 2 (SPEC 8, 16): paste SLP text. Two calls: a redaction preview that sends nothing
 * to the LLM, then the proposal with the parent-checked text, which the server redacts again.
 */
export function GoalFromText({ childId }: { childId: number }) {
  const { search } = useLocation();
  const replaces = Number(search.get("replaces")) || null;
  const path = { params: { path: { child_id: childId } } };
  const child = useLoad(() => unwrap(api.GET("/api/children/{child_id}", path)), [childId]);
  const old = useLoad(
    () => (replaces ? unwrap(api.GET("/api/goals/{goal_id}", { params: { path: { goal_id: replaces } } })) : Promise.resolve(null)),
    [replaces],
  );

  const [original, setOriginal] = useState("");
  const [preview, setPreview] = useState<RedactionPreview | null>(null);
  const [edited, setEdited] = useState("");
  // Set when the server says the LLM can't be used (llm_configured false, or a 503).
  const [llmOff, setLlmOff] = useState<string | null>(null);

  useEffect(() => {
    // Regenerating from pasted text starts from the redacted text the old draft was made from.
    if (old.data?.input_text) setOriginal(old.data.input_text);
  }, [old.data]);

  const redact = useAction(async () => {
    const p = await unwrap(api.POST("/api/children/{child_id}/goals/redact", { ...path, body: { text: original } }));
    setPreview(p);
    setEdited(p.text);
    setLlmOff(p.llm_configured ? null : "Making drafts from pasted text isn't set up on this server.");
  });

  const send = useAction(async () => {
    const goal = await unwrap(
      api.POST("/api/children/{child_id}/goals/from-slp-text", {
        ...path,
        body: replaces ? { text: edited, replaces_goal_id: replaces } : { text: edited },
      }),
    );
    navigate(`/parent/goals/${goal.id}`);
  });

  useEffect(() => {
    if (send.status === 503 && send.error) {
      setLlmOff(send.error);
      send.clearError();
    }
  }, [send.status, send.error, send.clearError]);

  if (child.loading || old.loading) return <Loading />;
  if (!child.data) return <ErrorBanner message={child.error} />;

  return (
    <div className="stack form">
      <h1>Paste SLP goals for {child.data.name}</h1>
      {replaces && old.data && (
        <p className="banner info">
          This replaces the draft from {new Date(old.data.created_at).toLocaleDateString()}; that draft is archived once the new one is saved.
        </p>
      )}
      <p>
        Paste goals from an evaluation, plan of care, IEP/IFSP or progress note. First you see exactly what would be sent, with
        names and dates taken out. Nothing leaves the app until you send it.
      </p>
      <p className="hint">
        Names are only removed if the app knows them: the child's name and nicknames, plus the{" "}
        <Link to="/parent/privacy">household redaction list</Link> (SLP, clinic, school, siblings, surname, parents).
      </p>

      <label>
        Paste the SLP's goals
        <textarea
          rows={8}
          value={original}
          onChange={(e) => {
            setOriginal(e.target.value);
            setPreview(null);
          }}
        />
      </label>
      <ErrorBanner message={redact.error} />
      <div className="row">
        <button type="button" className="secondary" disabled={!original.trim() || redact.busy} onClick={() => void redact.run()}>
          Check what will be sent
        </button>
      </div>

      {preview && (
        <section aria-label="Redaction preview" className="panel stack">
          <h2>What will be sent</h2>
          {llmOff && (
            <p role="status" className="banner warn">
              {llmOff} You can still <Link to={`/parent/children/${childId}/goals/new`}>pick from the lists</Link>.
            </p>
          )}
          <ul aria-label="Removed before sending" className="chips">
            {preview.replacements.length === 0 && <li>Nothing was removed.</li>}
            {preview.replacements.map((r) => (
              <li key={r.label} className="chip">
                [{r.label}] × {r.count}
              </li>
            ))}
          </ul>
          <p className="hint">Sent instead of the birth date: age {formatAge(preview.age_months)}.</p>
          <label>
            Text that will be sent (you can edit it)
            <textarea rows={10} value={edited} onChange={(e) => setEdited(e.target.value)} />
          </label>
          <div role="note" className="banner info">
            <p>
              Read it through and delete anything else that identifies your child. When you send, the text is redacted again, so
              a name you type back in is taken out.
            </p>
            <p>
              Redaction can also remove a common word that matches a name or nickname (a child nicknamed "Bug" turns every
              "bug" into [CHILD]). That can't be un-redacted here; reword the sentence if the meaning is lost.
            </p>
          </div>
          <ErrorBanner message={send.error} onDismiss={send.clearError} />
          <div className="row">
            <button type="button" className="primary" disabled={!!llmOff || !edited.trim() || send.busy} onClick={() => void send.run()}>
              Send to make a draft
            </button>
          </div>
          {send.busy && <p className="loading">Asking the model; this can take up to a minute…</p>}
        </section>
      )}
    </div>
  );
}
