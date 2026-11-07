import type { plain } from "./plain";

/** Exactly the plain set's keys, each with the same shape (string, plural or list). */
export type TermSet = { [K in keyof typeof plain]: (typeof plain)[K] };

/**
 * Term-bearing wording, clinical-terms set (SPEC 3.1), behind the terms toggle on the Settings
 * screen. Same keys as plain.ts (tsc checks this).
 * Enum-driven keys end in the stored id (`term.level.${Level}`).
 */
export const clinical: TermSet = {
  "term.level.isolation": "Isolation (the sound alone)",
  "term.level.syllable": "Syllable",
  "term.level.word": "Word",
  "term.level.phrase": "Phrase",
  "term.level.sentence": "Sentence",

  "term.levelShort.isolation": "isolation",
  "term.levelShort.syllable": "syllable",
  "term.levelShort.word": "word",
  "term.levelShort.phrase": "phrase",
  "term.levelShort.sentence": "sentence",

  "term.kind.pattern": "A pattern (phonological process)",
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
  "term.target.inClusters": ", in clusters",
  "term.target.notInClusters": ", not in clusters",

  "term.activity.say_it": "Say it",
  "term.activity.minimal_pairs": "Minimal pairs",
  "term.activity.listening": "Listening",

  "term.scheduler.accuracy": "accuracy",
  "term.scheduler.time_based": "time based",
  "term.schedulerConfig.threshold": "threshold",
  "term.schedulerConfig.window_attempts": "window attempts",
  "term.schedulerConfig.step_back_threshold": "step back threshold",
  "term.schedulerConfig.close_weight": "close weight",
  "term.schedulerConfig.rotate_every_sessions": "rotate every sessions",
  "term.schedulerConfig.probe_attempts": "probe attempts",
  "term.schedulerConfig.resolved_threshold": "resolved threshold",

  "term.errorType.distortion": "Distortion",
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
};
