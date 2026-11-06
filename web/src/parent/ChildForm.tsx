import { type FormEvent, useEffect, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { Child, ChildPatch, ChildSettings } from "../api/types";
import { ageInMonths, bandFor, bandLabel, currentBand, matchBand, sameSettings } from "../reference";
import { navigate } from "../router";
import { useHousehold } from "../session";
import { ErrorBanner, Loading, ReviewBadge, splitList } from "../ui";

/** Add a child (settings from the age defaults) or edit one (editing a setting makes it custom). */
export function ChildForm({ childId }: { childId?: number }) {
  const editing = childId !== undefined;
  const loaded = useLoad(
    () => (editing ? unwrap(api.GET("/api/children/{child_id}", { params: { path: { child_id: childId } } })) : Promise.resolve(null)),
    [childId],
  );
  if (loaded.loading) return <Loading />;
  if (loaded.error) return <ErrorBanner message={loaded.error} />;
  return <ChildFormBody initial={loaded.data ?? null} />;
}

function ChildFormBody({ initial }: { initial: Child | null }) {
  const { household, reference } = useHousehold();
  const [child, setChild] = useState<Child | null>(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [dob, setDob] = useState(initial?.dob ?? "");
  const [nicknames, setNicknames] = useState((initial?.nicknames ?? []).join(", "));
  const [interests, setInterests] = useState((initial?.interests ?? []).join(", "));
  const approachIds = Object.keys(reference.approaches);
  const [approachId, setApproachId] = useState(initial?.approach.id ?? approachIds[0] ?? "");
  const [settings, setSettings] = useState<ChildSettings | null>(initial?.settings ?? null);

  useEffect(() => {
    if (child) setSettings(child.settings);
  }, [child]);

  const settingsDirty = !!child && !!settings && !sameSettings(settings, child.settings);

  const save = useAction(async () => {
    if (!child) {
      const created = await unwrap(
        api.POST("/api/children", {
          body: {
            name: name.trim(),
            dob,
            nicknames: splitList(nicknames),
            interests: splitList(interests),
            approach_id: approachId,
            household_id: household.id,
          },
        }),
      );
      navigate(`/parent/children/${created.id}`);
      return;
    }
    const patch: ChildPatch = {};
    if (name.trim() !== child.name) patch.name = name.trim();
    if (dob !== child.dob) patch.dob = dob;
    const nick = splitList(nicknames);
    if (nick.join("\n") !== child.nicknames.join("\n")) patch.nicknames = nick;
    const ints = splitList(interests);
    if (ints.join("\n") !== child.interests.join("\n")) patch.interests = ints;
    if (settingsDirty && settings) patch.settings = settings;
    const updated = await unwrap(api.PATCH("/api/children/{child_id}", { params: { path: { child_id: child.id } }, body: patch }));
    setChild(updated);
    navigate(`/parent/children/${updated.id}`);
  });

  const reset = useAction(async () => {
    if (!child) return;
    const updated = await unwrap(
      api.POST("/api/children/{child_id}/age-defaults", { params: { path: { child_id: child.id } }, body: { action: "apply" } }),
    );
    setChild(updated);
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run();
  };

  const months = ageInMonths(dob);
  const previewBand = months !== null && months >= 0 ? bandFor(reference.age_defaults, months) : undefined;
  const approach = reference.approaches[approachId];

  return (
    <form onSubmit={submit} className="stack form">
      <h1>{child ? `Edit ${child.name}` : "Add a child"}</h1>
      <label>
        Name
        <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </label>
      <p className="hint">First name only. The app stores nothing else that identifies your child.</p>
      <label>
        Date of birth
        <input type="date" required value={dob} onChange={(e) => setDob(e.target.value)} />
      </label>
      <label>
        Other names they go by
        <input value={nicknames} onChange={(e) => setNicknames(e.target.value)} placeholder="Separate with commas" autoComplete="off" />
      </label>
      <p className="hint">These are removed from pasted SLP text along with the name.</p>
      <label>
        Interests
        <input value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="dinosaurs, trains" autoComplete="off" />
      </label>

      {!child && (
        <>
          <label>
            Approach
            <select value={approachId} onChange={(e) => setApproachId(e.target.value)}>
              {approachIds.map((id) => {
                const a = reference.approaches[id];
                return (
                  <option key={id} value={id}>
                    {a?.name ?? id}
                    {a?.review.status === "unreviewed" ? " (unreviewed)" : ""}
                  </option>
                );
              })}
            </select>
          </label>
          {approach && (
            <p className="hint">
              {approach.description} <ReviewBadge status={approach.review.status} note={approach.review.note} />
            </p>
          )}
          <p className="hint">
            {previewBand
              ? `Settings start from the age defaults for ${bandLabel(reference.age_defaults, previewBand)}. You can change them after adding the child.`
              : "Settings start from the age defaults for the child's age."}
          </p>
        </>
      )}

      {child && settings && (
        <SettingsEditor child={child} settings={settings} onChange={setSettings} dirty={settingsDirty} onReset={() => void reset.run()} resetting={reset.busy} />
      )}
      <ErrorBanner message={reset.error} />
      <ErrorBanner message={save.error} />
      <div className="row">
        <button type="submit" className="primary" disabled={save.busy}>
          {child ? "Save" : "Add child"}
        </button>
        <button type="button" className="secondary" onClick={() => navigate(child ? `/parent/children/${child.id}` : "/parent")}>
          Cancel
        </button>
      </div>
      {child && <p className="hint">To change the approach, use the child's page: it shows what happens to current targets first.</p>}
    </form>
  );
}

function SettingsEditor({
  child,
  settings,
  onChange,
  dirty,
  onReset,
  resetting,
}: {
  child: Child;
  settings: ChildSettings;
  onChange: (s: ChildSettings) => void;
  dirty: boolean;
  onReset: () => void;
  resetting: boolean;
}) {
  const { reference } = useHousehold();
  const band = currentBand(reference, child);
  const source = dirty
    ? "Custom once you save (you changed a setting)."
    : child.settings_source === "custom"
      ? "Custom: edited for this child. When a new age band starts you're offered its defaults; nothing changes by itself."
      : `Age defaults for ${band ? bandLabel(reference.age_defaults, band) : "this age"}. They follow the child's age band.`;
  const range = (key: "session_minutes" | "attempt_goal", i: 0 | 1, v: number) => {
    const next = [...settings[key]];
    next[i] = v;
    onChange({ ...settings, [key]: next });
  };
  const num = (v: string) => Math.max(1, Math.round(Number(v) || 1));
  const matching = matchBand(reference.age_defaults, settings);

  return (
    <fieldset className="stack">
      <legend>Practice settings</legend>
      <p data-testid="settings-source" className={`source ${dirty || child.settings_source === "custom" ? "custom" : "default"}`}>
        Source: {source}
      </p>
      <div className="grid2">
        <label>
          Shortest session (minutes)
          <input type="number" min={1} inputMode="numeric" value={settings.session_minutes[0]} onChange={(e) => range("session_minutes", 0, num(e.target.value))} />
        </label>
        <label>
          Longest session (minutes)
          <input type="number" min={1} inputMode="numeric" value={settings.session_minutes[1]} onChange={(e) => range("session_minutes", 1, num(e.target.value))} />
        </label>
        <label>
          Fewest tries per session
          <input type="number" min={1} inputMode="numeric" value={settings.attempt_goal[0]} onChange={(e) => range("attempt_goal", 0, num(e.target.value))} />
        </label>
        <label>
          Most tries per session
          <input type="number" min={1} inputMode="numeric" value={settings.attempt_goal[1]} onChange={(e) => range("attempt_goal", 1, num(e.target.value))} />
        </label>
        <label>
          Reward every (tries)
          <input type="number" min={1} inputMode="numeric" value={settings.reward_every} onChange={(e) => onChange({ ...settings, reward_every: num(e.target.value) })} />
        </label>
        <label>
          Show words as text
          <select
            value={String(settings.show_text)}
            onChange={(e) =>
              onChange({ ...settings, show_text: e.target.value === "optional" ? "optional" : e.target.value === "true" })
            }
          >
            <option value="false">No</option>
            <option value="true">Yes</option>
            <option value="optional">Optional</option>
          </select>
        </label>
        <label>
          Look
          <select value={settings.visual_complexity} onChange={(e) => onChange({ ...settings, visual_complexity: e.target.value === "simple" ? "simple" : "game" })}>
            <option value="simple">Simple</option>
            <option value="game">Game</option>
          </select>
        </label>
      </div>
      {child.settings_source === "custom" && !dirty && (
        <button type="button" className="secondary" onClick={onReset} disabled={resetting}>
          Use age defaults again
        </button>
      )}
      {dirty && matching && <p className="hint">These match the defaults for {bandLabel(reference.age_defaults, matching)}, but saving still marks them custom.</p>}
    </fieldset>
  );
}
