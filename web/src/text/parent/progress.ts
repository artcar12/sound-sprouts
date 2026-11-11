import type { Entry } from "../index";

/**
 * Wording of the progress screen (parent/ProgressPage.tsx, SPEC 14, TASK-17). Keys:
 * parent.progress.*. The chart titles that name a clinical idea (accuracy, error types) are
 * term keys (`term.progress.*`); levels, error types and the intelligibility title reuse the
 * existing term keys.
 */
export const progressText = {
  "parent.progress.open": "See progress",
  "parent.progress.pageTitle": "Progress: {name}",
  "parent.progress.back": "Back to {name}",
  "parent.progress.hint": "Worked out from every scored try, so it changes as you practise. Scoring at home is not a clinical assessment.",
  "parent.progress.rangeLabel": "Show",
  "parent.progress.range.4": "The last 4 weeks, by day",
  "parent.progress.range.12": "The last 12 weeks, by week",
  "parent.progress.range.26": "The last 6 months, by week",
  "parent.progress.range.52": "The last year, by week",
  "parent.progress.numbers": "Show the numbers",
  "parent.progress.summaryWeek": "This week: {sessions} and {tries}.",
  "parent.progress.summarySessions": { one: "{count} session", other: "{count} sessions" },
  "parent.progress.summaryTries": { one: "{count} scored try", other: "{count} scored tries" },
  "parent.progress.summaryPractising": "Practising {targets}.",
  "parent.progress.summaryNothing": "No sounds to practise yet.",
  "parent.progress.period": "{group} of {date}",
  "parent.progress.group.day": "Day",
  "parent.progress.group.week": "Week",

  "parent.progress.noTargets": "No sounds to practise yet. Make a goal to start.",
  "parent.progress.noPractice": "No scored practice in this time yet.",
  "parent.progress.now": "Now: {level}",
  "parent.progress.mastered": "learned",
  "parent.progress.archived": "set aside",
  "parent.progress.active": "practising again",
  "parent.progress.percentAxis": "% right",
  "parent.progress.colPeriod": "When",
  "parent.progress.colLevel": "Practising",
  "parent.progress.colTries": "Tries",
  "parent.progress.colRight": "Right",
  "parent.progress.right": "{percent}%",
  "parent.progress.closeNote": "A Close counts as {percent}% right.",
  "parent.progress.changesTitle": "Changes",
  "parent.progress.changeLevel": "{date}: moved to {level} ({why})",
  "parent.progress.changeStatus": "{date}: {status} ({why})",
  "parent.progress.why.manual": "you changed it",
  "parent.progress.why.scheduler": "suggestion approved",
  "parent.progress.why.approach_change": "approach changed",
  "parent.progress.marker": "→ {level}",

  "parent.progress.noErrors": "No Close or Not yet results in this time.",
  "parent.progress.errorsHint": "After Close or Not yet you can pick what you heard. These are the picks, per {group}.",
  "parent.progress.untagged": "Nothing picked",
  "parent.progress.otherTypes": "Everything else",
  "parent.progress.colMissed": "Close or Not yet",

  "parent.progress.volumeTitle": "Practice",
  "parent.progress.noVolume": "No practice in this time yet.",
  "parent.progress.sessionsTitle": "Sessions",
  "parent.progress.attemptsTitle": "Tries",
  "parent.progress.colSessions": "Sessions",
  "parent.progress.scored": "Scored tries",
  "parent.progress.exposures": "Listening (not scored)",

  "parent.progress.noProbes": "No answered checks in this time.",
  "parent.progress.openChecks": "Go to the checks",
  "parent.progress.colKind": "Check",
  "parent.progress.colUnderstood": "Understood",
  "parent.progress.colRaters": "Who answered",
  "parent.progress.rater": "{relation} {percent}",
} satisfies Record<string, Entry>;
