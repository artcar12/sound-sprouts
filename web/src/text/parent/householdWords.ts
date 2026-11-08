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
  "parent.householdWords.noPicture": "No picture yet: add one under Words without a picture.",
  "parent.householdWords.editSounds": "Change the sounds",
  "parent.householdWords.saveSounds": "Save the sounds",
  "parent.householdWords.delete": "Delete",
  "parent.householdWords.deleteQuestion": "Delete {word}? Practice already done with it is kept.",
  "parent.householdWords.addSound": "Add a sound",
  "parent.householdWords.chooseSound": "Choose a sound",
  "parent.householdWords.removeSound": "Take out {sound}",
  "parent.householdWords.emptySyllable": "(empty)",
} satisfies Record<string, Entry>;
