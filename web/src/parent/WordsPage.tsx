import { useEffect, useRef, useState } from "react";

import { api, mediaUrl } from "../api/client";
import { check, multipart, unwrap, useAction, useLoad } from "../api/hooks";
import type { Level, PairSet, Recording, Word } from "../api/types";
import { phonemeInText, soundChoice } from "../reference";
import { Link, navigate, useLocation } from "../router";
import { useHousehold } from "../session";
import { useText } from "../text";
import { ConfirmButton, ErrorBanner, Loading, PictureView } from "../ui";
import { HouseholdWords } from "./HouseholdWords";
import { recordingFilename, recordingSupported, useRecorder } from "./recorder";
import { modelWordId, SOUND_LEVELS, type SoundLevel } from "./soundModels";

const LIST_LIMIT = 40;

/**
 * Pictures and model recordings per word (SPEC 17), the words that have no picture, the
 * minimal pairs that can't be used until a picture is added, and the household's own words
 * (SPEC 5.4, TASK-15). Uploading a picture re-reads the
 * lists, so the word drops out of them.
 */
export function WordsPage() {
  const { t } = useText();
  const { household } = useHousehold();
  const hh = { params: { path: { household_id: household.id } } };
  const { search } = useLocation();
  const [query, setQuery] = useState(search.get("q") ?? "");
  // Goal review links here with ?goal=<id> (a numeric id only, SPEC 18) so the parent can go back (TASK-67).
  const backToGoal = Number(search.get("goal")) || null;

  const words = useLoad(() => unwrap(api.GET("/api/households/{household_id}/words", hh)), [household.id]);
  const missing = useLoad(() => unwrap(api.GET("/api/households/{household_id}/words/unpicturable", hh)), [household.id]);
  const recordings = useLoad(() => unwrap(api.GET("/api/households/{household_id}/recordings", hh)), [household.id]);
  const pairs = useLoad(async () => {
    // Pairs needing a picture come from the children's current goals (recomputed by the server).
    const children = (await unwrap(api.GET("/api/children"))).filter((c) => c.household_id === household.id);
    const goals = await Promise.all(
      children.map((c) => unwrap(api.GET("/api/children/{child_id}/goals", { params: { path: { child_id: c.id } } }))),
    );
    const byId = new Map<string, PairSet>();
    for (const g of goals.flat()) {
      if (g.status === "archived") continue;
      for (const tg of g.targets) for (const p of tg.pairs_needing_picture) byId.set(p.id, p);
    }
    return [...byId.values()];
  }, [household.id]);

  const refreshPictures = () => {
    words.reload();
    missing.reload();
    pairs.reload();
  };

  const byId = new Map((words.data ?? []).map((w) => [w.id, w]));
  const label = (id: string) => byId.get(id)?.word ?? id;
  const q = query.trim().toLowerCase();
  const filtered = (words.data ?? []).filter((w) => !q || w.word.toLowerCase().includes(q) || w.categories.some((c) => c.includes(q)));
  const shown = filtered.slice(0, LIST_LIMIT);
  const recs = new Map<string, Recording[]>();
  for (const r of recordings.data ?? []) recs.set(r.word_id, [...(recs.get(r.word_id) ?? []), r]);

  return (
    <div className="stack">
      {backToGoal && (
        <p>
          <Link to={`/parent/goals/${backToGoal}`} className="tap-link">
            {t("parent.wordsPage.backToGoal")}
          </Link>
        </p>
      )}
      <h1>{t("parent.wordsPage.title")}</h1>
      <p className="hint">{t("parent.wordsPage.intro")}</p>

      <section aria-label={t("parent.wordsPage.missingHeading")} className="panel">
        <h2>{t("parent.wordsPage.missingHeading")}</h2>
        <ErrorBanner message={missing.error} />
        {missing.loading && !missing.data && <Loading />}
        {missing.data?.length === 0 && <p>{t("parent.wordsPage.allPictured")}</p>}
        <ul className="word-rows">
          {(missing.data ?? []).map((w) => (
            <li key={w.id} className="word-row">
              <PictureView picture={null} label={w.word} decorative />
              <span className="word-name">{w.word}</span>
              <PictureUpload word={w} onDone={refreshPictures} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-label={t("parent.wordsPage.pairsHeading")} className="panel">
        <h2>{t("parent.wordsPage.pairsHeading")}</h2>
        <ErrorBanner message={pairs.error} />
        {pairs.loading && !pairs.data && <Loading />}
        {pairs.data?.length === 0 && <p>{t("parent.wordsPage.noPairs")}</p>}
        <ul className="list">
          {(pairs.data ?? []).map((p) => (
            <li key={p.id}>
              <button type="button" className="link" onClick={() => setQuery(label(p.word_a))}>
                {label(p.word_a)} / {label(p.word_b)}
              </button>
            </li>
          ))}
        </ul>
        {(pairs.data?.length ?? 0) > 0 && <p className="hint">{t("parent.wordsPage.pairsHint")}</p>}
      </section>

      <HouseholdWords onChange={refreshPictures} />

      <SoundModels recordings={recordings.data ?? []} onRecordings={recordings.reload} />

      <section aria-label={t("parent.wordsPage.allHeading")} className="panel">
        <h2>{t("parent.wordsPage.allHeading")}</h2>
        <label>
          {t("parent.wordsPage.find")}
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              const q = new URLSearchParams();
              if (e.target.value) q.set("q", e.target.value);
              if (backToGoal) q.set("goal", String(backToGoal));
              const qs = q.toString();
              navigate(qs ? `/parent/words?${qs}` : "/parent/words", { replace: true });
            }}
          />
        </label>
        <ErrorBanner message={words.error ?? recordings.error} />
        {words.loading && !words.data && <Loading />}
        {filtered.length > LIST_LIMIT && (
          <p className="hint">{t("parent.wordsPage.showing", { limit: LIST_LIMIT, total: filtered.length })}</p>
        )}
        <div className="word-cards">
          {shown.map((w) => (
            <WordCard
              key={w.id}
              word={w}
              recordings={recs.get(w.id) ?? []}
              onPicture={refreshPictures}
              onRecordings={recordings.reload}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function PictureUpload({ word, onDone, label }: { word: Word; onDone: () => void; label?: string }) {
  const { t } = useText();
  const { household } = useHousehold();
  const upload = useAction(async (file: File) => {
    await unwrap(
      api.PUT("/api/households/{household_id}/pictures/{word_id}", {
        params: { path: { household_id: household.id, word_id: word.id } },
        ...multipart<{ file: string }>({ file }),
      }),
    );
    onDone();
  });
  return (
    <span className="upload">
      <label className="button secondary small file">
        {upload.busy ? t("parent.wordsPage.uploading") : (label ?? t("parent.wordsPage.addPicture"))}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          aria-label={t("parent.wordsPage.uploadFor", { word: word.word })}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload.run(file);
          }}
        />
      </label>
      <ErrorBanner message={upload.error} onDismiss={upload.clearError} />
    </span>
  );
}

function WordCard({
  word,
  recordings,
  onPicture,
  onRecordings,
}: {
  word: Word;
  recordings: Recording[];
  onPicture: () => void;
  onRecordings: () => void;
}) {
  const { t } = useText();
  const { household } = useHousehold();
  const hh = { household_id: household.id };
  // The newest recording is the model the app plays (SPEC 17).
  const model = recordings[recordings.length - 1];
  const older = recordings.slice(0, -1);

  const removePicture = useAction(async () => {
    await check(api.DELETE("/api/households/{household_id}/pictures/{word_id}", { params: { path: { ...hh, word_id: word.id } } }));
    onPicture();
  });
  const removeRecording = useAction(async (id: number) => {
    await check(
      api.DELETE("/api/households/{household_id}/recordings/{recording_id}", { params: { path: { ...hh, recording_id: id } } }),
    );
    onRecordings();
  });

  return (
    <article aria-label={word.word} className="word-card">
      <div className="row">
        <PictureView picture={word.picture} label={word.word} size="lg" decorative />
        <h3>{word.word}</h3>
      </div>
      <div className="row wrap">
        <PictureUpload word={word} onDone={onPicture} label={word.picture ? t("parent.wordsPage.changePicture") : t("parent.wordsPage.addPicture")} />
        {word.picture?.kind === "upload" && (
          <button type="button" className="link" onClick={() => void removePicture.run()} disabled={removePicture.busy}>
            {t("parent.wordsPage.defaultPicture")}
          </button>
        )}
      </div>
      <ErrorBanner message={removePicture.error} />
      {model ? (
        <div className="stack tight">
          <audio controls preload="none" src={mediaUrl(model.recording_key)} />
          <ConfirmButton
            label={t("parent.wordsPage.deleteRecording")}
            question={t("parent.wordsPage.deleteRecordingQuestion")}
            confirmLabel={t("parent.wordsPage.delete")}
            danger
            onConfirm={() => void removeRecording.run(model.id)}
          />
        </div>
      ) : (
        <p className="hint">{t("parent.wordsPage.computerVoice")}</p>
      )}
      {older.length > 0 && (
        <details>
          <summary>
            {t("parent.wordsPage.older", { count: older.length })}
          </summary>
          <ul className="list">
            {older.map((r) => (
              <li key={r.id} className="row">
                <audio controls preload="none" src={mediaUrl(r.recording_key)} />
                <button type="button" className="link" onClick={() => void removeRecording.run(r.id)}>
                  {t("parent.wordsPage.remove")}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <ErrorBanner message={removeRecording.error} />
      <Recorder wordId={word.id} hasModel={!!model} onDone={onRecordings} />
    </article>
  );
}

function Recorder({ wordId, hasModel, onDone }: { wordId: string; hasModel: boolean; onDone: () => void }) {
  const { t } = useText();
  const { household } = useHousehold();
  const rec = useRecorder();
  const upload = useAction(async (blob: Blob) => {
    await unwrap(
      api.POST("/api/households/{household_id}/recordings", {
        params: { path: { household_id: household.id } },
        ...multipart<{ word_id: string; file: string }>({ word_id: wordId, file: blob }, recordingFilename(blob)),
      }),
    );
    onDone();
  });
  if (!recordingSupported()) return null;
  const recording = rec.state !== "idle";
  return (
    <div className="stack tight">
      <button
        type="button"
        className={recording ? "danger" : "secondary"}
        disabled={upload.busy || rec.state === "stopping"}
        onClick={async () => {
          if (!recording) {
            await rec.start();
            return;
          }
          const blob = await rec.stop();
          if (blob) await upload.run(blob);
        }}
      >
        {recording
          ? t("parent.wordsPage.stopSave")
          : upload.busy
            ? t("parent.wordsPage.saving")
            : hasModel
              ? t("parent.wordsPage.recordAgain")
              : t("parent.wordsPage.recordModel")}
      </button>
      <ErrorBanner message={rec.error ?? upload.error} />
    </div>
  );
}

/** "model:<level>:<phoneme_id>:<label>" (SPEC 6) into its parts. */
function parseModel(wordId: string): { level: SoundLevel; sound: string; label: string } | null {
  const m = /^model:(isolation|syllable):([^:]+):(.*)$/.exec(wordId);
  return m ? { level: m[1] as SoundLevel, sound: m[2] as string, label: m[3] as string } : null;
}

/**
 * Isolation and syllable models (SPEC 9.2, TASK-30): the parent's own recording of a sound on
 * its own or in a syllable, which those levels need because the computer voice can't say a
 * sound by itself. Goal review and the child's page link here with ?sound=&level= preselected.
 */
function SoundModels({ recordings, onRecordings }: { recordings: Recording[]; onRecordings: () => void }) {
  const { t, terms, refName } = useText();
  const { reference, household } = useHousehold();
  const { search } = useLocation();
  const consonants = Object.values(reference.phonemes).filter((p) => p.kind === "consonant");
  const asked = search.get("sound");
  const [sound, setSound] = useState(asked && reference.phonemes[asked] ? asked : "");
  const [level, setLevel] = useState<Level>(search.get("level") === "syllable" ? "syllable" : "isolation");
  const [label, setLabel] = useState("");
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (asked) section.current?.scrollIntoView?.({ block: "start" });
  }, [asked]);

  const models = recordings.flatMap((r) => {
    const m = parseModel(r.word_id);
    return m ? [{ ...m, recording: r }] : [];
  });
  const remove = useAction(async (id: number) => {
    await check(
      api.DELETE("/api/households/{household_id}/recordings/{recording_id}", {
        params: { path: { household_id: household.id, recording_id: id } },
      }),
    );
    onRecordings();
  });
  const wordId = sound ? modelWordId(level, sound, label.trim()) : "";

  return (
    <section aria-label={t("parent.wordsPage.modelsHeading")} className="panel" id="sound-models" ref={section}>
      <h2>{t("parent.wordsPage.modelsHeading")}</h2>
      <p className="hint">{t("parent.wordsPage.modelsIntro")}</p>
      {models.length === 0 && <p>{t("parent.wordsPage.noModels")}</p>}
      <ul className="list">
        {models.map((m) => (
          <li key={m.recording.id} className="row wrap">
            <span>
              {t("parent.wordsPage.modelName", { sound: phonemeInText(t, reference, m.sound, refName), how: t(`term.how.${m.level}`) })}
              {m.label && t("parent.wordsPage.modelLabel", { label: m.label })}
            </span>
            <audio controls preload="none" src={mediaUrl(m.recording.recording_key)} />
            <ConfirmButton
              label={t("parent.wordsPage.delete")}
              question={t("parent.wordsPage.deleteModelQuestion", { sound: phonemeInText(t, reference, m.sound, refName), how: t(`term.how.${m.level}`) })}
              confirmLabel={t("parent.wordsPage.delete")}
              danger
              onConfirm={() => void remove.run(m.recording.id)}
            />
          </li>
        ))}
      </ul>
      <ErrorBanner message={remove.error} />

      <fieldset className="stack">
        <legend>{t("parent.wordsPage.recordSound")}</legend>
        <label>
          {t("parent.wordsPage.sound")}
          <select value={sound} onChange={(e) => setSound(e.target.value)}>
            <option value="">{t("parent.wordsPage.chooseSound")}</option>
            {consonants.map((p) => (
              <option key={p.id} value={p.id}>
                {soundChoice(p, terms, refName)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("parent.wordsPage.level")}
          <select value={level} onChange={(e) => setLevel(e.target.value as Level)}>
            {SOUND_LEVELS.map((l) => (
              <option key={l} value={l}>
                {t(`term.level.${l}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("parent.wordsPage.whatYouSay")}
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={level === "isolation" ? t("parent.wordsPage.exampleIsolation") : t("parent.wordsPage.exampleSyllable")}
            maxLength={40}
          />
        </label>
        {sound ? (
          recordingSupported() ? (
            <Recorder wordId={wordId} hasModel={recordings.some((r) => r.word_id === wordId)} onDone={onRecordings} />
          ) : (
            <p className="hint">{t("parent.wordsPage.cantRecord")}</p>
          )
        ) : (
          <p className="hint">{t("parent.wordsPage.chooseToRecord")}</p>
        )}
      </fieldset>
    </section>
  );
}
