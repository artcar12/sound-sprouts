import type { Entry } from "../index";

/** Wording of parent/ChildForm.tsx (SPEC 3.1). Keys: parent.childForm.* */
export const childFormText = {
  "parent.childForm.errorWholeNumber": "Enter a whole number, 1 or more.",
  "parent.childForm.errorShortest": "Must be at least the shortest session.",
  "parent.childForm.errorFewest": "Must be at least the fewest tries.",

  "parent.childForm.editTitle": "Edit {name}",
  "parent.childForm.addTitle": "Add a child",
  "parent.childForm.name": "Name",
  "parent.childForm.nameHint": "First name only. The app stores nothing else that identifies your child.",
  "parent.childForm.dob": "Date of birth",
  "parent.childForm.nicknames": "Other names they go by",
  "parent.childForm.nicknamesPlaceholder": "Separate with commas",
  "parent.childForm.nicknamesHint": "These are removed from pasted SLP text along with the name.",
  "parent.childForm.interests": "Interests",
  "parent.childForm.interestsPlaceholder": "dinosaurs, trains",
  "parent.childForm.approach": "Approach",
  "parent.childForm.startFromBand":
    "Settings start from the age defaults for {band}. You can change them after adding the child.",
  "parent.childForm.startFromAge": "Settings start from the age defaults for the child's age.",
  "parent.childForm.fixSettings": "Fix the practice settings marked below before saving.",
  "parent.childForm.save": "Save",
  "parent.childForm.addChild": "Add child",
  "parent.childForm.cancel": "Cancel",
  "parent.childForm.approachHint":
    "To change the approach, use the child's page: it shows what happens to current targets first.",

  "parent.childForm.settingsLegend": "Practice settings",
  "parent.childForm.sourceDirty": "Custom once you save (you changed a setting).",
  "parent.childForm.sourceCustom":
    "Custom: edited for this child. When a new age band starts you're offered its defaults; nothing changes by itself.",
  "parent.childForm.sourceDefaults": "Age defaults for {band}. They follow the child's age band.",
  "parent.childForm.thisAge": "this age",
  "parent.childForm.sourceLine": "Source: {source}",
  "parent.childForm.minutesLo": "Shortest session (minutes)",
  "parent.childForm.minutesHi": "Longest session (minutes)",
  "parent.childForm.triesLo": "Fewest tries per session",
  "parent.childForm.triesHi": "Most tries per session",
  "parent.childForm.reward": "Reward every (tries)",
  "parent.childForm.showText": "Show words as text",
  "parent.childForm.no": "No",
  "parent.childForm.yes": "Yes",
  "parent.childForm.optional": "Optional",
  "parent.childForm.look": "Look",
  "parent.childForm.simple": "Simple",
  "parent.childForm.game": "Game",
  "parent.childForm.useDefaultsAgain": "Use age defaults again",
  "parent.childForm.matchDefaults":
    "These match the defaults for {band}, but saving still marks them custom.",
} satisfies Record<string, Entry>;
