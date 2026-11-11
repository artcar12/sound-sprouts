import type { Entry } from "../index";

/** Wording of parent/GoalReview.tsx (SPEC 3.1). Keys: parent.goalReview.* */
export const goalReviewText = {
  "parent.goalReview.backToChild": "← Back to the child",
  "parent.goalReview.title.draft": "Goal draft",
  "parent.goalReview.title.approved": "Approved goal",
  "parent.goalReview.title.archived": "Old goal",
  "parent.goalReview.approach": "Approach: {ref}",
  "parent.goalReview.draftHint":
    "Nothing is practised until you approve it. Check each target against what your SLP asked for.",
  "parent.goalReview.textSent": "Text sent to the AI",
  "parent.goalReview.suggested.title": "Suggested approach",
  "parent.goalReview.suggested.body":
    "Your SLP's text suggests {ref}. Nothing has been changed: this is just for your information.",
  "parent.goalReview.suggested.switch":
    "To switch, use the approach section on your {link}. It shows what would happen to what your child is practising first.",
  "parent.goalReview.suggested.childPage": "child's page",
  "parent.goalReview.changed": "What the app changed",
  "parent.goalReview.why": "Why the app suggests these",
  "parent.goalReview.unmapped.title": "Not turned into practice",
  "parent.goalReview.unmapped.hint":
    "Parts of the text the app couldn't turn into practice. None of this is practised. Talk them over with your SLP.",
  "parent.goalReview.targets": "Targets",
  "parent.goalReview.noTargets": "No targets. ",
  "parent.goalReview.noTargetsEditable": "Make a new draft, or pick from the lists.",
  "parent.goalReview.unpicturable": {
    one: "{count} word has no picture yet and can't be used. {link}",
    other: "{count} words have no picture yet and can't be used. {link}",
  },
  "parent.goalReview.addPictures": "Add pictures",
  "parent.goalReview.save": "Save changes",
  "parent.goalReview.approve": "Approve and add to practice",
  "parent.goalReview.regenerate.label": "Make a new draft",
  "parent.goalReview.regenerate.question":
    "Make a new draft? This one is put away once the new one is saved. Your edits here are not kept.",
  "parent.goalReview.regenerate.confirm": "Continue",
  "parent.goalReview.archive.label": "Throw away draft",
  "parent.goalReview.archive.question":
    "Throw away this draft? It won't be practised and can't be approved later.",
  "parent.goalReview.archive.confirm": "Throw away",
  "parent.goalReview.saveFirst": "Save your changes before approving.",
  "parent.goalReview.approveSaves": "You have unsaved changes. Approving saves them first.",
  "parent.goalReview.approvedNote": {
    one: "Approved. {count} target is now in practice.",
    other: "Approved. {count} targets are now in practice.",
  },
  "parent.goalReview.thisPattern": "this pattern",
  "parent.goalReview.thisSound": "this sound",
  "parent.goalReview.removeTarget": "Remove this target",
  "parent.goalReview.removed": "Removed {title}.",
  "parent.goalReview.undoRemove": "Undo",
  "parent.goalReview.level": "Level",
  "parent.goalReview.levelLine": "Level: {level}",
  "parent.goalReview.words": "Words to practise",
} satisfies Record<string, Entry>;
