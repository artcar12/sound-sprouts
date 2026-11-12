import { type FormEvent, useEffect, useState } from "react";

import { api } from "../api/client";
import { ApiError, unwrap, useErrorText } from "../api/hooks";
import type { RateProbe } from "../api/types";
import { useText } from "../text";
import { ErrorBanner, Loading } from "../ui";

type Answer = { understood: boolean | null; heard: string };

type State =
  | { kind: "loading" }
  | { kind: "expired" }
  | { kind: "error"; error: unknown }
  | { kind: "ready"; probe: RateProbe }
  | { kind: "thanks" };

/**
 * The rater page (SPEC 13, TASK-16): what someone outside the household sees from a rater
 * link. No login and no household: the token in the path is the only key, and the server
 * answers one 404 for unknown, expired, revoked or deleted links, shown here as "expired".
 * Always in everyday words (the outer, plain TextProvider). The rater plays the recording,
 * marks each word understood or not, may write what they heard, and says how they know the
 * child; there is no name field.
 */
export function RatePage({ token }: { token: string }) {
  const { t } = useText();
  const [state, setState] = useState<State>({ kind: "loading" });
  const path = { params: { path: { token } } };

  useEffect(() => {
    let live = true;
    unwrap(api.GET("/api/rate/{token}", path)).then(
      (probe) => live && setState({ kind: "ready", probe }),
      (e: unknown) => live && setState(isGone(e) ? { kind: "expired" } : { kind: "error", error: e }),
    );
    return () => {
      live = false;
    };
  }, [token]);

  let body;
  switch (state.kind) {
    case "loading":
      body = <Loading />;
      break;
    case "expired":
      body = (
        <>
          <h1>{t("rate.expiredTitle")}</h1>
          <p>{t("rate.expired")}</p>
        </>
      );
      break;
    case "error":
      body = <LoadError error={state.error} />;
      break;
    case "thanks":
      body = (
        <>
          <h1>{t("rate.thanksTitle")}</h1>
          <p role="status">{t("rate.thanks")}</p>
        </>
      );
      break;
    case "ready":
      body = (
        <RateForm
          token={token}
          probe={state.probe}
          onDone={() => setState({ kind: "thanks" })}
          onExpired={() => setState({ kind: "expired" })}
        />
      );
  }
  return <main className="page narrow stack">{body}</main>;
}

const isGone = (e: unknown) => e instanceof ApiError && e.status === 404;

function LoadError({ error }: { error: unknown }) {
  const say = useErrorText();
  return <ErrorBanner message={say(error)} />;
}

function RateForm({
  token,
  probe,
  onDone,
  onExpired,
}: {
  token: string;
  probe: RateProbe;
  onDone: () => void;
  onExpired: () => void;
}) {
  const { t } = useText();
  const say = useErrorText();
  const [answers, setAnswers] = useState<Answer[]>(() => probe.items.map(() => ({ understood: null, heard: "" })));
  const [relation, setRelation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = answers.filter((a) => a.understood === null).length;
  const ready = left === 0 && relation.trim() !== "";

  const set = (i: number, patch: Partial<Answer>) =>
    setAnswers((all) => all.map((a, j) => (j === i ? { ...a, ...patch } : a)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await unwrap(
        api.POST("/api/rate/{token}", {
          params: { path: { token } },
          body: {
            rater_relation: relation.trim(),
            items: answers.map((a) => ({ understood: a.understood === true, heard: a.heard.trim() || null })),
          },
        }),
      );
      onDone();
    } catch (err) {
      if (isGone(err)) onExpired();
      else setError(say(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack form" onSubmit={(e) => void submit(e)}>
      <h1>{t("rate.title")}</h1>
      <p>{t(`rate.intro.${probe.kind}`)}</p>
      <p className="hint">{t("rate.listenFirst")}</p>
      {probe.has_recording ? (
        <audio controls preload="metadata" src={`/api/rate/${encodeURIComponent(token)}/recording`} aria-label={t("rate.recordingAria")} />
      ) : (
        <p>{t("rate.noRecording")}</p>
      )}
      {probe.already_rated && <p className="hint">{t("rate.alreadyRated")}</p>}
      <section className="panel stack" aria-label={t("rate.wordsTitle")}>
        <h2>{t("rate.wordsTitle")}</h2>
        <ol className="list">
          {probe.items.map((item, i) => {
            const a = answers[i] as Answer;
            return (
              <li key={i}>
                <fieldset className="stack tight">
                  <legend>{t("rate.word", { word: item.word })}</legend>
                  <div className="row wrap" role="radiogroup" aria-label={t("rate.wordAria", { n: i + 1, word: item.word })}>
                    <label className="check">
                      <input type="radio" name={`w${i}`} checked={a.understood === true} onChange={() => set(i, { understood: true })} />{" "}
                      {t("rate.understood")}
                    </label>
                    <label className="check">
                      <input type="radio" name={`w${i}`} checked={a.understood === false} onChange={() => set(i, { understood: false })} />{" "}
                      {t("rate.notUnderstood")}
                    </label>
                  </div>
                  {a.understood === false && (
                    <label>
                      {t("rate.heard")}
                      <input
                        value={a.heard}
                        onChange={(e) => set(i, { heard: e.target.value })}
                        maxLength={80}
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                      />
                    </label>
                  )}
                </fieldset>
              </li>
            );
          })}
        </ol>
      </section>
      <label>
        {t("rate.relation")}
        <input value={relation} onChange={(e) => setRelation(e.target.value)} maxLength={40} autoComplete="off" />
      </label>
      <p className="hint">{t("rate.relationHint")}</p>
      {left > 0 && <p className="hint">{t("rate.remaining", { count: left })}</p>}
      <button type="submit" className="primary" disabled={!ready || busy}>
        {busy ? t("common.ellipsis", { what: t("rate.sending") }) : t("rate.send")}
      </button>
      <ErrorBanner message={error} />
    </form>
  );
}
