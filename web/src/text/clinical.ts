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
  "term.listeningItems.field": "Auditory bombardment words per slot",
  "term.listeningItems.label": "Auditory bombardment",
  "term.listeningItems.value": { one: "{count} word per slot", other: "{count} words per slot" },
  "term.activity.listening": "Auditory bombardment",

  "term.scheduler.accuracy": "accuracy",
  "term.scheduler.time_based": "time based",
  "term.schedulerConfig.threshold": "threshold {value}",
  "term.schedulerConfig.window_attempts": "window attempts {value}",
  "term.schedulerConfig.step_back_threshold": "step back threshold {value}",
  "term.schedulerConfig.close_weight": "close weight {value}",
  "term.schedulerConfig.rotate_every_sessions": "rotate every sessions {value}",
  "term.schedulerConfig.probe_attempts": "probe attempts {value}",
  "term.schedulerConfig.resolved_threshold": "resolved threshold {value}",

  // Sound names are already marked (/s/), so nothing is added.
  // The confusion log's name (SPEC 12, TASK-9).
  "term.confusionLog": "Confusion log",
  "term.confusionAnalysis.title": "Confusion log analysis",
  "term.confusionAnalysis.mostly": "mostly {from} → {to}",
  "term.confusionAnalysis.mostlyDropped": "mostly {from} deleted",
  "term.soundInText": "{sound}",

  "parent.goalReview.pairs": "Minimal pairs",
  "parent.goalReview.pairsNeedPicture": "Minimal pairs not used yet: each needs a picture",
  "parent.wordsPage.pairsHeading": "Minimal pairs that need a picture",
  "parent.wordsPage.noPairs": "No minimal pairs in your goals are waiting for a picture.",
  "parent.wordsPage.modelsIntro":
    "The isolation and syllable levels play your recording of the sound, because the computer voice can't say a sound by itself. Record one here and those levels can be practised for every target with that sound.",
  "parent.goalFromLists.pattern": "Pattern",
  "parent.goalFromLists.choosePattern": "Choose a pattern",
  "parent.goalFromLists.position": "Position",
  "parent.goalFromLists.clusters": "Clusters",
  "parent.goalFromLists.clusterNot": "Not in clusters (sun)",
  "parent.goalFromLists.clusterOnly": "Only in clusters (stop)",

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

  // Suggestion headlines (SPEC 11, 14, TASK-13); {level} is a term.levelShort value.
  "term.suggestion.levelUp": "Advance to the {level} level?",
  "term.suggestion.mastered": "Criterion met at the top level. Mark as mastered?",
  "term.suggestion.stepBack": "Step back to the {level} level?",
  "term.suggestion.resolved": "Probe at criterion: mark as mastered?",
  "term.suggestion.mentionToSlp": "Mention to the SLP",

  "term.kindShort.pattern": "pattern",
  "term.kindShort.sound": "sound",
  "term.kindShort.sound_position": "sound-position",

  "server.invalid_request": "The request didn't validate ({fields}).",
  "server.not_found": "Not found.",
  "server.not_signed_in": "Not signed in. Please sign in again.",
  "server.csrf_missing": "The request was refused: missing {header} header. Reload the page and try again.",
  "server.bad_login": "That email and password don't match.",
  "server.file_too_large": "The file is larger than {mb} MB.",
  "server.file_empty": "The file is empty.",
  "server.expected_audio": "Expected an audio recording.",
  "server.expected_image": "Expected a PNG, JPEG, WebP or GIF image.",
  "server.unknown_word": "Unknown word {word}.",
  "server.no_uploaded_picture": "No uploaded picture for this word.",
  "server.bad_model_id": "A sound model needs an isolation or syllable level and a consonant.",
  "server.dob_future": "The date of birth is in the future.",
  "server.unknown_approach": "Unknown approach {approach}.",
  "server.household_required": "Choose which household this child belongs to.",
  "server.approach_change_confirm": {
    one: "1 target is of a kind {approach} doesn't support. Preview the change and confirm archiving it.",
    other: "{count} targets are of a kind {approach} doesn't support. Preview the change and confirm archiving them.",
  },
  "server.approach_gone": "{approach} is no longer in the reference data. Choose another approach on the child's page.",
  "server.kind_not_in_approach": "{approach} doesn't practise {kind} targets (approaches that do: {approaches}).",
  "server.reactivate_kind": "{approach} doesn't practise {kind} targets, so this target can't be made active.",
  "server.level_not_in_approach": "{approach} doesn't practise the {level} level (it runs {levels}).",
  "server.needs_recording":
    "The {level} level for {what} needs your own recording of {sounds} said {how}: the computer voice can't say a sound by itself. Record one in Words & pictures, under Sounds on their own, or choose the word level.",
  "server.invalid_target": "Invalid target: {message}",
  "server.unknown_process": "Unknown process {process}.",
  "server.unknown_phoneme": "Unknown phoneme {phoneme}.",
  "server.vowel_target": "{phoneme} is a vowel; vowels are not targets.",
  "server.target_needs_word": "Each target needs at least one word to practise.",
  "server.word_no_picture": "Word {word} has no picture yet.",
  "server.unknown_pair_set": "Unknown pair set {pair_set} for {word}.",
  "server.goal_replaced_status": "The goal being replaced is now {status}.",
  "server.only_draft_replaced": "Only a draft can be replaced.",
  "server.goal_not_draft": "The goal is {status}, not a draft.",
  "server.draft_no_targets": "The draft has no targets.",
  "server.llm_not_configured": "The LLM is not configured on this server. Pick goals from the lists instead.",
  "server.llm_unavailable": "The LLM provider is unavailable ({cause}). Try again later, or pick goals from the lists.",
  "server.llm_invalid_reply": "The LLM's reply didn't match the schema after {retries} retries. Try again.",
  "server.nothing_to_practice": "Nothing to practise.",
  "server.invalid_attempts": "The attempt batch was rejected.",
  "server.attempt_conflict": "The attempt batch conflicted twice. Try again.",
  "server.activity_not_built": "{activity} is not implemented yet.",
  "server.activity_unknown": "{activity} is not registered.",
  "server.approach_skips_kind": "{approach} doesn't take {kind} targets.",
  "server.activity_level": "This activity doesn't practise the {level} level.",
  "server.no_picturable_words": "No picturable words.",
  "server.no_pair_pictures": "No minimal pair sets with pictures.",
  "server.no_active_targets": "No active targets.",
  "server.attempt_goal_used": "The attempt goal of {goal} is used up by earlier entries.",
  "server.llm_reason": "{reason}",
  "server.unmapped_kind": "Maps to {target}, a {kind} target, which {approach} doesn't practise (approaches that do: {approaches}).",
  "server.note_merged": "{target}{source} at the {level} level was merged with the same target already in this draft ({kept_level} level).",
  "server.note_level_moved": "{target}{source}: {level} level moved to {to_level}; {approach} runs {levels}.",
  // Confusion log analysis (SPEC 12, TASK-10)
  "server.confusion_no_entries": "The confusion log has no entries yet.",
  "server.confusion_no_analysis": "Analyse the confusion log first.",
  "server.analysis_llm_not_configured": "The LLM is not configured on this server, so the confusion log can't be analysed.",
  "server.analysis_llm_unavailable": "The LLM provider is unavailable ({cause}). Try again later.",
  "server.analysis_llm_invalid_reply": "The LLM's reply didn't match the schema after {retries} retries. Try again.",
  "server.mention_to_slp": "Some words come out differently each time. Mention this to your SLP: very inconsistent errors can point to a motor-planning difference that needs a different approach.",
  "server.confusion_no_target": "{approach} practises sounds, and these entries name no consonant that {process} changes.",
  "server.not_in_analysis": "{process} is not among the newest analysis's suggestions. Analyse the log again.",
  // Suggestions (SPEC 11, TASK-13)
  "server.suggestion_resolved": "This suggestion is already resolved. Reload to see the current state.",
  "server.suggestion_stale": "This suggestion no longer applies: the target's level or status changed after it was made, so it was closed.",
};
