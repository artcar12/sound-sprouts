import { useAction } from "../api/hooks";
import { useHousehold } from "../session";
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
        <ErrorBanner message={save.error} onDismiss={save.clearError} />
      </section>
    </div>
  );
}
