---
id: doc-3
title: 'Children''s privacy (COPPA): engineering review'
type: other
created_date: '2026-11-17 00:36'
updated_date: '2026-11-17 00:38'
---
**Not legal advice.** This is a factual review, by the people building the app, of what Sound
Sprouts stores and sends about children, set against the requirements of the US Children's
Online Privacy Protection Rule (16 CFR Part 312). It is written to help the owner and a lawyer
decide what is needed before other families are invited (SPEC 18 release gate, TASK-22 AC #4).
It describes the app as of SPEC 1.46 (TASK-22). The Rule was amended in 2025 (final rule
published April 22, 2025, compliance required by April 22, 2026); check the current text and
FTC guidance rather than relying on the summaries here.

Status: **draft for the owner's review.** Nothing here has been checked by a lawyer.

## 1. Does the Rule apply?

The Rule covers operators of a website or online service directed to children under 13, or
with actual knowledge that they collect personal information from a child under 13.

- The app's users are parents. Children do not have accounts. But kid mode is a child-facing
  screen (pictures, rewards, play) used by children aged about 2 to 6, and the app records the
  child's voice through it or through the parent's device.
- "Personal information" includes "a photograph, video, or audio file where such file contains
  a child's image or voice", and since 2025 biometric identifiers including voiceprints. The
  app stores recordings of the child's voice, the child's first name and date of birth.
- The FTC's 2017 audio enforcement policy (no consent needed for a voice recording used only as
  a replacement for written words and deleted at once) does not fit: recordings are kept so the
  parent can listen back, so a listener can rate them, and for the scoring helper.

**Engineering conclusion:** assume the Rule applies to the child's voice recordings and the
profile, and build to it. Whether data a parent types about a child (name, date of birth,
goals) counts as collected "from a child" is a question for the lawyer; the table below treats
it as covered anyway, since the same controls apply.

## 2. What the app holds about a child, and where it goes

| Data | Who enters it | Stored where | Leaves the server to | Kept for |
|---|---|---|---|---|
| First name, nicknames | Parent | `child.name`, `child.nicknames` (SQLite on the VM) | Never sent to the LLM (redacted); shown to household members only | Until the child or household is deleted |
| Date of birth | Parent | `child.dob` | Never; the LLM and the scoring provider get age in months | Same |
| Interests, approach, settings | Parent | `child` | Never (interests pick word-bank words on the server; no LLM prompt includes them) | Same |
| Goals from pasted SLP text | Parent | `goal.input_text` (the redacted text that was sent) | LLM provider, after redaction and the parent's review of the redacted text (SPEC 16) | Same |
| Practice tries (word, score, time) | Parent's tap in kid mode | `attempt`, `session` | Never | Same |
| Attempt recordings (child's voice) | Recorded during practice (kid mode does not record yet; the API exists, SPEC 15) | Media folder, `media_file` kind `attempt_recording` | Speech assessment provider only if the parent opts the child in and a provider is configured (none today; Azure is TASK-19); audio, expected word and age in months | Household retention setting (default: until deleted) |
| Confusion log (typed words, optional audio) | Parent | `confusion_entry`, media `confusion_audio` | Typed words go to the LLM for analysis (redacted); audio never | Text until deleted; audio by the retention setting |
| Intelligibility check recordings and item words | Parent records the child | `intelligibility_probe`, media `probe` | Anyone holding the rater link, for that recording and word list, until it expires (default 14 days) | By the retention setting, but not while a link is live |
| Rater answers | Listener (no account) | `probe_rating` (relation such as "grandparent", no name) | Never | Until deleted |
| Household words, parent recordings, pictures | Parent | `household_word`, media | A household word the dictionary lacks goes to the LLM (the word only, after redaction) | Until deleted (not child data; outside retention) |
| Redaction list (SLP, clinic, school, sibling names) | Parent | `redaction_term` | Never (used to strip text before the LLM) | Until deleted |
| Login email, password hash | Parent | `user` | Never | Until the household is deleted |
| On the device | App | localStorage (unsent tries: ids, word, score; no names), Cache Storage (pictures, parent recordings), memory | Never | Pictures and recordings cleared on sign-out; tries until sent |
| Traffic | | | Cloudflare (TLS terminates there; it sees requests, including recordings in transit) | Cloudflare's own log retention |
| Backups | | Linode Object Storage: Litestream replica of the database, nightly media sync | Linode (storage provider) | Database snapshots 14 days; deleted media under `media-deleted/<date>/` for `MEDIA_DELETED_DAYS` (default 90), then pruned by the nightly backup run |
| Server logs | | systemd journal on the VM | Never | 30 days, 500 MB cap (`deploy/journald/sound-sprouts.conf`) |
| Analytics, ads, tracking | None | | | |

## 3. Requirement by requirement

### Notice (312.4)

The Rule wants an online notice (privacy policy) with specified contents, and a direct notice
to the parent before collecting a child's personal information.

- Done: a draft privacy policy at `/privacy` describes what is stored, where, what leaves, how
  long and the parent's choices, linked from the login screen and the Privacy page (TASK-22).
- Open: the bracketed details (operator name and contact, server region, providers, backup and
  log periods); a statement of the retention policy (required in the notice since 2025); the
  list of third parties and why each gets data; the direct notice to the parent at signup or
  invite, which does not exist because signup does not exist yet (AC #7).

### Verifiable parental consent (312.5)

- Today: one household, the owner's own. There is no signup.
- Open, for the owner: the consent method when inviting families. The Rule lists methods
  (a signed form, a payment card transaction, a call or video call with trained staff, a
  government ID check, knowledge-based questions, a face match against ID, and "text plus" or
  "email plus" where data is not disclosed). Because the app discloses data to third parties
  (the LLM provider, a speech provider once enabled, listeners through rater links), "email
  plus" may not be enough. Since 2025, disclosing a child's data to third parties needs its own
  separate consent unless the disclosure is integral to the service; the LLM and the scoring
  helper are optional features, so the lawyer should say whether they need that separate
  consent. Engineering can add a consent step and record it (who, when, method, version of the
  notice) once the method is chosen.
- Note: invited families are likely known to the owner personally; whether that changes the
  method is a legal question.

### Parent's rights: review, delete, refuse further collection (312.6)

- Done (TASK-22): review (everything is shown in the app; export of one child or the whole
  household as a zip with every row and file), delete (a child, the whole household with a
  password check, single entries, checks, recordings and pictures where shown), and retention
  for the child's recordings. Deleting removes rows and files from the server at once.
- Done (TASK-36): "refuse further collection" without deleting: a per-child Record tries switch
  (child form) stops the server storing recordings of that child's tries (the upload answers
  422 and stores nothing). Confusion log audio and check recordings are made only when the
  parent records them. Recordings already made stay until deleted.
- Deleted data stays in backups for a time (section 2): database snapshots 14 days, the media
  backup's deleted-files area 90 days by default (TASK-36). The policy must say so.

### Data minimization (312.7)

- The child's identifiers are first name and date of birth; no surname, photo, location,
  school or contact details are asked for. The Privacy page asks parents not to enter a surname
  and to add family names to the redaction list.
- Recordings are optional for the app's core use (practice and scoring work without them).
- The LLM receives redacted text and age in months; the redactor is a pattern pass and the
  parent sees and can edit the text before it is sent (SPEC 16). It cannot catch a name it has
  not been told about, so this holds only as well as the parent's review.
- Rater links expose one recording and word list, no name, and expire.

### Retention and deletion (312.10)

The Rule says a child's personal information may be kept only as long as reasonably necessary
for the purpose it was collected for, requires a written retention policy (published in the
notice since 2025), and rules out keeping it indefinitely.

- Done: per-household retention for the child's voice recordings (30 days, 90 days, 1 year, or
  until deleted), a daily job, and immediate application when the setting changes (TASK-22).
- **Conflict to resolve:** the default is "keep until deleted" (SPEC 17), and the rest of the
  child's data (profile, practice history) is kept until the parent deletes it. Indefinite
  retention by default may not meet the 2025 Rule. Options for the owner: make a window the
  default for new households; delete households that have not signed in for a set time after a
  warning; state in the policy the purpose that justifies keeping practice history (progress
  over months for the SLP) and for how long.
- Done (TASK-36): the media backup deletes its `media-deleted/<date>/` folders after
  `MEDIA_DELETED_DAYS` days (default 90, set in `backup.env`), so a deleted recording leaves
  the backups within that period. Database snapshots age out after 14 days. The server's
  journal keeps 30 days (500 MB cap). The owner may shorten either; the policy should state the
  periods.

### Third parties and service providers (312.8)

| Party | Role | Gets | Owner action |
|---|---|---|---|
| LLM provider (today the OpenCode Go plan model; SPEC 2 plans Anthropic for other families) | Processes text for goal proposals, confusion analysis, intelligibility goals, word transcription | Redacted text, age in months | AC #5: pick a provider whose terms exclude training on and retention of inputs, and record its terms; switch `LLM_MODEL` |
| Speech assessment provider (Azure, TASK-19, not built) | Scores recordings for the opt-in scoring helper | Audio, expected word, age in months | Check its data terms before TASK-19 ships |
| Linode (Akamai) | Hosting and backup storage | Everything at rest, encrypted in transit | Data processing terms; region |
| Cloudflare | TLS proxy | All traffic in transit | Data processing terms; its log retention |
| Listeners via rater links | Chosen by the parent | One recording and word list | Parent's own disclosure; the policy explains it |

The Rule requires reasonable steps to release children's data only to parties that can keep it
confidential and secure, and written assurances from them since 2025.

### Security (312.8)

- Done: HTTPS only through Cloudflare with authenticated origin pulls; argon2 password hashes;
  server-side sessions; CSRF header; every route household-scoped with an isolation test sweep;
  media served only through an authorized endpoint; rater tokens 256-bit, unique, expiring and
  hidden from logs; secrets readable only by the service user; dependencies pinned with a
  two-week age rule (SPEC 16, 18, 19).
- Open: the 2025 Rule asks for a **written information security program** (a named person
  responsible, a yearly risk assessment, safeguards, testing, a review each year). Nothing like
  it is written yet. Backlog doc-2 (DEPLOY) and the SPEC hold much of the material.
- Open: no encryption at rest beyond what the VM disk and Object Storage provide.
- Done (TASK-36): an audit log of who exported or deleted what and who changed the retention
  window, and when (ids and times only), shown to the household's owner on the Privacy page.

### Other rules to check with the lawyer

- The FTC Health Breach Notification Rule (amended 2024) applies to some health apps that are
  not covered by HIPAA; speech-therapy practice data may count as health information.
- State privacy laws for children and teens and for health data (for example California,
  Washington's My Health My Data Act), depending on where invited families live.
- Families outside the US (GDPR, UK Children's Code) if any are invited.

## 4. Checklist

Done in code (TASK-22 and earlier):

- [x] Export per child and per household (zip with every row and file)
- [x] Delete per child (every child table and recording, test-proven) and per household
  (every table, every file, logins, owner password check)
- [x] Retention setting for the child's voice recordings, with a daily job
- [x] Draft privacy policy and terms pages, linked from the login screen and the Privacy page
- [x] No analytics, no ads, no third-party scripts; one login cookie
- [x] Child identifiers limited to first name and date of birth; LLM gets redacted text and age
  in months; scoring helper off by default and per child
- [x] Household isolation and media authorization tested

For the owner to decide or do:

- [ ] Get a lawyer's view on whether and how the Rule applies (section 1)
- [ ] Choose the verifiable parental consent method; engineering then builds the consent step
  and record into signup or invites (AC #7)
- [ ] Decide whether the LLM and the scoring helper need separate consent for disclosure
- [ ] Fill in the policy's bracketed items and publish it (AC #3); write the direct notice
- [ ] Settle retention: a default window, inactive-household deletion, and the purpose and
  period stated in the policy
- [x] Expiry for the media backup's `media-deleted/` prefix (prune step in
  `deploy/media-backup.sh`, 90 days by default) and the journal retention on the VM (30 days),
  TASK-36; the owner may choose shorter periods and should state them in the policy
- [ ] Switch the LLM provider to one with acceptable data terms (AC #5) and record its terms
- [ ] Get written data-protection terms from Linode and Cloudflare (and the speech provider
  before TASK-19)
- [ ] Write the information security program
- [x] Per-child "no recordings" switch (TASK-36)
- [ ] Check the Health Breach Notification Rule and state laws for where invited families live
