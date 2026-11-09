import type { Entry } from "./index";

/**
 * The privacy policy and terms (SPEC 18, TASK-22), shown at /privacy and /terms without a login.
 * DRAFT pending the owner's review: the wording describes what the app does as built (TASK-22);
 * bracketed items are for the owner to fill in before the pages are published. Each section is
 * a title and a list of paragraphs; the section ids are POLICY_SECTIONS and TERMS_SECTIONS in
 * PolicyPages.tsx. Terms-neutral (common part).
 */
export const policyText = {
  "policy.draft":
    "Draft for review. This page is not final and is not in effect yet; it will change before other families are invited.",
  "policy.back": "Back to Sound Sprouts",
  "policy.otherTerms": "Terms of use",
  "policy.otherPrivacy": "Privacy policy",

  // --- Privacy policy --------------------------------------------------------------------------
  "policy.privacy.title": "Privacy policy",
  "policy.privacy.updated": "Last changed: [date, when published].",

  "policy.privacyTitle.who": "Who we are and who this is for",
  "policy.privacyBody.who": [
    "Sound Sprouts is a speech-practice app for parents of young children who see a speech-language pathologist (SLP). It is run by [owner name], who you can reach at [contact email].",
    "Accounts are for parents and guardians. Children use the app only on a parent's device, in kid mode, under the parent's login. Children do not have accounts, logins or email addresses.",
  ],

  "policy.privacyTitle.stores": "What the app stores",
  "policy.privacyBody.stores": [
    "Your login: your email address and your password, stored only as a one-way hash (argon2).",
    "Your household: its name, your settings (display, terms, look, how long recordings are kept), and a list of names you ask the app to take out of text before it is sent to the AI (your SLP, clinic, school, siblings).",
    "Each child: first name, any nicknames you enter, date of birth, interests you pick, the treatment approach and practice settings. Only the first name and date of birth identify a child; please do not enter a surname.",
    "Practice: goals and targets (from lists, or from SLP goals you paste, stored after names are taken out), practice sessions, each try (the word, your score and the time), level changes and suggestions.",
    "Recordings of your child's voice, when you make them: recordings of tries (used only by the optional scoring helper), confusion log audio, and listening check recordings. Each listening check also stores the listener's answers and how they know your child (\"grandparent\"), never their name.",
    "Things you add: your own word recordings, pictures, and words you add with how they sound.",
  ],

  "policy.privacyTitle.where": "Where it is stored",
  "policy.privacyBody.where": [
    "On one server rented from Linode (Akamai) in [region], in a database and a folder of recordings and pictures. Recordings and pictures are only ever sent to a signed-in member of your household (or to a listener through a listening link you made).",
    "Traffic to the app passes through Cloudflare, which provides the secure connection (HTTPS) and protects the server. Cloudflare sees the requests, including the pages and recordings it carries, but does not store the app's data.",
    "Backups go to Linode Object Storage in [region]: the database continuously, and recordings and pictures every night.",
  ],

  "policy.privacyTitle.leaves": "What leaves your household",
  "policy.privacyBody.leaves": [
    "The AI: when you paste SLP goals, analyse the confusion log, ask for goals from listening checks, or add a word the dictionary does not know, the app sends text to an AI provider ([provider name, and a link to its data terms]). Before anything is sent, it takes out your child's name and nicknames, dates (including date of birth), email addresses, phone numbers and every name on your list, and you see the text it will send. The AI gets your child's age in months, never the name or date of birth. Recordings are never sent to the AI.",
    "The scoring helper: off unless you turn it on for a child, and not available yet. When it is, recordings of that child's tries go to a speech service ([provider]) with the expected word and the age in months, never the name or date of birth.",
    "Listening links: anyone with a link you share can hear that one recording and see its word list until the link ends (14 days by default) or you stop it. They see no name and no other data.",
    "Nobody else: no advertising, no analytics or tracking, no selling or sharing of data. The only cookie is the login cookie.",
  ],

  "policy.privacyTitle.device": "On your device",
  "policy.privacyBody.device": [
    "So practice keeps going without a connection, the app keeps unsent tries (word and score, no names) and copies of your pictures and word recordings on the device. Signing out removes the pictures and recordings; unsent tries, and tries the server turned down, stay until they reach the server or you discard them. Deleting your household also clears its unsent tries from the device you delete it on; on any other device they can no longer be sent, and you can discard them there.",
  ],

  "policy.privacyTitle.howLong": "How long it is kept",
  "policy.privacyBody.howLong": [
    "Everything is kept until you delete it, except recordings of your child's voice when you choose a shorter time in Settings (30 days, 90 days or 1 year). The default is to keep them until you delete them.",
    "Logins last 30 days.",
    "When you delete a child or your household, it is removed from the server at once. Database backups keep it for up to 14 days. Deleted recordings and pictures stay in the nightly backup's deleted-files area for 90 days [or the period the owner sets], then are deleted from it.",
    "The server's logs keep the text sent to and received from the AI (after names are taken out) for 30 days [or the period the owner sets].",
  ],

  "policy.privacyTitle.rights": "Your choices",
  "policy.privacyBody.rights": [
    "See and correct: everything you entered is shown in the app and can be changed there.",
    "Download: on the child's page (one child) or the Privacy page (the whole household), as a zip file with all the data and recordings.",
    "Delete: a child from the child's page, or the whole household from the Privacy page. Confusion log entries, listening checks, your word recordings and pictures can each be deleted where they are shown.",
    "Recordings: choose how long recordings of your child are kept, in Settings, and turn off recording of a child's tries on the child's settings page.",
    "The household's owner can see on the Privacy page who downloaded or deleted data, and when.",
    "Questions or requests: [contact email].",
  ],

  "policy.privacyTitle.children": "Children's privacy",
  "policy.privacyBody.children": [
    "The app collects information about children only from their parent or guardian, who sets the child up, decides what is recorded and can see, download or delete it at any time. We do not let children create accounts and do not contact children.",
    "[Statement on parental consent and COPPA, after the owner's review (docs/COPPA.md).]",
  ],

  "policy.privacyTitle.security": "Security",
  "policy.privacyBody.security": [
    "Connections are encrypted (HTTPS). Passwords are hashed. Every request is checked against your household, so no other family can see your data. The server accepts traffic only through Cloudflare.",
  ],

  "policy.privacyTitle.changes": "Changes",
  "policy.privacyBody.changes": [
    "If this policy changes in a way that matters, you will be told in the app before it applies.",
  ],

  // --- Terms ---------------------------------------------------------------------------------------
  "policy.terms.title": "Terms of use",
  "policy.terms.updated": "Last changed: [date, when published].",

  "policy.termsTitle.what": "What the app is",
  "policy.termsBody.what": [
    "Sound Sprouts helps parents practise speech sounds with their child between sessions with a speech-language pathologist (SLP), and keeps track of how it goes.",
    "It is a practice tool, not therapy, diagnosis or medical advice. Your SLP stays in charge of your child's goals. The app's suggestions, including those from the AI and the scoring helper, can be wrong; you decide what to use.",
  ],

  "policy.termsTitle.who": "Who can use it",
  "policy.termsBody.who": [
    "Adults who are a child's parent or legal guardian, invited by [owner name]. You use the app with your child; your child does not use it alone.",
  ],

  "policy.termsTitle.account": "Your account",
  "policy.termsBody.account": [
    "Keep your password to yourself and sign out on shared devices. You are responsible for what is done with your login. Tell us at [contact email] if you think someone else has used it.",
  ],

  "policy.termsTitle.content": "What you put in",
  "policy.termsBody.content": [
    "What you enter, record and upload stays yours. You let the app store and process it only to run the app for you, as the privacy policy describes.",
    "Only upload pictures and recordings you have the right to use, and only share listening links with people you trust.",
  ],

  "policy.termsTitle.service": "Availability",
  "policy.termsBody.service": [
    "The app is provided as it is, [free of charge], by one person. It may be unavailable at times or change. Download your data if you want your own copy.",
  ],

  "policy.termsTitle.ending": "Ending",
  "policy.termsBody.ending": [
    "You can stop at any time and delete your household from the Privacy page. If the app closes, you will be told at least [30 days] ahead so you can download your data, and then it will be deleted.",
  ],

  "policy.termsTitle.liability": "Responsibility",
  "policy.termsBody.liability": [
    "[Limitation of liability and governing law, after the owner's review.]",
  ],

  "policy.termsTitle.contact": "Contact",
  "policy.termsBody.contact": ["[contact email]"],
} satisfies Record<string, Entry>;
