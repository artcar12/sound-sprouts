import type { Entry } from "../index";

/**
 * Wording of the getting-started walkthrough in parent mode (SPEC 3.1, TASK-32): the next-step
 * prompts on the child page and the goal review, and their tips. Keys: parent.walkthrough.*
 * The titles and links always show; the .tip lines are the tips Hide tips turns off.
 */
export const walkthroughText = {
  "parent.walkthrough.hideTips": "Hide tips",
  "parent.walkthrough.tipAria": "Getting-started tip",
  "parent.walkthrough.nextAria": "Next step",

  "parent.walkthrough.next.makeGoal.title": "Next: make a goal",
  "parent.walkthrough.next.makeGoal.tip":
    "A goal tells the app which sounds to practise. Pick them from lists, or paste the goals from your SLP. Practice starts once you approve a goal.",

  "parent.walkthrough.next.approveDraft.title": "Next: check and approve the goal",
  "parent.walkthrough.next.approveDraft.tip":
    "Your goal is still a draft. Check the sounds and words, then tap Approve and add to practice. Nothing is practised until you do.",
  "parent.walkthrough.next.approveDraft.open": "Check the goal",

  "parent.walkthrough.next.startPractice.title": "Next: start practice",
  "parent.walkthrough.next.startPractice.tip":
    "Practice picks from the sounds and words you approved. Sit with your child and tap a button after each try.",
  "parent.walkthrough.next.startPractice.link": "Start practice",
} satisfies Record<string, Entry>;
