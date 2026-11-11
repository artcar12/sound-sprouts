import type { GoalPick, Level, Recording, RecordingNeed, Reference } from "../api/types";
import { phonemeInText } from "../reference";
import { type Coded, useServerText } from "../api/serverText";
import { Link } from "../router";
import { either, type TFn, useText } from "../text";

/**
 * Isolation and syllable say-it levels need the parent's own recording of the sound (SPEC 9.2,
 * TASK-30): browser TTS can't say a sound by itself. Drafts may sit at such a level and are
 * warned here with a link to the recording place; approval and practice need the recording.
 */

export type SoundLevel = "isolation" | "syllable";
export const SOUND_LEVELS: readonly SoundLevel[] = ["isolation", "syllable"];
export const isSoundLevel = (level: Level): level is SoundLevel => (SOUND_LEVELS as readonly Level[]).includes(level);

/** Where a sound model is recorded, with the sound and level preselected (and the goal to go back to). */
export function recordPath(sound: string | undefined, level: Level, goalId?: number | undefined): string {
  const q = new URLSearchParams({ level });
  if (sound) q.set("sound", sound);
  if (goalId !== undefined) q.set("goal", String(goalId));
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

/**
 * The same need the server reports, worked out for a pick that isn't saved yet. `sounds` is
 * empty for a pattern with no sound to record (weak syllable deletion, consonant harmony): no
 * recording helps, the parent is told to use the word level (TASK-42).
 */
export function pickNeed(reference: Reference, pick: Pick<GoalPick, "phoneme_id" | "process_id">, level: Level, recordings: Recording[] | undefined): { level: Level; sounds: string[] } | null {
  if (!isSoundLevel(level)) return null;
  const sounds = pickSounds(reference, pick);
  return hasSoundModel(recordings, level, sounds) ? null : { level, sounds };
}

/** Whether a need can be met by recording: false when the target has no sound to record. */
export const canRecord = (need: { sounds: readonly unknown[] }): boolean => need.sounds.length > 0;

export function levelOptionLabel(t: TFn, level: Level, need: { sounds: readonly unknown[] } | null | undefined): string {
  const name = t(`term.level.${level}`);
  if (!need) return name;
  return canRecord(need) ? t("parent.soundModel.levelNeedsRecording", { level: name }) : t("parent.soundModel.levelNoSound", { level: name });
}

/**
 * A warning with what to record and a link to record it. A server-reported need (`coded`, code
 * `needs_recording`) reads in clinical terms from the dictionary's `server.needs_recording`,
 * which names the target and level (TASK-34.4); everyday words always use the owner-reviewed
 * dictionary sentence with plain sound names (TASK-34.3). A need with no sounds (code
 * `sound_level_no_sound`) says to use the word level and has no record link (TASK-42).
 */
export function RecordingWarning({
  reference,
  need,
  coded,
  goalId,
}: {
  reference: Reference;
  need: { level: Level; sounds: string[] };
  coded?: Coded & { message: string };
  /** Set on goal review, so the recording page offers a way back (TASK-67). */
  goalId?: number | undefined;
}) {
  const { t, refName, terms } = useText();
  const server = useServerText();
  const sounds = either(t, need.sounds.map((s) => phonemeInText(t, reference, s, refName))) || t("parent.soundModel.theSound");
  const how = need.level === "isolation" ? t("term.how.isolation") : t("term.how.syllable");
  const serverText = terms === "clinical" && coded ? server(coded, coded.message) : undefined;
  if (!canRecord(need)) {
    return (
      <div className="banner warn" role="note">
        <p>{serverText ?? t("parent.soundModel.noSound")}</p>
      </div>
    );
  }
  return (
    <div className="banner warn" role="note">
      <p>{serverText ?? t("parent.soundModel.warning", { sounds, how })}</p>
      <Link to={recordPath(need.sounds[0], need.level, goalId)}>{t("parent.soundModel.record", { sounds, how })}</Link>
    </div>
  );
}

/** A server-reported need as the warning above. */
export function NeedWarning({ reference, need, goalId }: { reference: Reference; need: RecordingNeed; goalId?: number | undefined }) {
  return (
    <RecordingWarning
      reference={reference}
      need={{ level: need.level, sounds: need.sounds.map((s) => s.id) }}
      coded={need}
      goalId={goalId}
    />
  );
}
