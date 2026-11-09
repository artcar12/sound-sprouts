import type { Entry } from "../index";

/** Wording of parent/ChildPage.tsx (SPEC 3.1). Keys: parent.childPage.* */
export const childPageText = {
  "parent.childPage.notFound": "Child not found.",
  "parent.childPage.startPractice": "Start practice",
  "parent.childPage.likes": " · likes {interests}",
  "parent.childPage.alsoCalled": " · also called {nicknames}",
  "parent.childPage.settingsAria": "Practice settings",
  "parent.childPage.settingsTitle": "Practice settings",
  "parent.childPage.edit": "Edit",
  "parent.childPage.sourceCustom": "You changed these settings for your child.",
  "parent.childPage.sourceDefaults": "The usual settings for children {band}.",
  "parent.childPage.thisAge": "this age",
  "parent.childPage.removeAria": "Remove child",
  "parent.childPage.removeTitle": "Remove {name}",

  "parent.childPage.movedAria": "Settings changed for a new age group",
  "parent.childPage.movedTitle": "New age group, new settings",
  "parent.childPage.movedText":
    "{name} is now in the {band} age group, so the practice settings changed to the usual ones for that age{from}.",
  "parent.childPage.movedFrom": " (before, they were the usual ones for {band})",
  "parent.childPage.before": "Before",
  "parent.childPage.now": "Now",
  "parent.childPage.ok": "OK",
  "parent.childPage.adjustSettings": "Adjust settings",

  "parent.childPage.offerAria": "Usual settings for a new age group",
  "parent.childPage.offerTitle": "New age group: {band}",
  "parent.childPage.offerNewDefaults": "usual settings",
  "parent.childPage.offerText":
    "You changed {name}'s settings, so nothing changed by itself. Use the usual settings for the new age, or keep yours?",
  "parent.childPage.yourSettings": "Your settings",
  "parent.childPage.newDefaults": "Usual settings",
  "parent.childPage.useNewDefaults": "Use the usual settings",
  "parent.childPage.keepMySettings": "Keep my settings",

  "parent.childPage.approachAria": "Approach",
  "parent.childPage.approachTitle": "Approach",
  "parent.childPage.approachDetails":
    "Each session: {activities}. Your child moves up a level based on {scheduler}{config}. These are the app's starting settings.",
  "parent.childPage.switchTo": "Switch to",
  "parent.childPage.previewChange": "Preview the change",
  "parent.childPage.changesAria": "What changes",
  "parent.childPage.changesTitle": "What changes with {approach}",
  "parent.childPage.noneAffected": "No current targets are affected.",
  "parent.childPage.keptTitle": "Kept (progress starts again from zero)",
  "parent.childPage.levelMoves": "moves from {from} to {to}, the nearest it can practise with the new approach",
  "parent.childPage.staysAt": "stays at {level}",
  "parent.childPage.archivedTitle": "Put away: the new approach doesn't practise these",
  "parent.childPage.archiveThese": {
    one: "Put away these {count} target",
    other: "Put away these {count} targets",
  },
  "parent.childPage.switchApproach": "Switch approach",
  "parent.childPage.cancel": "Cancel",

  "parent.childPage.goalSource.lists": "Picked from lists",
  "parent.childPage.goalSource.slp_text": "From your SLP's goals",
  "parent.childPage.goalSource.confusion": "From sounds your child mixes up",
  "parent.childPage.goalSource.intelligibility": "From how easy your child is to understand",
  "parent.childPage.goalsAria": "Goals",
  "parent.childPage.goalsTitle": "Goals",
  "parent.childPage.pickFromLists": "Pick from lists",
  "parent.childPage.pasteSlpGoals": "Paste SLP goals",
  "parent.childPage.noGoals": "No goals yet.",
  "parent.childPage.goalTargets": {
    one: "{count} target",
    other: "{count} targets",
  },
  "parent.childPage.hideArchived": "Hide old goals",
  "parent.childPage.showArchived": "Show {count} old goals",

  "parent.childPage.targetsAria": "Targets",
  "parent.childPage.targetsTitle": "What your child is practising",
  "parent.childPage.noTargets": "Nothing yet. Approve a goal to start practising.",
  "parent.childPage.slpSummaryRange": "Covers the last 12 weeks. See progress to pick another range.",
  "parent.childPage.mastered": " learned",
  "parent.childPage.wordCount": "{count} words",
  "parent.childPage.leftOut": "Skipped in practice until you record the sound.",
  "parent.childPage.leftOutNoSound": "Skipped in practice at this level.",
  "parent.childPage.needsMore": {
    one: "Needs {count} more try before the app can suggest a level change.",
    other: "Needs {count} more tries before the app can suggest a level change.",
  },
  "parent.childPage.recentRight": "{percent} right over the last {count} tries.",
  "parent.childPage.inTurn": "Practising now (round {cycle}).",

  "parent.childPage.deleteHint":
    "Removes your child's profile, goals, practice history and recordings of their tries. Your added words, pictures and your own recordings stay.",
  "parent.childPage.removeButton": "Remove {name}",
  "parent.childPage.removeQuestion": "Remove {name} and all their practice history? This can't be undone.",
  "parent.childPage.removeConfirm": "Remove",
} satisfies Record<string, Entry>;
