import { type FormEvent, useEffect, useMemo, useState } from "react";

import { api, mediaUrl } from "../api/client";
import { check, multipart, unwrap, useAction, useLoad } from "../api/hooks";
import type { Probe, ProbeKind, Rating } from "../api/types";
import { useFieldHints } from "../fieldHints";
import { Link, navigate, useLocation } from "../router";
import { useText } from "../text";
import { ConfirmButton, ErrorBanner, Loading, PictureView } from "../ui";
import { recordingFilename, recordingSupported, useRecorder } from "./recorder";

const KINDS: ProbeKind[] = ["naming", "free_speech"];
const MAX_TYPED_WORDS = 100;

/** "62.5%" style, as the locale writes a one-decimal number. */
export function percentText(t: ReturnType<typeof useText>["t"], percent: number | null | undefined): string | null {
  if (percent === null || percent === undefined) return null;
  return t("term.intelligibility.percent", { percent: percent.toLocaleString([], { maximumFractionDigits: 1 }) });
}

/** The full rater link for a token, on this app's own origin. */
export function raterUrl(token: string): string {
  return `${window.location.origin}/rate/${token}`;
}

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/**
 * Intelligibility probes (SPEC 13, TASK-16). The parent starts a check (picture naming or
 * free talk), records the child, and shares a listening link with someone who knows the child
 * less well. Answers come back per word with the listener's relation (never a name), and the
 * percent of words understood is shown per answer and per check. From the answers, source 4
 * (SPEC 8) proposes a goal; `?replaces=<goal id>` regenerates a draft made this way.
 */
export function IntelligibilityPage({ childId }: { childId: number }) {
  const { t } = useText();
  const path = { params: { path: { child_id: childId } } };
  const child = useLoad(() => unwrap(api.GET("/api/children/{child_id}", path)), [childId]);
  const probes = useLoad(() => unwrap(api.GET("/api/children/{child_id}/probes", path)), [childId]);

  if (child.loading) return <Loading />;
  if (!child.data) return <ErrorBanner message={child.error ?? t("parent.childPage.notFound")} />;
  const name = child.data.name;
  const list = probes.data ?? [];
  const put = (p: Probe) => probes.setData(list.map((x) => (x.id === p.id ? p : x)));
  const rated = list.some((p) => p.ratings.length > 0);
  const replacing = Boolean(Number(new URLSearchParams(window.location.search).get("replaces")));

  return (
    <div className="stack">
      <Link to={`/parent/children/${childId}`} className="tap-link">
        {t("parent.intelligibility.back", { name })}
      </Link>
      <h1>{t("parent.intelligibility.pageTitle", { title: t("term.intelligibility"), name })}</h1>
      <p className="hint">{t("parent.intelligibility.sectionHint")}</p>
      <NewProbe childId={childId} onCreated={(p) => probes.setData([p, ...list])} />
      {(rated || replacing) && <GoalPanel childId={childId} />}
      <section aria-label={t("parent.intelligibility.listTitle")} className="stack">
        <h2>{t("parent.intelligibility.listTitle")}</h2>
        <ErrorBanner message={probes.error} />
        {probes.loading && <Loading />}
        {probes.data && list.length === 0 && <p>{t("parent.intelligibility.none")}</p>}
        {list.map((p) => (
          <ProbeCard key={p.id} probe={p} onChange={put} onDeleted={() => probes.setData(list.filter((x) => x.id !== p.id))} />
        ))}
      </section>
    </div>
  );
}

function NewProbe({ childId, onCreated }: { childId: number; onCreated: (p: Probe) => void }) {
  const { t } = useText();
  const [kind, setKind] = useState<ProbeKind>("naming");
  const create = useAction(async () => {
    const probe = await unwrap(
      api.POST("/api/children/{child_id}/probes", { params: { path: { child_id: childId } }, body: { kind, item_count: 15 } }),
    );
    onCreated(probe);
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!create.busy) void create.run();
  };
  return (
    <form className="panel stack form" onSubmit={submit} aria-label={t("parent.intelligibility.newTitle")}>
      <h2>{t("parent.intelligibility.newTitle")}</h2>
      <fieldset>
        <legend>{t("parent.intelligibility.kindLegend")}</legend>
        <div className="row wrap">
          {KINDS.map((k) => (
            <label key={k}>
              <input type="radio" name="probe-kind" checked={kind === k} onChange={() => setKind(k)} /> {t(`term.probeKind.${k}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" className="primary" disabled={create.busy}>
        {create.busy ? t("common.ellipsis", { what: t("parent.intelligibility.starting") }) : t("parent.intelligibility.start")}
      </button>
      <ErrorBanner message={create.error} />
    </form>
  );
}

function ProbeCard({ probe, onChange, onDeleted }: { probe: Probe; onChange: (p: Probe) => void; onDeleted: () => void }) {
  const { t } = useText();
  const params = { params: { path: { probe_id: probe.id } } };
  const fixed = probe.ratings.length > 0;
  // While a link is out the server refuses changes (409 probe_link_live): a listener may have
  // the page open, and their marks must land on the words they saw.
  const linkLive = probe.rater_link !== null && !probe.rater_link.expired;
  const locked = fixed || linkLive;
  const overall = percentText(t, probe.percent_understood);
  const remove = useAction(async () => {
    await check(api.DELETE("/api/probes/{probe_id}", params));
    onDeleted();
  });
  const kind = t(`term.probeKind.${probe.kind}`);

  return (
    <article className="panel stack" aria-label={t("parent.intelligibility.checkAria", { when: when(probe.recorded_at) })}>
      <div className="panel-head">
        <h3>{t("parent.intelligibility.when", { kind, when: when(probe.recorded_at) })}</h3>
        {overall && <strong>{t("parent.intelligibility.overall", { percent: overall })}</strong>}
      </div>

      {probe.kind === "naming" && (
        <>
          <p className="hint">{t("parent.intelligibility.namingHint")}</p>
          <ul className="word-grid" aria-label={t("parent.intelligibility.picturesAria")}>
            {probe.items.map((item, i) => (
              <li key={i} className="stack tight">
                <PictureView picture={item.picture} label={item.word} size="md" />
                <span>{item.word}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {probe.recording_key && (
        <audio controls preload="none" src={mediaUrl(probe.recording_key)} aria-label={t("parent.intelligibility.playAria")} />
      )}
      {fixed ? (
        <p className="hint">{t("parent.intelligibility.fixed")}</p>
      ) : linkLive ? (
        <p className="hint">{t("parent.intelligibility.linkLive")}</p>
      ) : (
        <RecordProbe probe={probe} onChange={onChange} />
      )}

      {probe.kind === "free_speech" && (locked ? <TypedWords probe={probe} /> : <WordsForm probe={probe} onChange={onChange} />)}

      <ShareLink probe={probe} onChange={onChange} />
      <Ratings probe={probe} onChange={onChange} />

      <ErrorBanner message={remove.error} />
      <ConfirmButton
        label={t("parent.intelligibility.deleteCheck")}
        question={t("parent.intelligibility.deleteQuestion")}
        confirmLabel={t("parent.intelligibility.deleteCheck")}
        danger
        disabled={remove.busy}
        onConfirm={() => void remove.run()}
      />
    </article>
  );
}

/**
 * Tap to start, tap to stop (a check runs a minute or more, too long to hold a button). The
 * clip waits here for Save, which uploads it as the probe's recording (replacing any earlier
 * one while nobody has answered).
 */
function RecordProbe({ probe, onChange }: { probe: Probe; onChange: (p: Probe) => void }) {
  const { t } = useText();
  const rec = useRecorder();
  const [clip, setClip] = useState<Blob | null>(null);
  const clipUrl = useMemo(() => (clip && typeof URL.createObjectURL === "function" ? URL.createObjectURL(clip) : null), [clip]);
  useEffect(() => () => {
    if (clipUrl) URL.revokeObjectURL(clipUrl);
  }, [clipUrl]);
  const save = useAction(async () => {
    if (!clip) return;
    const updated = await unwrap(
      api.PUT("/api/probes/{probe_id}/recording", {
        params: { path: { probe_id: probe.id } },
        ...multipart<{ file: string }>({ file: clip }, recordingFilename(clip)),
      }),
    );
    setClip(null);
    onChange(updated);
  });

  if (!recordingSupported()) return <ErrorBanner message={t("parent.recorder.unsupported")} />;
  const recording = rec.state === "recording";
  const toggle = async () => {
    if (recording) {
      const blob = await rec.stop();
      if (blob) setClip(blob);
    } else {
      setClip(null);
      await rec.start();
    }
  };

  return (
    <div className="stack tight">
      <button
        type="button"
        className={recording ? "danger" : "secondary"}
        disabled={rec.state === "stopping" || save.busy}
        onClick={() => void toggle()}
      >
        {recording
          ? t("parent.intelligibility.stop")
          : probe.recording_key || clip
            ? t("parent.intelligibility.recordAgain")
            : t("parent.intelligibility.record")}
      </button>
      {recording && (
        <p role="status" className="hint">
          {t("parent.intelligibility.recordingNow")}
        </p>
      )}
      {clip && (
        <div className="row wrap">
          {clipUrl && <audio controls src={clipUrl} aria-label={t("parent.intelligibility.playAria")} />}
          <button type="button" className="primary" disabled={save.busy} onClick={() => void save.run()}>
            {save.busy ? t("common.ellipsis", { what: t("parent.intelligibility.savingRecording") }) : t("parent.intelligibility.saveRecording")}
          </button>
        </div>
      )}
      <ErrorBanner message={rec.error ?? save.error} />
    </div>
  );
}

function TypedWords({ probe }: { probe: Probe }) {
  const { t } = useText();
  if (probe.items.length === 0) return null;
  return (
    <p>{t("parent.intelligibility.words", { count: probe.items.length, words: probe.items.map((i) => i.word).join(" ") })}</p>
  );
}

function WordsForm({ probe, onChange }: { probe: Probe; onChange: (p: Probe) => void }) {
  const { t } = useText();
  const [text, setText] = useState(() => probe.items.map((i) => i.word).join(" "));
  const save = useAction(async () => {
    const updated = await unwrap(
      api.PUT("/api/probes/{probe_id}/items", { params: { path: { probe_id: probe.id } }, body: { text } }),
    );
    onChange(updated);
  });
  const count = text.split(/\s+/).filter(Boolean).length;
  const hints = useFieldHints({
    words:
      count === 0
        ? t("parent.fieldHint.intelligibility.none")
        : count > MAX_TYPED_WORDS && t("parent.fieldHint.intelligibility.tooMany", { count: count - MAX_TYPED_WORDS }),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!hints.stop() && !save.busy) void save.run();
  };
  return (
    <form className="stack tight form" onSubmit={submit}>
      <label>
        {t("parent.intelligibility.wordsLabel")}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} {...hints.input("words")} />
      </label>
      {hints.error("words")}
      <p className="hint">{t("parent.intelligibility.wordsHint")}</p>
      <button type="submit" className="secondary" {...hints.button(save.busy)}>
        {t("parent.intelligibility.saveWords")}
      </button>
      <ErrorBanner message={save.error} />
    </form>
  );
}

function ShareLink({ probe, onChange }: { probe: Probe; onChange: (p: Probe) => void }) {
  const { t } = useText();
  const params = { params: { path: { probe_id: probe.id } } };
  const [copied, setCopied] = useState(false);
  const make = useAction(async () => {
    onChange(await unwrap(api.POST("/api/probes/{probe_id}/rater-link", { ...params, body: { days: 14 } })));
    setCopied(false);
  });
  const revoke = useAction(async () => {
    onChange(await unwrap(api.DELETE("/api/probes/{probe_id}/rater-link", params)));
  });
  const link = probe.rater_link;
  const ready = probe.recording_key !== null && probe.items.length > 0;
  const url = link ? raterUrl(link.token) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="stack tight" aria-label={t("parent.intelligibility.shareTitle")}>
      <h4>{t("parent.intelligibility.shareTitle")}</h4>
      <p className="hint">{t("parent.intelligibility.shareHint")}</p>
      {!ready && (
        <p className="hint">
          {t("parent.intelligibility.notReady", {
            andWords: probe.kind === "free_speech" && probe.items.length === 0 ? t("parent.intelligibility.andWords") : "",
          })}
        </p>
      )}
      {link && !link.expired && (
        <>
          <label>
            {t("parent.intelligibility.linkLabel")}
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="row wrap">
            {typeof navigator !== "undefined" && navigator.clipboard && (
              <button type="button" className="secondary" onClick={() => void copy()}>
                {t("parent.intelligibility.copy")}
              </button>
            )}
            {copied && (
              <span role="status" className="hint">
                {t("parent.intelligibility.copied")}
              </span>
            )}
          </div>
          <p className="hint">{t("parent.intelligibility.expires", { when: when(link.expires_at) })}</p>
        </>
      )}
      {link?.expired && <p className="hint">{t("parent.intelligibility.expired")}</p>}
      <div className="row wrap">
        {ready && (
          <button type="button" className={link ? "secondary" : "primary"} disabled={make.busy} onClick={() => void make.run()}>
            {link ? t("parent.intelligibility.renew") : t("parent.intelligibility.makeLink")}
          </button>
        )}
        {link && (
          <ConfirmButton
            label={t("parent.intelligibility.revoke")}
            question={t("parent.intelligibility.revokeQuestion")}
            confirmLabel={t("parent.intelligibility.revoke")}
            disabled={revoke.busy}
            onConfirm={() => void revoke.run()}
          />
        )}
      </div>
      <ErrorBanner message={make.error ?? revoke.error} />
    </section>
  );
}

function Ratings({ probe, onChange }: { probe: Probe; onChange: (p: Probe) => void }) {
  const { t } = useText();
  const remove = useAction(async (rating: Rating) => {
    await check(api.DELETE("/api/probe-ratings/{rating_id}", { params: { path: { rating_id: rating.id } } }));
    onChange(await unwrap(api.GET("/api/probes/{probe_id}", { params: { path: { probe_id: probe.id } } })));
  });
  return (
    <section className="stack tight" aria-label={t("parent.intelligibility.answersTitle")}>
      <h4>{t("parent.intelligibility.answersTitle")}</h4>
      {probe.ratings.length === 0 ? (
        <p className="hint">{t("parent.intelligibility.noAnswers")}</p>
      ) : (
        <ul className="list">
          {probe.ratings.map((r) => {
            const missed = r.items.filter((i) => !i.understood);
            return (
              <li key={r.id} className="stack tight">
                <strong>{t("parent.intelligibility.answer", { relation: r.rater_relation, percent: percentText(t, r.percent) ?? "" })}</strong>
                <span className="hint">
                  {t("parent.intelligibility.answerCount", { understood: r.words_understood, total: r.words_total, when: when(r.rated_at) })}
                </span>
                {missed.length > 0 && (
                  <span>
                    {t("parent.intelligibility.missed", {
                      words: missed
                        .map((i) =>
                          i.heard
                            ? t("parent.intelligibility.missedHeard", { word: i.word, heard: i.heard })
                            : t("parent.intelligibility.missedWord", { word: i.word }),
                        )
                        .join(t("common.listSep")),
                    })}
                  </span>
                )}
                <ConfirmButton
                  label={t("parent.intelligibility.deleteAnswer")}
                  question={t("parent.intelligibility.deleteAnswerQuestion")}
                  confirmLabel={t("parent.intelligibility.deleteAnswer")}
                  danger
                  disabled={remove.busy}
                  onConfirm={() => void remove.run(r)}
                />
              </li>
            );
          })}
        </ul>
      )}
      <ErrorBanner message={remove.error} />
    </section>
  );
}

/** Source 4 (SPEC 8): a draft goal from every rated check; opens the review page. */
function GoalPanel({ childId }: { childId: number }) {
  const { t } = useText();
  const { search } = useLocation();
  const replaces = Number(search.get("replaces")) || null;
  const make = useAction(async () => {
    const goal = await unwrap(
      api.POST("/api/children/{child_id}/goals/from-intelligibility", {
        params: { path: { child_id: childId } },
        body: replaces ? { replaces_goal_id: replaces } : {},
      }),
    );
    navigate(`/parent/goals/${goal.id}`);
  });
  return (
    <section className="panel stack tight" aria-label={t("parent.intelligibility.goalTitle")}>
      <h2>{t("parent.intelligibility.goalTitle")}</h2>
      <p className="hint">{t("parent.intelligibility.goalHint")}</p>
      {replaces && <p className="hint">{t("parent.intelligibility.replaces")}</p>}
      <button type="button" className="primary" disabled={make.busy} onClick={() => void make.run()}>
        {make.busy ? t("common.ellipsis", { what: t("parent.intelligibility.making") }) : t("parent.intelligibility.makeGoal")}
      </button>
      <ErrorBanner message={make.error} />
    </section>
  );
}
