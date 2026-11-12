import { useEffect, useRef, useState } from "react";

import { api } from "../api/client";
import { serverCode, unwrap, useAction, useLoad } from "../api/hooks";
import { useServerText } from "../api/serverText";
import type { AnalysisSuggestion, ConfusionAnalysis } from "../api/types";
import { useFieldHints } from "../fieldHints";
import { phonemeInText } from "../reference";
import { Link, navigate, useLocation } from "../router";
import { useHousehold } from "../session";
import { useText } from "../text";
import { ErrorBanner, Loading } from "../ui";

/** The panel's anchor on the confusion log page; the child page links to it (TASK-41). */
export const ANALYSIS_ANCHOR = "patterns";

/** How many of the top suggestions start ticked. */
const PRESELECTED = 3;

/** How many meant/heard pairs each pattern shows as its evidence (TASK-64). */
const EXAMPLES = 3;

/** Run failures with no analysis to come for now: the panel offers the lists instead (TASK-56). */
const NO_ANALYSIS = new Set(["analysis_llm_not_configured", "analysis_llm_unavailable"]);

/**
 * The confusion log analysis (SPEC 12 steps 1 to 4, TASK-10): run or re-run it, then the
 * patterns ranked by how many mix-ups each explains (with the most common sound change), the
 * mention-to-SLP line when some words come out differently each time, and the entries that
 * weren't looked at (open, with its own message, when that is every entry; TASK-48). Ticked
 * suggestions become a draft goal (source 3, SPEC 8), reviewed on the goal screen like every
 * other draft. A failed re-run labels the result still on screen as the earlier one. `logged` changes when an entry is added or deleted, so
 * "logged since" stays current; it is undefined while the log loads. With nothing logged the run
 * button is disabled with the reason, and a run that can't analyse links to the lists (TASK-56).
 */
export function AnalysisPanel({
  childId,
  logged,
  ready = true,
}: {
  childId: number;
  logged: number | undefined;
  ready?: boolean;
}) {
  const { t } = useText();
  const [offerLists, setOfferLists] = useState(false);
  const path = { params: { path: { child_id: childId } } };
  const analysis = useLoad(() => unwrap(api.GET("/api/children/{child_id}/confusion/analysis", path)), [childId, logged]);
  const run = useAction(async () => {
    setOfferLists(false);
    try {
      analysis.setData(await unwrap(api.POST("/api/children/{child_id}/confusion/analysis", path)));
    } catch (e) {
      setOfferLists(NO_ANALYSIS.has(serverCode(e)?.code ?? ""));
      throw e;
    }
  });
  const empty = logged === 0;
  const emptyId = `${ANALYSIS_ANCHOR}-empty`;
  const a = analysis.data;
  // Opened from the child page's link: bring the panel into view once, when what sits above it
  // has loaded (`ready`), so it doesn't move down after the scroll (TASK-53).
  const section = useRef<HTMLElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!ready || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash === `#${ANALYSIS_ANCHOR}`) section.current?.scrollIntoView?.({ block: "start" });
  }, [ready]);

  return (
    <section ref={section} id={ANALYSIS_ANCHOR} tabIndex={-1} aria-label={t("term.confusionAnalysis.title")} className="panel stack">
      <h2>{t("term.confusionAnalysis.title")}</h2>
      <p className="hint">{t("parent.confusion.analysis.intro")}</p>
      <ErrorBanner message={analysis.error ?? run.error} />
      {run.error && offerLists && (
        <Link to={`/parent/children/${childId}/goals/new`} className="tap-link">
          {t("parent.confusion.analysis.pickFromLists")}
        </Link>
      )}
      {analysis.loading && <Loading />}
      {!analysis.loading && (
        <p className="hint">
          {a
            ? // A failed Look again leaves the stored result on screen: say it is the earlier one (TASK-48).
              run.error
              ? t("parent.confusion.analysis.earlier", { when: shown(a.created_at) })
              : t("parent.confusion.analysis.when", { when: shown(a.created_at) })
            : t("parent.confusion.analysis.never")}{" "}
          {a && a.new_entries > 0 && t("parent.confusion.analysis.newSince", { count: a.new_entries })}
        </p>
      )}
      {empty && (
        <p id={emptyId} className="hint">
          {t("parent.confusion.analysis.needEntries")}
        </p>
      )}
      <div className="row wrap">
        <button
          type="button"
          className={a ? "secondary" : "primary"}
          disabled={run.busy || analysis.loading || empty}
          aria-describedby={empty ? emptyId : undefined}
          onClick={() => void run.run()}
        >
          {run.busy
            ? t("common.ellipsis", { what: t("parent.confusion.analysis.running") })
            : a
              ? t("parent.confusion.analysis.rerun")
              : t("parent.confusion.analysis.run")}
        </button>
      </div>
      {a && <AnalysisResult childId={childId} analysis={a} />}
    </section>
  );
}

function AnalysisResult({ childId, analysis }: { childId: number; analysis: ConfusionAnalysis }) {
  const { t, refName } = useText();
  const { reference } = useHousehold();
  const server = useServerText();
  const { search } = useLocation();
  const replaces = Number(search.get("replaces")) || null;
  const [picked, setPicked] = useState<Set<string>>(() => preselect(analysis.suggestions));
  // Reset the ticks only for a new analysis: a refetch of the same one returns a new suggestions
  // array, and resetting on that would undo what the parent just ticked or unticked.
  const shownId = useRef(analysis.id);
  useEffect(() => {
    if (shownId.current === analysis.id) return;
    shownId.current = analysis.id;
    setPicked(preselect(analysis.suggestions));
  }, [analysis.id, analysis.suggestions]);
  const hints = useFieldHints({ pick: picked.size === 0 && t("parent.fieldHint.confusionAnalysis.pick") });

  const make = useAction(async () => {
    const process_ids = analysis.suggestions.filter((s) => picked.has(s.process_id)).map((s) => s.process_id);
    const goal = await unwrap(
      api.POST("/api/children/{child_id}/goals/from-confusion", {
        params: { path: { child_id: childId } },
        body: replaces ? { process_ids, replaces_goal_id: replaces } : { process_ids },
      }),
    );
    navigate(`/parent/goals/${goal.id}`);
  });

  const sound = (id: string) => phonemeInText(t, reference, id, refName);
  const processName = (id: string) => {
    const p = reference.processes[id];
    return p ? refName(p) : id;
  };
  const quoted = (words: string[]) => words.map((word) => t("parent.confusion.analysis.quoted", { word })).join(t("common.listSep"));
  const preticked = preselect(analysis.suggestions).size;
  // The entries a pattern explains, as meant/heard pairs: the counted entry_ids first, else the
  // labels naming it (TASK-64).
  const examples = (id: string, entryIds: number[] | undefined) => {
    const named = entryIds?.length
      ? entryIds.map((e) => analysis.labels.find((l) => l.entry_id === e)).filter((l) => l !== undefined)
      : analysis.labels.filter((l) => l.process_ids.includes(id));
    return named
      .slice(0, EXAMPLES)
      .map((l) => t("parent.confusion.analysis.examplePair", { meant: l.meant, heard: l.heard }))
      .join(t("common.listSep"));
  };
  const unexplained = analysis.labels.filter((l) => l.process_ids.length === 0).map((l) => l.meant);
  // Every entry was skipped (private or not in the dictionary), so nothing was looked at (TASK-48).
  const allSkipped = analysis.labels.length === 0 && analysis.unmapped_words.length > 0;
  const toggle = (id: string) =>
    setPicked((all) => {
      const next = new Set(all);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="stack">
      {analysis.mention_to_slp && (
        <div role="note" aria-label={t("parent.confusion.analysis.slpAria")} className="banner info">
          <p>{server(analysis.mention_to_slp, analysis.mention_to_slp.text)}</p>
          {analysis.inconsistent_words.length > 0 && (
            <p className="hint">{t("parent.confusion.analysis.inconsistent", { words: quoted(analysis.inconsistent_words.map((w) => w.meant)) })}</p>
          )}
        </div>
      )}

      {analysis.suggestions.length === 0 ? (
        <p>{allSkipped ? t("parent.confusion.analysis.noneLookedAt") : t("parent.confusion.analysis.noneFound")}</p>
      ) : (
        <>
          <p className="hint">{t("parent.confusion.analysis.pickHint")}</p>
          <p className="hint">
            {preticked > 0 && t("parent.confusion.analysis.preticked", { count: preticked })}{" "}
            {t("parent.confusion.analysis.overlap")}
          </p>
          <ol aria-label={t("parent.confusion.analysis.rankingAria")} {...hints.group("pick", "list")}>
            {analysis.suggestions.map((s) => {
              const counts = analysis.processes.find((p) => p.process_id === s.process_id);
              const top = counts?.substitutions[0];
              const pairs = examples(s.process_id, counts?.entry_ids);
              return (
                <li key={s.process_id} className="stack tight">
                  <label className="check">
                    <input type="checkbox" checked={picked.has(s.process_id)} disabled={!s.pick} onChange={() => toggle(s.process_id)} />
                    <span>
                      <strong>{processName(s.process_id)}</strong>{" "}
                      <span className="hint">
                        {t("parent.confusion.analysis.explains", { count: s.entries })}
                        {top &&
                          ", " +
                            (top.to_phoneme
                              ? t("term.confusionAnalysis.mostly", { from: sound(top.from_phoneme), to: sound(top.to_phoneme) })
                              : t("term.confusionAnalysis.mostlyDropped", { from: sound(top.from_phoneme) }))}
                      </span>
                    </span>
                  </label>
                  {pairs && <p className="hint">{t("parent.confusion.analysis.examples", { pairs })}</p>}
                  {s.reason && <p className="hint">{server(s.reason, s.reason.text)}</p>}
                </li>
              );
            })}
          </ol>
          {hints.error("pick")}
          <ErrorBanner message={make.error} />
          <div className="row wrap">
            <button type="button" className="primary" {...hints.button(make.busy)} onClick={hints.guard(() => void make.run())}>
              {make.busy ? t("common.ellipsis", { what: t("parent.confusion.analysis.making") }) : t("parent.confusion.analysis.makeGoal")}
            </button>
          </div>
          {replaces && <p className="hint">{t("parent.confusion.analysis.replaces")}</p>}
        </>
      )}

      {unexplained.length > 0 && <p className="hint">{t("parent.confusion.analysis.unexplained", { words: quoted(unexplained) })}</p>}

      {analysis.unmapped_words.length > 0 && (
        <details open={allSkipped}>
          <summary>{t("parent.confusion.analysis.skippedTitle")}</summary>
          <ul>
            {analysis.unmapped_words.map((u) => (
              <li key={u.entry_id}>
                {u.reason === "private"
                  ? t("parent.confusion.analysis.private", { meant: u.meant })
                  : t("parent.confusion.analysis.notInDictionary", { meant: u.meant })}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** When a stored analysis ran, as the panel shows it. */
function shown(createdAt: string): string {
  return new Date(createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function preselect(suggestions: AnalysisSuggestion[]): Set<string> {
  return new Set(suggestions.filter((s) => s.pick).slice(0, PRESELECTED).map((s) => s.process_id));
}
