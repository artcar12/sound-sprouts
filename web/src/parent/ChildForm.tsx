import { type FormEvent, useEffect, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { Child, ChildPatch, ChildSettings } from "../api/types";
import { ageInMonths, bandFor, bandLabel, currentBand, matchBand, sameSettings } from "../reference";
import { navigate } from "../router";
import { useHousehold } from "../session";
import { ErrorBanner, Loading, ReviewBadge, splitList, useReviewSuffix } from "../ui";

/** The number fields, held as text while editing so a parent can clear one and retype it. */
type NumKey = "minutesLo" | "minutesHi" | "triesLo" | "triesHi" | "reward";
type NumText = Record<NumKey, string>;
type NumErrors = Partial<Record<NumKey, string>>;

const numText = (s: ChildSettings): NumText => ({
  minutesLo: String(s.session_minutes[0]),
  minutesHi: String(s.session_minutes[1]),
  triesLo: String(s.attempt_goal[0]),
  triesHi: String(s.attempt_goal[1]),
  reward: String(s.reward_every),
});

/** Whole numbers of 1 or more, with shortest <= longest and fewest <= most. */
export function parseNumbers(text: NumText): { values: Record<NumKey, number> | null; errors: NumErrors } {
  const errors: NumErrors = {};
  const values = {} as Record<NumKey, number>;
  for (const key of Object.keys(text) as NumKey[]) {
    const t = text[key].trim();
    if (!/^\d+$/.test(t) || Number(t) < 1) errors[key] = "Enter a whole number, 1 or more.";
    else values[key] = Number(t);
  }
  if (!errors.minutesLo && !errors.minutesHi && values.minutesLo > values.minutesHi)
    errors.minutesHi = "Must be at least the shortest session.";
  if (!errors.triesLo && !errors.triesHi && values.triesLo > values.triesHi) errors.triesHi = "Must be at least the fewest tries.";
  return { values: Object.keys(errors).length ? null : values, errors };
}

function withNumbers(s: ChildSettings, v: Record<NumKey, number>): ChildSettings {
  return { ...s, session_minutes: [v.minutesLo, v.minutesHi], attempt_goal: [v.triesLo, v.triesHi], reward_every: v.reward };
}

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
  const reviewSuffix = useReviewSuffix();
  const [child, setChild] = useState<Child | null>(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [dob, setDob] = useState(initial?.dob ?? "");
  const [nicknames, setNicknames] = useState((initial?.nicknames ?? []).join(", "));
  const [interests, setInterests] = useState((initial?.interests ?? []).join(", "));
  const approachIds = Object.keys(reference.approaches);
  const [approachId, setApproachId] = useState(initial?.approach.id ?? approachIds[0] ?? "");
  const [settings, setSettings] = useState<ChildSettings | null>(initial?.settings ?? null);
  const [nums, setNums] = useState<NumText | null>(initial ? numText(initial.settings) : null);
  const [showErrors, setShowErrors] = useState(false);

  useEffect(() => {
    if (child) {
      setSettings(child.settings);
      setNums(numText(child.settings));
      setShowErrors(false);
    }
  }, [child]);

  const parsed = nums ? parseNumbers(nums) : null;
  // What would be saved: the selects plus the number fields once they parse.
  const effective = settings && parsed?.values ? withNumbers(settings, parsed.values) : settings;
  const settingsDirty = !!child && !!effective && (!parsed?.values || !sameSettings(effective, child.settings));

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
    if (settingsDirty && effective) patch.settings = effective;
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
    if (child && parsed && !parsed.values) {
      setShowErrors(true);
      return;
    }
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
                    {reviewSuffix(a?.review.status)}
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

      {child && settings && effective && nums && (
        <SettingsEditor
          child={child}
          settings={settings}
          effective={effective}
          onChange={setSettings}
          nums={nums}
          onNums={setNums}
          errors={showErrors ? (parsed?.errors ?? {}) : {}}
          dirty={settingsDirty}
          onReset={() => void reset.run()}
          resetting={reset.busy}
        />
      )}
      {showErrors && parsed && !parsed.values && (
        <p role="alert" className="banner error">
          Fix the practice settings marked below before saving.
        </p>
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
  effective,
  onChange,
  nums,
  onNums,
  errors,
  dirty,
  onReset,
  resetting,
}: {
  child: Child;
  settings: ChildSettings;
  effective: ChildSettings;
  onChange: (s: ChildSettings) => void;
  nums: NumText;
  onNums: (n: NumText) => void;
  errors: NumErrors;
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
  const matching = matchBand(reference.age_defaults, effective);
  const field = (key: NumKey, label: string) => {
    const error = errors[key];
    const id = `settings-${key}-error`;
    return (
      <div className="field">
        <label>
          {label}
          <input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={nums[key]}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? id : undefined}
            onChange={(e) => onNums({ ...nums, [key]: e.target.value })}
          />
        </label>
        {error && (
          <p id={id} className="field-error">
            {error}
          </p>
        )}
      </div>
    );
  };

  return (
    <fieldset className="stack">
      <legend>Practice settings</legend>
      <p data-testid="settings-source" className={`source ${dirty || child.settings_source === "custom" ? "custom" : "default"}`}>
        Source: {source}
      </p>
      <div className="grid2">
        {field("minutesLo", "Shortest session (minutes)")}
        {field("minutesHi", "Longest session (minutes)")}
        {field("triesLo", "Fewest tries per session")}
        {field("triesHi", "Most tries per session")}
        {field("reward", "Reward every (tries)")}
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
