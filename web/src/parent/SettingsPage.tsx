import { type InputHTMLAttributes, useId, useState } from "react";

import { api } from "../api/client";
import { unwrap, useAction, useLoad } from "../api/hooks";
import type { Retention } from "../api/types";
import { InstallHint } from "../pwa/InstallHint";
import { STYLE_IDS, useHousehold, useSession } from "../session";
import { useText } from "../text";
import { ConfirmButton, ErrorBanner, Loading } from "../ui";
import { useFieldSave } from "./SaveStatus";

/**
 * Household settings: how parent mode looks (SPEC 6, display settings). The values live on the
 * server per household, so they follow the parent to any device, and every screen reads them
 * from the household context, so a change applies at once without a reload.
 */
export function SettingsPage() {
  const { display, updateDisplay } = useHousehold();
  const save = useAction(updateDisplay);
  // Each choice saves at once; its own "Saved." or error shows next to it (TASK-59).
  const field = useFieldSave(save);
  const { t } = useText();

  return (
    <div className="stack form">
      <h1>{t("parent.settings.title")}</h1>
      <section aria-labelledby="settings-display" className="stack">
        <h2 id="settings-display">{t("parent.settings.display")}</h2>
        <p className="hint">{t("parent.settings.displayHint")}</p>
        <SettingRow
          name={t("parent.settings.badges")}
          hint={t("parent.settings.badgesHint")}
          type="checkbox"
          checked={display.show_review_badges}
          disabled={save.busy}
          onChange={(e) => void field.save("badges", { show_review_badges: e.target.checked })}
        />
        {field.status("badges")}
        <SettingRow
          name={t("parent.settings.walkthrough")}
          hint={t("parent.settings.walkthroughHint")}
          type="checkbox"
          checked={display.walkthrough}
          disabled={save.busy}
          // Turning tips back on also clears the one-time tips already seen (TASK-32).
          onChange={(e) =>
            void field.save("walkthrough", e.target.checked ? { walkthrough: true, walkthrough_seen: [] } : { walkthrough: false })
          }
        />
        {field.status("walkthrough")}
        <fieldset className="stack">
          <legend>{t("parent.settings.terms")}</legend>
          <p className="hint">{t("parent.settings.termsHint")}</p>
          {/* Term-bearing, so the choice shows on this screen as soon as it is made (TASK-42). */}
          <p className="hint" data-testid="terms-example">
            {t("parent.settings.termsExample", { activity: t("term.activity.minimal_pairs"), level: t("term.levelShort.syllable") })}
          </p>
          {(["plain", "clinical"] as const).map((terms) => (
            <label key={terms} className="check">
              <input
                type="radio"
                name="terms"
                value={terms}
                checked={display.terms === terms}
                disabled={save.busy}
                onChange={() => void field.save("terms", { terms })}
              />
              <span>{terms === "plain" ? t("parent.settings.termsPlain") : t("parent.settings.termsClinical")}</span>
            </label>
          ))}
          {field.status("terms")}
        </fieldset>
        <fieldset className="stack">
          <legend>{t("parent.settings.style")}</legend>
          <p className="hint">{t("parent.settings.styleIntro")}</p>
          {STYLE_IDS.map((style) => (
            <SettingRow
              key={style}
              name={t(`parent.settings.styleName.${style}`)}
              hint={t(`parent.settings.styleHint.${style}`)}
              type="radio"
              group="style"
              value={style}
              checked={display.style === style}
              disabled={save.busy}
              onChange={() => void field.save("style", { style })}
            />
          ))}
          {field.status("style")}
        </fieldset>
      </section>
      <IntroSection />
      <RetentionSection />
      <InstallHint />
    </div>
  );
}

type SettingRowProps = Omit<InputHTMLAttributes<HTMLInputElement>, "name"> & {
  /** The setting's name, shown bold on the first line. */
  name: string;
  /** What the setting does, shown under the name. */
  hint: string;
  /** The radio group, for a radio row (`name` is the visible name here). */
  group?: string;
};

/**
 * One setting with an explanation (TASK-90): the control sits beside the bold name on the first
 * line, and the explanation runs under the name rather than pulling the control down to the middle
 * of the paragraph. The whole row stays the label, so tapping the text toggles it, but the control
 * is named by the name alone and described by the explanation, so a screen reader reads them apart.
 */
function SettingRow({ name, hint, group, ...input }: SettingRowProps) {
  const id = useId();
  return (
    <label className="check setting">
      <input {...input} name={group} aria-labelledby={`${id}-name`} aria-describedby={`${id}-hint`} />
      <span className="setting-text">
        <span id={`${id}-name`} className="setting-name">
          {name}
        </span>
        <span id={`${id}-hint`} className="hint">
          {hint}
        </span>
      </span>
    </label>
  );
}

/**
 * Show the app intro again (TASK-50): turns the getting-started tips back on, clearing the
 * one-time tips seen (as the checkbox above does), then clears this user's `intro_seen`, which
 * opens the intro over this page at once. The button stays enabled while saving so it keeps
 * focus, and focus comes back to it when the intro closes.
 */
function IntroSection() {
  const { t } = useText();
  const { updateDisplay } = useHousehold();
  const { setIntroSeen } = useSession();
  const show = useAction(async () => {
    await updateDisplay({ walkthrough: true, walkthrough_seen: [] });
    await setIntroSeen(false);
  });
  return (
    <section aria-labelledby="settings-intro" className="stack">
      <h2 id="settings-intro">{t("parent.settings.intro")}</h2>
      <p className="hint">{t("parent.settings.introHint")}</p>
      <div>
        <button type="button" className="secondary" onClick={() => void (show.busy || show.run())}>
          {t("parent.settings.introShow")}
        </button>
      </div>
      <ErrorBanner message={show.error} onDismiss={show.clearError} />
    </section>
  );
}

/** Retention windows in days, `keep` as no limit (SPEC 17); the order is the radios' order. */
export const RETENTION_DAYS: Record<Retention, number> = {
  keep: Number.POSITIVE_INFINITY,
  "30_days": 30,
  "90_days": 90,
  "1_year": 365,
};
const RETENTION_IDS = Object.keys(RETENTION_DAYS) as Retention[];

/**
 * How long recordings of the child's voice are kept (SPEC 17, TASK-22). A shorter window
 * deletes older recordings at once on the server, so saving one asks first.
 */
function RetentionSection() {
  const { t } = useText();
  const { household } = useHousehold();
  const path = { params: { path: { household_id: household.id } } };
  const current = useLoad(() => unwrap(api.GET("/api/households/{household_id}/retention", path)), [household.id]);
  // The radio picked but not saved yet; until then the stored value shows (no effect, so the
  // first render with data is already right).
  const [picked, setPicked] = useState<Retention | null>(null);
  const [removed, setRemoved] = useState<number | null>(null);
  const saved = current.data?.recording_retention;
  const choice: Retention = picked ?? saved ?? "keep";
  const save = useAction(async () => {
    const out = await unwrap(
      api.PATCH("/api/households/{household_id}/retention", { ...path, body: { recording_retention: choice } }),
    );
    current.setData({ ...out, removed: 0 });
    setPicked(null);
    setRemoved(out.removed);
  });
  const label = (id: Retention) =>
    id === "keep"
      ? t("parent.dataRights.retentionKeep")
      : id === "30_days"
        ? t("parent.dataRights.retention30")
        : id === "90_days"
          ? t("parent.dataRights.retention90")
          : t("parent.dataRights.retention365");
  const shorter = saved !== undefined && RETENTION_DAYS[choice] < RETENTION_DAYS[saved];
  return (
    <section aria-labelledby="settings-retention" className="stack">
      <h2 id="settings-retention">{t("parent.dataRights.retentionTitle")}</h2>
      <p className="hint">{t("parent.dataRights.retentionHint")}</p>
      {/* Unlike the display choices this one waits for Save, so say so up front (TASK-59). */}
      <p className="hint" id="retention-needs-save">
        {t("parent.dataRights.retentionNeedsSave")}
      </p>
      <ErrorBanner message={current.error} />
      {current.loading && <Loading />}
      {current.data && (
        <fieldset className="stack" aria-describedby="retention-needs-save">
          <legend>{t("parent.dataRights.retentionTitle")}</legend>
          {RETENTION_IDS.map((id) => (
            <label key={id} className="check">
              <input
                type="radio"
                name="retention"
                value={id}
                checked={choice === id}
                disabled={save.busy}
                onChange={() => {
                  setPicked(id);
                  setRemoved(null);
                }}
              />
              <span>{label(id)}</span>
            </label>
          ))}
          {choice !== saved && (
            <p className="banner notice" data-testid="retention-unsaved">
              {t("parent.dataRights.retentionUnsaved", { window: label(choice) })}
            </p>
          )}
          {choice !== saved &&
            (shorter ? (
              <ConfirmButton
                label={t("parent.dataRights.retentionSave")}
                question={t("parent.dataRights.retentionShorter", { window: label(choice) })}
                confirmLabel={t("parent.dataRights.retentionShorterConfirm")}
                danger="quiet"
                disabled={save.busy}
                onConfirm={() => void save.run()}
              />
            ) : (
              <button type="button" className="primary" disabled={save.busy} onClick={() => void save.run()}>
                {t("parent.dataRights.retentionSave")}
              </button>
            ))}
        </fieldset>
      )}
      <ErrorBanner message={save.error} onDismiss={save.clearError} />
      {removed !== null && (
        <p className="banner ok" role="status">
          {removed > 0 ? t("parent.dataRights.retentionSaved", { count: removed }) : t("parent.dataRights.retentionSavedNone")}
        </p>
      )}
    </section>
  );
}

