import { useEffect, useMemo, useState } from "react";

import { useAction } from "../api/hooks";
import { useText } from "../text";
import { ErrorBanner } from "../ui";
import { recordingSupported, useRecorder } from "./recorder";

type Common = {
  /** Whose voice this records: the child's (by name when known) or the parent's own. */
  voice: { child: string | null } | "you";
  /** The start button before anything is recorded, when the page has its own word for it. */
  startLabel?: string;
  /** A recording is already saved, so the start button reads Record again. */
  hasSaved?: boolean;
  disabled?: boolean;
  /** What to show when the browser can't record: a line saying so (the default) or nothing. */
  unsupported?: "say" | "hide";
};

type Props = Common &
  (
    | {
        /** Save mode: the control uploads the clip itself and clears it once that worked. */
        save: (clip: Blob) => Promise<unknown>;
        clip?: never;
        onClip?: never;
      }
    | {
        /** Form mode: the clip is held by the caller and saved with the rest of its form. */
        clip: Blob | null;
        onClip: (clip: Blob | null) => void;
        save?: never;
      }
  );

/**
 * The one recorder control of parent mode (TASK-66, SPEC 17): tap Start, tap Stop, then play
 * the clip back and Save it, Record again or Remove it. Recording again keeps the current clip
 * until a new one is stopped, so a refused microphone never loses it. In save mode a failed
 * upload keeps the clip, shows the error and offers Try saving again.
 */
export function RecordClip(props: Props) {
  const { t } = useText();
  const rec = useRecorder();
  const [own, setOwn] = useState<Blob | null>(null);
  const [saved, setSaved] = useState(false);
  const formMode = props.onClip !== undefined;
  const clip = formMode ? props.clip : own;
  const setClip = (b: Blob | null) => (formMode ? props.onClip?.(b) : setOwn(b));
  const upload = useAction(async (b: Blob) => {
    await props.save?.(b);
    setOwn(null);
    setSaved(true);
  });
  const clipUrl = useMemo(() => (clip && typeof URL.createObjectURL === "function" ? URL.createObjectURL(clip) : null), [clip]);
  useEffect(() => () => {
    if (clipUrl) URL.revokeObjectURL(clipUrl);
  }, [clipUrl]);

  if (!recordingSupported()) {
    return props.unsupported === "hide" ? null : <p className="hint">{t("parent.recorder.unsupported")}</p>;
  }

  const recording = rec.state === "recording";
  const busy = props.disabled || upload.busy || rec.state === "stopping";
  const start = async () => {
    setSaved(false);
    upload.clearError();
    await rec.start();
  };
  const stop = async () => {
    const blob = await rec.stop();
    if (blob) setClip(blob);
  };
  const voice =
    props.voice === "you"
      ? t("parent.recorder.voiceYou")
      : props.voice.child
        ? t("parent.recorder.voiceChild", { name: props.voice.child })
        : t("parent.recorder.voiceYourChild");

  return (
    <div className="stack tight">
      <p className="hint">{voice}</p>
      {recording ? (
        <>
          <button type="button" className="danger" onClick={() => void stop()}>
            {t("parent.recorder.stop")}
          </button>
          <p role="status" className="hint">
            {t("parent.recorder.recordingNow")}
          </p>
        </>
      ) : clip ? (
        <>
          {clipUrl && <audio controls src={clipUrl} aria-label={t("parent.recorder.playAria")} />}
          <div className="row wrap">
            {!formMode && (
              <button type="button" className="primary" disabled={busy} onClick={() => void upload.run(clip)}>
                {upload.busy
                  ? t("common.ellipsis", { what: t("parent.recorder.saving") })
                  : upload.error
                    ? t("parent.recorder.saveAgain")
                    : t("parent.recorder.save")}
              </button>
            )}
            <button type="button" className="secondary" disabled={busy} onClick={() => void start()}>
              {t("parent.recorder.recordAgain")}
            </button>
            <button type="button" className="link" disabled={busy} onClick={() => setClip(null)}>
              {t("parent.recorder.remove")}
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="secondary" disabled={busy} onClick={() => void start()}>
          {props.hasSaved || saved ? t("parent.recorder.recordAgain") : (props.startLabel ?? t("parent.recorder.start"))}
        </button>
      )}
      {saved && !clip && !recording && (
        <p role="status" className="hint">
          {t("parent.recorder.saved")}
        </p>
      )}
      <ErrorBanner message={rec.error ?? upload.error} />
    </div>
  );
}
