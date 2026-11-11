import { type ReactNode, useState } from "react";

import type { Action } from "../api/hooks";
import { useText } from "../text";
import { ErrorBanner } from "../ui";

/**
 * Per-field save feedback for settings that save the moment they change (TASK-59): after a
 * change the field shows a short "Saved." line, or the error if saving failed, next to the
 * control that changed. One action can serve several fields; the status follows the field
 * changed last.
 */
export function useFieldSave<A extends unknown[]>(action: Action<A>) {
  const [last, setLast] = useState<{ field: string; ok: boolean } | null>(null);
  const save = async (field: string, ...args: A): Promise<boolean> => {
    setLast(null);
    const ok = await action.run(...args);
    setLast({ field, ok });
    return ok;
  };
  const status = (field: string): ReactNode => {
    const mine = last?.field === field;
    return (
      <SaveStatus
        saved={mine && last.ok}
        error={mine && !last.ok ? action.error : null}
        onDismiss={() => {
          setLast(null);
          action.clearError();
        }}
      />
    );
  };
  return { save, status };
}

/**
 * The status line itself. The live region stays mounted (empty and visually hidden when there
 * is nothing to say), so a screen reader announces "Saved." when it appears.
 */
export function SaveStatus({ saved, error, onDismiss }: { saved: boolean; error: string | null; onDismiss: () => void }) {
  const { t } = useText();
  return (
    <>
      <span role="status" className="save-status">
        {saved ? t("parent.settings.saved") : ""}
      </span>
      <ErrorBanner message={error} onDismiss={onDismiss} />
    </>
  );
}
