import { useState } from "react";

import { api, mediaUrl } from "../api/client";
import { check, multipart, unwrap, useAction, useLoad } from "../api/hooks";
import type { PairSet, Recording, Word } from "../api/types";
import { navigate, useLocation } from "../router";
import { useHousehold } from "../session";
import { ConfirmButton, ErrorBanner, Loading, PictureView } from "../ui";
import { recordingFilename, recordingSupported, useRecorder } from "./recorder";

const LIST_LIMIT = 40;

/**
 * Pictures and model recordings per word (SPEC 17), the words that have no picture, and the
 * minimal pairs that can't be used until a picture is added. Uploading a picture re-reads the
 * lists, so the word drops out of them.
 */
export function WordsPage() {
  const { household } = useHousehold();
  const hh = { params: { path: { household_id: household.id } } };
  const { search } = useLocation();
  const [query, setQuery] = useState(search.get("q") ?? "");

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
      for (const t of g.targets) for (const p of t.pairs_needing_picture) byId.set(p.id, p);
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
      <h1>Words &amp; pictures</h1>
      <p className="hint">
        Words without a picture are left out of practice. Your own recording of a word is played instead of the computer voice.
      </p>

      <section aria-label="Words without a picture" className="panel">
        <h2>Words without a picture</h2>
        <ErrorBanner message={missing.error} />
        {missing.loading && !missing.data && <Loading />}
        {missing.data?.length === 0 && <p>Every word has a picture.</p>}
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

      <section aria-label="Pairs that need a picture" className="panel">
        <h2>Pairs that need a picture</h2>
        <ErrorBanner message={pairs.error} />
        {pairs.loading && !pairs.data && <Loading />}
        {pairs.data?.length === 0 && <p>No minimal pairs in your goals are waiting for a picture.</p>}
        <ul className="list">
          {(pairs.data ?? []).map((p) => (
            <li key={p.id}>
              <button type="button" className="link" onClick={() => setQuery(label(p.word_a))}>
                {label(p.word_a)} / {label(p.word_b)}
              </button>
            </li>
          ))}
        </ul>
        {(pairs.data?.length ?? 0) > 0 && <p className="hint">Tap a pair to find its words below.</p>}
      </section>

      <section aria-label="All words" className="panel">
        <h2>All words</h2>
        <label>
          Find a word
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              navigate(e.target.value ? `/parent/words?q=${encodeURIComponent(e.target.value)}` : "/parent/words", { replace: true });
            }}
          />
        </label>
        <ErrorBanner message={words.error ?? recordings.error} />
        {words.loading && !words.data && <Loading />}
        {filtered.length > LIST_LIMIT && (
          <p className="hint">
            Showing {LIST_LIMIT} of {filtered.length}. Search to narrow it down.
          </p>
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
        {upload.busy ? "Uploading…" : (label ?? "Add picture")}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          aria-label={`Upload a picture for ${word.word}`}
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
        <PictureUpload word={word} onDone={onPicture} label={word.picture ? "Change picture" : "Add picture"} />
        {word.picture?.kind === "upload" && (
          <button type="button" className="link" onClick={() => void removePicture.run()} disabled={removePicture.busy}>
            Use the default picture
          </button>
        )}
      </div>
      <ErrorBanner message={removePicture.error} />
      {model ? (
        <div className="stack tight">
          <audio controls preload="none" src={mediaUrl(model.recording_key)} />
          <ConfirmButton
            label="Delete recording"
            question="Delete your recording of this word?"
            confirmLabel="Delete"
            danger
            onConfirm={() => void removeRecording.run(model.id)}
          />
        </div>
      ) : (
        <p className="hint">Computer voice</p>
      )}
      {older.length > 0 && (
        <details>
          <summary>
            {older.length} older recording{older.length === 1 ? "" : "s"} (not played)
          </summary>
          <ul className="list">
            {older.map((r) => (
              <li key={r.id} className="row">
                <audio controls preload="none" src={mediaUrl(r.recording_key)} />
                <button type="button" className="link" onClick={() => void removeRecording.run(r.id)}>
                  Remove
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
        {recording ? "Stop and save" : upload.busy ? "Saving…" : hasModel ? "Record again" : "Record a model"}
      </button>
      <ErrorBanner message={rec.error ?? upload.error} />
    </div>
  );
}
