import type { Entry } from "../index";

/** Wording of parent/GoalFromText.tsx (SPEC 3.1). Keys: parent.goalFromText.* */
export const goalFromTextText = {
  "parent.goalFromText.llmOff": "Making drafts from pasted text isn't set up on this server.",
  "parent.goalFromText.title": "Paste SLP goals for {name}",
  "parent.goalFromText.replaces":
    "This replaces the draft from {date}; that draft is archived once the new one is saved.",
  "parent.goalFromText.intro":
    "Paste goals from an evaluation, plan of care, IEP/IFSP or progress note. First you see exactly what would be sent, with names and dates taken out. Nothing leaves the app until you send it.",
  "parent.goalFromText.namesHint":
    "Names are only removed if the app knows them: the child's name and nicknames, plus the {link} (SLP, clinic, school, siblings, surname, parents).",
  "parent.goalFromText.privacyLink": "household redaction list",
  "parent.goalFromText.paste": "Paste the SLP's goals",
  "parent.goalFromText.check": "Check what will be sent",
  "parent.goalFromText.previewLabel": "Redaction preview",
  "parent.goalFromText.previewHeading": "What will be sent",
  "parent.goalFromText.stillPick": "You can still {link}.",
  "parent.goalFromText.pickLink": "pick from the lists",
  "parent.goalFromText.removedLabel": "Removed before sending",
  "parent.goalFromText.nothingRemoved": "Nothing was removed.",
  "parent.goalFromText.sentAge": "Sent instead of the birth date: age {age}.",
  "parent.goalFromText.textLabel": "Text that will be sent (you can edit it)",
  "parent.goalFromText.noteRead":
    "Read it through and delete anything else that identifies your child. When you send, the text is redacted again, so a name you type back in is taken out.",
  "parent.goalFromText.noteCommon":
    "Redaction can also remove a common word that matches a name or nickname (a child nicknamed \"Bug\" turns every \"bug\" into [CHILD]). That can't be un-redacted here; reword the sentence if the meaning is lost.",
  "parent.goalFromText.send": "Send to make a draft",
  "parent.goalFromText.asking": "Asking the model; this can take up to a minute…",
} satisfies Record<string, Entry>;
