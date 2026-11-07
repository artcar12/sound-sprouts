import type { Entry } from "../index";

/** Wording of parent/GoalReview.tsx (SPEC 3.1). Keys: parent.goalReview.* */
export const goalReviewText = {
  "parent.goalReview.backToChild": "← Back to the child",
  "parent.goalReview.title.draft": "Goal draft",
  "parent.goalReview.title.approved": "Approved goal",
  "parent.goalReview.title.archived": "Archived goal",
  "parent.goalReview.approach": "Approach: {ref}",
  "parent.goalReview.draftHint": "Nothing is practised until you approve. Check every target against what your SLP asked for.",
  "parent.goalReview.textSent": "Text that was sent",
  "parent.goalReview.suggested.title": "Suggested approach",
  "parent.goalReview.suggested.body": "The text suggests {ref}. This is information only and is not applied.",
  "parent.goalReview.suggested.switch":
    "To switch, use the approach section on the {link}, which previews what happens to current targets.",
  "parent.goalReview.suggested.childPage": "child's page",
  "parent.goalReview.changed": "What the app changed",
  "parent.goalReview.unmapped.title": "Not mapped",
  "parent.goalReview.unmapped.hint":
    "Parts of the text the app couldn't turn into a target. Nothing here is practised; talk them over with your SLP.",
  "parent.goalReview.targets": "Targets",
  "parent.goalReview.noTargets": "No targets. ",
  "parent.goalReview.noTargetsEditable": "Regenerate, or pick from the lists.",
  "parent.goalReview.unpicturable": {
    one: "{count} word has no picture yet and can't be used. {link}",
    other: "{count} words have no picture yet and can't be used. {link}",
  },
  "parent.goalReview.addPictures": "Add pictures",
  "parent.goalReview.save": "Save changes",
  "parent.goalReview.approve": "Approve",
  "parent.goalReview.regenerate.label": "Regenerate",
  "parent.goalReview.regenerate.question":
    "Make a new draft? This draft is archived once the new one is saved; your edits here are not carried over.",
  "parent.goalReview.regenerate.confirm": "Continue",
  "parent.goalReview.archive.label": "Archive draft",
  "parent.goalReview.archive.question": "Archive this draft? It won't be practised and can't be approved later.",
  "parent.goalReview.archive.confirm": "Archive",
  "parent.goalReview.saveFirst": "Save your changes before approving.",
  "parent.goalReview.approvedNote": {
    one: "Approved. {count} target is now in practice.",
    other: "Approved. {count} targets are now in practice.",
  },
  "parent.goalReview.thisPattern": "this pattern",
  "parent.goalReview.thisSound": "this sound",
  "parent.goalReview.removeTarget": "Remove this target",
  "parent.goalReview.level": "Level",
  "parent.goalReview.levelLine": "Level: {level}",
  "parent.goalReview.words": "Words to practise",
  "parent.goalReview.pairs": "Minimal pairs",
  "parent.goalReview.pairsNeedPicture": "Pairs not used yet: each needs a picture",
} satisfies Record<string, Entry>;
