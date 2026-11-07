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
  "parent.childPage.sourceCustom": "Custom settings for this child.",
  "parent.childPage.sourceDefaults": "Age defaults for {band}.",
  "parent.childPage.thisAge": "this age",
  "parent.childPage.removeAria": "Remove child",
  "parent.childPage.removeTitle": "Remove {name}",

  "parent.childPage.movedAria": "Settings moved to new defaults",
  "parent.childPage.movedTitle": "Settings moved to a new age band",
  "parent.childPage.movedText":
    "{name} is now in the {band} band, so the practice settings moved to that band's defaults{from}.",
  "parent.childPage.movedFrom": " (from the {band} defaults)",
  "parent.childPage.before": "Before",
  "parent.childPage.now": "Now",
  "parent.childPage.ok": "OK",
  "parent.childPage.adjustSettings": "Adjust settings",

  "parent.childPage.offerAria": "New age band defaults",
  "parent.childPage.offerTitle": "New age band: {band}",
  "parent.childPage.offerNewDefaults": "new defaults",
  "parent.childPage.offerText":
    "{name} has custom settings, so nothing changed. Use the new band's defaults, or keep your settings?",
  "parent.childPage.yourSettings": "Your settings",
  "parent.childPage.newDefaults": "New defaults",
  "parent.childPage.useNewDefaults": "Use the new defaults",
  "parent.childPage.keepMySettings": "Keep my settings",

  "parent.childPage.approachAria": "Approach",
  "parent.childPage.approachTitle": "Approach",
  "parent.childPage.approachDetails":
    "Practises: {activities}. Moves on by {scheduler}{config}. These defaults come from the reference data.",
  "parent.childPage.switchTo": "Switch to",
  "parent.childPage.previewChange": "Preview the change",
  "parent.childPage.changesAria": "What changes",
  "parent.childPage.changesTitle": "What changes with {approach}",
  "parent.childPage.noneAffected": "No current targets are affected.",
  "parent.childPage.keptTitle": "Kept (progress counters restart)",
  "parent.childPage.levelMoves": "level {from} → {to} (the new approach can't run {from})",
  "parent.childPage.staysAt": "stays at {level}",
  "parent.childPage.archivedTitle": "Archived: the new approach doesn't practise these",
  "parent.childPage.archiveThese": {
    one: "Archive these {count} target",
    other: "Archive these {count} targets",
  },
  "parent.childPage.switchApproach": "Switch approach",
  "parent.childPage.cancel": "Cancel",

  "parent.childPage.goalSource.lists": "Picked from lists",
  "parent.childPage.goalSource.slp_text": "From SLP text",
  "parent.childPage.goalSource.confusion": "From the confusion log",
  "parent.childPage.goalSource.intelligibility": "From intelligibility",
  "parent.childPage.goalsAria": "Goals",
  "parent.childPage.goalsTitle": "Goals",
  "parent.childPage.pickFromLists": "Pick from lists",
  "parent.childPage.pasteSlpGoals": "Paste SLP goals",
  "parent.childPage.noGoals": "No goals yet.",
  "parent.childPage.goalTargets": {
    one: "{count} target",
    other: "{count} targets",
  },
  "parent.childPage.hideArchived": "Hide archived goals",
  "parent.childPage.showArchived": "Show {count} archived",

  "parent.childPage.targetsAria": "Targets",
  "parent.childPage.targetsTitle": "Targets in practice",
  "parent.childPage.noTargets": "None yet. Approve a goal to add targets.",
  "parent.childPage.mastered": " mastered",
  "parent.childPage.wordCount": "{count} words",
  "parent.childPage.leftOut": "Left out of practice until you record it.",

  "parent.childPage.deleteHint":
    "Removes the profile, goals, targets, sessions and attempt recordings. Household words, pictures and model recordings stay.",
  "parent.childPage.removeButton": "Remove {name}",
  "parent.childPage.removeQuestion": "Remove {name} and all their practice history? This can't be undone.",
  "parent.childPage.removeConfirm": "Remove",
} satisfies Record<string, Entry>;
