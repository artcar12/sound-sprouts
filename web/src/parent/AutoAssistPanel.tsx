import { api } from "../api/client";
import { unwrap, useLoad } from "../api/hooks";
import type { AutoAssistAgreement } from "../api/types";
import { type TFn, useText } from "../text";
import { ErrorBanner, Loading } from "../ui";

/**
 * Auto-assist scoring on the child page (SPEC 15, TASK-20): how often the suggested scores
 * agree with the parent's, and the newest suggestions beside the parent's score. Parent mode
 * only; kid mode never loads or shows any of it. Rendered only while the child has opted in.
 */
export function AutoAssistPanel({ childId }: { childId: number }) {
  const { t } = useText();
  const agreement = useLoad(
    () => unwrap(api.GET("/api/children/{child_id}/auto-assist/agreement", { params: { path: { child_id: childId } } })),
    [childId],
  );
  return (
    <section aria-label={t("term.autoAssist.aria")} className="panel">
      <h2>{t("term.autoAssist.title")}</h2>
      {agreement.loading && <Loading />}
      <ErrorBanner message={agreement.error} />
      {agreement.data && <AgreementBody a={agreement.data} />}
    </section>
  );
}

function AgreementBody({ a }: { a: AutoAssistAgreement }) {
  const { t, terms } = useText();
  const kappa =
    a.kappa === null
      ? t("term.autoAssist.kappaNone")
      : t("term.autoAssist.kappa", { kappa: a.kappa.toFixed(2), band: kappaBand(t, a.kappa) });
  return (
    <>
      <p className="hint">{t("term.autoAssist.intro")}</p>
      {!a.ready && <p className="banner info">{t("term.autoAssist.notReady")}</p>}
      {a.percent_agreement === null ? (
        <p data-testid="agreement">{t("term.autoAssist.notEnough", { n: a.n, min: a.min_pairs })}</p>
      ) : terms === "clinical" ? (
        <p data-testid="agreement">
          {t("term.autoAssist.agreement", { percent: Math.round(a.percent_agreement * 100), n: a.n })} {kappa}
        </p>
      ) : (
        // Everyday words lead with percent agreement; kappa sits behind a detail (TASK-57).
        <>
          <p data-testid="agreement">
            {t("term.autoAssist.agreement", { percent: Math.round(a.percent_agreement * 100), n: a.n })}
          </p>
          <details className="hint">
            <summary>{t("term.autoAssist.kappaMore")}</summary>
            <p data-testid="kappa">{kappa}</p>
          </details>
        </>
      )}
      <h3>{t("term.autoAssist.recent")}</h3>
      {a.recent.length === 0 ? (
        <p>{t("term.autoAssist.noneYet")}</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">{t("term.autoAssist.word")}</th>
                <th scope="col">{t("term.autoAssist.yours")}</th>
                <th scope="col">{t("term.autoAssist.suggested")}</th>
              </tr>
            </thead>
            <tbody>
              {a.recent.map((p) => (
                <tr key={p.attempt_id}>
                  <td>{p.word}</td>
                  <td>{t(`activity.score.${p.parent_result}`)}</td>
                  <td>{t(`activity.score.${p.suggested_result}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Landis and Koch's bands for kappa, worded in the active term set. */
export function kappaBand(t: TFn, kappa: number): string {
  if (kappa <= 0) return t("term.autoAssist.band.none");
  if (kappa <= 0.2) return t("term.autoAssist.band.slight");
  if (kappa <= 0.4) return t("term.autoAssist.band.fair");
  if (kappa <= 0.6) return t("term.autoAssist.band.moderate");
  if (kappa <= 0.8) return t("term.autoAssist.band.substantial");
  return t("term.autoAssist.band.almostPerfect");
}
