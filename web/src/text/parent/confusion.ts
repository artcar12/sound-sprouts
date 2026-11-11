import type { Entry } from "../index";

/**
 * Wording of the confusion log (parent/ConfusionPage.tsx and its section on the child page,
 * SPEC 12, TASK-9). Keys: parent.confusion.*. The log's own name is a term key
 * (`term.confusionLog`): Mix-ups in everyday words, Confusion log in clinical terms. The
 * quick-add button `parent.confusion.logOne` is in the term sets too (Log a mix-up, Log an
 * entry), so the clinical page doesn't mix the two vocabularies (TASK-41).
 */
export const confusionText = {
  "parent.confusion.pageTitle": "{log}: {name}",
  "parent.confusion.back": "Back to {name}",
  "parent.confusion.intro": "When something your child says comes out wrong, note what they meant and what you heard. It takes a few seconds.",
  "parent.confusion.meant": "What they meant",
  "parent.confusion.meantExample": "cookie",
  "parent.confusion.heard": "What it sounded like",
  "parent.confusion.heardExample": "tootie",
  "parent.confusion.hold": "Hold to record (optional)",
  "parent.confusion.holding": "Recording… let go to stop",
  "parent.confusion.holdHint": "Hold the button down while your child says it.",
  "parent.confusion.clipAria": "Your recording",
  "parent.confusion.removeClip": "Remove recording",
  "parent.confusion.save": "Save",
  "parent.confusion.saving": "Saving",
  "parent.confusion.saved": "Saved: “{meant}” sounded like “{heard}”.",
  "parent.confusion.logAnother": "Log another",
  "parent.confusion.goToPatterns": "Go to patterns",
  "parent.confusion.recentAria": "Recent entries",
  "parent.confusion.recentTitle": "Recent",
  "parent.confusion.none": "Nothing logged yet.",
  "parent.confusion.entry": "“{meant}” sounded like “{heard}”",
  "parent.confusion.playAria": "Play “{meant}”",
  "parent.confusion.delete": "Delete",
  "parent.confusion.deleteQuestion": "Delete this entry and its recording?",

  "parent.confusion.sectionHint": "Words that came out wrong in everyday talk. They help pick what to practise.",
  "parent.confusion.seeAll": "See all",

  // The analysis panel (SPEC 12 steps 1 to 4, TASK-10); its title is a term key.
  "parent.confusion.analysis.intro": "Look for the sound patterns behind the mix-ups, ranked by how many each one explains.",
  "parent.confusion.analysis.run": "Look for patterns",
  "parent.confusion.analysis.rerun": "Look again",
  "parent.confusion.analysis.running": "Looking",
  "parent.confusion.analysis.never": "Not looked yet.",
  "parent.confusion.analysis.when": "Last looked {when}.",
  "parent.confusion.analysis.newSince": {
    one: "One mix-up logged since. Look again to include it.",
    other: "{count} mix-ups logged since. Look again to include them.",
  },
  "parent.confusion.analysis.explains": { one: "explains 1 mix-up", other: "explains {count} mix-ups" },
  "parent.confusion.analysis.noneFound": "No pattern explained the mix-ups looked at.",
  "parent.confusion.analysis.rankingAria": "Patterns, most mix-ups first",
  "parent.confusion.analysis.pickHint": "Tick what to work on, then make a goal. You can check it before practice.",
  "parent.confusion.analysis.makeGoal": "Make a draft goal (you check it first)",
  "parent.confusion.analysis.making": "Making the goal",
  "parent.confusion.analysis.replaces": "The new goal replaces the draft you chose to make again.",
  "parent.confusion.analysis.quoted": "“{word}”",
  "parent.confusion.analysis.slpAria": "Something to tell your SLP",
  "parent.confusion.analysis.inconsistent": "Came out different ways: {words}.",
  "parent.confusion.analysis.unexplained": "No pattern found for: {words}.",
  "parent.confusion.analysis.skippedTitle": "Not looked at",
  "parent.confusion.analysis.notInDictionary": "“{meant}”: the app doesn't know how this word sounds yet.",
  // Evidence per pattern and the preselection note (TASK-64).
  "parent.confusion.analysis.examples": "For example: {pairs}.",
  "parent.confusion.analysis.examplePair": "“{meant}” sounded like “{heard}”",
  "parent.confusion.analysis.preticked": {
    one: "The top pattern a goal can practice starts ticked.",
    other: "The top {count} patterns a goal can practice start ticked.",
  },
  "parent.confusion.analysis.overlap": "One mix-up can fit more than one pattern, so it may count under each.",
  "parent.confusion.analysis.private": "“{meant}”: left out because it looks like a name or other private detail.",
  // Offered under a run that can't analyse (no LLM, or it can't be reached), TASK-56.
  "parent.confusion.analysis.pickFromLists": "Pick goals from the lists instead",
} satisfies Record<string, Entry>;
