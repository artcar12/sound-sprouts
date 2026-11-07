import type { GoalPick, Level, Recording, RecordingNeed, Reference } from "../api/types";
import { phonemeInText } from "../reference";
import { Link } from "../router";
import { type TFn, useText } from "../text";

/**
 * Isolation and syllable say-it levels need the parent's own recording of the sound (SPEC 9.2,
 * TASK-30): browser TTS can't say a sound by itself. Drafts may sit at such a level and are
 * warned here with a link to the recording place; approval and practice need the recording.
 */

export type SoundLevel = "isolation" | "syllable";
export const SOUND_LEVELS: readonly SoundLevel[] = ["isolation", "syllable"];
export const isSoundLevel = (level: Level): level is SoundLevel => (SOUND_LEVELS as readonly Level[]).includes(level);

/** Where a sound model is recorded, with the sound and level preselected. */
export function recordPath(sound: string | undefined, level: Level): string {
  const q = new URLSearchParams({ level });
  if (sound) q.set("sound", sound);
  return `/parent/words?${q.toString()}#sound-models`;
}

/** The recording word id for a sound model (SPEC 6): model:<level>:<phoneme_id>:<label>. */
export function modelWordId(level: Level, sound: string, label: string): string {
  return `model:${level}:${sound}:${label}`;
}

/** The sounds a pick practises: its sound, or every sound its pattern acts on. */
export function pickSounds(reference: Reference, pick: Pick<GoalPick, "phoneme_id" | "process_id">): string[] {
  if (pick.phoneme_id) return [pick.phoneme_id];
  if (pick.process_id) return reference.process_sounds[pick.process_id] ?? [];
  return [];
}

/** Whether a recording of one of `sounds` exists at this sound level. */
export function hasSoundModel(recordings: Recording[] | undefined, level: Level, sounds: string[]): boolean {
  return (recordings ?? []).some((r) => sounds.some((s) => r.word_id.startsWith(`model:${level}:${s}:`)));
}

/** The same need the server reports, worked out for a pick that isn't saved yet. */
export function pickNeed(reference: Reference, pick: Pick<GoalPick, "phoneme_id" | "process_id">, level: Level, recordings: Recording[] | undefined): { level: Level; sounds: string[] } | null {
  if (!isSoundLevel(level)) return null;
  const sounds = pickSounds(reference, pick);
  return hasSoundModel(recordings, level, sounds) ? null : { level, sounds };
}

export function levelOptionLabel(t: TFn, level: Level, needsRecording: boolean): string {
  const name = t(`term.level.${level}`);
  return needsRecording ? t("parent.soundModel.levelNeedsRecording", { level: name }) : name;
}

/** "a, b or c". */
export function either(t: TFn, names: string[]): string {
  if (names.length <= 1) return names.join("");
  return t("common.listOr", { rest: names.slice(0, -1).join(t("common.listSep")), last: names[names.length - 1] ?? "" });
}

/**
 * A warning with what to record and a link to record it. `message` is the server's text when
 * there is one; it names sounds as /ipa/, so only clinical terms show it (TASK-34.3) and
 * everyday words always use the dictionary sentence with plain sound names. TASK-34.4 moves the
 * server's text into the dictionary.
 */
export function RecordingWarning({ reference, need, message }: { reference: Reference; need: { level: Level; sounds: string[] }; message?: string }) {
  const { t, refName, terms } = useText();
  const sounds = either(t, need.sounds.map((s) => phonemeInText(t, reference, s, refName))) || t("parent.soundModel.theSound");
  const how = need.level === "isolation" ? t("term.how.isolation") : t("term.how.syllable");
  const serverText = terms === "clinical" ? message : undefined;
  return (
    <div className="banner warn" role="note">
      <p>{serverText ?? t("parent.soundModel.warning", { sounds, how })}</p>
      <Link to={recordPath(need.sounds[0], need.level)}>{t("parent.soundModel.record", { sounds, how })}</Link>
    </div>
  );
}

/** A server-reported need as the warning above. */
export function NeedWarning({ reference, need }: { reference: Reference; need: RecordingNeed }) {
  return <RecordingWarning reference={reference} need={{ level: need.level, sounds: need.sounds.map((s) => s.id) }} message={need.message} />;
}
