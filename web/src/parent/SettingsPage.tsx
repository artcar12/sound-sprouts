import { useAction } from "../api/hooks";
import { useHousehold } from "../session";
import { ErrorBanner } from "../ui";

/**
 * Household settings: how parent mode looks (SPEC 6, display settings). The values live on the
 * server per household, so they follow the parent to any device, and every screen reads them
 * from the household context, so a change applies at once without a reload.
 */
export function SettingsPage() {
  const { display, updateDisplay } = useHousehold();
  const save = useAction(updateDisplay);

  return (
    <div className="stack form">
      <h1>Settings</h1>
      <section aria-labelledby="settings-display" className="stack">
        <h2 id="settings-display">Display</h2>
        <p className="hint">These apply to everyone in this household, on every device.</p>
        <label className="check">
          <input
            type="checkbox"
            checked={display.show_review_badges}
            disabled={save.busy}
            onChange={(e) => void save.run({ show_review_badges: e.target.checked })}
          />
          <span>
            Show SLP review labels
            <br />
            <span className="hint">
              Marks sound norms, processes and approach defaults your SLP hasn't checked yet as “Unreviewed”, and ones they
              changed as “SLP changed”.
            </span>
          </span>
        </label>
        <ErrorBanner message={save.error} onDismiss={save.clearError} />
      </section>
    </div>
  );
}
