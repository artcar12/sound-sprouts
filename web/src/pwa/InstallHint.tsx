import { useAction } from "../api/hooks";
import { useText } from "../text";
import { ErrorBanner } from "../ui";
import { promptInstall, useInstallState } from "./install";

/**
 * The Install section of Settings (SPEC 19.1): the browser's install prompt where it has one,
 * the Add to Home Screen steps on iPhone and iPad, or a line saying it is installed.
 */
export function InstallHint() {
  const { t } = useText();
  const state = useInstallState();
  const install = useAction(promptInstall);
  return (
    <section aria-labelledby="settings-install" className="stack">
      <h2 id="settings-install">{t("pwa.install.title")}</h2>
      {state === "installed" && <p>{t("pwa.install.installed")}</p>}
      {state === "prompt" && (
        <>
          <p className="hint">{t("pwa.install.intro")}</p>
          <p>
            <button type="button" className="primary" disabled={install.busy} onClick={() => void install.run()}>
              {t("pwa.install.button")}
            </button>
          </p>
        </>
      )}
      {state === "ios" && (
        <>
          <p className="hint">{t("pwa.install.intro")}</p>
          <ol aria-label={t("pwa.install.iosSteps")}>
            <li>{t("pwa.install.ios.share")}</li>
            <li>{t("pwa.install.ios.add")}</li>
            <li>{t("pwa.install.ios.confirm")}</li>
          </ol>
          <p className="hint">{t("pwa.install.ios.safari")}</p>
        </>
      )}
      {state === "other" && (
        <>
          <p className="hint">{t("pwa.install.intro")}</p>
          <p>{t("pwa.install.other")}</p>
        </>
      )}
      <p className="hint">{t("pwa.install.offline")}</p>
      <ErrorBanner message={install.error} onDismiss={install.clearError} />
    </section>
  );
}
