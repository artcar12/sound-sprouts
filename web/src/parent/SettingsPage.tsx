import { useAction } from "../api/hooks";
import { InstallHint } from "../pwa/InstallHint";
import { STYLE_IDS, useHousehold } from "../session";
import { useText } from "../text";
import { ErrorBanner } from "../ui";

/**
 * Household settings: how parent mode looks (SPEC 6, display settings). The values live on the
 * server per household, so they follow the parent to any device, and every screen reads them
 * from the household context, so a change applies at once without a reload.
 */
export function SettingsPage() {
  const { display, updateDisplay } = useHousehold();
  const save = useAction(updateDisplay);
  const { t } = useText();

  return (
    <div className="stack form">
      <h1>{t("parent.settings.title")}</h1>
      <section aria-labelledby="settings-display" className="stack">
        <h2 id="settings-display">{t("parent.settings.display")}</h2>
        <p className="hint">{t("parent.settings.displayHint")}</p>
        <label className="check">
          <input
            type="checkbox"
            checked={display.show_review_badges}
            disabled={save.busy}
            onChange={(e) => void save.run({ show_review_badges: e.target.checked })}
          />
          <span>
            {t("parent.settings.badges")}
            <br />
            <span className="hint">{t("parent.settings.badgesHint")}</span>
          </span>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={display.walkthrough}
            disabled={save.busy}
            // Turning tips back on also clears the one-time tips already seen (TASK-32).
            onChange={(e) => void save.run(e.target.checked ? { walkthrough: true, walkthrough_seen: [] } : { walkthrough: false })}
          />
          <span>
            {t("parent.settings.walkthrough")}
            <br />
            <span className="hint">{t("parent.settings.walkthroughHint")}</span>
          </span>
        </label>
        <fieldset className="stack">
          <legend>{t("parent.settings.terms")}</legend>
          <p className="hint">{t("parent.settings.termsHint")}</p>
          {(["plain", "clinical"] as const).map((terms) => (
            <label key={terms} className="check">
              <input
                type="radio"
                name="terms"
                value={terms}
                checked={display.terms === terms}
                disabled={save.busy}
                onChange={() => void save.run({ terms })}
              />
              <span>{terms === "plain" ? t("parent.settings.termsPlain") : t("parent.settings.termsClinical")}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="stack">
          <legend>{t("parent.settings.style")}</legend>
          <p className="hint">{t("parent.settings.styleIntro")}</p>
          {STYLE_IDS.map((style) => (
            <label key={style} className="check">
              <input
                type="radio"
                name="style"
                value={style}
                checked={display.style === style}
                disabled={save.busy}
                onChange={() => void save.run({ style })}
              />
              <span>
                {t(`parent.settings.styleName.${style}`)}
                <br />
                <span className="hint">{t(`parent.settings.styleHint.${style}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <ErrorBanner message={save.error} onDismiss={save.clearError} />
      </section>
      <InstallHint />
    </div>
  );
}

