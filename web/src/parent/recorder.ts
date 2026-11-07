import { useCallback, useEffect, useRef, useState } from "react";

import { useText } from "../text";

/**
 * Parent model recordings (SPEC 17): MediaRecorder with mp4/aac on iOS Safari and webm
 * elsewhere. iOS Safari's recorder produces AAC in MP4; newer versions also claim WebM, but
 * MP4 is what plays back reliably there, so it is preferred on iOS and webm everywhere else.
 */

type Env = {
  isTypeSupported: (mime: string) => boolean;
  userAgent: string;
  maxTouchPoints: number;
};

const IOS_ORDER = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/aac"];
const OTHER_ORDER = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

/** iPhone, iPod, or iPad (iPadOS reports a Mac user agent, so touch support gives it away). */
export function isIosSafari(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

/** The MIME type to record with, or undefined to let the browser choose. */
export function pickRecorderMime(env?: Partial<Env>): string | undefined {
  const isTypeSupported =
    env?.isTypeSupported ??
    (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
      ? (m: string) => MediaRecorder.isTypeSupported(m)
      : () => false);
  const ua = env?.userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const touch = env?.maxTouchPoints ?? (typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0);
  const order = isIosSafari(ua, touch) ? [...IOS_ORDER, ...OTHER_ORDER] : [...OTHER_ORDER, ...IOS_ORDER];
  return order.find((m) => isTypeSupported(m));
}

export function recordingSupported(): boolean {
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

export type RecorderState = "idle" | "recording" | "stopping";

/** Record one clip. start() asks for the microphone; stop() resolves with the audio blob. */
export function useRecorder() {
  const [state, setState] = useState<RecorderState>("idle");
  const [error, setError] = useState<string | null>(null);
  const { t } = useText();
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const done = useRef<((blob: Blob | null) => void) | null>(null);

  const release = useCallback(() => {
    recorder.current?.stream.getTracks().forEach((track) => track.stop());
    recorder.current = null;
  }, []);

  useEffect(() => release, [release]);

  const start = useCallback(async () => {
    setError(null);
    if (!recordingSupported()) {
      setError(t("parent.recorder.unsupported"));
      return false;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError(t("parent.recorder.refused"));
      return false;
    }
    const mimeType = pickRecorderMime();
    const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    chunks.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.current.push(e.data);
    };
    rec.onstop = () => {
      const type = rec.mimeType || mimeType || "audio/webm";
      const blob = chunks.current.length ? new Blob(chunks.current, { type }) : null;
      release();
      setState("idle");
      done.current?.(blob);
      done.current = null;
    };
    recorder.current = rec;
    rec.start();
    setState("recording");
    return true;
  }, [release, t]);

  const stop = useCallback(
    () =>
      new Promise<Blob | null>((resolve) => {
        const rec = recorder.current;
        if (!rec || rec.state === "inactive") {
          resolve(null);
          return;
        }
        done.current = resolve;
        setState("stopping");
        rec.stop();
      }),
    [],
  );

  return { state, error, start, stop };
}

/** File name with an extension matching the recorded type, for the multipart upload. */
export function recordingFilename(blob: Blob): string {
  if (blob.type.includes("mp4") || blob.type.includes("aac")) return "model.m4a";
  if (blob.type.includes("ogg")) return "model.ogg";
  return "model.webm";
}
