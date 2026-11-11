import type { Entry } from "../index";

/**
 * Wording for data export, delete and recording retention (SPEC 17, 18; TASK-22): the child
 * page's data section, the Privacy page's household section and the Settings retention control.
 * Terms-neutral, so it lives in the common part and shows the same in both term sets.
 * Keys: parent.dataRights.*
 */
export const dataRightsText = {
  // Child page
  "parent.dataRights.childTitle": "{name}'s data",
  "parent.dataRights.childExportHint":
    "Download everything stored for {name}: profile, goals, practice history and every recording of their tries, as a zip file.",
  "parent.dataRights.childExport": "Download {name}'s data",

  // Privacy page, household section
  "parent.dataRights.householdTitle": "Your household's data",
  "parent.dataRights.householdExportHint":
    "Download everything stored for your household: every child's data, your added words, pictures and recordings, the list of names to take out, and your settings, as a zip file.",
  "parent.dataRights.householdExport": "Download all our data",
  "parent.dataRights.policyLinks": "How the app handles your data: {privacy} and {terms}.",
  "parent.dataRights.privacyLink": "privacy policy",
  "parent.dataRights.termsLink": "terms",

  "parent.dataRights.deleteTitle": "Delete your household",
  "parent.dataRights.deleteHint":
    "Deletes your household and everything in it: every child's profile, goals, practice history and recordings, your added words, pictures and recordings, the list of names, your settings and your login. Files are removed from the server at once; backups keep them for a limited time (see the privacy policy). Download your data first if you want a copy.",
  "parent.dataRights.deleteButton": "Delete our household",
  "parent.dataRights.deleteQuestion":
    "This deletes everything stored for your household, for every child, and signs you out. It can't be undone.",
  "parent.dataRights.deletePassword": "Your password, to confirm",
  "parent.dataRights.deleteConfirm": "Delete everything",

  // Privacy page, activity log (owner only; TASK-36)
  "parent.dataRights.auditTitle": "Downloads and deletes",
  "parent.dataRights.auditHint":
    "Who downloaded or deleted data, or changed how long recordings are kept, and when. Only you, as the owner, see this.",
  "parent.dataRights.auditEmpty": "Nothing yet.",
  "parent.dataRights.auditBy": "{action}, by {who}",
  "parent.dataRights.auditFormerMember": "a former member",
  "parent.dataRights.auditAction.export_household": "Downloaded all the household's data",
  "parent.dataRights.auditAction.export_child": "Downloaded {name}'s data",
  "parent.dataRights.auditAction.delete_child": "Removed {name}",
  "parent.dataRights.auditAction.delete_household": "Deleted the household",
  "parent.dataRights.auditAction.retention_change": "Recordings kept: {window}",
  "parent.dataRights.auditAction.add_member": "Added a grown-up",
  "parent.dataRights.auditAction.add_member_named": "Added a grown-up ({email})",
  "parent.dataRights.auditRemovedChild": "a removed child",

  // Settings, retention
  "parent.dataRights.retentionTitle": "Recordings of your child",
  "parent.dataRights.retentionHint":
    "How long recordings of your child's voice are kept: their tries, the confusion log and listening checks. Scores and notes stay. Your own word recordings and pictures stay until you delete them.",
  "parent.dataRights.retentionKeep": "Keep until I delete them",
  "parent.dataRights.retention30": "30 days",
  "parent.dataRights.retention90": "90 days",
  "parent.dataRights.retention365": "1 year",
  "parent.dataRights.retentionSave": "Save",
  "parent.dataRights.retentionNeedsSave": "A new choice here takes effect only when you press Save.",
  "parent.dataRights.retentionUnsaved": "Not saved yet: “{window}”. Press Save to use it.",
  "parent.dataRights.retentionShorter":
    "Recordings older than {window} are deleted now, and each day from now on. This can't be undone.",
  "parent.dataRights.retentionShorterConfirm": "Delete older recordings",
  "parent.dataRights.retentionSavedNone": "Saved.",
  "parent.dataRights.retentionSaved": {
    one: "Saved. {count} recording was deleted.",
    other: "Saved. {count} recordings were deleted.",
  },
} satisfies Record<string, Entry>;
