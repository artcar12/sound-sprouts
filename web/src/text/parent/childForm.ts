import type { Entry } from "../index";

/** Wording of parent/ChildForm.tsx (SPEC 3.1). Keys: parent.childForm.* */
export const childFormText = {
  "parent.childForm.errorWholeNumber": "Enter a whole number, 1 or more.",
  "parent.childForm.errorShortest": "Must be at least the shortest session.",
  "parent.childForm.errorFewest": "Must be at least the fewest tries.",

  "parent.childForm.editTitle": "Edit {name}",
  "parent.childForm.addTitle": "Add a child",
  "parent.childForm.name": "Name",
  "parent.childForm.nameHint": "First name only, no surname. The first name and date of birth are all the app stores that identifies your child; the date of birth is used to pick practice that suits their age.",
  "parent.childForm.dob": "Date of birth",
  "parent.childForm.nicknames": "Other names they go by",
  "parent.childForm.nicknamesPlaceholder": "Separate with commas",
  "parent.childForm.nicknamesHint": "These are taken out of SLP goals you paste in, along with the name.",
  "parent.childForm.interests": "Interests",
  "parent.childForm.interestsPlaceholder": "dinosaurs, trains",
  "parent.childForm.approach": "Approach",
  // TASK-68: the first approach is offered as the suggested one, never chosen silently.
  "parent.childForm.approachSuggested": " (suggested)",
  "parent.childForm.approachConfirm":
    "Check how your child will practice. If you're not sure, keep the suggested one. If a speech therapist uses another approach, choose that. You can change it later on your child's page.",
  "parent.childForm.startFromBand":
    "Settings start from the usual ones for children {band}. You can change them after adding your child.",
  "parent.childForm.startFromAge": "Settings start from the usual ones for your child's age.",
  "parent.childForm.fixSettings": "Fix the practice settings marked below before saving.",
  "parent.childForm.save": "Save",
  "parent.childForm.addChild": "Add child",
  "parent.childForm.cancel": "Cancel",
  "parent.childForm.approachHint":
    "To change the approach, use your child's page. It shows what would change first.",

  "parent.childForm.settingsLegend": "Practice settings",
  "parent.childForm.sourceDirty": "You changed a setting, so these become your own settings when you save.",
  "parent.childForm.sourceCustom":
    "Changed by you. When your child moves to a new age group you're offered the usual settings for it. Nothing changes by itself.",
  "parent.childForm.sourceDefaults":
    "The usual settings for children {band}. They change as your child gets older.",
  "parent.childForm.thisAge": "this age",
  "parent.childForm.sourceLine": "Source: {source}",
  "parent.childForm.minutesLo": "Shortest session (minutes)",
  "parent.childForm.minutesHi": "Longest session (minutes)",
  "parent.childForm.triesLo": "Fewest tries per session",
  "parent.childForm.triesHi": "Most tries per session",
  "parent.childForm.reward": "Sticker every (tries, on average)",
  "parent.childForm.showText": "Show the written word",
  "parent.childForm.no": "No",
  "parent.childForm.yes": "Yes",
  "parent.childForm.optional": "Optional",
  "parent.childForm.look": "Screen style",
  "parent.childForm.simple": "Simple",
  "parent.childForm.game": "Playful",
  "parent.childForm.useDefaultsAgain": "Use the usual settings again",
  "parent.childForm.matchDefaults":
    "These match the usual settings for {band}, but saving still counts them as your own.",

  "parent.childForm.kidColors": "Colors in kid mode",
  "parent.childForm.kidColorsIntro":
    "The colors {name} sees while practicing. Stickers and words still follow {name}'s interests.",
  "parent.childForm.kidColorsName.theme": "Match interests",
  "parent.childForm.kidColorsHint.theme": "The colors of {name}'s sticker theme, such as green for dinosaurs.",
  "parent.childForm.kidColorsName.blue": "Baby blue",
  "parent.childForm.kidColorsHint.blue": "Pale sky blue with deeper blue buttons.",
  "parent.childForm.kidColorsName.pink": "Soft pink",
  "parent.childForm.kidColorsHint.pink": "Pale pink with rosy buttons.",
  "parent.childForm.kidColorsName.mint": "Mint",
  "parent.childForm.kidColorsHint.mint": "Pale mint green with leafy green buttons.",
  "parent.childForm.kidColorsName.lavender": "Lavender",
  "parent.childForm.kidColorsHint.lavender": "Pale lilac with violet buttons.",
  "parent.childForm.kidColorsName.sunny": "Sunny yellow",
  "parent.childForm.kidColorsHint.sunny": "Pale buttery yellow with golden brown buttons.",
  "parent.childForm.kidColorsName.peach": "Peach",
  "parent.childForm.kidColorsHint.peach": "Pale peach with warm orange buttons.",
} satisfies Record<string, Entry>;
