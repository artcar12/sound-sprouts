import type { Entry } from "./index";
import { childFormText } from "./parent/childForm";
import { childPageText } from "./parent/childPage";
import { confusionText } from "./parent/confusion";
import { dataRightsText } from "./parent/dataRights";
import { fieldHintText } from "./parent/fieldHints";
import { goalFromListsText } from "./parent/goalFromLists";
import { goalFromTextText } from "./parent/goalFromText";
import { goalReviewText } from "./parent/goalReview";
import { householdWordsText } from "./parent/householdWords";
import { intelligibilityText } from "./parent/intelligibility";
import { introText } from "./parent/intro";
import { privacyPageText } from "./parent/privacyPage";
import { progressText } from "./parent/progress";
import { pwaText } from "./parent/pwa";
import { suggestionsText } from "./parent/suggestions";
import { walkthroughText } from "./parent/walkthrough";
import { wordsPageText } from "./parent/wordsPage";
import { policyText } from "./policy";
import { rateText } from "./rate";

/**
 * Wording that does not change with the terms setting (SPEC 3.1): buttons, headings, hints,
 * errors the app itself writes, and all of kid mode. The bigger parent screens keep their
 * entries in text/parent/*.ts, spread in here; no key may appear in two parts (text.test.tsx).
 */

const app = {
  "common.appName": "Sound Sprouts",
  "common.loading": "Loading",
  "common.ellipsis": "{what}…",
  "common.tryAgain": "Try again",
  "common.yes": "Yes",
  "common.cancel": "Cancel",
  "common.dismiss": "Dismiss",
  "common.leaveGuard": "You have changes that aren't saved. Leave this page and lose them?",
  "common.listOr": "{rest} or {last}",
  "common.listSep": ", ",
  "common.listAnd": "{rest} and {last}",

  // Pieces the server-text renderer fills in (web/src/api/serverText.ts, TASK-34.4).
  "server.param.none": "none",
  "server.param.thisTarget": "this target",
  "server.param.source": " (“{source}”)",

  "common.age.years": { one: "{count} year", other: "{count} years" },
  "common.age.months": { one: "{count} month", other: "{count} months" },
  "common.age.yearsMonths": "{years} {months}",
  "common.band.allAges": "all ages",
  "common.band.andUp": "{age} and up",
  "common.band.under": "under {age}",
  "common.band.range": "{from} to {to}",

  "error.signInAgain": "Please sign in again.",
  "error.serverProblem": "The server had a problem ({status}). Try again.",
  "error.requestFailed": "Request failed ({status}{statusText}).",
  "error.somethingWrong": "Something went wrong.",
  "error.unreachable": "Can't reach the server. Check the connection and try again.",
  "error.unreachableShort": "Can't reach the server.",
  "error.serverAnswered": "The server answered {status}.",
  "error.badLogin": "That email and password don't match.",
  "error.loadReference": "Couldn't load the reference data: {message}",
  "error.loadDisplay": "Couldn't load the household settings: {message}",

  "app.notFound.title": "Page not found",
  "app.backToParent": "Back to the parent area",
  "app.noHousehold.title": "No household",
  "app.noHousehold.body": "This login doesn't belong to a household yet. Ask the owner to add you.",

  "login.expired": "You were signed out. Sign in again to carry on.",
  "login.email": "Email",
  "login.password": "Password",
  "login.signIn": "Sign in",
  "login.policyLinks": "{privacy} · {terms}",

  "review.unreviewed": "Unreviewed",
  "review.changed": "SLP changed",
  "review.unreviewedTitle":
    "Built into the app. Your SLP hasn't checked this yet, so treat it as a starting point.",
  "review.changedTitle": "Changed after SLP review",
  "review.changedTitleNote": "Changed after SLP review: {note}",
  "review.suffix": " (unreviewed)",

  "picture.missing": "{label}: no picture",
} satisfies Record<string, Entry>;

const parent = {
  "parent.nav.label": "Parent",
  "parent.nav.children": "Children",
  "parent.nav.words": "Words & pictures",
  "parent.nav.privacy": "Privacy",
  "parent.nav.settings": "Settings",
  "parent.nav.household": "Household",
  "parent.nav.signOut": "Sign out",

  "parent.settings.title": "Settings",
  "parent.settings.display": "Display",
  "parent.settings.displayHint": "These apply to everyone in this household, on every device.",
  "parent.settings.badges": "Show SLP review labels",
  "parent.settings.badgesHint":
    "The app comes with typical ages, sound patterns and starting settings from published sources. This marks the ones your SLP hasn't checked yet as “Unreviewed”, and ones they changed as “SLP changed”.",
  "parent.settings.terms": "Names for sounds and patterns",
  "parent.settings.termsHint":
    "Everyday words say what you would hear. Clinical terms are the names your SLP uses.",
  "parent.settings.termsExample": "For example: {activity}, {level}.",
  "parent.settings.termsPlain": "Everyday words",
  "parent.settings.termsClinical": "Clinical terms",
  "parent.settings.style": "Look",
  "parent.settings.styleIntro": "How the grown-up screens look. Your child's practice screens keep their own look.",
  "parent.settings.styleName.soft": "Soft",
  "parent.settings.styleHint.soft": "Warm cream colors, rounded corners and gentle shadows.",
  "parent.settings.styleName.playful": "Playful",
  "parent.settings.styleHint.playful": "Sunny colors, a violet accent and extra-round buttons.",
  "parent.settings.styleName.calm": "Calm",
  "parent.settings.styleHint.calm": "Cool, quiet colors with a teal accent and faint shadows.",
  "parent.settings.styleName.plain": "Plain",
  "parent.settings.styleHint.plain": "White panels with thin borders and the standard system font.",
  "parent.settings.walkthrough": "Show getting-started tips",
  "parent.settings.walkthroughHint":
    "Short tips that say why each step is needed, from making a goal to scoring practice. Turning them on again also brings back the tips you have already seen.",
  "parent.settings.saved": "Saved.",
  "parent.settings.intro": "Getting started",
  "parent.settings.introHint": "A short tour of the app, the one shown when you first signed in. It also turns the getting-started tips back on.",
  "parent.settings.introShow": "Show the intro again",

  "parent.children.title": "Children",
  "parent.children.add": "Add a child",
  "parent.children.none": "No children yet. Add one to set up goals and practice.",
  "parent.children.approach": "Approach: {approach}",
  "parent.children.settingsLook": "Settings need a look",

  "parent.settingsList.length": "Session length",
  "parent.settingsList.lengthValue": "{min} to {max} minutes",
  "parent.settingsList.tries": "Tries per session",
  "parent.settingsList.triesValue": "{min} to {max}",
  "parent.settingsList.reward": "Sticker",
  "parent.settingsList.rewardValue": "every {n} tries on average",
  "parent.settingsList.showText": "Show the written word",
  "parent.settingsList.look": "Screen style",
  "parent.settingsList.lookValue.simple": "simple",
  "parent.settingsList.lookValue.game": "playful",

  "parent.goalStatus.draft": "draft",
  "parent.goalStatus.approved": "approved",
  "parent.goalStatus.archived": "put away",
  "parent.showText.optional": "optional",
  "parent.showText.yes": "yes",
  "parent.showText.no": "no",

  "parent.soundModel.levelNeedsRecording": "{level} (record the sound first)",
  "parent.soundModel.theSound": "the sound",
  "parent.soundModel.warning":
    "To practise {sounds} {how}, first record yourself saying it. The computer voice can't say a sound by itself. Or choose the Words level instead.",
  "parent.soundModel.record": "Record {sounds} {how}",
  "parent.soundModel.levelNoSound": "{level} (choose words instead)",
  "parent.soundModel.noSound":
    "This has no single sound to say by itself, so it can't be practised a sound at a time. Choose the Words level instead.",

  "parent.recorder.unsupported": "This browser can't record audio.",
  "parent.recorder.refused": "Microphone access was refused. Allow it in the browser settings to record.",
  // The shared recorder control (parent/RecordClip.tsx, TASK-66).
  "parent.recorder.voiceChild": "Records {name}'s voice.",
  "parent.recorder.voiceYourChild": "Records your child's voice.",
  "parent.recorder.voiceYou": "Records your voice.",
  "parent.recorder.start": "Start recording",
  "parent.recorder.startOptional": "Record it (optional)",
  "parent.recorder.stop": "Stop recording",
  "parent.recorder.recordingNow": "Recording… tap Stop when done.",
  "parent.recorder.playAria": "Play the recording",
  "parent.recorder.save": "Save the recording",
  "parent.recorder.saving": "Saving",
  "parent.recorder.saveAgain": "Try saving again",
  "parent.recorder.saved": "Recording saved.",
  "parent.recorder.recordAgain": "Record again",
  "parent.recorder.remove": "Remove recording",
} satisfies Record<string, Entry>;

/** Kid mode, its parent gate and the activities. Child-facing feedback is checked against FEEDBACK_BANNED. */
const kid = {
  "kid.feedback.praise": ["Great job!", "You did it!", "Super saying!", "Wonderful!", "Brilliant!"],
  "kid.feedback.close": ["Nice try! Let's say it again."],
  "kid.feedback.not_yet": ["Good try! Let's say it again."],

  "kid.gettingReady": "Getting ready…",
  "kid.childNotFound": "Child not found.",
  "kid.progress": "{count} of {goal} tries",
  "kid.lastOne": "Last one!",
  "kid.grownUps": "Grown-ups",
  "kid.hello": "Hi {name}!",
  "kid.letsPlay": "Let's play!",
  "kid.empty.title": "Nothing to practise yet!",
  "kid.empty.body": "A grown-up needs to set up practice words first. Tap “Grown-ups” three times to go back.",
  "kid.empty.why": "Why (for grown-ups)",
  "kid.empty.reason": "{activity}: {reason}",
  "kid.empty.fix": "Grown-ups: fix this",
  "kid.done.label": "All done",
  "kid.done.text": "All done! Amazing work!",
  "kid.done.stickers": "Stickers",
  "kid.done.finish": "Back to the start",
  "kid.done.grownUps": "Grown-ups: tap “Grown-ups” in the corner three times to see how it went.",
  "kid.reward.label": "Sticker! Tap to keep going",
  "kid.reward.text": "Sticker!",
  "kid.menu.title": "Parent menu",
  "kid.menu.summary": "{attempts} tries: {correct} correct, {close} close, {notYet} not yet.",
  "kid.menu.heard": { one: "Heard {count} word in listening.", other: "Heard {count} words in listening." },
  "kid.menu.saving": "Saving the session…",
  // During play the end action comes first (TASK-89). Leaving also finishes and saves the session,
  // so its label says so; it only differs in where the grown-up lands.
  "kid.menu.finish": "Finish and save practice",
  "kid.menu.saveAndLeave": "Save and go to the parent area",
  "kid.menu.savingShort": "Saving…",
  "kid.menu.keepPracticing": "Keep practicing",
  "kid.menu.close": "Close",

  // The one-time scoring tips on the start screen (TASK-32.2), for the parent, not the child.
  "kid.scoringTips.label": "Scoring tips for grown-ups",
  "kid.scoringTips.title": "For grown-ups",
  "kid.scoringTips.intro": "After each try, tap one button at the bottom:",
  "kid.scoringTips.score.correct": "{label}: your child said it right.",
  "kid.scoringTips.score.close": "{label}: nearly right, but not quite.",
  "kid.scoringTips.score.not_yet": "{label}: not right this time.",
  "kid.scoringTips.heard":
    "After {close} or {notYet}, “What did you hear?” may come up. It's optional: tap what you heard, tap {skip}, or let it close by itself.",
  "kid.scoringTips.praiseOnly": "Whatever you tap, your child only hears praise or encouragement.",
  "kid.scoringTips.gotIt": "Got it",
  "kid.scoringTips.hideTips": "Hide tips",

  "kid.gate.title": "For grown-ups",
  "kid.gate.tapHint": "Tap the button three times quickly.",
  "kid.gate.tapHere": "Tap here",
  "kid.gate.tapThrice": "Tap three times quickly",
  "kid.gate.question": "What is {a} + {b}?",
  "kid.gate.wrong": "That's not it. Here's another one.",
  "kid.gate.continue": "Continue",
  "kid.gate.back": "Back to practice",

  "activity.noSpeech":
    "Speech isn't available on this device. Say it for your child, or record the word in the parent area.",
  "activity.hearIt": "Hear it",
  "activity.hearWord": "Hear “{word}”",
  "activity.score.label": "Score (for grown-ups)",
  "activity.score.correct": "Correct",
  "activity.score.close": "Close",
  "activity.score.not_yet": "Not yet",
  "activity.secondTap.title": "What did you hear? (optional)",
  "activity.secondTap.skip": "Skip",
  "activity.secondTap.tip": "Optional: tap what you heard, or {skip}. Next time this closes by itself.",
  "activity.next": "Next",
  "activity.listening.start": "Listen!",
  "activity.listening.progress": "{n} of {total}",
  "activity.listening.parentLine": "Just listen together. Your child doesn't need to say these words.",
  "activity.sound": "Sound: {label}",
  "activity.model": "Model: {text}",
  "activity.heard": "Heard “{word}”",
  "activity.heardProcess": "Heard “{word}” ({process})",
  // Everyday words, a sound target: what you would hear for its substitutions (errorTypes.ts).
  // The sound names arrive quoted (soundInText); {to} may be a list (common.listOr).
  "activity.heardSwap": "Says {to} for {from}",
  "activity.heardDrop": "Leaves out {from}",
  "activity.heardDropBlend": "Drops {from} from a blend",
  "activity.heardAt": "{heard} {where}",
  "activity.youSaid": "You said “{word}”!",
  "activity.letsSay": "Let's say “{word}” {picture}",
  "activity.sayThisOne": "{word} (say this one)",
  "activity.say": "Say: {intended} (not {other})",
} satisfies Record<string, Entry>;

/** The parts, for the test that no key is defined twice. */
export const commonParts: Record<string, Record<string, Entry>> = {
  app,
  parent,
  kid,
  childPageText,
  confusionText,
  childFormText,
  goalReviewText,
  goalFromListsText,
  goalFromTextText,
  wordsPageText,
  householdWordsText,
  privacyPageText,
  suggestionsText,
  walkthroughText,
  introText,
  intelligibilityText,
  progressText,
  rateText,
  dataRightsText,
  policyText,
  fieldHintText,
};

export const common = {
  ...app,
  ...parent,
  ...kid,
  ...childPageText,
  ...confusionText,
  ...childFormText,
  ...goalReviewText,
  ...goalFromListsText,
  ...goalFromTextText,
  ...wordsPageText,
  ...householdWordsText,
  ...privacyPageText,
  ...suggestionsText,
  ...walkthroughText,
  ...introText,
  ...pwaText,
  ...intelligibilityText,
  ...progressText,
  ...rateText,
  ...dataRightsText,
  ...policyText,
  ...fieldHintText,
};
