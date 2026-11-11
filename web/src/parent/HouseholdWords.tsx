import { useState } from "react";

import { api } from "../api/client";
import { check, unwrap, useAction, useLoad } from "../api/hooks";
import type { components } from "../api/schema";
import type { Phoneme } from "../api/types";
import { type FieldHints, useFieldHints } from "../fieldHints";
import { phonemeNamed, soundChoice } from "../reference";
import { useHousehold } from "../session";
import { useText } from "../text";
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

  const add = (id: string) => onChange([...syllables.slice(0, -1), [...last, id]]);
  const remove = (si: number, pi: number) => {
    const next = syllables.map((s, i) => (i === si ? s.filter((_, j) => j !== pi) : s));
    onChange(next.filter((s, i) => s.length > 0 || i === next.length - 1));
  };

  return (
    <fieldset {...(hints?.group("sounds", "stack tight phoneme-picker") ?? { className: "stack tight phoneme-picker" })}>
      <legend>{t("parent.householdWords.sounds")}</legend>
      <ol className="chips syllables">
        {syllables.map((s, si) => (
          <li key={si} className="syllable">
            <span role="group" aria-label={t("parent.householdWords.syllable", { n: si + 1 })} className="chips">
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
      {hints?.error("sounds") ??
        (!syllablesOk(syllables, reference.phonemes) && syllables.some((s) => s.length > 0) && (
          <p className="hint" role="status">
            {t("parent.householdWords.needsVowel")}
          </p>
        ))}
    </fieldset>
  );
}

const cleanIpa = (ipa: Syllables) => ipa.filter((s) => s.length > 0);

/** Saving sounds needs every syllable to have one vowel (TASK-49): say so under the picker. */
function useSoundsHints(ipa: Syllables): FieldHints<"sounds"> {
  const { t } = useText();
  const { reference } = useHousehold();
  const clean = cleanIpa(ipa);
  return useFieldHints({
    sounds:
      !syllablesOk(clean, reference.phonemes) &&
      (clean.length === 0 ? t("parent.fieldHint.householdWords.sounds") : t("parent.householdWords.needsVowel")),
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

function AddWord({ onAdded }: { onAdded: () => void }) {
  const { t } = useText();
  const { household } = useHousehold();
  const path = { household_id: household.id };
  const [word, setWord] = useState("");
  const [categories, setCategories] = useState("");
  const [minAge, setMinAge] = useState("");
  const [emoji, setEmoji] = useState("");
  const [found, setFound] = useState<{ word: string; route: Route } | null>(null);
  const [ipa, setIpa] = useState<Syllables>([[]]);

  const lookUp = useAction(async () => {
    const r = await unwrap(api.POST("/api/households/{household_id}/household-words/transcription", { params: { path }, body: { word } }));
    setFound({ word: r.word, route: r.route });
    setIpa(r.ipa ?? [[]]);
  });
  const save = useAction(async () => {
    await unwrap(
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
    setFound(null);
    setIpa([[]]);
    onAdded();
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
      {ready && (
        <>
          <p className={`route route-${found.route}`} role="status">
            {t(`parent.householdWords.route.${found.route}`)}
          </p>
          <PhonemePicker value={ipa} onChange={setIpa} hints={soundHints} />
          <label>
            {t("parent.householdWords.categories")}
            <input value={categories} onChange={(e) => setCategories(e.target.value)} />
          </label>
          <label>
            {t("parent.householdWords.minAge")}
            <input type="number" inputMode="numeric" min={1} max={216} value={minAge} onChange={(e) => setMinAge(e.target.value)} />
          </label>
          <label>
            {t("parent.householdWords.emoji")}
            <input value={emoji} maxLength={16} onChange={(e) => setEmoji(e.target.value)} />
          </label>
          <button type="submit" className="primary" {...soundHints.button(save.busy)}>
            {save.busy ? t("parent.householdWords.saving") : t("parent.householdWords.save")}
          </button>
          <ErrorBanner message={save.error} onDismiss={save.clearError} />
        </>
      )}
    </form>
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
        {!word.picture && <span className="hint">{t("parent.householdWords.noPicture")}</span>}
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
              danger
              onConfirm={() => void remove.run()}
            />
          </div>
        )}
        <ErrorBanner message={update.error ?? remove.error} />
      </div>
    </li>
  );
}
