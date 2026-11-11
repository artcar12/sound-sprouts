import type { Entry } from "../index";

/**
 * Wording of the app intro shown at a parent's first sign-in and from Settings (SPEC 3.1,
 * TASK-50). Keys: parent.intro.* The two term-bearing area names (mix-ups, how well others
 * understand) are filled in from term.confusionLog and term.intelligibility, so these lines
 * follow the terms setting without a key in each term set.
 */
export const introText = {
  "parent.intro.label": "App intro",
  "parent.intro.progress": "Step {step} of {total}",
  "parent.intro.back": "Back",
  "parent.intro.next": "Next",
  "parent.intro.done": "Done",
  "parent.intro.skip": "Skip intro",

  "parent.intro.welcome.title": "Welcome to {app}",
  "parent.intro.welcome.body":
    "A quick look at how the app works, in seven short steps. You can skip it now and see it again from Settings.",

  "parent.intro.children.title": "Start with your child",
  "parent.intro.children.body":
    "Children is the first screen. Add your child there, then make a goal: the sounds to practice. Pick them from lists, or paste the goals from your SLP. Practice starts once you approve the goal.",

  "parent.intro.childPage.title": "Your child's page",
  "parent.intro.childPage.body":
    "Tap a child to see their goals and what they practice. Their page also has {confusion} (write down words your child says differently), {intelligibility} (how much of your child's speech other people understand) and progress (charts of how practice is going).",

  "parent.intro.words.title": "Words & pictures",
  "parent.intro.words.body":
    "Practice shows a picture for each word. Add pictures for words that have none, and record words in your own voice if you like. Your child then hears you instead of the computer voice.",

  "parent.intro.settings.title": "Privacy and Settings",
  "parent.intro.settings.body":
    "Privacy lists names (your SLP, school, family) to take out before pasted goals go to the AI. Settings changes how the grown-up screens look and word things, and can show this intro again.",

  "parent.intro.kid.title": "Practice with your child",
  "parent.intro.kid.body":
    "Start practice turns the screen into your child's practice. Sit with your child: they say each word, and you tap a button for how it went. Your child only hears praise and encouragement.",

  "parent.intro.gate.title": "Getting back to these screens",
  "parent.intro.gate.body":
    "Practice has no menu, so your child can't wander off. To come back here, tap {grownUps} three times quickly, then answer a quick sum.",
} satisfies Record<string, Entry>;
