import { useId, useState } from "react";

import { api } from "../api/client";
import { check, multipart, unwrap, useAction, useLoad } from "../api/hooks";
import type { components } from "../api/schema";
import type { Phoneme } from "../api/types";
import { type FieldHints, useFieldHints } from "../fieldHints";
import { phonemeNamed, soundChoice } from "../reference";
import { useHousehold } from "../session";
import { type TFn, useText } from "../text";
import { ConfirmButton, ErrorBanner, Loading, PictureView, splitList } from "../ui";

type HouseholdWord = components["schemas"]["HouseholdWordOut"];
type Route = components["schemas"]["TranscriptionOut"]["route"];
type IpaSource = HouseholdWord["ipa_source"];
type Syllables = string[][];

/** Where a transcription came from (SPEC 5.4); term keys `parent.householdWords.route.*`. */
export const TRANSCRIPTION_ROUTES = ["dictionary", "assistant", "manual"] as const satisfies readonly Route[];
/** Stored transcription sources; term keys `parent.householdWords.source.*`. */
export const IPA_SOURCES = ["dictionary", "parent"] as const satisfies readonly IpaSource[];
/**
 * The vowel ids of phonemes.yaml (the CMUdict vowel set, SPEC 5.1); each has a picker label
 * `term.vowel.*` (with an example word) and a short inline form `term.vowelShort.*`.
 */
export const VOWEL_IDS = ["iy", "ih", "ey", "eh", "ae", "aa", "ao", "ow", "uh", "uw", "ah", "ax", "er", "axr", "ay", "aw", "oy"] as const;
type VowelId = (typeof VOWEL_IDS)[number];
const isVowelId = (id: string): id is VowelId => (VOWEL_IDS as readonly string[]).includes(id);

/** A sound's label in the picker: consonants as in every sound list, vowels with an example word. */
function usePhonemeLabel() {
  const { t, terms, refName } = useText();
  return (p: Phoneme) => (p.kind === "vowel" && isVowelId(p.id) ? t(`term.vowel.${p.id}`) : soundChoice(p, terms, refName));
}

/** A transcription in a line: /kɪ.pɚ/ in clinical terms, k i · p er in everyday words. */
export function useSoundsText() {
  const { t, terms, refName } = useText();
  const { reference } = useHousehold();
  return (ipa: Syllables) => {
    if (terms === "clinical") return `/${ipa.map((s) => s.map((id) => reference.phonemes[id]?.ipa ?? id).join("")).join(".")}/`;
    const name = (id: string) => {
      const p = reference.phonemes[id];
      if (isVowelId(id)) return t(`term.vowelShort.${id}`);
      return p ? refName(phonemeNamed(p)) : id;
    };
    return ipa.map((s) => s.map(name).join(" ")).join(" · ");
  };
}

/** True when every syllable has exactly one vowel (the server's rule too). */
export function syllablesOk(ipa: Syllables, phonemes: Record<string, Phoneme>): boolean {
  return ipa.length > 0 && ipa.every((s) => s.filter((id) => phonemes[id]?.kind === "vowel").length === 1);
}

const vowelCount = (s: string[], phonemes: Record<string, Phoneme>) => s.filter((id) => phonemes[id]?.kind === "vowel").length;

/**
 * Picks a word's sounds from the phoneme list, syllable by syllable (SPEC 5.4): a sound goes into
 * the last syllable, "next syllable" starts a new one, and each sound can be taken out again.
 */
export function PhonemePicker({
  value,
  onChange,
  hints,
}: {
  value: Syllables;
  onChange: (ipa: Syllables) => void;
  /** The form's field hints (TASK-49): the picker is the "sounds" field. */
  hints?: FieldHints<"sounds">;
}) {
  const { t } = useText();
  const { reference } = useHousehold();
  const label = usePhonemeLabel();
  const phonemes = Object.values(reference.phonemes);
  const vowels = phonemes.filter((p) => p.kind === "vowel");
  const consonants = phonemes.filter((p) => p.kind === "consonant");
  const syllables = value.length ? value : [[]];
  const last = syllables[syllables.length - 1] ?? [];
  const idBase = useId();
  // A beat with sounds but not exactly one vowel is marked and named under the picker (TASK-69);
  // an empty beat is just the next one being started. A word with no sounds at all is the form's
  // field hint (TASK-49), shown on a save attempt.
  const perBeat = syllables.map((s) => (s.length > 0 ? vowelCount(s, reference.phonemes) : 1));
  const badBeats = perBeat.flatMap((c, si) => (c === 1 ? [] : [si]));

  const add = (id: string) => onChange([...syllables.slice(0, -1), [...last, id]]);
  const remove = (si: number, pi: number) => {
    const next = syllables.map((s, i) => (i === si ? s.filter((_, j) => j !== pi) : s));
    onChange(next.filter((s, i) => s.length > 0 || i === next.length - 1));
  };

  return (
    <fieldset
      {...(hints?.group("sounds", "stack tight phoneme-picker") ?? { className: "stack tight phoneme-picker" })}
      {...(badBeats.length > 0 ? { "aria-describedby": badBeats.map((si) => `${idBase}-bad-${si}`).join(" ") } : {})}
    >
      <legend>{t("parent.householdWords.sounds")}</legend>
      <ol className="chips syllables">
        {syllables.map((s, si) => (
          <li key={si} className={perBeat[si] === 1 ? "syllable" : "syllable invalid"}>
            <span
              role="group"
              aria-label={t("parent.householdWords.syllable", { n: si + 1 })}
              aria-describedby={perBeat[si] === 1 ? undefined : `${idBase}-bad-${si}`}
              className="chips"
            >
              {s.length === 0 && <span className="hint">{t("parent.householdWords.emptySyllable")}</span>}
              {s.map((id, pi) => {
                const p = reference.phonemes[id];
                const name = p ? label(p) : id;
                return (
                  <button
                    key={`${id}-${pi}`}
                    type="button"
                    className="chip"
                    aria-label={t("parent.householdWords.removeSound", { sound: name })}
                    onClick={() => remove(si, pi)}
                  >
                    {name}
                  </button>
                );
              })}
            </span>
          </li>
        ))}
      </ol>
      <div className="row wrap">
        <label>
          {t("parent.householdWords.addSound")}
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) add(e.target.value);
            }}
          >
            <option value="">{t("parent.householdWords.chooseSound")}</option>
            <optgroup label={t("parent.householdWords.vowels")}>
              {vowels.map((p) => (
                <option key={p.id} value={p.id}>
                  {label(p)}
                </option>
              ))}
            </optgroup>
            <optgroup label={t("parent.householdWords.consonants")}>
              {consonants.map((p) => (
                <option key={p.id} value={p.id}>
                  {label(p)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <button type="button" className="secondary small" disabled={last.length === 0} onClick={() => onChange([...syllables, []])}>
          {t("parent.householdWords.newSyllable")}
        </button>
      </div>
      {perBeat.map((count, si) =>
        count === 1 ? null : (
          <p key={si} id={`${idBase}-bad-${si}`} className="field-error" role="status">
            {count === 0
              ? t("parent.householdWords.syllableNoVowel", { n: si + 1 })
              : t("parent.householdWords.syllableManyVowels", { n: si + 1, count })}
          </p>
        ),
      )}
      {/* The empty case has no beat message of its own: the form's field hint says it (TASK-49). */}
      {perBeat.every((c) => c === 1) && hints?.error("sounds")}
    </fieldset>
  );
}

const cleanIpa = (ipa: Syllables) => ipa.filter((s) => s.length > 0);

/** The first beat that breaks the one-vowel rule, as the picker names it (TASK-69). */
function badBeatText(t: TFn, ipa: Syllables, phonemes: Record<string, Phoneme>): string {
  const si = ipa.findIndex((s) => vowelCount(s, phonemes) !== 1);
  const count = vowelCount(ipa[si] ?? [], phonemes);
  return count === 0
    ? t("parent.householdWords.syllableNoVowel", { n: si + 1 })
    : t("parent.householdWords.syllableManyVowels", { n: si + 1, count });
}

/**
 * Saving sounds needs every syllable to have one vowel (TASK-49). Bad beats are named under the
 * picker as they happen (TASK-69); this hint adds the empty case on a save attempt.
 */
function useSoundsHints(ipa: Syllables): FieldHints<"sounds"> {
  const { t } = useText();
  const { reference } = useHousehold();
  const clean = cleanIpa(ipa);
  return useFieldHints({
    sounds:
      !syllablesOk(clean, reference.phonemes) &&
      (clean.length === 0 ? t("parent.fieldHint.householdWords.sounds") : badBeatText(t, clean, reference.phonemes)),
  });
}

/**
 * The household's own words (SPEC 5.4, TASK-15): add one with its sounds from the dictionary,
 * the assistant or the parent, change its sounds, or delete it. `onChange` re-reads the word
 * lists on the page, so a new word without a picture shows under the words that need one.
 */
export function HouseholdWords({ onChange }: { onChange: () => void }) {
  const { t } = useText();
  const { household } = useHousehold();
  const hh = { params: { path: { household_id: household.id } } };
  const list = useLoad(() => unwrap(api.GET("/api/households/{household_id}/household-words", hh)), [household.id]);
  const changed = () => {
    list.reload();
    onChange();
  };

  return (
    <section aria-label={t("parent.householdWords.heading")} className="panel" id="household-words">
      <h2>{t("parent.householdWords.heading")}</h2>
      <p className="hint">{t("parent.householdWords.intro")}</p>
      <AddWord onAdded={changed} />
      <ErrorBanner message={list.error} />
      {list.loading && !list.data && <Loading />}
      {list.data?.length === 0 && <p>{t("parent.householdWords.none")}</p>}
      <ul className="word-rows">
        {(list.data ?? []).map((w) => (
          <WordRow key={w.id} word={w} onChanged={changed} />
        ))}
      </ul>
    </section>
  );
}

const PHOTO_TYPES = "image/png,image/jpeg,image/webp,image/gif";

/** Uploads a photo as a household word's picture (the picture route with `hw:<id>`, SPEC 17). */
function usePhotoUpload() {
  const { household } = useHousehold();
  return (wordId: string, file: File) =>
    unwrap(
      api.PUT("/api/households/{household_id}/pictures/{word_id}", {
        params: { path: { household_id: household.id, word_id: wordId } },
        ...multipart<{ file: string }>({ file }),
      }),
    );
}

/**
 * The add form (SPEC 5.4, TASK-69): a dictionary hit shows its sounds in one line, with the
 * picker behind Change the sounds; the assistant's suggestion and manual entry open the picker.
 * The picture (an emoji or a photo) is part of the form; a photo is uploaded right after the
 * word is saved, and a word saved without a picture is said not to appear in pictured practice.
 */
function AddWord({ onAdded }: { onAdded: () => void }) {
  const { t } = useText();
  const { household } = useHousehold();
  const sounds = useSoundsText();
  const uploadPhoto = usePhotoUpload();
  const path = { household_id: household.id };
  const [word, setWord] = useState("");
  const [categories, setCategories] = useState("");
  const [minAge, setMinAge] = useState("");
  const [emoji, setEmoji] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [found, setFound] = useState<{ word: string; route: Route } | null>(null);
  const [ipa, setIpa] = useState<Syllables>([[]]);
  const [picking, setPicking] = useState(false);
  const [added, setAdded] = useState<{ word: string; pictured: boolean } | null>(null);

  const lookUp = useAction(async () => {
    const r = await unwrap(api.POST("/api/households/{household_id}/household-words/transcription", { params: { path }, body: { word } }));
    setFound({ word: r.word, route: r.route });
    setIpa(r.ipa ?? [[]]);
    setPicking(r.route !== "dictionary" || !r.ipa);
    setAdded(null);
  });
  const save = useAction(async () => {
    const saved = await unwrap(
      api.POST("/api/households/{household_id}/household-words", {
        params: { path },
        body: {
          word,
          ipa: cleanIpa(ipa),
          categories: splitList(categories),
          min_age_months: minAge ? Number(minAge) : null,
          picture_key: emoji.trim() ? `emoji:${emoji.trim()}` : "",
        },
      }),
    );
    setWord("");
    setCategories("");
    setMinAge("");
    setEmoji("");
    setPhoto(null);
    setFound(null);
    setIpa([[]]);
    setPicking(false);
    // The word is in either way; a photo that fails to upload leaves it without a picture.
    let pictured = saved.picture !== null;
    let failed: unknown = null;
    if (photo) {
      try {
        await uploadPhoto(saved.word_id, photo);
        pictured = true;
      } catch (e) {
        failed = e;
      }
    }
    setAdded({ word: saved.word, pictured });
    onAdded();
    if (failed) throw failed;
  });

  const ready = found !== null && found.word === word.trim().replace(/\s+/g, " ");
  const wordHints = useFieldHints({ word: !word.trim() && t("parent.fieldHint.householdWords.word") });
  const soundHints = useSoundsHints(ipa);
  return (
    <form
      className="stack"
      aria-label={t("parent.householdWords.addHeading")}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) {
          if (!soundHints.stop() && !save.busy) void save.run();
        } else if (!wordHints.stop() && !lookUp.busy) void lookUp.run();
      }}
    >
      <h3>{t("parent.householdWords.addHeading")}</h3>
      <div className="row wrap">
        <label>
          {t("parent.householdWords.word")}
          <input
            value={word}
            maxLength={40}
            onChange={(e) => {
              setWord(e.target.value);
              setAdded(null);
              lookUp.clearError();
            }}
            {...wordHints.input("word")}
          />
        </label>
        <button type="button" className="secondary" {...wordHints.button(lookUp.busy)} onClick={wordHints.guard(() => void lookUp.run())}>
          {lookUp.busy ? t("parent.householdWords.finding") : t("parent.householdWords.findSounds")}
        </button>
      </div>
      {wordHints.error("word")}
      <ErrorBanner message={lookUp.error} onDismiss={lookUp.clearError} />
      {added && (
        <p role="status">
          {added.pictured
            ? t("parent.householdWords.added", { word: added.word })
            : t("parent.householdWords.addedNoPicture", { word: added.word })}
        </p>
      )}
      {ready && (
        <>
          <p className={`route route-${found.route}`} role="status">
            {t(`parent.householdWords.route.${found.route}`)}
          </p>
          {picking ? (
            <PhonemePicker value={ipa} onChange={setIpa} hints={soundHints} />
          ) : (
            <p className="row wrap">
              <span>
                <strong>{t("parent.householdWords.sounds")}</strong> {sounds(cleanIpa(ipa))}
              </span>
              <button type="button" className="link" onClick={() => setPicking(true)}>
                {t("parent.householdWords.editSounds")}
              </button>
            </p>
          )}
          <label>
            {t("parent.householdWords.categories")}
            <input value={categories} onChange={(e) => setCategories(e.target.value)} />
          </label>
          <label>
            {t("parent.householdWords.minAge")}
            <input type="number" inputMode="numeric" min={1} max={216} value={minAge} onChange={(e) => setMinAge(e.target.value)} />
          </label>
          <fieldset className="stack tight">
            <legend>{t("parent.householdWords.picture")}</legend>
            <p className="hint">{t("parent.householdWords.pictureHint")}</p>
            <label>
              {t("parent.householdWords.emoji")}
              <input value={emoji} maxLength={16} onChange={(e) => setEmoji(e.target.value)} />
            </label>
            <label>
              {t("parent.householdWords.photo")}
              <input type="file" accept={PHOTO_TYPES} onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            </label>
          </fieldset>
          <button type="submit" className="primary" {...soundHints.button(save.busy)}>
            {save.busy ? t("parent.householdWords.saving") : t("parent.householdWords.save")}
          </button>
        </>
      )}
      <ErrorBanner message={save.error} onDismiss={save.clearError} />
    </form>
  );
}

/** A household word's photo, added from its row when it has no picture yet. */
function RowPhoto({ word, onDone }: { word: HouseholdWord; onDone: () => void }) {
  const { t } = useText();
  const uploadPhoto = usePhotoUpload();
  const upload = useAction(async (file: File) => {
    await uploadPhoto(word.word_id, file);
    onDone();
  });
  return (
    <span className="upload">
      <label className="button secondary small file">
        {upload.busy ? t("parent.wordsPage.uploading") : t("parent.wordsPage.addPicture")}
        <input
          type="file"
          accept={PHOTO_TYPES}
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

function WordRow({ word, onChanged }: { word: HouseholdWord; onChanged: () => void }) {
  const { t } = useText();
  const { household } = useHousehold();
  const sounds = useSoundsText();
  const path = { household_id: household.id, household_word_id: word.id };
  const [editing, setEditing] = useState<Syllables | null>(null);
  const editHints = useSoundsHints(editing ?? []);

  const update = useAction(async (ipa: Syllables) => {
    await unwrap(api.PATCH("/api/households/{household_id}/household-words/{household_word_id}", { params: { path }, body: { ipa } }));
    setEditing(null);
    onChanged();
  });
  const remove = useAction(async () => {
    await check(api.DELETE("/api/households/{household_id}/household-words/{household_word_id}", { params: { path } }));
    onChanged();
  });

  return (
    <li className="word-row household-word" aria-label={word.word}>
      <PictureView picture={word.picture ?? null} label={word.word} decorative />
      <div className="stack tight">
        <span className="word-name">{word.word}</span>
        <span>
          {sounds(word.ipa)} <span className="hint">({t(`parent.householdWords.source.${word.ipa_source}`)})</span>
        </span>
        {word.categories.length > 0 && <span className="hint">{word.categories.join(t("common.listSep"))}</span>}
        {!word.picture && (
          <span className="row wrap">
            <span className="hint">{t("parent.householdWords.noPictureYet")}</span>
            <RowPhoto word={word} onDone={onChanged} />
          </span>
        )}
        {editing ? (
          <div className="stack tight">
            <PhonemePicker value={editing} onChange={setEditing} hints={editHints} />
            <div className="row">
              <button
                type="button"
                className="primary small"
                {...editHints.button(update.busy)}
                onClick={editHints.guard(() => void update.run(cleanIpa(editing)))}
              >
                {t("parent.householdWords.saveSounds")}
              </button>
              <button type="button" className="secondary small" onClick={() => setEditing(null)}>
                {t("common.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <div className="row wrap">
            <button type="button" className="link" onClick={() => setEditing(word.ipa)}>
              {t("parent.householdWords.editSounds")}
            </button>
            <ConfirmButton
              label={t("parent.householdWords.delete")}
              question={t("parent.householdWords.deleteQuestion", { word: word.word })}
              confirmLabel={t("parent.householdWords.delete")}
              danger="quiet"
              onConfirm={() => void remove.run()}
            />
          </div>
        )}
        <ErrorBanner message={update.error ?? remove.error} />
      </div>
    </li>
  );
}
