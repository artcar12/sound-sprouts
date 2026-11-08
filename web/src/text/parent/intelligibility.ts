import type { Entry } from "../index";

/**
 * Wording of the intelligibility page (parent/IntelligibilityPage.tsx) and its section on the
 * child page (SPEC 13, TASK-16). Keys: parent.intelligibility.*. The page's name, the probe
 * kinds and the percent line are term keys (`term.intelligibility*`, `term.probeKind.*`).
 */
export const intelligibilityText = {
  "parent.intelligibility.pageTitle": "{title}: {name}",
  "parent.intelligibility.back": "Back to {name}",
  "parent.intelligibility.sectionHint":
    "Record your child about once a week and ask someone who doesn't see them every day how much they understood.",
  "parent.intelligibility.open": "Open",
  "parent.intelligibility.latest": "Latest: {percent}",
  "parent.intelligibility.noneRated": "No answers yet.",

  "parent.intelligibility.newTitle": "Start a new check",
  "parent.intelligibility.kindLegend": "What will your child do?",
  "parent.intelligibility.start": "Start",
  "parent.intelligibility.starting": "Starting",

  "parent.intelligibility.listTitle": "Checks",
  "parent.intelligibility.none": "No checks yet.",
  "parent.intelligibility.checkAria": "Check from {when}",
  "parent.intelligibility.when": "{kind}, {when}",
  "parent.intelligibility.namingHint": "Show your child these pictures one at a time and record them saying each word.",
  "parent.intelligibility.picturesAria": "Pictures to name",
  "parent.intelligibility.record": "Start recording",
  "parent.intelligibility.recordAgain": "Record again",
  "parent.intelligibility.stop": "Stop recording",
  "parent.intelligibility.recordingNow": "Recording…",
  "parent.intelligibility.saveRecording": "Save the recording",
  "parent.intelligibility.savingRecording": "Saving",
  "parent.intelligibility.playAria": "Play the recording",
  "parent.intelligibility.wordsLabel": "What your child said",
  "parent.intelligibility.wordsHint": "Type the words as your child meant them. The listener sees these words and marks each one, so leave out names and other private words.",
  "parent.intelligibility.saveWords": "Save the words",
  "parent.intelligibility.words": { one: "1 word: {words}", other: "{count} words: {words}" },
  "parent.intelligibility.fixed": "Someone has answered, so the recording and words stay as they are.",
  "parent.intelligibility.linkLive": "A listening link is out, so the recording and words stay as they are. Stop the link to change them.",

  "parent.intelligibility.shareTitle": "Listening link",
  "parent.intelligibility.shareHint":
    "Send this link to someone who knows your child less well. They don't need an account. Anyone with the link can hear the recording until it expires.",
  "parent.intelligibility.makeLink": "Make a listening link",
  "parent.intelligibility.linkLabel": "Link",
  "parent.intelligibility.copy": "Copy",
  "parent.intelligibility.copied": "Copied.",
  "parent.intelligibility.expires": "Works until {when}.",
  "parent.intelligibility.expired": "This link has expired.",
  "parent.intelligibility.renew": "Make a new link",
  "parent.intelligibility.revoke": "Stop the link",
  "parent.intelligibility.revokeQuestion": "Stop this link? Answers already given stay.",
  "parent.intelligibility.notReady": "Record your child first{andWords}, then make a link.",
  "parent.intelligibility.andWords": " and type what they said",

  "parent.intelligibility.answersTitle": "Answers",
  "parent.intelligibility.noAnswers": "Nobody has answered yet.",
  "parent.intelligibility.answer": "{relation}: {percent}",
  "parent.intelligibility.answerCount": "{understood} of {total} words, {when}",
  "parent.intelligibility.missed": "Not understood: {words}",
  "parent.intelligibility.missedWord": "“{word}”",
  "parent.intelligibility.missedHeard": "“{word}” (heard “{heard}”)",
  "parent.intelligibility.deleteAnswer": "Remove",
  "parent.intelligibility.deleteAnswerQuestion": "Remove this answer?",
  "parent.intelligibility.overall": "All answers: {percent}",
  "parent.intelligibility.deleteCheck": "Delete this check",
  "parent.intelligibility.deleteQuestion": "Delete this check, its recording and every answer? The link stops working.",

  "parent.intelligibility.goalTitle": "Make a goal from the answers",
  "parent.intelligibility.goalHint": "The app looks at the words people didn't understand and suggests what to practise. You check it before practice.",
  "parent.intelligibility.makeGoal": "Make a goal",
  "parent.intelligibility.making": "Making the goal",
  "parent.intelligibility.replaces": "The new goal replaces the draft you chose to make again.",
} satisfies Record<string, Entry>;
