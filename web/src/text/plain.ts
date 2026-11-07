import type { Entry } from "./index";

/**
 * Term-bearing wording, everyday-words set (SPEC 3.1), the default. Same keys as clinical.ts.
 * Wording is the owner-reviewed plain-language pass (TASK-34.3): say what you would hear or do,
 * "your child", short sentences. It also holds the few screen strings that name a clinical idea
 * (word pairs, blends, sound pattern), so clinical terms can keep the clinical word.
 * Enum-driven keys end in the stored id (`term.level.${Level}`).
 */
export const plain = {
  "term.level.isolation": "The sound on its own (sss)",
  "term.level.syllable": "The sound with a vowel (see, sa)",
  "term.level.word": "Words",
  "term.level.phrase": "Short phrases (I see a sun)",
  "term.level.sentence": "Sentences (The sun is hot)",

  // Short level names inside a sentence ("moves from words to phrases").
  "term.levelShort.isolation": "sound on its own",
  "term.levelShort.syllable": "sound with a vowel",
  "term.levelShort.word": "words",
  "term.levelShort.phrase": "phrases",
  "term.levelShort.sentence": "sentences",

  "term.kind.pattern": "A sound pattern (like t for k)",
  "term.kind.sound": "A sound, anywhere in the word",
  "term.kind.sound_position": "A sound in one place in the word",

  "term.position.initial": "At the start of words",
  "term.position.medial": "In the middle of words",
  "term.position.final": "At the end of words",

  "term.where.initial": "at the start",
  "term.where.medial": "in the middle",
  "term.where.final": "at the end",
  "term.where.anywhere": "anywhere in the word",
  "term.target.sound": "{sound} {where}{cluster}",

  "term.how.isolation": "on its own",
  "term.how.syllable": "with a vowel",
  "term.target.inClusters": ", in blends (like st, bl)",
  "term.target.notInClusters": ", not in blends",

  "term.activity.say_it": "Say it",
  "term.activity.minimal_pairs": "Word pairs",
  "term.activity.listening": "Listening",

  "term.scheduler.accuracy": "how often your child gets it right",
  "term.scheduler.time_based": "the number of sessions",
  "term.schedulerConfig.threshold": "moves up at {value} right",
  "term.schedulerConfig.window_attempts": "counting the last {value} tries",
  "term.schedulerConfig.step_back_threshold": "moves back below {value} right",
  "term.schedulerConfig.close_weight": "a Close counts as {value} of a right try",
  "term.schedulerConfig.rotate_every_sessions": "changes pattern every {value} sessions",
  "term.schedulerConfig.probe_attempts": "{value} check tries",
  "term.schedulerConfig.resolved_threshold": "done at {value} right",

  // A sound's letters inside a sentence (soundInText): quoted in everyday words.
  "term.soundInText": "“{sound}”",

  // Screen wording that names a clinical idea, so it has a clinical form too (TASK-34.3).
  "parent.goalReview.pairs": "Word pairs",
  "parent.goalReview.pairsNeedPicture": "Word pairs not used yet: each word needs a picture",
  "parent.wordsPage.pairsHeading": "Word pairs that need a picture",
  "parent.wordsPage.noPairs": "No word pairs in your goals are waiting for a picture.",
  "parent.wordsPage.modelsIntro":
    "To practise a sound on its own or with a vowel, your child copies your recording of it. The computer voice can't say a sound by itself. Record a sound here once and it works for everything your child practises with that sound.",
  "parent.goalFromLists.pattern": "Sound pattern",
  "parent.goalFromLists.choosePattern": "Choose what you hear",
  "parent.goalFromLists.position": "Where in the word",
  "parent.goalFromLists.clusters": "Blends (two sounds together, like st)",
  "parent.goalFromLists.clusterNot": "Not in blends (sun)",
  "parent.goalFromLists.clusterOnly": "Only in blends (stop)",

  "term.errorType.distortion": "Right sound, but not clear (like a lisp)",
  "term.errorType.other": "Something else",

  "term.norm.none": "No typical age to compare with",
  "term.norm.goneBy": "Most children stop by {age}",
  "term.norm.masteredBy": "Most children say it by {age}",
  "term.norm.goneByInline": ", most children stop by {age}",

  "term.flag.mastery": "usually learned by",
  "term.flag.elimination": "usually gone by",
  "term.flag.typical_for_age":
    "Common at this age: {subject} is {norm} {normAge}, and your child is {childAge}. Many children this age still do this.",
  "term.flag.beyond_typical":
    "Past the usual age: {subject} is {norm} {normAge}, and your child is {childAge}.",
} satisfies Record<string, Entry>;
