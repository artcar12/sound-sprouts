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
  "term.listeningItems.field": "Words to listen to (each listening part)",
  "term.listeningItems.label": "Listening",
  "term.listeningItems.value": { one: "{count} word each time", other: "{count} words each time" },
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
  // The confusion log's name (SPEC 12, TASK-9).
  "term.confusionLog": "Mix-ups",
  "term.confusionAnalysis.title": "Patterns in the mix-ups",
  "term.confusionAnalysis.mostly": "mostly {to} for {from}",
  "term.confusionAnalysis.mostlyDropped": "mostly leaves out {from}",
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

  // A target kind inside a sentence ("doesn't work on a sound pattern").
  // Suggestion headlines (SPEC 11, 14, TASK-13); {level} is a term.levelShort value.
  "term.suggestion.levelUp": "Ready to try {level}?",
  "term.suggestion.mastered": "Looks learned. Mark it as learned?",
  "term.suggestion.stepBack": "Step back to {level}?",
  "term.suggestion.resolved": "Looks resolved",
  "term.suggestion.mentionToSlp": "Mention to the SLP",

  "term.kindShort.pattern": "sound pattern",
  "term.kindShort.sound": "sound",
  "term.kindShort.sound_position": "sound in one place in the word",

  // Text the server sends, by code (app/messages.py, SPEC 3.1, TASK-34.4). Parameters arrive
  // as ids and are named here in this term set (web/src/api/serverText.ts).
  "server.invalid_request": "Something in the form isn't right ({fields}). Check it and try again.",
  "server.not_found": "That isn't here any more. Go back and try again.",
  "server.not_signed_in": "Please sign in again.",
  "server.csrf_missing": "The server refused the request ({header}). Reload the page and try again.",
  "server.bad_login": "That email and password don't match.",
  "server.file_too_large": "That file is too big. The limit is {mb} MB.",
  "server.file_empty": "That file is empty.",
  "server.expected_audio": "That isn't a sound recording. Try recording again.",
  "server.expected_image": "That isn't a picture the app can use. Use a PNG, JPEG, WebP or GIF image.",
  "server.unknown_word": "The app doesn't know the word {word}.",
  "server.no_uploaded_picture": "There's no picture of yours for this word.",
  "server.bad_model_id": "That recording isn't for a sound the app can practise.",
  "server.dob_future": "The date of birth is in the future.",
  "server.unknown_approach": "The app doesn't know that way of practising ({approach}).",
  "server.household_required": "Choose which household this child belongs to.",
  "server.approach_change_confirm": {
    one: "One target doesn't fit {approach}. Look at the changes, then confirm to put it away.",
    other: "{count} targets don't fit {approach}. Look at the changes, then confirm to put them away.",
  },
  "server.approach_gone": "{approach} isn't in the app any more. Choose another way of practising on your child's page.",
  "server.kind_not_in_approach": "{approach} doesn't work on a {kind}. Ways that do: {approaches}.",
  "server.reactivate_kind": "{approach} doesn't work on a {kind}, so this can't be practised again.",
  "server.level_not_in_approach": "{approach} doesn't practise {level}. It practises {levels}.",
  "server.needs_recording":
    "{what} ({level}): record {sounds} {how} yourself first. The computer voice can't say a sound by itself. Record it in Words & pictures, under Sounds on their own, or practise words instead.",
  "server.invalid_target": "That target isn't complete: {message}",
  "server.unknown_process": "The app doesn't know that sound pattern ({process}).",
  "server.unknown_phoneme": "The app doesn't know that sound ({phoneme}).",
  "server.vowel_target": "{phoneme} is a vowel. Practice works on consonants.",
  "server.target_needs_word": "Each target needs at least one word to practise.",
  "server.word_no_picture": "The word {word} has no picture yet. Add one in Words & pictures.",
  "server.unknown_pair_set": "That word pair ({pair_set}) isn't in the app for {word}.",
  "server.goal_replaced_status": "The goal you were replacing is now {status}. Reload to see it.",
  "server.only_draft_replaced": "Only a draft goal can be replaced.",
  "server.goal_not_draft": "This goal is {status}, so it can't be changed.",
  "server.draft_no_targets": "This draft has nothing to practise yet.",
  "server.llm_not_configured": "Reading SLP goals isn't set up here. Pick goals from the lists instead.",
  "server.llm_unavailable": "The goal reader can't be reached right now ({cause}). Try again later, or pick goals from the lists.",
  "server.llm_invalid_reply": "The goal reader's answer didn't make sense, even after {retries} more tries. Try again.",
  "server.nothing_to_practice": "Nothing to practise yet.",
  "server.invalid_attempts": "Some practice tries couldn't be saved.",
  "server.attempt_conflict": "Saving practice tries clashed with another save. Try again.",
  "server.activity_not_built": "{activity} isn't in the app yet.",
  "server.activity_unknown": "{activity} isn't in the app.",
  "server.approach_skips_kind": "{approach} doesn't work on a {kind}.",
  "server.activity_level": "It doesn't practise {level}.",
  "server.no_picturable_words": "None of the words have a picture yet.",
  "server.no_pair_pictures": "No word pair has a picture for both words yet.",
  "server.no_active_targets": "Nothing is being practised yet. Add a goal and approve it.",
  "server.attempt_goal_used": "The session's {goal} tries are already taken by other practice.",
  "server.llm_reason": "{reason}",
  "server.unmapped_kind": "This is about {target}, a {kind}, and {approach} doesn't work on that. Ways that do: {approaches}.",
  "server.note_merged": "{target}{source} at {level} was joined with the same target already here (at {kept_level}).",
  "server.note_level_moved": "{target}{source}: moved from {level} to {to_level}, because {approach} practises {levels}.",
  // Confusion log analysis (SPEC 12, TASK-10)
  "server.confusion_no_entries": "Log a few mix-ups first, then look for patterns.",
  "server.confusion_no_analysis": "Look for patterns in the mix-ups first.",
  "server.analysis_llm_not_configured": "Looking for patterns isn't set up here. You can still log mix-ups and pick goals from the lists.",
  "server.analysis_llm_unavailable": "The pattern finder can't be reached right now ({cause}). Try again later.",
  "server.analysis_llm_invalid_reply": "The pattern finder's answer didn't make sense, even after {retries} more tries. Try again.",
  "server.mention_to_slp": "Some words come out differently each time. Mention this to your SLP: very inconsistent errors can point to a motor-planning difference that needs a different approach.",
  "server.confusion_no_target": "{approach} works on single sounds, and these mix-ups don't show a sound to practise for {process}.",
  "server.not_in_analysis": "{process} isn't one of the patterns found. Look for patterns again.",
  // Suggestions (SPEC 11, TASK-13)
  "server.suggestion_resolved": "This suggestion has already been dealt with. Reload to see the latest.",
  "server.suggestion_stale": "This suggestion no longer fits: the target changed since it was made, so it has been put away.",
} satisfies Record<string, Entry>;
