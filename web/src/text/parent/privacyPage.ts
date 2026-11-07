import type { Entry } from "../index";

/** Wording of parent/PrivacyPage.tsx (SPEC 3.1). Keys: parent.privacyPage.* */
export const privacyPageText = {
  "parent.privacyPage.title": "Redaction list",
  "parent.privacyPage.intro":
    "Before pasted SLP text goes to the language model, the app takes out the child's name and nicknames, dates, emails, phone numbers, and every name on this list.",
  "parent.privacyPage.note":
    "The app stores only your child's first name. Add the child's surname and the parents' names here (kind \"Other\"), along with the SLP, clinic, school and siblings, so they are removed too.",
  "parent.privacyPage.kind": "Kind",
  "parent.privacyPage.kindSlp": "SLP",
  "parent.privacyPage.kindClinic": "Clinic",
  "parent.privacyPage.kindSchool": "School or daycare",
  "parent.privacyPage.kindSibling": "Sibling",
  "parent.privacyPage.kindOther": "Other (surname, parent)",
  "parent.privacyPage.nameOrWord": "Name or word",
  "parent.privacyPage.remove": "Remove",
  "parent.privacyPage.empty": "The list is empty.",
  "parent.privacyPage.add": "Add a name",
  "parent.privacyPage.save": "Save the list",
  "parent.privacyPage.saved": "Saved.",
} satisfies Record<string, Entry>;
