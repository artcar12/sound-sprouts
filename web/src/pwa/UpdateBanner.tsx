import { useText } from "../text";
import { applyUpdate, useUpdateReady } from "./register";

/**
 * "A new version is ready" with a Reload button (SPEC 19.1). Parent mode only: kid mode never
 * shows it, so a session in progress is never interrupted by an update.
 */
export function UpdateBanner() {
  const { t } = useText();
  const ready = useUpdateReady();
  if (!ready) return null;
  return (
    <div role="status" className="banner info update-banner">
      <span>{t("pwa.update.ready")}</span>{" "}
      <button type="button" className="secondary small" onClick={applyUpdate}>
        {t("pwa.update.reload")}
      </button>
    </div>
  );
}
