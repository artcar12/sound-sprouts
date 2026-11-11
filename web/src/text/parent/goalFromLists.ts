import type { Entry } from "../index";

/** Wording of parent/GoalFromLists.tsx (SPEC 3.1). Keys: parent.goalFromLists.* */
export const goalFromListsText = {
  "parent.goalFromLists.title": "Pick goals for {name}",
  "parent.goalFromLists.replaces":
    "This replaces the current draft. The old draft is put away once the new one is saved.",
  "parent.goalFromLists.approach": "Approach: {ref}. It can practise: {kinds}.",
  "parent.goalFromLists.addTarget": "Add something to practise",
  "parent.goalFromLists.whatToPractise": "What to practise",
  "parent.goalFromLists.kindNotInApproach": "{kind} (not in this approach)",
  "parent.goalFromLists.sound": "Sound",
  "parent.goalFromLists.chooseSound": "Choose a sound",
  "parent.goalFromLists.clusterEither": "Either (sun and stop)",
  "parent.goalFromLists.startingLevel": "Starting level",
  // TASK-68: the sound comes first; these hold what to practice, position, blends and level.
  "parent.goalFromLists.moreOptions": "More specific options",
  "parent.goalFromLists.moreOptionsHint":
    "Not sure? Leave these as they are. The usual choices suit most children starting out.",
  "parent.goalFromLists.needsRecordingHint":
    "At this level your child copies your recording of the sound. Choose the sound to see which one to record.",
  "parent.goalFromLists.addAnother": "Add, then pick another",
  "parent.goalFromLists.alreadyInGoal": "This is already in the goal. Pick something else to add another.",
  "parent.goalFromLists.addAndMakeDraft": "Add {target}, then make a draft",
  "parent.goalFromLists.targetsInGoal": "Targets in this goal",
  "parent.goalFromLists.inGoal": "In this goal",
  "parent.goalFromLists.nothingAdded": "Nothing added yet.",
  "parent.goalFromLists.needsRecordingFirst": " · record the sound first",
  "parent.goalFromLists.useWordsLevel": " · choose words instead",
  "parent.goalFromLists.remove": "Remove",
  "parent.goalFromLists.makeDraft": "Make a draft",
  "parent.goalFromLists.cancel": "Cancel",
  "parent.goalFromLists.footer":
    "The app picks the words. You check the draft before anything is practised.",
} satisfies Record<string, Entry>;
