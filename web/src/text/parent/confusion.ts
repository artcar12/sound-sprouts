import type { Entry } from "../index";

/**
 * Wording of the confusion log (parent/ConfusionPage.tsx and its section on the child page,
 * SPEC 12, TASK-9). Keys: parent.confusion.*. The log's own name is a term key
 * (`term.confusionLog`): Mix-ups in everyday words, Confusion log in clinical terms.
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
  "parent.confusion.recentAria": "Recent entries",
  "parent.confusion.recentTitle": "Recent",
  "parent.confusion.none": "Nothing logged yet.",
  "parent.confusion.entry": "“{meant}” sounded like “{heard}”",
  "parent.confusion.playAria": "Play “{meant}”",
  "parent.confusion.delete": "Delete",
  "parent.confusion.deleteQuestion": "Delete this entry and its recording?",

  "parent.confusion.sectionHint": "Words that came out wrong in everyday talk. They help pick what to practise.",
  "parent.confusion.logOne": "Log a mix-up",
  "parent.confusion.seeAll": "See all",
} satisfies Record<string, Entry>;
