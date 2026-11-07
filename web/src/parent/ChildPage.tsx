import { useState } from "react";

import { api } from "../api/client";
import { check, unwrap, useAction, useLoad } from "../api/hooks";
import type { ApproachChangePreview, Child, Goal, Target } from "../api/types";
import { bandLabel, currentBand, formatAge, matchBand } from "../reference";
import { Link, navigate } from "../router";
import { useHousehold } from "../session";
import { ConfirmButton, ErrorBanner, Loading, RefLabel, useReviewSuffix } from "../ui";
import { SettingsList, TargetName } from "./describe";
import { NeedWarning } from "./soundModels";

export function ChildPage({ childId }: { childId: number }) {
  const path = { params: { path: { child_id: childId } } };
  const child = useLoad(() => unwrap(api.GET("/api/children/{child_id}", path)), [childId]);
  const goals = useLoad(() => unwrap(api.GET("/api/children/{child_id}/goals", path)), [childId]);
  const targets = useLoad(() => unwrap(api.GET("/api/children/{child_id}/targets", path)), [childId]);
  const bandText = useBandText();

  if (child.loading) return <Loading />;
  if (!child.data) return <ErrorBanner message={child.error ?? "Child not found."} />;
  const c = child.data;
  const refreshAll = (updated: Child) => {
    child.setData(updated);
    goals.reload();
    targets.reload();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <h1>{c.name}</h1>
        <Link to={`/kid/${c.id}`} className="button primary">
          Start practice
        </Link>
      </div>
      <p>
        {formatAge(c.age_months)}
        {c.interests.length > 0 && <> · likes {c.interests.join(", ")}</>}
        {c.nicknames.length > 0 && <> · also called {c.nicknames.join(", ")}</>}
      </p>

      {c.settings_moved_from && <MovedNotice child={c} onDone={child.setData} />}
      {c.band_offer && <BandOffer child={c} onDone={child.setData} />}

      <section aria-label="Practice settings" className="panel">
        <div className="panel-head">
          <h2>Practice settings</h2>
          <Link to={`/parent/children/${c.id}/edit`} className="button secondary small">
            Edit
          </Link>
        </div>
        <p className="source">
          {c.settings_source === "custom"
            ? "Custom settings for this child."
            : `Age defaults for ${bandText(c)}.`}
        </p>
        <SettingsList settings={c.settings} />
      </section>

      <ApproachSection child={c} onChanged={refreshAll} />

      <GoalsSection childId={c.id} goals={goals.data} error={goals.error} loading={goals.loading} />

      <TargetsSection targets={targets.data} error={targets.error} loading={targets.loading} />

      <section aria-label="Remove child" className="panel danger-zone">
        <h2>Remove {c.name}</h2>
        <DeleteChild child={c} />
      </section>
    </div>
  );

}

function useBandText() {
  const { reference } = useHousehold();
  return (child: Child) => {
    const band = currentBand(reference, child);
    return band ? bandLabel(reference.age_defaults, band) : "this age";
  };
}

/** SPEC 7: an age-default child moved to the new band's settings; shown until acknowledged. */
function MovedNotice({ child, onDone }: { child: Child; onDone: (c: Child) => void }) {
  const { reference } = useHousehold();
  const bandText = useBandText();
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
    <section aria-label="Settings moved to new defaults" className="banner notice">
      <h2>Settings moved to a new age band</h2>
      <p>
        {child.name} is now in the {bandText(child)} band, so the practice settings moved to that band's defaults
        {old ? ` (from the ${bandLabel(reference.age_defaults, old)} defaults)` : ""}.
      </p>
      <div className="compare">
        <div>
          <h3>Before</h3>
          <SettingsList settings={from} />
        </div>
        <div>
          <h3>Now</h3>
          <SettingsList settings={child.settings} />
        </div>
      </div>
      <ErrorBanner message={ack.error} />
      <div className="row">
        <button type="button" className="primary" onClick={() => void ack.run()} disabled={ack.busy}>
          OK
        </button>
        <Link to={`/parent/children/${child.id}/edit`} className="button secondary">
          Adjust settings
        </Link>
      </div>
    </section>
  );
}

/** SPEC 7: a custom child crossed a band; the new defaults are offered, never applied silently. */
function BandOffer({ child, onDone }: { child: Child; onDone: (c: Child) => void }) {
  const { reference } = useHousehold();
  const offer = child.band_offer;
  const answer = useAction(async (action: "apply" | "dismiss") =>
    onDone(
      await unwrap(api.POST("/api/children/{child_id}/age-defaults", { params: { path: { child_id: child.id } }, body: { action } })),
    ),
  );
  if (!offer) return null;
  const band = matchBand(reference.age_defaults, offer) ?? currentBand(reference, child);
  return (
    <section aria-label="New age band defaults" className="banner notice">
      <h2>New age band: {band ? bandLabel(reference.age_defaults, band) : "new defaults"}</h2>
      <p>
        {child.name} has custom settings, so nothing changed. Use the new band's defaults, or keep your settings?
      </p>
      <div className="compare">
        <div>
          <h3>Your settings</h3>
          <SettingsList settings={child.settings} />
        </div>
        <div>
          <h3>New defaults</h3>
          <SettingsList settings={offer} />
        </div>
      </div>
      <ErrorBanner message={answer.error} />
      <div className="row">
        <button type="button" className="primary" onClick={() => void answer.run("apply")} disabled={answer.busy}>
          Use the new defaults
        </button>
        <button type="button" className="secondary" onClick={() => void answer.run("dismiss")} disabled={answer.busy}>
          Keep my settings
        </button>
      </div>
    </section>
  );
}

function ApproachSection({ child, onChanged }: { child: Child; onChanged: (c: Child) => void }) {
  const { reference } = useHousehold();
  const reviewSuffix = useReviewSuffix();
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
    const updated = await unwrap(
      api.POST("/api/children/{child_id}/approach", {
        params: { path: { child_id: child.id } },
        body: { approach_id: preview.approach.id, archive_unsupported: preview.unsupported.length > 0 && confirmArchive },
      }),
    );
    setPreview(null);
    onChanged(updated);
  });

  const moves = new Map((preview?.level_moves ?? []).map((m) => [m.target_id, m]));
  const needsConfirm = (preview?.unsupported.length ?? 0) > 0;

  return (
    <section aria-label="Approach" className="panel">
      <h2>Approach</h2>
      <p>
        <RefLabel entry={child.approach} />
      </p>
      {current && (
        <>
          <p className="hint">{current.description}</p>
          <p className="hint">
            Practises: {current.session_template.map((a) => a.replace(/_/g, " ")).join(", ")}. Moves on by{" "}
            {current.scheduler.id.replace(/_/g, " ")}
            {Object.keys(current.scheduler.config ?? {}).length > 0 &&
              ` (${Object.entries(current.scheduler.config ?? {})
                .map(([k, v]) => `${k.replace(/_/g, " ")} ${String(v)}`)
                .join(", ")})`}
            . These defaults come from the reference data.
          </p>
        </>
      )}
      {others.length > 0 && (
        <div className="row wrap">
          <label>
            Switch to
            <select
              value={next}
              onChange={(e) => {
                setNext(e.target.value);
                setPreview(null);
              }}
            >
              {others.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {reviewSuffix(a.review.status)}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="secondary" onClick={() => void load.run()} disabled={load.busy || !next}>
            Preview the change
          </button>
        </div>
      )}
      <ErrorBanner message={load.error} />
      {preview && (
        <section aria-label="What changes" className="preview">
          <h3>
            What changes with <RefLabel entry={preview.approach} />
          </h3>
          {preview.kept.length === 0 && preview.unsupported.length === 0 && <p>No current targets are affected.</p>}
          {preview.kept.length > 0 && (
            <>
              <h4>Kept (progress counters restart)</h4>
              <ul>
                {preview.kept.map((t) => {
                  const m = moves.get(t.id);
                  return (
                    <li key={t.id}>
                      <TargetName reference={reference} target={t} />: {m ? `level ${m.from_level} → ${m.to_level} (the new approach can't run ${m.from_level})` : `stays at ${t.level}`}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {needsConfirm && (
            <>
              <h4>Archived: the new approach doesn't practise these</h4>
              <ul>
                {preview.unsupported.map((t) => (
                  <li key={t.id}>
                    <TargetName reference={reference} target={t} /> ({t.level})
                  </li>
                ))}
              </ul>
              <label className="check">
                <input type="checkbox" checked={confirmArchive} onChange={(e) => setConfirmArchive(e.target.checked)} />
                Archive these {preview.unsupported.length} target{preview.unsupported.length === 1 ? "" : "s"}
              </label>
            </>
          )}
          <ErrorBanner message={apply.error} />
          <div className="row">
            <button type="button" className="primary" disabled={apply.busy || (needsConfirm && !confirmArchive)} onClick={() => void apply.run()}>
              Switch approach
            </button>
            <button type="button" className="secondary" onClick={() => setPreview(null)}>
              Cancel
            </button>
          </div>
        </section>
      )}
    </section>
  );
}

const GOAL_SOURCE: Record<Goal["source"], string> = {
  lists: "Picked from lists",
  slp_text: "From SLP text",
  confusion: "From the confusion log",
  intelligibility: "From intelligibility",
};

function GoalsSection({ childId, goals, error, loading }: { childId: number; goals: Goal[] | undefined; error: string | null; loading: boolean }) {
  const [showArchived, setShowArchived] = useState(false);
  const list = (goals ?? []).filter((g) => showArchived || g.status !== "archived").reverse();
  const archived = (goals ?? []).filter((g) => g.status === "archived").length;
  return (
    <section aria-label="Goals" className="panel">
      <div className="panel-head">
        <h2>Goals</h2>
      </div>
      <div className="row wrap">
        <Link to={`/parent/children/${childId}/goals/new`} className="button secondary">
          Pick from lists
        </Link>
        <Link to={`/parent/children/${childId}/goals/paste`} className="button secondary">
          Paste SLP goals
        </Link>
      </div>
      <ErrorBanner message={error} />
      {loading && <Loading />}
      {!loading && list.length === 0 && <p>No goals yet.</p>}
      <ul className="list">
        {list.map((g) => (
          <li key={g.id}>
            <Link to={`/parent/goals/${g.id}`} className="tap-link">
              {GOAL_SOURCE[g.source]}, {new Date(g.created_at).toLocaleDateString()}
            </Link>{" "}
            <span className={`status ${g.status}`}>{g.status}</span> · {g.targets.length} target{g.targets.length === 1 ? "" : "s"}
          </li>
        ))}
      </ul>
      {archived > 0 && (
        <button type="button" className="link" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? "Hide archived goals" : `Show ${archived} archived`}
        </button>
      )}
    </section>
  );
}

function TargetsSection({ targets, error, loading }: { targets: Target[] | undefined; error: string | null; loading: boolean }) {
  const { reference } = useHousehold();
  const live = (targets ?? []).filter((t) => t.status !== "archived");
  return (
    <section aria-label="Targets" className="panel">
      <h2>Targets in practice</h2>
      <ErrorBanner message={error} />
      {loading && <Loading />}
      {!loading && live.length === 0 && <p>None yet. Approve a goal to add targets.</p>}
      <ul className="list">
        {live.map((t) => (
          <li key={t.id}>
            <TargetName reference={reference} target={t} /> · {t.level}
            {t.status === "mastered" && <span className="status approved"> mastered</span>} · {t.words.filter((w) => w.role === "target").length} words
            {t.status === "active" &&
              t.recording_needs
                .filter((n) => n.level === t.level)
                .map((n) => (
                  <div key={n.level}>
                    <p className="hint">Left out of practice until you record it.</p>
                    <NeedWarning reference={reference} need={n} />
                  </div>
                ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeleteChild({ child }: { child: Child }) {
  const del = useAction(async () => {
    await check(api.DELETE("/api/children/{child_id}", { params: { path: { child_id: child.id } } }));
    navigate("/parent");
  });
  return (
    <>
      <p className="hint">Removes the profile, goals, targets, sessions and attempt recordings. Household words, pictures and model recordings stay.</p>
      <ErrorBanner message={del.error} />
      <ConfirmButton
        label={`Remove ${child.name}`}
        question={`Remove ${child.name} and all their practice history? This can't be undone.`}
        confirmLabel="Remove"
        danger
        onConfirm={() => void del.run()}
        disabled={del.busy}
      />
    </>
  );
}
