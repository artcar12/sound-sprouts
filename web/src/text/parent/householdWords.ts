import type { Entry } from "../index";

/**
 * Terms-neutral wording of parent/HouseholdWords.tsx (SPEC 3.1, TASK-15). Keys:
 * parent.householdWords.*; the heading, intro, routes, sources, picker names and syllable
 * wording are term keys in plain.ts and clinical.ts.
 */
export const householdWordsText = {
  "parent.householdWords.addHeading": "Add a word",
  "parent.householdWords.word": "Word",
  "parent.householdWords.findSounds": "Find the sounds",
  "parent.householdWords.finding": "Looking…",
  "parent.householdWords.categories": "Topics, like pets or toys (optional, commas between)",
  "parent.householdWords.minAge": "Youngest age in months (optional)",
  "parent.householdWords.emoji": "An emoji picture (optional)",
  "parent.householdWords.save": "Add the word",
  "parent.householdWords.saving": "Saving…",
  "parent.householdWords.none": "No words of your own yet.",
  "parent.householdWords.noPictureYet": "No picture yet, so it can't appear in pictured practice.",
  "parent.householdWords.editSounds": "Change the sounds",
  "parent.householdWords.saveSounds": "Save the sounds",
  "parent.householdWords.delete": "Delete",
  "parent.householdWords.deleteQuestion": "Delete {word}? Practice already done with it is kept.",
  "parent.householdWords.addSound": "Add a sound",
  "parent.householdWords.chooseSound": "Choose a sound",
  "parent.householdWords.removeSound": "Take out {sound}",
  "parent.householdWords.emptySyllable": "(empty)",
  "parent.householdWords.picture": "Picture",
  "parent.householdWords.pictureHint": "Without a picture the word can't appear in pictured practice yet. You can add one later too.",
  "parent.householdWords.photo": "Or a photo (optional, used instead of the emoji)",
  "parent.householdWords.added": "{word} is added.",
  "parent.householdWords.addedNoPicture": "{word} is added. It has no picture yet, so it can't appear in pictured practice: add one in its row below.",
} satisfies Record<string, Entry>;
