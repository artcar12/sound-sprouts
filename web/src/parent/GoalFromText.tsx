import { useEffect, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { RedactionPreview } from "../api/types";
import { useFieldHints } from "../fieldHints";
import { formatAge } from "../reference";
import { Link, navigate, useLeaveGuard, useLocation } from "../router";
import { useText } from "../text";
import { ErrorBanner, Loading } from "../ui";

/**
 * Goal source 2 (SPEC 8, 16): paste SLP text. Two calls: a redaction preview that sends nothing
 * to the LLM, then the proposal with the parent-checked text, which the server redacts again.
 */
export function GoalFromText({ childId }: { childId: number }) {
  const { t, tRich } = useText();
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
  // Set only when the preview reports llm_configured false. A 503 from sending (provider down or
  // timed out) is shown as an error and Send stays enabled so the parent can retry (SPEC 16).
  const [llmOff, setLlmOff] = useState<string | null>(null);
  const pasteHints = useFieldHints({ paste: !original.trim() && t("parent.fieldHint.goalFromText.paste") });
  const sendHints = useFieldHints({ edited: !edited.trim() && t("parent.fieldHint.goalFromText.edited") });
  // Unsaved: text pasted or changed from what the page started with, or the checked text edited.
  useLeaveGuard(original.trim() !== (old.data?.input_text ?? "").trim() || (!!preview && edited !== preview.text));

  useEffect(() => {
    // Regenerating from pasted text starts from the redacted text the old draft was made from.
    if (old.data?.input_text) setOriginal(old.data.input_text);
  }, [old.data]);

  const redact = useAction(async () => {
    const p = await unwrap(api.POST("/api/children/{child_id}/goals/redact", { ...path, body: { text: original } }));
    setPreview(p);
    setEdited(p.text);
    setLlmOff(p.llm_configured ? null : t("parent.goalFromText.llmOff"));
  });

  const send = useAction(async () => {
    const goal = await unwrap(
      api.POST("/api/children/{child_id}/goals/from-slp-text", {
        ...path,
        body: replaces ? { text: edited, replaces_goal_id: replaces } : { text: edited },
      }),
    );
    navigate(`/parent/goals/${goal.id}`, { force: true });
  });

  if (child.loading || old.loading) return <Loading />;
  if (!child.data) return <ErrorBanner message={child.error} />;

  return (
    <div className="stack form">
      <h1>{t("parent.goalFromText.title", { name: child.data.name })}</h1>
      {replaces && old.data && (
        <p className="banner info">
          {t("parent.goalFromText.replaces", { date: new Date(old.data.created_at).toLocaleDateString() })}
        </p>
      )}
      <p>{t("parent.goalFromText.intro")}</p>
      <p className="hint">
        {tRich("parent.goalFromText.namesHint", {
          link: <Link to="/parent/privacy">{t("parent.goalFromText.privacyLink")}</Link>,
        })}
      </p>

      <label>
        {t("parent.goalFromText.paste")}
        <textarea
          rows={8}
          value={original}
          onChange={(e) => {
            setOriginal(e.target.value);
            setPreview(null);
          }}
          {...pasteHints.input("paste")}
        />
      </label>
      {pasteHints.error("paste")}
      <ErrorBanner message={redact.error} />
      <div className="row">
        <button type="button" className="secondary" {...pasteHints.button(redact.busy)} onClick={pasteHints.guard(() => void redact.run())}>
          {t("parent.goalFromText.check")}
        </button>
      </div>

      {preview && (
        <section aria-label={t("parent.goalFromText.previewLabel")} className="panel stack">
          <h2>{t("parent.goalFromText.previewHeading")}</h2>
          {llmOff && (
            <p role="status" className="banner warn">
              {llmOff}{" "}
              {tRich("parent.goalFromText.stillPick", {
                link: <Link to={`/parent/children/${childId}/goals/new`}>{t("parent.goalFromText.pickLink")}</Link>,
              })}
            </p>
          )}
          <ul aria-label={t("parent.goalFromText.removedLabel")} className="chips">
            {preview.replacements.length === 0 && <li>{t("parent.goalFromText.nothingRemoved")}</li>}
            {preview.replacements.map((r) => (
              <li key={r.label} className="chip">
                [{r.label}] × {r.count}
              </li>
            ))}
          </ul>
          <p className="hint">{t("parent.goalFromText.sentAge", { age: formatAge(t, preview.age_months) })}</p>
          <label>
            {t("parent.goalFromText.textLabel")}
            <textarea rows={10} value={edited} onChange={(e) => setEdited(e.target.value)} {...sendHints.input("edited")} />
          </label>
          {sendHints.error("edited")}
          <div role="note" className="banner info">
            <p>{t("parent.goalFromText.noteRead")}</p>
            <p>{t("parent.goalFromText.noteCommon")}</p>
          </div>
          <ErrorBanner message={send.error} onDismiss={send.clearError} />
          <div className="row">
            <button
              type="button"
              className="primary"
              {...sendHints.button(send.busy || !!llmOff)}
              onClick={sendHints.guard(() => void send.run())}
            >
              {t("parent.goalFromText.send")}
            </button>
          </div>
          {send.busy && <p className="loading">{t("parent.goalFromText.asking")}</p>}
        </section>
      )}
    </div>
  );
}
