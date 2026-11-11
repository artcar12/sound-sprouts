import { type FormEvent, type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";

import { api, mediaUrl } from "../api/client";
import { check, multipart, unwrap, useAction, useLoad } from "../api/hooks";
import type { ConfusionEntry } from "../api/types";
import { ExampleHint, useFieldHints } from "../fieldHints";
import { Link } from "../router";
import { useText } from "../text";
import { ConfirmButton, ErrorBanner, Loading } from "../ui";
import { AnalysisPanel } from "./ConfusionAnalysis";
import { recordingFilename, recordingSupported, useRecorder } from "./recorder";

/**
 * The confusion log quick-add (SPEC 12, TASK-9): phone-first, for a misunderstanding that just
 * happened. The child comes from the path, the time from the server; the parent types what was
 * meant and what it sounded like, may hold a button to record the child saying it, and saves
 * with one tap (one multipart request). Recent entries are listed below, newest first.
 */
export function ConfusionPage({ childId }: { childId: number }) {
  const { t } = useText();
  const path = { params: { path: { child_id: childId } } };
  const child = useLoad(() => unwrap(api.GET("/api/children/{child_id}", path)), [childId]);
  const entries = useLoad(() => unwrap(api.GET("/api/children/{child_id}/confusion", path)), [childId]);

  if (child.loading) return <Loading />;
  if (!child.data) return <ErrorBanner message={child.error ?? t("parent.childPage.notFound")} />;
  const name = child.data.name;

  return (
    <div className="stack">
      <Link to={`/parent/children/${childId}`} className="tap-link">
        {t("parent.confusion.back", { name })}
      </Link>
      <h1>{t("parent.confusion.pageTitle", { log: t("term.confusionLog"), name })}</h1>
      <p className="hint">{t("parent.confusion.intro")}</p>
      {/* Saving and deleting reload the list from the server, so a delete that finishes during
          a save never comes back from a copy of the list taken when the save began. */}
      <QuickAdd childId={childId} onSaved={entries.reload} />
      <AnalysisPanel childId={childId} logged={entries.data?.length ?? 0} />
      <section aria-label={t("parent.confusion.recentAria")} className="panel">
        <h2>{t("parent.confusion.recentTitle")}</h2>
        <ErrorBanner message={entries.error} />
        {entries.loading && <Loading />}
        {entries.data && (
          <EntryList entries={entries.data} onDeleted={entries.reload} />
        )}
      </section>
    </div>
  );
}

function QuickAdd({ childId, onSaved }: { childId: number; onSaved: () => void }) {
  const { t } = useText();
  const [meant, setMeant] = useState("");
  const [heard, setHeard] = useState("");
  const [clip, setClip] = useState<Blob | null>(null);
  const [saved, setSaved] = useState<ConfusionEntry | null>(null);
  const meantRef = useRef<HTMLInputElement>(null);
  const hints = useFieldHints({
    meant: meant.trim() === "" && t("parent.fieldHint.confusion.meant"),
    heard: heard.trim() === "" && t("parent.fieldHint.confusion.heard"),
  });
  const meantExample = hints.id("meant", "example");
  const heardExample = hints.id("heard", "example");

  const save = useAction(async () => {
    const fields = { meant: meant.trim(), heard: heard.trim() };
    const params = { params: { path: { child_id: childId } } };
    // The recording is an extra multipart field, sent only when there is one.
    const withClip = clip ? { ...fields, file: clip } : fields;
    const entry = await unwrap(
      api.POST("/api/children/{child_id}/confusion", {
        ...params,
        ...multipart<typeof fields>(withClip, clip ? recordingFilename(clip) : undefined),
      }),
    );
    setMeant("");
    setHeard("");
    setClip(null);
    setSaved(entry);
    onSaved();
    meantRef.current?.focus();
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!hints.stop() && !save.busy) void save.run();
  };

  return (
    <form className="panel stack form" onSubmit={submit}>
      <p className="hint">{t("parent.fieldHint.confusion.pair")}</p>
      <label>
        {t("parent.confusion.meant")}
        <input
          ref={meantRef}
          value={meant}
          onChange={(e) => setMeant(e.target.value)}
          {...hints.input("meant", meantExample)}
          maxLength={80}
          autoFocus
          autoComplete="off"
          autoCapitalize="none"
          enterKeyHint="next"
        />
      </label>
      <ExampleHint id={meantExample} example={t("parent.confusion.meantExample")} />
      {hints.error("meant")}
      <label>
        {t("parent.confusion.heard")}
        <input
          value={heard}
          onChange={(e) => setHeard(e.target.value)}
          {...hints.input("heard", heardExample)}
          maxLength={80}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
        />
      </label>
      <ExampleHint id={heardExample} example={t("parent.confusion.heardExample")} />
      {hints.error("heard")}
      <HoldToRecord clip={clip} onClip={setClip} disabled={save.busy} />
      <button type="submit" className="primary" {...hints.button(save.busy)}>
        {save.busy ? t("common.ellipsis", { what: t("parent.confusion.saving") }) : t("parent.confusion.save")}
      </button>
      <ErrorBanner message={save.error} />
      {saved && !save.error && (
        <p role="status" className="hint">
          {t("parent.confusion.saved", { meant: saved.meant, heard: saved.heard })}
        </p>
      )}
    </form>
  );
}

/**
 * Hold to record (SPEC 12): recording runs while the button is held (pointer or Space/Enter)
 * and stops on release. The first press may raise the microphone prompt; a press released
 * before recording started is discarded with a hint to hold. The clip waits here until Save.
 * Only the primary button of the pointer that started the hold counts: a second finger or
 * another button neither starts nor ends it. When the browser refuses pointer capture,
 * sliding off the button ends the hold instead.
 */
function HoldToRecord({ clip, onClip, disabled }: { clip: Blob | null; onClip: (b: Blob | null) => void; disabled: boolean }) {
  const { t } = useText();
  const rec = useRecorder();
  const held = useRef(false);
  // The pointer holding the button, and whether it is captured to it.
  const pointer = useRef<number | null>(null);
  const captured = useRef(false);
  const [tooShort, setTooShort] = useState(false);
  const clipUrl = useMemo(() => (clip && typeof URL.createObjectURL === "function" ? URL.createObjectURL(clip) : null), [clip]);
  useEffect(() => () => {
    if (clipUrl) URL.revokeObjectURL(clipUrl);
  }, [clipUrl]);

  if (!recordingSupported()) return null;

  const begin = async () => {
    if (held.current || disabled) return;
    held.current = true;
    setTooShort(false);
    const started = await rec.start();
    if (started && !held.current) {
      // Let go while the microphone was starting (the permission prompt): nothing to keep.
      await rec.stop();
      setTooShort(true);
    }
  };
  const end = async () => {
    pointer.current = null;
    captured.current = false;
    if (!held.current) return;
    held.current = false;
    const blob = await rec.stop();
    if (blob) onClip(blob);
  };
  const ours = (e: PointerEvent) => pointer.current !== null && e.pointerId === pointer.current;
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (e.button !== 0 || held.current) return; // primary button only; a second finger is ignored
    pointer.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
      captured.current = true;
    } catch {
      captured.current = false; // no capture: sliding off the button ends the hold instead
    }
    void begin();
  };
  const release = (e: PointerEvent) => {
    if (ours(e)) void end();
  };
  const leave = (e: PointerEvent) => {
    if (ours(e) && !captured.current) void end();
  };
  const lost = (e: PointerEvent) => {
    if (ours(e)) captured.current = false;
  };
  const isKey = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";
  const recording = rec.state === "recording";

  return (
    <div className="stack tight">
      {clip ? (
        <div className="row wrap">
          {clipUrl && <audio controls src={clipUrl} aria-label={t("parent.confusion.clipAria")} />}
          <button type="button" className="link" onClick={() => onClip(null)} disabled={disabled}>
            {t("parent.confusion.removeClip")}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={`hold ${recording ? "danger holding" : "secondary"}`}
          disabled={disabled || rec.state === "stopping"}
          onPointerDown={down}
          onPointerUp={release}
          onPointerCancel={release}
          onPointerLeave={leave}
          onLostPointerCapture={lost}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (!isKey(e)) return;
            e.preventDefault();
            if (!e.repeat) void begin();
          }}
          onKeyUp={(e) => {
            if (!isKey(e)) return;
            e.preventDefault();
            void end();
          }}
        >
          <span className="hold-label">{recording ? t("parent.confusion.holding") : t("parent.confusion.hold")}</span>
        </button>
      )}
      {tooShort && <p className="hint">{t("parent.confusion.holdHint")}</p>}
      <ErrorBanner message={rec.error} />
    </div>
  );
}

/** Entries newest first: meant, sounded like, when, a play control when there is audio. */
export function EntryList({ entries, onDeleted }: { entries: ConfusionEntry[]; onDeleted?: (id: number) => void }) {
  const { t } = useText();
  const remove = useAction(async (id: number) => {
    await check(api.DELETE("/api/confusion/{entry_id}", { params: { path: { entry_id: id } } }));
    onDeleted?.(id);
  });
  if (entries.length === 0) return <p>{t("parent.confusion.none")}</p>;
  return (
    <>
      <ErrorBanner message={remove.error} />
      <ul className="list">
        {entries.map((e) => (
          <li key={e.id} className="stack tight">
            <span>
              <strong>{t("parent.confusion.entry", { meant: e.meant, heard: e.heard })}</strong>{" "}
              <time className="hint" dateTime={e.created_at}>
                {new Date(e.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
              </time>
            </span>
            {e.audio_key && (
              <audio controls preload="none" src={mediaUrl(e.audio_key)} aria-label={t("parent.confusion.playAria", { meant: e.meant })} />
            )}
            {onDeleted && (
              <ConfirmButton
                label={t("parent.confusion.delete")}
                question={t("parent.confusion.deleteQuestion")}
                confirmLabel={t("parent.confusion.delete")}
                danger
                disabled={remove.busy}
                onConfirm={() => void remove.run(e.id)}
              />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
