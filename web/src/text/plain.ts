import type { Entry } from "./index";

/**
 * Term-bearing wording, everyday-words set (SPEC 3.1), the default. Same keys as clinical.ts.
 * Levels, target kinds, activities, error types and scheduler names hold a first plain draft
 * (TASK-34.2); the owner-reviewed plain-language pass (TASK-34.3) refines all of it.
 * Enum-driven keys end in the stored id (`term.level.${Level}`).
 */
export const plain = {
  "term.level.isolation": "The sound on its own",
  "term.level.syllable": "Sound and vowel (like “ka”)",
  "term.level.word": "Words",
  "term.level.phrase": "Short phrases",
  "term.level.sentence": "Sentences",

  // Short level names inside a sentence ("moves from words to phrases").
  "term.levelShort.isolation": "sound on its own",
  "term.levelShort.syllable": "sound and vowel",
  "term.levelShort.word": "words",
  "term.levelShort.phrase": "phrases",
  "term.levelShort.sentence": "sentences",

  "term.kind.pattern": "A sound pattern (like t for k)",
  "term.kind.sound": "A sound, anywhere in the word",
  "term.kind.sound_position": "A sound at one position",

  "term.position.initial": "At the start of words",
  "term.position.medial": "In the middle of words",
  "term.position.final": "At the end of words",

  "term.where.initial": "at the start",
  "term.where.medial": "in the middle",
  "term.where.final": "at the end",
  "term.where.anywhere": "anywhere in the word",
  "term.target.sound": "{sound} {where}{cluster}",

  "term.how.isolation": "on its own",
  "term.how.syllable": "in a syllable",
  "term.target.inClusters": ", in blends (like st, bl)",
  "term.target.notInClusters": ", not in blends",

  "term.activity.say_it": "Say it",
  "term.activity.minimal_pairs": "Word pairs",
  "term.activity.listening": "Listening",

  "term.scheduler.accuracy": "how often your child gets it right",
  "term.scheduler.time_based": "a set number of sessions",
  "term.schedulerConfig.threshold": "right this often to move up",
  "term.schedulerConfig.window_attempts": "tries counted",
  "term.schedulerConfig.step_back_threshold": "step back below",
  "term.schedulerConfig.close_weight": "a close try counts as",
  "term.schedulerConfig.rotate_every_sessions": "change pattern every (sessions)",
  "term.schedulerConfig.probe_attempts": "check tries",
  "term.schedulerConfig.resolved_threshold": "done when right this often",

  "term.errorType.distortion": "Sounds a bit off",
  "term.errorType.other": "Something else",

  "term.norm.none": "No typical age to compare with",
  "term.norm.goneBy": "Usually gone by {age}",
  "term.norm.masteredBy": "Usually mastered by {age}",
  "term.norm.goneByInline": ", usually gone by {age}",

  "term.flag.mastery": "usually mastered by",
  "term.flag.elimination": "usually gone by",
  "term.flag.typical_for_age":
    "Typical for age: {subject} is {norm} {normAge}, and the child is {childAge}. Many children this age still do this.",
  "term.flag.beyond_typical": "Past the typical age: {subject} is {norm} {normAge}; the child is {childAge}.",
} satisfies Record<string, Entry>;
