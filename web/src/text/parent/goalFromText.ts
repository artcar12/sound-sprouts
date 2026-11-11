import type { Entry } from "../index";

/** Wording of parent/GoalFromText.tsx (SPEC 3.1). Keys: parent.goalFromText.* */
export const goalFromTextText = {
  "parent.goalFromText.llmOff": "Making drafts from pasted goals isn't set up yet.",
  "parent.goalFromText.title": "Paste goals from {name}'s speech therapist (SLP)",
  "parent.goalFromText.replaces":
    "This replaces the draft from {date}; that draft is archived once the new one is saved.",
  "parent.goalFromText.intro":
    "Paste goals from an evaluation, plan of care, progress note, school plan (IEP) or early intervention plan (IFSP). First you see exactly what would be sent, with names and dates taken out. Nothing leaves the app until you send it.",
  "parent.goalFromText.namesHint":
    "Names are only taken out if the app knows them: your child's name and nicknames, plus your {link} (SLP, clinic, school, siblings, surname, parents).",
  "parent.goalFromText.privacyLink": "list of names to take out",
  "parent.goalFromText.paste": "Paste the SLP's goals",
  "parent.goalFromText.check": "Check what will be sent",
  "parent.goalFromText.previewLabel": "Privacy check",
  "parent.goalFromText.previewHeading": "What will be sent",
  "parent.goalFromText.stillPick": "You can still {link}.",
  "parent.goalFromText.pickLink": "pick from the lists",
  "parent.goalFromText.removedLabel": "Removed before sending",
  "parent.goalFromText.nothingRemoved": "Nothing was removed.",
  "parent.goalFromText.sentAge": "Sent instead of the birth date: age {age}.",
  "parent.goalFromText.textLabel": "Text that will be sent (you can edit it)",
  "parent.goalFromText.noteRead":
    "Read it through and delete anything else that identifies your child. Names are taken out again when you send, so a name you type back in is removed.",
  "parent.goalFromText.noteCommon":
    "Taking out names can also take out an everyday word that matches one (a child nicknamed \"Bug\" turns every \"bug\" into [CHILD]). You can't undo that here. Reword the sentence if the meaning is lost.",
  "parent.goalFromText.send": "Send to make a draft",
  "parent.goalFromText.asking": "Asking the AI. This can take up to a minute…",
} satisfies Record<string, Entry>;
