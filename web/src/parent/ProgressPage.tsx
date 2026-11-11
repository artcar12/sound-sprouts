import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { api } from "../api/client";
import { unwrap, useLoad } from "../api/hooks";
import type { ChildProgress, ErrorTrend, IntelligibilityPoint, Level, LevelMark, TargetSeries, VolumePeriod } from "../api/types";
import { targetTitle } from "../reference";
import { Link } from "../router";
import { useHousehold } from "../session";
import { type TFn, useText } from "../text";
import { ErrorBanner, Loading } from "../ui";

/** The range choices: weeks back, and how the periods are grouped. */
export const RANGE_WEEKS = [4, 12, 26, 52] as const;
type Weeks = (typeof RANGE_WEEKS)[number];
/**
 * The range the page opens on once a child has some history, and the one the child page's PDF
 * link covers. A child whose first try is inside the last SHORT_WEEKS opens on that instead
 * (TASK-61), so a new family sees days, not one dot.
 */
export const DEFAULT_WEEKS: Weeks = 12;
export const SHORT_WEEKS: Weeks = 4;
export const GROUPS = ["day", "week"] as const;
export const CHANGE_REASONS = ["manual", "scheduler", "approach_change"] as const;
const LEVEL_ORDER: Level[] = ["isolation", "syllable", "word", "phrase", "sentence"];

// Categorical chart colors (styles.css tokens, validated for color-blind separation and 3:1 on
// the panel). Assigned in this fixed order, never cycled; a sixth series folds into "other".
const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const OTHER = "var(--chart-other)";
const UNTAGGED = "var(--chart-untagged)";
const color = (i: number): string => SERIES[i % SERIES.length] ?? OTHER;
/**
 * SPEC 14: the five most frequent error types each get a series, the sixth on fold into one.
 * The PDF folds at the same count (app/reports/charts.py FOLD_AFTER; a pytest reads this line).
 */
export const TOP_ERROR_TYPES = 5;

/** The error types drawn as their own series, and the ones folded into "Everything else". */
export function foldErrorTypes(types: readonly string[]): { shown: string[]; folded: string[] } {
  return { shown: types.slice(0, TOP_ERROR_TYPES), folded: types.slice(TOP_ERROR_TYPES) };
}

/**
 * Accuracy from 0 to 1 as a percent with one decimal (62.5), half up, the same in chart, tooltip
 * and table, and in the PDF (accuracy_text in app/reports/slp_summary.py). toPrecision(12) drops
 * the float's last-bit error first, so 0.5025 (502.49999999999994 times 1000) is 50.3 (SPEC 14).
 */
export function accuracyPercent(accuracy: number): number {
  return Math.round(Number((accuracy * 1000).toPrecision(12))) / 10;
}

function percentLabel(n: number): string {
  return n.toLocaleString([], { maximumFractionDigits: 1 });
}
const HEIGHT = 220;

/** "Nov 2" for a period's first day (an ISO date, read on the local calendar). */
function shortDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).toLocaleDateString([], { month: "short", day: "numeric" });
}

function fromDateTime(iso: string): string {
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}

/** A date on this device's calendar as an ISO day (2026-11-09). */
function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The start and end dates for "the last N weeks" on this device's calendar. */
function rangeFor(weeks: number, today = new Date()): { start: string; end: string; group: "day" | "week" } {
  const start = new Date(today);
  start.setDate(today.getDate() - ((today.getDay() + 6) % 7) - (weeks - 1) * 7); // Monday, weeks back
  return { start: localIso(start), end: localIso(today), group: weeks <= 4 ? "day" : "week" };
}

/**
 * The range to open on (TASK-61): SHORT_WEEKS by day when the child has no try yet or the first
 * one falls inside that range (an ISO day from the server, on this device's calendar), else
 * DEFAULT_WEEKS.
 */
export function openingWeeks(firstPractice: string | null | undefined, today = new Date()): Weeks {
  if (!firstPractice) return SHORT_WEEKS;
  return firstPractice >= rangeFor(SHORT_WEEKS, today).start ? SHORT_WEEKS : DEFAULT_WEEKS;
}

/** This week's sessions and scored tries: the volume periods from this Monday on (day or week). */
export function thisWeek(volume: readonly VolumePeriod[], today = new Date()): { sessions: number; tries: number } {
  const monday = rangeFor(1, today).start;
  let sessions = 0;
  let tries = 0;
  for (const v of volume) {
    if (v.period < monday) continue;
    sessions += v.sessions;
    tries += v.scored_attempts;
  }
  return { sessions, tries };
}

/** The SLP summary PDF for the same range (SPEC 14, TASK-18): a plain GET the browser downloads. */
export function slpSummaryHref(childId: number, weeks: Weeks): string {
  const { start, end } = rangeFor(weeks);
  const query = new URLSearchParams({ start, end, tz: deviceTimeZone() });
  return `/api/children/${childId}/slp-summary.pdf?${query.toString()}`;
}

function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Progress views (SPEC 14, TASK-17): per child, accuracy over time per target and level (with
 * level changes marked), what the parent heard on misses, practice volume and the
 * intelligibility trend. Every series comes from `GET /api/children/{child_id}/progress`,
 * worked out on the server from the attempts and ratings; this screen only draws it. Each
 * chart has a "Show the numbers" table, so nothing is read from color alone.
 */
export function ProgressPage({ childId }: { childId: number }) {
  const { t } = useText();
  // null until the parent picks a range; the page then opens on openingWeeks (TASK-61).
  const [picked, setPicked] = useState<Weeks | null>(null);
  const path = { params: { path: { child_id: childId } } };
  const child = useLoad(() => unwrap(api.GET("/api/children/{child_id}", path)), [childId]);
  const progress = useLoad(async () => {
    const fetchWeeks = (w: Weeks) =>
      unwrap(
        api.GET("/api/children/{child_id}/progress", {
          params: { path: { child_id: childId }, query: { ...rangeFor(w), tz: deviceTimeZone() } },
        }),
      );
    if (picked !== null) return { weeks: picked, data: await fetchWeeks(picked) };
    // Ask for the usual range; a short history asks again, before anything is drawn.
    const usual = await fetchWeeks(DEFAULT_WEEKS);
    const opening = openingWeeks(usual.first_practice);
    return opening === DEFAULT_WEEKS ? { weeks: opening, data: usual } : { weeks: opening, data: await fetchWeeks(opening) };
  }, [childId, picked]);

  if (child.loading) return <Loading />;
  if (!child.data) return <ErrorBanner message={child.error ?? t("parent.childPage.notFound")} />;
  const name = child.data.name;
  const data = progress.data?.data;
  const weeks = picked ?? progress.data?.weeks ?? DEFAULT_WEEKS;

  return (
    <div className="stack">
      <Link to={`/parent/children/${childId}`} className="tap-link">
        {t("parent.progress.back", { name })}
      </Link>
      <h1>{t("parent.progress.pageTitle", { name })}</h1>
      <p className="hint">{t("parent.progress.hint")}</p>
      <label className="range-pick">
        {t("parent.progress.rangeLabel")}
        <select value={weeks} onChange={(e) => setPicked(Number(e.target.value) as Weeks)}>
          {RANGE_WEEKS.map((w) => (
            <option key={w} value={w}>
              {t(`parent.progress.range.${w}`)}
            </option>
          ))}
        </select>
      </label>
      <p className="row wrap">
        <a className="button secondary" href={slpSummaryHref(childId, weeks)} download>
          {t("term.progress.slpSummary")}
        </a>
        <span className="hint">{t("term.progress.slpSummaryHint")}</span>
      </p>
      <ErrorBanner message={progress.error} />
      {progress.loading && <Loading />}
      {data && (
        <>
          <Summary data={data} />
          <AccuracySection data={data} />
          <ErrorsSection data={data} />
          <VolumeSection data={data} />
          <IntelligibilitySection childId={childId} points={data.intelligibility} />
        </>
      )}
    </div>
  );
}

/** One plain line before the charts (TASK-61): this week's practice and what is being practised. */
function Summary({ data }: { data: ChildProgress }) {
  const { t, refName } = useText();
  const { reference } = useHousehold();
  const { sessions, tries } = thisWeek(data.volume);
  const practising = data.targets.filter((target) => target.status === "active");
  const week = t("parent.progress.summaryWeek", {
    sessions: t("parent.progress.summarySessions", { count: sessions }),
    tries: t("parent.progress.summaryTries", { count: tries }),
  });
  const what =
    practising.length === 0
      ? t("parent.progress.summaryNothing")
      : t("parent.progress.summaryPractising", {
          targets: practising.map((target) => targetTitle(t, refName, reference, target)).join(t("common.listSep")),
        });
  return <p>{`${week} ${what}`}</p>;
}

/** Chart width follows the panel; without ResizeObserver (tests, old browsers) it is fixed. */
function ChartBox({ label, children }: { label: string; children: (width: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.floor(entry?.contentRect.width ?? 0);
      if (w > 0) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="chart-box" role="img" aria-label={label}>
      {children(width)}
    </div>
  );
}

function Numbers({ children }: { children: ReactNode }) {
  const { t } = useText();
  return (
    <details>
      <summary>{t("parent.progress.numbers")}</summary>
      <div className="table-scroll">
        <table className="data-table">{children}</table>
      </div>
    </details>
  );
}

function periodLabel(t: TFn, group: ChildProgress["group"], iso: string): string {
  return t("parent.progress.period", { group: t(`parent.progress.group.${group}`), date: shortDate(iso) });
}

const axisTick = { fill: "var(--muted)", fontSize: 12 };
const grid = <CartesianGrid stroke="var(--line)" vertical={false} />;

// --- accuracy ------------------------------------------------------------------------------

function AccuracySection({ data }: { data: ChildProgress }) {
  const { t } = useText();
  return (
    <section aria-label={t("term.progress.accuracy")} className="panel stack">
      <h2>{t("term.progress.accuracy")}</h2>
      <p className="hint">
        {t("term.progress.accuracyHint")} {t("parent.progress.closeNote", { percent: Math.round(data.close_weight * 100) })}
      </p>
      {data.targets.length === 0 && <p>{t("parent.progress.noTargets")}</p>}
      {data.targets.map((target) => (
        <TargetChart key={target.target_id} target={target} data={data} />
      ))}
    </section>
  );
}

function TargetChart({ target, data }: { target: TargetSeries; data: ChildProgress }) {
  const { t, refName } = useText();
  const { reference } = useHousehold();
  const title = targetTitle(t, refName, reference, target);
  const levels = LEVEL_ORDER.filter((lv) => target.points.some((p) => p.level === lv));
  const rows = data.periods.map((period) => {
    const row: Record<string, string | number | null> = { period };
    for (const p of target.points) if (p.period === period) row[p.level] = accuracyPercent(p.accuracy);
    return row;
  });
  const status =
    target.status === "mastered"
      ? `, ${t("parent.progress.mastered")}`
      : target.status === "archived"
        ? `, ${t("parent.progress.archived")}`
        : "";
  return (
    <article className="stack tight" aria-label={title}>
      <div className="panel-head">
        <h3>{title}</h3>
        <span className="hint">
          {t("parent.progress.now", { level: t(`term.levelShort.${target.level}`) })}
          {status}
        </span>
      </div>
      {target.points.length === 0 ? (
        <p className="hint">{t("parent.progress.noPractice")}</p>
      ) : (
        <ChartBox label={title}>
          {(width) => (
            <LineChart width={width} height={HEIGHT} data={rows} margin={{ top: 16, right: 16, bottom: 4, left: 0 }}>
              {grid}
              <XAxis dataKey="period" tickFormatter={shortDate} tick={axisTick} stroke="var(--line)" />
              <YAxis domain={[0, 100]} ticks={[0, 50, 100]} unit="%" width={44} tick={axisTick} stroke="var(--line)" />
              <Tooltip
                labelFormatter={(v) => periodLabel(t, data.group, String(v))}
                formatter={(v, key) => [t("parent.progress.right", { percent: percentLabel(Number(v)) }), t(`term.levelShort.${key as Level}`)]}
              />
              {levels.length > 1 && <Legend formatter={(key) => t(`term.levelShort.${key as Level}`)} />}
              {target.level_changes.map((m, i) => (
                <ReferenceLine
                  key={i}
                  x={m.period}
                  stroke="var(--muted)"
                  strokeDasharray="4 4"
                  label={{ value: markerText(t, m), position: "insideTopLeft", fill: "var(--muted)", fontSize: 12 }}
                />
              ))}
              {levels.map((lv) => (
                <Line
                  key={lv}
                  dataKey={lv}
                  name={lv}
                  stroke={color(LEVEL_ORDER.indexOf(lv))}
                  strokeWidth={2}
                  dot={{ r: 4 }}
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          )}
        </ChartBox>
      )}
      {target.level_changes.length > 0 && (
        <div>
          <h4>{t("parent.progress.changesTitle")}</h4>
          <ul className="list" aria-label={t("parent.progress.changesTitle")}>
            {target.level_changes.map((m, i) => (
              <li key={i}>{changeText(t, m)}</li>
            ))}
          </ul>
        </div>
      )}
      {target.points.length > 0 && (
        <Numbers>
          <thead>
            <tr>
              <th>{t("parent.progress.colPeriod")}</th>
              <th>{t("parent.progress.colLevel")}</th>
              <th>{t("parent.progress.colTries")}</th>
              <th>{t("parent.progress.colRight")}</th>
            </tr>
          </thead>
          <tbody>
            {target.points.map((p, i) => (
              <tr key={i}>
                <td>{periodLabel(t, data.group, p.period)}</td>
                <td>{t(`term.levelShort.${p.level}`)}</td>
                <td>{p.attempts}</td>
                <td>{t("parent.progress.right", { percent: percentLabel(accuracyPercent(p.accuracy)) })}</td>
              </tr>
            ))}
          </tbody>
        </Numbers>
      )}
    </article>
  );
}

function statusWord(t: TFn, status: LevelMark["to_status"]): string {
  if (status === "mastered") return t("parent.progress.mastered");
  if (status === "archived") return t("parent.progress.archived");
  return t("parent.progress.active");
}

function markerText(t: TFn, m: LevelMark): string {
  if (m.to_status && m.to_status !== m.from_status && m.from_level === m.to_level) {
    return t("parent.progress.marker", { level: statusWord(t, m.to_status) });
  }
  return t("parent.progress.marker", { level: t(`term.levelShort.${m.to_level}`) });
}

function changeText(t: TFn, m: LevelMark): string {
  const date = fromDateTime(m.at);
  const why = t(`parent.progress.why.${m.reason}`);
  if (m.to_status && m.to_status !== m.from_status && m.from_level === m.to_level) {
    return t("parent.progress.changeStatus", { date, status: statusWord(t, m.to_status), why });
  }
  return t("parent.progress.changeLevel", { date, level: t(`term.levelShort.${m.to_level}`), why });
}

// --- error types ---------------------------------------------------------------------------

function useErrorName(): (id: string) => string {
  const { t, refName } = useText();
  const { reference } = useHousehold();
  return (id) => {
    if (id === "distortion") return t("term.errorType.distortion");
    if (id === "other") return t("term.errorType.other");
    const p = reference.processes[id];
    return p ? refName(p) : id;
  };
}

function ErrorsSection({ data }: { data: ChildProgress }) {
  const { t } = useText();
  const errorName = useErrorName();
  const trend: ErrorTrend = data.errors;
  const { shown, folded } = foldErrorTypes(trend.error_types);
  const anyMissed = trend.periods.some((p) => p.missed > 0);
  const rows = trend.periods.map((p) => {
    const row: Record<string, string | number> = { period: p.period, untagged: p.untagged };
    for (const id of shown) row[id] = p.counts[id] ?? 0;
    row.folded = folded.reduce((n, id) => n + (p.counts[id] ?? 0), 0);
    return row;
  });
  const title = t("term.progress.errors");
  return (
    <section aria-label={title} className="panel stack">
      <h2>{title}</h2>
      {!anyMissed ? (
        <p className="hint">{t("parent.progress.noErrors")}</p>
      ) : (
        <>
          <p className="hint">{t("parent.progress.errorsHint", { group: t(`parent.progress.group.${data.group}`).toLowerCase() })}</p>
          <ChartBox label={title}>
            {(width) => (
              <BarChart width={width} height={HEIGHT} data={rows} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                {grid}
                <XAxis dataKey="period" tickFormatter={shortDate} tick={axisTick} stroke="var(--line)" />
                <YAxis allowDecimals={false} width={36} tick={axisTick} stroke="var(--line)" />
                <Tooltip labelFormatter={(v) => periodLabel(t, data.group, String(v))} />
                <Legend />
                {shown.map((id, i) => (
                  <Bar key={id} dataKey={id} name={errorName(id)} stackId="e" fill={color(i)} stroke="var(--panel)" strokeWidth={2} isAnimationActive={false} />
                ))}
                {folded.length > 0 && (
                  <Bar dataKey="folded" name={t("parent.progress.otherTypes")} stackId="e" fill={OTHER} stroke="var(--panel)" strokeWidth={2} isAnimationActive={false} />
                )}
                <Bar dataKey="untagged" name={t("parent.progress.untagged")} stackId="e" fill={UNTAGGED} stroke="var(--panel)" strokeWidth={2} isAnimationActive={false} />
              </BarChart>
            )}
          </ChartBox>
          <Numbers>
            <thead>
              <tr>
                <th>{t("parent.progress.colPeriod")}</th>
                <th>{t("parent.progress.colMissed")}</th>
                {trend.error_types.map((id) => (
                  <th key={id}>{errorName(id)}</th>
                ))}
                <th>{t("parent.progress.untagged")}</th>
              </tr>
            </thead>
            <tbody>
              {trend.periods
                .filter((p) => p.missed > 0)
                .map((p) => (
                  <tr key={p.period}>
                    <td>{periodLabel(t, data.group, p.period)}</td>
                    <td>{p.missed}</td>
                    {trend.error_types.map((id) => (
                      <td key={id}>{p.counts[id] ?? 0}</td>
                    ))}
                    <td>{p.untagged}</td>
                  </tr>
                ))}
            </tbody>
          </Numbers>
        </>
      )}
    </section>
  );
}

// --- practice volume -----------------------------------------------------------------------

function VolumeSection({ data }: { data: ChildProgress }) {
  const { t } = useText();
  const volume: VolumePeriod[] = data.volume;
  const any = volume.some((v) => v.sessions + v.scored_attempts + v.exposures > 0);
  const title = t("parent.progress.volumeTitle");
  const sessionsTitle = t("parent.progress.sessionsTitle");
  const attemptsTitle = t("parent.progress.attemptsTitle");
  return (
    <section aria-label={title} className="panel stack">
      <h2>{title}</h2>
      {!any ? (
        <p className="hint">{t("parent.progress.noVolume")}</p>
      ) : (
        <>
          {/* Two charts, not two axes: sessions and tries are counted on different scales. */}
          <h3>{sessionsTitle}</h3>
          <ChartBox label={sessionsTitle}>
            {(width) => (
              <BarChart width={width} height={160} data={volume} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                {grid}
                <XAxis dataKey="period" tickFormatter={shortDate} tick={axisTick} stroke="var(--line)" />
                <YAxis allowDecimals={false} width={36} tick={axisTick} stroke="var(--line)" />
                <Tooltip labelFormatter={(v) => periodLabel(t, data.group, String(v))} />
                <Bar dataKey="sessions" name={sessionsTitle} fill={color(0)} isAnimationActive={false} />
              </BarChart>
            )}
          </ChartBox>
          <h3>{attemptsTitle}</h3>
          <ChartBox label={attemptsTitle}>
            {(width) => (
              <BarChart width={width} height={HEIGHT} data={volume} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                {grid}
                <XAxis dataKey="period" tickFormatter={shortDate} tick={axisTick} stroke="var(--line)" />
                <YAxis allowDecimals={false} width={36} tick={axisTick} stroke="var(--line)" />
                <Tooltip labelFormatter={(v) => periodLabel(t, data.group, String(v))} />
                <Legend />
                <Bar dataKey="scored_attempts" name={t("parent.progress.scored")} stackId="v" fill={color(0)} stroke="var(--panel)" strokeWidth={2} isAnimationActive={false} />
                <Bar dataKey="exposures" name={t("parent.progress.exposures")} stackId="v" fill={color(1)} stroke="var(--panel)" strokeWidth={2} isAnimationActive={false} />
              </BarChart>
            )}
          </ChartBox>
          <Numbers>
            <thead>
              <tr>
                <th>{t("parent.progress.colPeriod")}</th>
                <th>{t("parent.progress.colSessions")}</th>
                <th>{t("parent.progress.scored")}</th>
                <th>{t("parent.progress.exposures")}</th>
              </tr>
            </thead>
            <tbody>
              {volume
                .filter((v) => v.sessions + v.scored_attempts + v.exposures > 0)
                .map((v) => (
                  <tr key={v.period}>
                    <td>{periodLabel(t, data.group, v.period)}</td>
                    <td>{v.sessions}</td>
                    <td>{v.scored_attempts}</td>
                    <td>{v.exposures}</td>
                  </tr>
                ))}
            </tbody>
          </Numbers>
        </>
      )}
    </section>
  );
}

// --- intelligibility -----------------------------------------------------------------------

function IntelligibilitySection({ childId, points }: { childId: number; points: IntelligibilityPoint[] }) {
  const { t } = useText();
  const title = t("term.intelligibility");
  const pct = (n: number | null | undefined) => (n == null ? "" : t("term.intelligibility.percent", { percent: n.toLocaleString([], { maximumFractionDigits: 1 }) }));
  const rows = points.map((p) => ({ key: String(p.probe_id), when: fromDateTime(p.recorded_at), percent: p.percent_understood }));
  return (
    <section aria-label={title} className="panel stack">
      <div className="panel-head">
        <h2>{title}</h2>
        <Link to={`/parent/children/${childId}/intelligibility`} className="tap-link">
          {t("parent.progress.openChecks")}
        </Link>
      </div>
      {points.length === 0 ? (
        <p className="hint">{t("parent.progress.noProbes")}</p>
      ) : (
        <>
          <ChartBox label={title}>
            {(width) => (
              <LineChart width={width} height={HEIGHT} data={rows} margin={{ top: 16, right: 16, bottom: 4, left: 0 }}>
                {grid}
                <XAxis dataKey="key" tickFormatter={(k) => rows.find((r) => r.key === k)?.when ?? ""} tick={axisTick} stroke="var(--line)" />
                <YAxis domain={[0, 100]} ticks={[0, 50, 100]} unit="%" width={44} tick={axisTick} stroke="var(--line)" />
                <Tooltip
                  labelFormatter={(k) => rows.find((r) => r.key === k)?.when ?? ""}
                  formatter={(v) => [pct(Number(v)), title]}
                />
                <Line dataKey="percent" name={title} stroke={color(0)} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
              </LineChart>
            )}
          </ChartBox>
          <Numbers>
            <thead>
              <tr>
                <th>{t("parent.progress.colPeriod")}</th>
                <th>{t("parent.progress.colKind")}</th>
                <th>{t("parent.progress.colUnderstood")}</th>
                <th>{t("parent.progress.colRaters")}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.probe_id}>
                  <td>{fromDateTime(p.recorded_at)}</td>
                  <td>{t(`term.probeKind.${p.kind}`)}</td>
                  <td>{pct(p.percent_understood)}</td>
                  <td>
                    {p.ratings
                      .map((r) => t("parent.progress.rater", { relation: r.rater_relation, percent: r.percent == null ? "" : `${r.percent.toLocaleString([], { maximumFractionDigits: 1 })}%` }))
                      .join(t("common.listSep"))}
                  </td>
                </tr>
              ))}
            </tbody>
          </Numbers>
        </>
      )}
    </section>
  );
}
