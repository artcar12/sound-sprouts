import { type FormEvent, useEffect, useId, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { Child, ChildPatch, ChildSettings } from "../api/types";
import { ExampleHint } from "../fieldHints";
import { KID_COLOR_IDS, kidColorProps, kidColorsOf } from "../kid/colors";
import { themeFor } from "../kid/themes";
import { ageInMonths, bandFor, bandLabel, currentBand, matchBand, sameSettings } from "../reference";
import { navigate, useLeaveGuard } from "../router";
import { useHousehold } from "../session";
import { type TFn, useText } from "../text";
import { ErrorBanner, Loading, ReviewBadge, splitList, useReviewSuffix } from "../ui";

/** The number fields, held as text while editing so a parent can clear one and retype it. */
type NumKey = "minutesLo" | "minutesHi" | "triesLo" | "triesHi" | "reward" | "listening";
type NumText = Record<NumKey, string>;
type NumErrors = Partial<Record<NumKey, string>>;

const numText = (s: ChildSettings): NumText => ({
  minutesLo: String(s.session_minutes[0]),
  minutesHi: String(s.session_minutes[1]),
  triesLo: String(s.attempt_goal[0]),
  triesHi: String(s.attempt_goal[1]),
  reward: String(s.reward_every),
  listening: String(s.listening_items),
});

/** Whole numbers of 1 or more, with shortest <= longest and fewest <= most. */
export function parseNumbers(t: TFn, text: NumText): { values: Record<NumKey, number> | null; errors: NumErrors } {
  const errors: NumErrors = {};
  const values = {} as Record<NumKey, number>;
  for (const key of Object.keys(text) as NumKey[]) {
    const raw = text[key].trim();
    if (!/^\d+$/.test(raw) || Number(raw) < 1) errors[key] = t("parent.childForm.errorWholeNumber");
    else values[key] = Number(raw);
  }
  if (!errors.minutesLo && !errors.minutesHi && values.minutesLo > values.minutesHi)
    errors.minutesHi = t("parent.childForm.errorShortest");
  if (!errors.triesLo && !errors.triesHi && values.triesLo > values.triesHi) errors.triesHi = t("parent.childForm.errorFewest");
  return { values: Object.keys(errors).length ? null : values, errors };
}

function withNumbers(s: ChildSettings, v: Record<NumKey, number>): ChildSettings {
  return { ...s, session_minutes: [v.minutesLo, v.minutesHi], attempt_goal: [v.triesLo, v.triesHi], reward_every: v.reward, listening_items: v.listening };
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
  const { t, refName, refDescription } = useText();
  const [child, setChild] = useState<Child | null>(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [dob, setDob] = useState(initial?.dob ?? "");
  const [nicknames, setNicknames] = useState((initial?.nicknames ?? []).join(", "));
  const [interests, setInterests] = useState((initial?.interests ?? []).join(", "));
  const approachIds = Object.keys(reference.approaches);
  // The first approach in the reference data is offered as the suggested one (TASK-68).
  const suggestedApproach = approachIds[0] ?? "";
  const [approachId, setApproachId] = useState(initial?.approach.id ?? suggestedApproach);
  const [settings, setSettings] = useState<ChildSettings | null>(initial?.settings ?? null);
  const [nums, setNums] = useState<NumText | null>(initial ? numText(initial.settings) : null);
  const [showErrors, setShowErrors] = useState(false);
  const [autoAssist, setAutoAssist] = useState(initial?.auto_assist ?? false);
  const [recordAttempts, setRecordAttempts] = useState(initial?.record_attempts ?? true);
  const interestsExample = `${useId()}-interests-example`;
  const [kidColors, setKidColors] = useState(kidColorsOf(initial?.kid_colors));

  useEffect(() => {
    if (child) {
      setSettings(child.settings);
      setNums(numText(child.settings));
      setShowErrors(false);
    }
  }, [child]);

  const parsed = nums ? parseNumbers(t, nums) : null;
  // What would be saved: the selects plus the number fields once they parse.
  const effective = settings && parsed?.values ? withNumbers(settings, parsed.values) : settings;
  const settingsDirty = !!child && !!effective && (!parsed?.values || !sameSettings(effective, child.settings));
  const sameList = (text: string, saved: string[] | undefined) => splitList(text).join("\n") === (saved ?? []).join("\n");
  useLeaveGuard(
    name.trim() !== (child?.name ?? "") ||
      dob !== (child?.dob ?? "") ||
      !sameList(nicknames, child?.nicknames) ||
      !sameList(interests, child?.interests) ||
      settingsDirty ||
      (child ? autoAssist !== child.auto_assist || recordAttempts !== child.record_attempts : approachId !== (approachIds[0] ?? "")),
  );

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
      navigate(`/parent/children/${created.id}`, { force: true });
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
    // Not a practice setting: never makes the settings custom (SPEC 15).
    if (autoAssist !== child.auto_assist) patch.auto_assist = autoAssist;
    // Data minimisation (SPEC 18): not a practice setting either.
    if (recordAttempts !== child.record_attempts) patch.record_attempts = recordAttempts;
    // Kid mode's colors (TASK-51): the parent's pick, not a practice setting.
    if (kidColors !== kidColorsOf(child.kid_colors)) patch.kid_colors = kidColors;
    const updated = await unwrap(api.PATCH("/api/children/{child_id}", { params: { path: { child_id: child.id } }, body: patch }));
    setChild(updated);
    navigate(`/parent/children/${updated.id}`, { force: true });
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
      <h1>{child ? t("parent.childForm.editTitle", { name: child.name }) : t("parent.childForm.addTitle")}</h1>
      <label>
        {t("parent.childForm.name")}
        <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </label>
      <p className="hint">{t("parent.childForm.nameHint")}</p>
      <label>
        {t("parent.childForm.dob")}
        <input type="date" required value={dob} onChange={(e) => setDob(e.target.value)} />
      </label>
      <label>
        {t("parent.childForm.nicknames")}
        <input value={nicknames} onChange={(e) => setNicknames(e.target.value)} placeholder={t("parent.childForm.nicknamesPlaceholder")} autoComplete="off" />
      </label>
      <p className="hint">{t("parent.childForm.nicknamesHint")}</p>
      <label>
        {t("parent.childForm.interests")}
        <input value={interests} onChange={(e) => setInterests(e.target.value)} aria-describedby={interestsExample} autoComplete="off" />
      </label>
      <ExampleHint id={interestsExample} example={t("parent.childForm.interestsPlaceholder")} />

      {!child && (
        <>
          <label>
            {t("parent.childForm.approach")}
            <select value={approachId} onChange={(e) => setApproachId(e.target.value)}>
              {approachIds.map((id) => {
                const a = reference.approaches[id];
                return (
                  <option key={id} value={id}>
                    {a ? refName(a) : id}
                    {id === suggestedApproach && t("parent.childForm.approachSuggested")}
                    {reviewSuffix(a?.review.status)}
                  </option>
                );
              })}
            </select>
          </label>
          <p className="hint">{t("parent.childForm.approachConfirm")}</p>
          {approach && (
            <p className="hint">
              {refDescription(approach)} <ReviewBadge status={approach.review.status} note={approach.review.note} />
            </p>
          )}
          <p className="hint">
            {previewBand
              ? t("parent.childForm.startFromBand", { band: bandLabel(t, reference.age_defaults, previewBand) })
              : t("parent.childForm.startFromAge")}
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
      {child && (
        <fieldset className="stack">
          <legend>{t("parent.childForm.kidColors")}</legend>
          <p className="hint">{t("parent.childForm.kidColorsIntro", { name: child.name })}</p>
          {KID_COLOR_IDS.map((id) => (
            <label key={id} className="check">
              <input type="radio" name="kid-colors" value={id} checked={kidColors === id} onChange={() => setKidColors(id)} />
              {/* The theme swatch shows the interests typed above, so it updates as they change. */}
              <span className="kid-swatch" aria-hidden="true" data-testid={`kid-swatch-${id}`} {...kidColorProps(id, themeFor(splitList(interests)))} />
              <span>
                {t(`parent.childForm.kidColorsName.${id}`)}
                <br />
                <span className="hint">{t(`parent.childForm.kidColorsHint.${id}`, { name: child.name })}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {child && (
        <fieldset className="stack">
          <legend>{t("term.autoAssist.title")}</legend>
          <label className="check">
            <input type="checkbox" checked={autoAssist} onChange={(e) => setAutoAssist(e.target.checked)} />
            {t("term.autoAssist.toggle")}
          </label>
          <p className="hint">{t("term.autoAssist.toggleHint")}</p>
        </fieldset>
      )}
      {child && (
        <fieldset className="stack">
          <legend>{t("term.recordAttempts.title")}</legend>
          <label className="check">
            <input type="checkbox" checked={recordAttempts} onChange={(e) => setRecordAttempts(e.target.checked)} />
            {t("term.recordAttempts.toggle", { name: child.name })}
          </label>
          <p className="hint">{t("term.recordAttempts.toggleHint", { name: child.name })}</p>
        </fieldset>
      )}
      {showErrors && parsed && !parsed.values && (
        <p role="alert" className="banner error">
          {t("parent.childForm.fixSettings")}
        </p>
      )}
      <ErrorBanner message={reset.error} />
      <ErrorBanner message={save.error} />
      <div className="row">
        <button type="submit" className="primary" disabled={save.busy}>
          {child ? t("parent.childForm.save") : t("parent.childForm.addChild")}
        </button>
        <button type="button" className="secondary" onClick={() => navigate(child ? `/parent/children/${child.id}` : "/parent")}>
          {t("parent.childForm.cancel")}
        </button>
      </div>
      {child && <p className="hint">{t("parent.childForm.approachHint")}</p>}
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
  const { t } = useText();
  const band = currentBand(reference, child);
  const source = dirty
    ? t("parent.childForm.sourceDirty")
    : child.settings_source === "custom"
      ? t("parent.childForm.sourceCustom")
      : t("parent.childForm.sourceDefaults", {
          band: band ? bandLabel(t, reference.age_defaults, band) : t("parent.childForm.thisAge"),
        });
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
      <legend>{t("parent.childForm.settingsLegend")}</legend>
      <p data-testid="settings-source" className={`source ${dirty || child.settings_source === "custom" ? "custom" : "default"}`}>
        {t("parent.childForm.sourceLine", { source })}
      </p>
      <div className="grid2">
        {field("minutesLo", t("parent.childForm.minutesLo"))}
        {field("minutesHi", t("parent.childForm.minutesHi"))}
        {field("triesLo", t("parent.childForm.triesLo"))}
        {field("triesHi", t("parent.childForm.triesHi"))}
        {field("reward", t("parent.childForm.reward"))}
        {field("listening", t("term.listeningItems.field"))}
        <label>
          {t("parent.childForm.showText")}
          <select
            value={String(settings.show_text)}
            onChange={(e) =>
              onChange({ ...settings, show_text: e.target.value === "optional" ? "optional" : e.target.value === "true" })
            }
          >
            <option value="false">{t("parent.childForm.no")}</option>
            <option value="true">{t("parent.childForm.yes")}</option>
            <option value="optional">{t("parent.childForm.optional")}</option>
          </select>
        </label>
        <label>
          {t("parent.childForm.look")}
          <select value={settings.visual_complexity} onChange={(e) => onChange({ ...settings, visual_complexity: e.target.value === "simple" ? "simple" : "game" })}>
            <option value="simple">{t("parent.childForm.simple")}</option>
            <option value="game">{t("parent.childForm.game")}</option>
          </select>
        </label>
      </div>
      {child.settings_source === "custom" && !dirty && (
        <button type="button" className="secondary" onClick={onReset} disabled={resetting}>
          {t("parent.childForm.useDefaultsAgain")}
        </button>
      )}
      {dirty && matching && <p className="hint">{t("parent.childForm.matchDefaults", { band: bandLabel(t, reference.age_defaults, matching) })}</p>}
    </fieldset>
  );
}
