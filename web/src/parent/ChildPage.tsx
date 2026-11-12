import { type ReactNode, useState } from "react";

import { api } from "../api/client";
import { check, type Loaded, serverCode, unwrap, useAction, useLoad } from "../api/hooks";
import type { ApproachChangePreview, Child, Goal, Suggestion, Target } from "../api/types";
import { useFieldHints } from "../fieldHints";
import {
  bandLabel,
  currentBand,
  formatAge,
  isActivityName,
  isSchedulerConfigKey,
  isSchedulerId,
  matchBand,
  schedulerConfigValue,
  schedulerRate,
} from "../reference";
import { type SetupStep, setupPath, setupStepOf } from "../practiceReady";
import { Link, navigate } from "../router";
import { useHousehold } from "../session";
import { type TFn, useText } from "../text";
import { ConfirmButton, ErrorBanner, Loading, RefLabel, useReviewSuffix } from "../ui";
import { WalkthroughTip } from "../walkthrough";
import { AutoAssistPanel } from "./AutoAssistPanel";
import { SettingsList, TargetName } from "./describe";
import { ANALYSIS_ANCHOR } from "./ConfusionAnalysis";
import { EntryList } from "./ConfusionPage";
import { percentText } from "./IntelligibilityPage";
import { DEFAULT_WEEKS, slpSummaryHref } from "./ProgressPage";
import { NeedWarning } from "./soundModels";
import { SuggestionList } from "./suggestions";

/** How many confusion log entries the child page shows; the log's own page has the rest. */
const RECENT_CONFUSION = 3;

/** The goals section's anchor, where Review drafts goes when there are several (TASK-65). */
const GOALS_ANCHOR = "child-goals";

export function ChildPage({ childId }: { childId: number }) {
  const path = { params: { path: { child_id: childId } } };
  const child = useLoad(() => unwrap(api.GET("/api/children/{child_id}", path)), [childId]);
  const goals = useLoad(() => unwrap(api.GET("/api/children/{child_id}/goals", path)), [childId]);
  const targets = useLoad(() => unwrap(api.GET("/api/children/{child_id}/targets", path)), [childId]);
  // Loaded here, not in its panel, so it reloads with the targets: a level or status change
  // closes a target's open suggestions on the server (SPEC 11, TASK-14).
  const suggestions = useLoad(() => unwrap(api.GET("/api/children/{child_id}/suggestions", path)), [childId]);
  // Would Start practice find anything (TASK-63)? Reloads with the targets.
  const check = useLoad(() => unwrap(api.GET("/api/children/{child_id}/practice-check", path)), [childId]);
  const { t } = useText();

  if (child.loading) return <Loading />;
  if (!child.data) return <ErrorBanner message={child.error ?? t("parent.childPage.notFound")} />;
  const c = child.data;
  const next = nextStep(goals.data);
  const hasApproved = (goals.data ?? []).some((g) => g.status === "approved");
  // A draft beside an approved goal still gets the next-step panel (TASK-52), but not the head's
  // setup link: there is something to practice, so Start practice stays (TASK-63 otherwise).
  const setup: SetupStep | null =
    (next && !hasApproved ? next : null) ?? (check.data && !check.data.ready ? setupStepOf(check.data.skipped) : null);
  const reloadTargets = () => {
    targets.reload();
    suggestions.reload();
    check.reload();
  };
  const refreshAll = (updated: Child) => {
    child.setData(updated);
    goals.reload();
    reloadTargets();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <h1>{c.name}</h1>
        {/* Practice can't run yet: name the setup step instead of handing over the phone (TASK-63). */}
        {setup ? (
          <Link to={setupPath(c.id, setup)} className="button primary">
            {setupLabel(t, setup)}
          </Link>
        ) : (
          <Link to={`/kid/${c.id}`} className="button primary">
            {t("parent.childPage.startPractice")}
          </Link>
        )}
      </div>
      <p>
        {formatAge(t, c.age_months)}
        {c.interests.length > 0 && <>{t("parent.childPage.likes", { interests: c.interests.join(", ") })}</>}
        {c.nicknames.length > 0 && <>{t("parent.childPage.alsoCalled", { nicknames: c.nicknames.join(", ") })}</>}
      </p>

      {/* TASK-65: the everyday actions first; the page head's Start practice is the first of them. */}
      <QuickActions childId={c.id} goals={goals.data} />

      {next && <NextStep childId={c.id} next={next} />}

      <SuggestionsSection open={suggestions} targets={targets.data} onApproved={reloadTargets} onTargetsChanged={targets.reload} />

      <TargetsSection childId={c.id} targets={targets.data} error={targets.error} loading={targets.loading} />

      <PracticeSetup
        child={c}
        warnings={
          <>
            {c.settings_moved_from && <MovedNotice child={c} onDone={child.setData} />}
            {c.band_offer && <BandOffer child={c} onDone={child.setData} />}
          </>
        }
      >
        <SettingsSection child={c} />

        <ApproachSection child={c} onChanged={refreshAll} />
      </PracticeSetup>

      <div id={GOALS_ANCHOR} className="anchor">
        <GoalsSection childId={c.id} goals={goals.data} error={goals.error} loading={goals.loading} />
      </div>

      <ConfusionSection childId={c.id} />
      <IntelligibilitySection childId={c.id} />
      {c.auto_assist && <AutoAssistPanel childId={c.id} />}

      <section aria-labelledby="child-data" className="panel">
        <h2 id="child-data">{t("parent.dataRights.childTitle", { name: c.name })}</h2>
        <p className="hint">{t("parent.dataRights.childExportHint", { name: c.name })}</p>
        {/* A plain link: the browser downloads the zip with the login cookie (SPEC 18). */}
        <a className="button secondary" href={`/api/children/${c.id}/export`} download>
          {t("parent.dataRights.childExport", { name: c.name })}
        </a>
      </section>

      <section aria-label={t("parent.childPage.removeAria")} className="panel danger-zone">
        <h2>{t("parent.childPage.removeTitle", { name: c.name })}</h2>
        <DeleteChild child={c} />
      </section>
    </div>
  );

}

/**
 * The everyday actions under the child's name (TASK-65): log a mix-up, review drafts with
 * their count (only while there are some: one opens it, several go to the goals section),
 * see progress. Start practice, the first action, stays in the page head (TASK-32, TASK-63).
 */
function QuickActions({ childId, goals }: { childId: number; goals: Goal[] | undefined }) {
  const { t } = useText();
  const drafts = (goals ?? []).filter((g) => g.status === "draft");
  const only = drafts.length === 1 ? drafts[0] : undefined;
  const reviewLabel = t("parent.childPage.reviewDrafts", { count: drafts.length });
  return (
    <nav aria-label={t("parent.childPage.quickActionsAria")} className="quick-actions">
      <Link to={`/parent/children/${childId}/confusion`} className="button secondary">
        {t("parent.confusion.logOne")}
      </Link>
      {only && (
        <Link to={`/parent/goals/${only.id}`} className="button secondary">
          {reviewLabel}
        </Link>
      )}
      {/* A same-page jump: a plain link, since the router's Link would push it as a new page. */}
      {drafts.length > 1 && (
        <a href={`#${GOALS_ANCHOR}`} className="button secondary">
          {reviewLabel}
        </a>
      )}
      <Link to={`/parent/children/${childId}/progress`} className="button secondary">
        {t("parent.progress.open")}
      </Link>
    </nav>
  );
}

/**
 * Practice setup (TASK-65): the settings and the approach, folded away by default since they
 * change rarely. The heading, a one-line summary and the age-band notices stay visible while
 * it is folded, so nothing needing an answer hides.
 */
function PracticeSetup({ child, warnings, children }: { child: Child; warnings: ReactNode; children: ReactNode }) {
  const bandText = useBandText();
  const { t, tRich } = useText();
  return (
    <section aria-labelledby="practice-setup-title" className="panel practice-setup">
      <h2 id="practice-setup-title">{t("parent.childPage.setupTitle")}</h2>
      <p className="hint">
        {tRich("parent.childPage.setupSummary", {
          approach: <RefLabel entry={child.approach} />,
          settings:
            child.settings_source === "custom"
              ? t("parent.childPage.sourceCustom")
              : t("parent.childPage.sourceDefaults", { band: bandText(child) }),
        })}
      </p>
      {warnings}
      <details>
        <summary>{t("parent.childPage.setupShow")}</summary>
        <div className="stack">{children}</div>
      </details>
    </section>
  );
}

/** The child's practice settings and where they came from, with the way to edit them (SPEC 7). */
function SettingsSection({ child: c }: { child: Child }) {
  const bandText = useBandText();
  const { t } = useText();
  return (
    <section aria-label={t("parent.childPage.settingsAria")} className="panel">
      <div className="panel-head">
        <h2>{t("parent.childPage.settingsTitle")}</h2>
        <Link to={`/parent/children/${c.id}/edit`} className="button secondary small">
          {t("parent.childPage.edit")}
        </Link>
      </div>
      <p className="source">
        {c.settings_source === "custom"
          ? t("parent.childPage.sourceCustom")
          : t("parent.childPage.sourceDefaults", { band: bandText(c) })}
      </p>
      <SettingsList settings={c.settings} />
    </section>
  );
}

/**
 * The child's open suggestions (SPEC 14, TASK-13), shown only when there are some. Approving
 * one reloads the targets and the list (its level or status changed); either answer takes it
 * off the list at once. One resolved or gone stale elsewhere (a 409) stays with its outcome and
 * the reason, without its buttons, and the targets reload (TASK-40).
 */
function SuggestionsSection({
  open,
  targets,
  onApproved,
  onTargetsChanged,
}: {
  open: Loaded<Suggestion[]>;
  targets: Target[] | undefined;
  onApproved: () => void;
  onTargetsChanged: () => void;
}) {
  const { reference } = useHousehold();
  const { t } = useText();
  if (open.error) return <ErrorBanner message={open.error} />;
  const list = open.data ?? [];
  if (list.length === 0) return null;
  return (
    <section aria-label={t("parent.suggestions.aria")} className="panel">
      <h2>{t("parent.suggestions.title")}</h2>
      <p className="hint">{t("parent.suggestions.hint")}</p>
      <SuggestionList
        suggestions={list}
        targets={targets}
        reference={reference}
        onResolved={(updated, elsewhere) => {
          if (elsewhere) {
            open.setData(list.map((s) => (s.id === updated.id ? updated : s)));
            onTargetsChanged();
            return;
          }
          open.setData(list.filter((s) => s.id !== updated.id));
          if (updated.status === "approved") onApproved();
        }}
      />
    </section>
  );
}

/** The page-head action's wording while practice can't run (TASK-63). */
function setupLabel(t: TFn, setup: SetupStep): string {
  switch (setup.step) {
    case "makeGoal":
      return t("parent.childPage.setup.makeGoal");
    case "approveDraft":
      return t("parent.childPage.setup.approveDraft");
    case "addRecording":
      return t("parent.childPage.setup.addRecording");
    case "addPicture":
      return t("parent.childPage.setup.addPicture");
  }
}

type Next = { step: "makeGoal" } | { step: "approveDraft"; goalId: number };

/**
 * What a parent has to do next with goals (TASK-32): approve the newest draft whenever there is
 * one, even beside an approved goal, so a later draft is not missed (TASK-52); otherwise make a
 * goal while none is approved. Null with an approved goal and no draft, or while loading.
 */
function nextStep(goals: Goal[] | undefined): Next | null {
  if (!goals) return null;
  const drafts = goals.filter((g) => g.status === "draft");
  const newest = drafts.reduce<Goal | null>(
    (a, g) => (a === null || g.created_at > a.created_at || (g.created_at === a.created_at && g.id > a.id) ? g : a),
    null,
  );
  if (newest) return { step: "approveDraft", goalId: newest.id };
  return goals.some((g) => g.status === "approved") ? null : { step: "makeGoal" };
}

/** The next-step panel: its title and links always show; the line under them is a tip. */
function NextStep({ childId, next }: { childId: number; next: Next }) {
  const { t } = useText();
  // The make-a-goal paths (TASK-68): SLP's written goals, a sound the parent knows, or not sure yet.
  const paths = [
    {
      to: `/parent/children/${childId}/goals/paste`,
      link: t("parent.walkthrough.next.makeGoal.slp.link"),
      hint: t("parent.walkthrough.next.makeGoal.slp.hint"),
    },
    {
      to: `/parent/children/${childId}/goals/new`,
      link: t("parent.walkthrough.next.makeGoal.sound.link"),
      hint: t("parent.walkthrough.next.makeGoal.sound.hint"),
    },
    {
      to: `/parent/children/${childId}/confusion`,
      link: t("parent.walkthrough.next.makeGoal.unsure.link"),
      hint: t("parent.walkthrough.next.makeGoal.unsure.hint"),
    },
  ];
  return (
    <section aria-label={t("parent.walkthrough.nextAria")} className="banner info next-step">
      {next.step === "makeGoal" ? (
        <>
          <h2>{t("parent.walkthrough.next.makeGoal.title")}</h2>
          <WalkthroughTip>{t("parent.walkthrough.next.makeGoal.tip")}</WalkthroughTip>
          {/* Three ways in, in plain words, for a parent with or without a speech therapist (TASK-68). */}
          <p>{t("parent.walkthrough.next.makeGoal.question")}</p>
          <ul className="stack goal-paths">
            {paths.map(({ to, link, hint }) => (
              <li key={to} className="row wrap">
                <Link to={to} className="button primary">
                  {link}
                </Link>
                <span>{hint}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <h2>{t("parent.walkthrough.next.approveDraft.title")}</h2>
          <WalkthroughTip>{t("parent.walkthrough.next.approveDraft.tip")}</WalkthroughTip>
          <div className="row wrap">
            <Link to={`/parent/goals/${next.goalId}`} className="button primary">
              {t("parent.walkthrough.next.approveDraft.open")}
            </Link>
          </div>
        </>
      )}
    </section>
  );
}

function useBandText() {
  const { reference } = useHousehold();
  const { t } = useText();
  return (child: Child) => {
    const band = currentBand(reference, child);
    return band ? bandLabel(t, reference.age_defaults, band) : t("parent.childPage.thisAge");
  };
}

/** SPEC 7: an age-default child moved to the new band's settings; shown until acknowledged. */
function MovedNotice({ child, onDone }: { child: Child; onDone: (c: Child) => void }) {
  const { reference } = useHousehold();
  const bandText = useBandText();
  const { t } = useText();
  const from = child.settings_moved_from;
  const ack = useAction(async () =>
    onDone(
      await unwrap(
        api.POST("/api/children/{child_id}/age-defaults", { params: { path: { child_id: child.id } }, body: { action: "acknowledge" } }),
      ),
    ),
  );
  if (!from) return null;
  const old = matchBand(reference.age_defaults, from);
  return (
    <section aria-label={t("parent.childPage.movedAria")} className="banner notice">
      <h2>{t("parent.childPage.movedTitle")}</h2>
      <p>
        {t("parent.childPage.movedText", {
          name: child.name,
          band: bandText(child),
          from: old ? t("parent.childPage.movedFrom", { band: bandLabel(t, reference.age_defaults, old) }) : "",
        })}
      </p>
      <div className="compare">
        <div>
          <h3>{t("parent.childPage.before")}</h3>
          <SettingsList settings={from} />
        </div>
        <div>
          <h3>{t("parent.childPage.now")}</h3>
          <SettingsList settings={child.settings} />
        </div>
      </div>
      <ErrorBanner message={ack.error} />
      <div className="row">
        <button type="button" className="primary" onClick={() => void ack.run()} disabled={ack.busy}>
          {t("parent.childPage.ok")}
        </button>
        <Link to={`/parent/children/${child.id}/edit`} className="button secondary">
          {t("parent.childPage.adjustSettings")}
        </Link>
      </div>
    </section>
  );
}

/** SPEC 7: a custom child crossed a band; the new defaults are offered, never applied silently. */
function BandOffer({ child, onDone }: { child: Child; onDone: (c: Child) => void }) {
  const { reference } = useHousehold();
  const { t } = useText();
  const offer = child.band_offer;
  const answer = useAction(async (action: "apply" | "dismiss") =>
    onDone(
      await unwrap(api.POST("/api/children/{child_id}/age-defaults", { params: { path: { child_id: child.id } }, body: { action } })),
    ),
  );
  if (!offer) return null;
  const band = matchBand(reference.age_defaults, offer) ?? currentBand(reference, child);
  return (
    <section aria-label={t("parent.childPage.offerAria")} className="banner notice">
      <h2>
        {t("parent.childPage.offerTitle", {
          band: band ? bandLabel(t, reference.age_defaults, band) : t("parent.childPage.offerNewDefaults"),
        })}
      </h2>
      <p>
        {t("parent.childPage.offerText", { name: child.name })}
      </p>
      <div className="compare">
        <div>
          <h3>{t("parent.childPage.yourSettings")}</h3>
          <SettingsList settings={child.settings} />
        </div>
        <div>
          <h3>{t("parent.childPage.newDefaults")}</h3>
          <SettingsList settings={offer} />
        </div>
      </div>
      <ErrorBanner message={answer.error} />
      <div className="row">
        <button type="button" className="primary" onClick={() => void answer.run("apply")} disabled={answer.busy}>
          {t("parent.childPage.useNewDefaults")}
        </button>
        <button type="button" className="secondary" onClick={() => void answer.run("dismiss")} disabled={answer.busy}>
          {t("parent.childPage.keepMySettings")}
        </button>
      </div>
    </section>
  );
}

function ApproachSection({ child, onChanged }: { child: Child; onChanged: (c: Child) => void }) {
  const { reference } = useHousehold();
  const reviewSuffix = useReviewSuffix();
  const { t, tRich, refName, refDescription, terms } = useText();
  const current = reference.approaches[child.approach.id];
  const others = Object.values(reference.approaches).filter((a) => a.id !== child.approach.id);
  const [next, setNext] = useState(others[0]?.id ?? "");
  const [preview, setPreview] = useState<ApproachChangePreview | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const load = useAction(async () => {
    setPreview(null);
    setConfirmArchive(false);
    setPreview(
      await unwrap(
        api.GET("/api/children/{child_id}/approach-change", {
          params: { path: { child_id: child.id }, query: { approach_id: next } },
        }),
      ),
    );
  });
  const apply = useAction(async () => {
    if (!preview) return;
    let updated: Child;
    try {
      updated = await unwrap(
        api.POST("/api/children/{child_id}/approach", {
          params: { path: { child_id: child.id } },
          body: {
            approach_id: preview.approach.id,
            archive_unsupported: preview.unsupported.length > 0 && confirmArchive,
            // Bound to what the parent saw: a different set answers 409 (SPEC 7, TASK-40).
            unsupported_ids: preview.unsupported.map((tg) => tg.id),
          },
        }),
      );
    } catch (e) {
      // The targets changed since the preview: show the new one, to be confirmed again.
      if (serverCode(e)?.code === "approach_change_confirm") {
        const fresh = await unwrap(
          api.GET("/api/children/{child_id}/approach-change", {
            params: { path: { child_id: child.id }, query: { approach_id: preview.approach.id } },
          }),
        );
        setConfirmArchive(false);
        setPreview(fresh);
      }
      throw e;
    }
    setPreview(null);
    onChanged(updated);
  });

  /** The approach's rule in one sentence, with a trailing space; "" when its headline setting is missing. */
  function schedulerRule(id: string, config: Record<string, unknown>): string {
    if (id === "accuracy" && typeof config.threshold === "number") {
      return `${t("term.schedulerRule.accuracy", { rate: schedulerRate(config.threshold, terms) })} `;
    }
    if (id === "time_based" && typeof config.rotate_every_sessions === "number") {
      return `${t("term.schedulerRule.time_based", { count: config.rotate_every_sessions })} `;
    }
    return "";
  }

  const moves = new Map((preview?.level_moves ?? []).map((m) => [m.target_id, m]));
  const needsConfirm = (preview?.unsupported.length ?? 0) > 0;
  const hints = useFieldHints({ confirm: needsConfirm && !confirmArchive && t("parent.fieldHint.childPage.confirmArchive") });

  return (
    <section aria-label={t("parent.childPage.approachAria")} className="panel">
      <h2>{t("parent.childPage.approachTitle")}</h2>
      <p>
        <RefLabel entry={child.approach} />
      </p>
      {current && (
        <>
          <p className="hint">{refDescription(current)}</p>
          <p className="hint">
            {t("parent.childPage.approachDetails", {
              activities: current.session_template.map((a) => (isActivityName(a) ? t(`term.activity.${a}`) : a)).join(", "),
              rule: schedulerRule(current.scheduler.id, current.scheduler.config ?? {}),
            })}
          </p>
          {Object.keys(current.scheduler.config ?? {}).length > 0 && (
            <details className="hint">
              <summary>{t("parent.childPage.approachExact")}</summary>
              <p>
                {t("parent.childPage.approachExactList", {
                  scheduler: isSchedulerId(current.scheduler.id) ? t(`term.scheduler.${current.scheduler.id}`) : current.scheduler.id,
                  config: Object.entries(current.scheduler.config ?? {})
                    .map(([k, v]) =>
                      isSchedulerConfigKey(k)
                        ? t(`term.schedulerConfig.${k}`, { value: schedulerConfigValue(k, v, terms) })
                        : `${k} ${String(v)}`,
                    )
                    .join(", "),
                })}
              </p>
            </details>
          )}
        </>
      )}
      {others.length > 0 && (
        <div className="row wrap">
          <label>
            {t("parent.childPage.switchTo")}
            <select
              value={next}
              onChange={(e) => {
                setNext(e.target.value);
                setPreview(null);
              }}
            >
              {others.map((a) => (
                <option key={a.id} value={a.id}>
                  {refName(a)}
                  {reviewSuffix(a.review.status)}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="secondary" onClick={() => void load.run()} disabled={load.busy || !next}>
            {t("parent.childPage.previewChange")}
          </button>
        </div>
      )}
      <ErrorBanner message={load.error} />
      {preview && (
        <section aria-label={t("parent.childPage.changesAria")} className="preview">
          <h3>
            {tRich("parent.childPage.changesTitle", { approach: <RefLabel entry={preview.approach} /> })}
          </h3>
          {preview.kept.length === 0 && preview.unsupported.length === 0 && <p>{t("parent.childPage.noneAffected")}</p>}
          {preview.kept.length > 0 && (
            <>
              <h4>{t("parent.childPage.keptTitle")}</h4>
              <ul>
                {preview.kept.map((tg) => {
                  const m = moves.get(tg.id);
                  return (
                    <li key={tg.id}>
                      <TargetName reference={reference} target={tg} />:{" "}
                      {m
                        ? t("parent.childPage.levelMoves", {
                            from: t(`term.levelShort.${m.from_level}`),
                            to: t(`term.levelShort.${m.to_level}`),
                          })
                        : t("parent.childPage.staysAt", { level: t(`term.levelShort.${tg.level}`) })}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {needsConfirm && (
            <>
              <h4>{t("parent.childPage.archivedTitle")}</h4>
              <ul>
                {preview.unsupported.map((tg) => (
                  <li key={tg.id}>
                    <TargetName reference={reference} target={tg} /> ({t(`term.levelShort.${tg.level}`)})
                  </li>
                ))}
              </ul>
              <label className="check">
                <input
                  type="checkbox"
                  checked={confirmArchive}
                  onChange={(e) => setConfirmArchive(e.target.checked)}
                  {...hints.input("confirm")}
                />
                {t("parent.childPage.archiveThese", { count: preview.unsupported.length })}
              </label>
              {hints.error("confirm")}
            </>
          )}
          <ErrorBanner message={apply.error} />
          <div className="row">
            <button type="button" className="primary" {...hints.button(apply.busy)} onClick={hints.guard(() => void apply.run())}>
              {t("parent.childPage.switchApproach")}
            </button>
            <button type="button" className="secondary" onClick={() => setPreview(null)}>
              {t("parent.childPage.cancel")}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}

function goalSource(t: TFn, source: Goal["source"]): string {
  switch (source) {
    case "lists":
      return t("parent.childPage.goalSource.lists");
    case "slp_text":
      return t("parent.childPage.goalSource.slp_text");
    case "confusion":
      return t("parent.childPage.goalSource.confusion");
    case "intelligibility":
      return t("parent.childPage.goalSource.intelligibility");
  }
}

function GoalsSection({ childId, goals, error, loading }: { childId: number; goals: Goal[] | undefined; error: string | null; loading: boolean }) {
  const { t } = useText();
  const [showArchived, setShowArchived] = useState(false);
  // Newest first in each group.
  const all = [...(goals ?? [])].reverse();
  const drafts = all.filter((g) => g.status === "draft");
  const approved = all.filter((g) => g.status === "approved");
  const old = all.filter((g) => g.status === "archived");
  const archived = old.length;
  return (
    <section aria-label={t("parent.childPage.goalsAria")} className="panel">
      <div className="panel-head">
        <h2>{t("parent.childPage.goalsTitle")}</h2>
      </div>
      <div className="row wrap">
        <Link to={`/parent/children/${childId}/goals/new`} className="button secondary">
          {t("parent.childPage.pickFromLists")}
        </Link>
        <Link to={`/parent/children/${childId}/goals/paste`} className="button secondary">
          {t("parent.childPage.pasteSlpGoals")}
        </Link>
      </div>
      <ErrorBanner message={error} />
      {loading && <Loading />}
      {!loading && drafts.length + approved.length === 0 && !(showArchived && archived > 0) && <p>{t("parent.childPage.noGoals")}</p>}
      {/* Drafts and approved goals apart, so a draft is never mistaken for one in practice (TASK-52). */}
      <GoalGroup id="goals-draft" title={t("parent.childPage.goalsDraftTitle")} hint={t("parent.childPage.goalsDraftHint")} goals={drafts} />
      <GoalGroup id="goals-approved" title={t("parent.childPage.goalsApprovedTitle")} goals={approved} />
      {showArchived && <GoalGroup id="goals-archived" title={t("parent.childPage.goalsArchivedTitle")} goals={old} />}
      {archived > 0 && (
        <button type="button" className="link" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? t("parent.childPage.hideArchived") : t("parent.childPage.showArchived", { count: archived })}
        </button>
      )}
    </section>
  );
}

/** One group of the goals panel, left out when it has no goals. A draft says it is not practiced yet. */
function GoalGroup({ id, title, hint, goals }: { id: string; title: string; hint?: string; goals: Goal[] }) {
  const { t } = useText();
  if (goals.length === 0) return null;
  return (
    <section aria-labelledby={id} className={`goal-group ${goals[0]!.status}`}>
      <h3 id={id}>{title}</h3>
      {hint && <p className="hint">{hint}</p>}
      <ul className="list">
        {goals.map((g) => (
          <li key={g.id}>
            <Link to={`/parent/goals/${g.id}`} className="tap-link">
              {goalSource(t, g.source)}, {new Date(g.created_at).toLocaleDateString()}
            </Link>{" "}
            <span className={`status ${g.status}`}>{t(`parent.goalStatus.${g.status}`)}</span>
            {g.status === "draft" && <> · {t("parent.childPage.notPracticedYet")}</>} ·{" "}
            {t("parent.childPage.goalTargets", { count: g.targets.length })}
          </li>
        ))}
      </ul>
    </section>
  );
}

function TargetsSection({
  childId,
  targets,
  error,
  loading,
}: {
  childId: number;
  targets: Target[] | undefined;
  error: string | null;
  loading: boolean;
}) {
  const { reference } = useHousehold();
  const { t } = useText();
  const live = (targets ?? []).filter((tg) => tg.status !== "archived");
  return (
    <section aria-label={t("parent.childPage.targetsAria")} className="panel">
      <div className="panel-head">
        <h2>{t("parent.childPage.targetsTitle")}</h2>
        <Link to={`/parent/children/${childId}/progress`} className="button secondary small">
          {t("parent.progress.open")}
        </Link>
      </div>
      <ErrorBanner message={error} />
      {loading && <Loading />}
      {!loading && live.length === 0 && <p>{t("parent.childPage.noTargets")}</p>}
      <ul className="list">
        {live.map((tg) => (
          <li key={tg.id}>
            <TargetName reference={reference} target={tg} /> · {t(`term.levelShort.${tg.level}`)}
            {tg.status === "mastered" && <span className="status approved">{t("parent.childPage.mastered")}</span>} ·{" "}
            {t("parent.childPage.wordCount", { count: tg.words.filter((w) => w.role === "target").length })}
            {tg.status === "active" && <ProgressLine target={tg} />}
            {tg.status === "active" &&
              tg.recording_needs
                .filter((n) => n.level === tg.level)
                .map((n) => (
                  <div key={n.level}>
                    <p className="hint">{n.sounds.length > 0 ? t("parent.childPage.leftOut") : t("parent.childPage.leftOutNoSound")}</p>
                    <NeedWarning reference={reference} need={n} />
                  </div>
                ))}
          </li>
        ))}
      </ul>
      <p className="row wrap">
        {/* The SLP summary PDF for the progress page's default range (SPEC 14, TASK-38). */}
        <a className="button secondary small" href={slpSummaryHref(childId, DEFAULT_WEEKS)} download>
          {t("term.progress.slpSummary")}
        </a>
        <span className="hint">{t("parent.childPage.slpSummaryRange")}</span>
      </p>
    </section>
  );
}

/** Where an active target stands with its scheduler (SPEC 11): "needs N more tries" until the
 * accuracy window fills, then how often it was right; under Cycles, whether it is its turn. */
function ProgressLine({ target }: { target: Target }) {
  const { t } = useText();
  const p = target.progress;
  if (!p) return null;
  if (p.needs_more != null && p.needs_more > 0) {
    return <p className="hint">{t("parent.childPage.needsMore", { count: p.needs_more })}</p>;
  }
  if (p.needs_more === 0 && p.accuracy != null && p.window_attempts != null) {
    const percent = `${Math.round(p.accuracy * 100)}%`;
    return <p className="hint">{t("parent.childPage.recentRight", { percent, count: p.window_attempts })}</p>;
  }
  if (p.in_turn) return <p className="hint">{t("parent.childPage.inTurn", { cycle: p.cycle ?? 1 })}</p>;
  return null;
}

function DeleteChild({ child }: { child: Child }) {
  const { t } = useText();
  const del = useAction(async () => {
    await check(api.DELETE("/api/children/{child_id}", { params: { path: { child_id: child.id } } }));
    navigate("/parent");
  });
  return (
    <>
      <p className="hint">{t("parent.childPage.deleteHint")}</p>
      <ErrorBanner message={del.error} />
      <ConfirmButton
        label={t("parent.childPage.removeButton", { name: child.name })}
        question={t("parent.childPage.removeQuestion", { name: child.name })}
        confirmLabel={t("parent.childPage.removeConfirm")}
        danger="solid"
        onConfirm={() => void del.run()}
        disabled={del.busy}
      />
    </>
  );
}

/** The confusion log on the child page (SPEC 12, TASK-9): the way in to the quick-add, and the newest entries. */
function ConfusionSection({ childId }: { childId: number }) {
  const { t } = useText();
  const recent = useLoad(
    () => unwrap(api.GET("/api/children/{child_id}/confusion", { params: { path: { child_id: childId }, query: { limit: RECENT_CONFUSION } } })),
    [childId],
  );
  const logPath = `/parent/children/${childId}/confusion`;
  return (
    <section aria-label={t("term.confusionLog")} className="panel">
      <div className="panel-head">
        <h2>{t("term.confusionLog")}</h2>
        <Link to={logPath} className="button primary small">
          {t("parent.confusion.logOne")}
        </Link>
      </div>
      <p className="hint">{t("parent.confusion.sectionHint")}</p>
      <ErrorBanner message={recent.error} />
      {recent.loading && <Loading />}
      {recent.data && <EntryList entries={recent.data} />}
      {recent.data && recent.data.length > 0 && (
        <div className="row wrap">
          <Link to={logPath} className="tap-link">
            {t("parent.confusion.seeAll")}
          </Link>
          <Link to={`${logPath}#${ANALYSIS_ANCHOR}`} className="tap-link">
            {t("term.confusionAnalysis.title")}
          </Link>
        </div>
      )}
    </section>
  );
}

/** Intelligibility (SPEC 13, TASK-16): the latest rated check's percent and a link to the page. */
function IntelligibilitySection({ childId }: { childId: number }) {
  const { t } = useText();
  const probes = useLoad(() => unwrap(api.GET("/api/children/{child_id}/probes", { params: { path: { child_id: childId } } })), [childId]);
  const latest = probes.data?.find((p) => p.percent_understood !== null);
  const percent = percentText(t, latest?.percent_understood);
  return (
    <section aria-label={t("term.intelligibility")} className="panel">
      <div className="panel-head">
        <h2>{t("term.intelligibility")}</h2>
        <Link to={`/parent/children/${childId}/intelligibility`} className="button primary small">
          {t("parent.intelligibility.open")}
        </Link>
      </div>
      <p className="hint">{t("parent.intelligibility.sectionHint")}</p>
      <ErrorBanner message={probes.error} />
      {probes.data && <p>{percent ? t("parent.intelligibility.latest", { percent }) : t("parent.intelligibility.noneRated")}</p>}
    </section>
  );
}
