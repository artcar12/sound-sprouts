import type { Entry } from "../index";

/**
 * Field hints on parent forms (web/src/fieldHints.tsx, TASK-49): the message under a field that
 * holds a form back, and the example line under a label. Keys: parent.fieldHint.*. The few that
 * use a term (beats or syllables, patterns or processes) are in the term sets instead.
 */
export const fieldHintText = {
  "parent.fieldHint.example": "Example: {example}",

  "parent.fieldHint.confusion.pair": "Type the word your child meant, then how it came out.",
  "parent.fieldHint.confusion.meant": "Type the word your child meant.",
  "parent.fieldHint.confusion.heard": "Type what it sounded like.",

  "parent.fieldHint.goalFromText.paste": "Paste the goals text first.",
  "parent.fieldHint.goalFromText.edited": "The text to send is empty. Type or paste the goals here.",

  "parent.fieldHint.goalFromLists.choose": "Choose what to practice first.",

  "parent.fieldHint.goalReview.noTargets": "The goal needs at least one target before you can approve it.",

  "parent.fieldHint.householdWords.word": "Type a word first.",

  "parent.fieldHint.dataRights.password": "Type your password to confirm.",

  "parent.fieldHint.intelligibility.none": "Type at least one word.",
  "parent.fieldHint.intelligibility.tooMany": { one: "Too many words: take out {count} word.", other: "Too many words: take out {count} words." },

  // The example lines that replace WordsPage's placeholders ("for example sss" read as typed text).
  "parent.fieldHint.wordsPage.isolation": "sss",
  "parent.fieldHint.wordsPage.syllable": "see",

  "parent.fieldHint.privacyPage.unchanged": "Nothing new to save: add or change a name first.",
  "parent.fieldHint.privacyPage.unchangedEmpty": "Nothing new to save: add a name first.",
  "parent.fieldHint.privacyPage.blank": "Type a name or word in the new row first.",

  "parent.fieldHint.childPage.confirmArchive": "Tick the box to say these targets may be archived.",
} satisfies Record<string, Entry>;
