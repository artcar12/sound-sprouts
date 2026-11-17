---
id: doc-1
title: 'Sound Sprouts: Product and Technical Spec'
type: specification
created_date: '2026-11-17 00:35'
updated_date: '2026-11-17 00:38'
---
Version 1.90, 2026-11-16. This is the agreed design before any code is written. Later changes go in the changelog at the bottom.

## 1. What it is

Sound Sprouts is a home speech-practice web app for children under 6 who see a speech-language pathologist (SLP). Parents use it with their child between sessions to get more fun repetitions in and to track progress. It is a practice tool, not a therapy replacement, and it never makes clinical decisions on its own: every target, level change and LLM suggestion is reviewed by a parent, and the SLP stays the authority.

### Core principle

The app is a content-driven practice engine:

- **What** gets practiced comes from clinical reference data (YAML) and each child's profile and goals.
- **How** it gets practiced comes from a small set of activity plugins and a pluggable progression scheduler, chosen by the child's treatment approach.

Adding a target, changing a child's goals, switching approaches or adding words is a config or UI change, never a code change. New activity types and schedulers are code, but they plug into a registry and nothing else needs to change.

## 2. Decisions

| Area | Decision |
|---|---|
| Name | Sound Sprouts (`sound-sprouts`). Check the domain and trademark before going public. |
| Users | One household (ours) at first. Built multi-household from day one so other families can be added later. |
| Platform | Responsive website for phone, tablet and desktop, installable as a PWA (manifest + hand-written service worker). A session started online can be practised to the end offline; its tries sync later through the idempotent attempt API (19.1). |
| Frontend | React + TypeScript, built with Vite into static files. Node is used at build time only. |
| Backend | FastAPI (Python 3.12). Serves the built frontend, the API, LLM and speech calls, and uploads. One process, one deploy. |
| Data | SQLite via SQLModel/SQLAlchemy, Alembic migrations. Reference YAML validated with Pydantic. |
| API types | Generated from FastAPI's OpenAPI schema with `openapi-typescript`; client is `openapi-fetch`. |
| LLM | Any provider through LiteLLM, with `instructor` for validated structured output. Start on the OpenCode Go plan (DeepSeek or another model picked by the eval). Move to Anthropic (`anthropic/claude-sonnet-5-5`) if other families use it. |
| Speech | Stage 1: browser `speechSynthesis` for word models plus parent-recorded models. Later: Azure Speech (TTS with IPA SSML, pronunciation assessment for stage 4). No cloud speech account needed yet. |
| Pictures | Emoji plus parent uploads from stage 1, behind a picture provider interface. A symbol set or AI-generated images are a later addition. Targets and pairs only use words with a resolved picture, so the upload path is what keeps the word bank usable. |
| Language | US English only. |
| Hosting | Linode VM, Cloudflare for DNS and TLS, GitHub for the repo and deploy via Actions. |
| Clinical review | The child's SLP reviews the seed reference data. Parent mode can label entries the SLP hasn't reviewed (Unreviewed) or has changed (SLP changed); the labels are a household display setting, off by default (section 6). |
| First child | Age 4, goal described as "enunciation". Specific targets to be set from word examples or SLP goals. |

## 3. System architecture

```mermaid
flowchart LR
    subgraph Client["Browser (phone / iPad / desktop)"]
        SPA["React SPA<br/>kid mode + parent mode"]
        BTTS["Browser speechSynthesis"]
        MIC["MediaRecorder<br/>(parent models, recordings)"]
    end

    CF["Cloudflare<br/>DNS + TLS proxy"]

    subgraph Linode["Linode VM"]
        CADDY["Caddy<br/>reverse proxy"]
        subgraph APP["FastAPI (uvicorn)"]
            STATIC["Static files<br/>web/dist + SPA fallback"]
            API["/api routers"]
            ENGINE["Engine<br/>goals, phonology,<br/>schedulers, activities"]
            LLM["llm/<br/>LiteLLM + instructor"]
            SPEECH["speech/<br/>provider interface"]
        end
        DB[("SQLite")]
        MEDIA[("media/<br/>recordings, uploads")]
        CONTENT[["content/*.yaml<br/>reference data"]]
    end

    OBJ[("Linode Object Storage<br/>backups")]
    LLMP["LLM provider<br/>OpenCode Go now,<br/>Anthropic later"]
    AZ["Azure Speech<br/>(later stages)"]

    SPA --> CF --> CADDY --> APP
    SPA -.-> BTTS
    SPA -.-> MIC
    API --> ENGINE
    ENGINE --> CONTENT
    API --> DB
    API --> MEDIA
    API --> LLM --> LLMP
    API --> SPEECH -.-> AZ
    DB -. litestream .-> OBJ
    MEDIA -. nightly rclone .-> OBJ
```

### Repository layout

```
sound-sprouts/
  app/                      FastAPI package
    main.py                 app factory; mounts /api and web/dist with SPA fallback
    messages.py             codes for server text a parent sees (3.1)
    config.py               settings from env (pydantic-settings)
    api/                    routers: auth, households, children, goals, targets,
                            sessions (+ attempts), confusion, intelligibility, reports, media, rate, reference
    models/                 SQLModel tables
    reference/              Pydantic reference models, YAML loader, cross-file checks
    engine/
      goals.py              goals → targets → practice plan; age-norm flags
      phonology.py          IPA queries, positions, minimal-pair derivation
      cmudict.py            ARPAbet → IPA for new words
      probes.py             intelligibility probe items and the percent metric (13)
      schedulers/           registry + accuracy.py, time_based.py
      activities/           registry + minimal_pairs.py, say_it.py, listening.py
    llm/                    client, prompts, output schemas, redaction, eval
    speech/                 TTS / STT / pronunciation provider protocol + impls
                            (assess.py: PronunciationAssessor, 15)
    pictures/               picture provider protocol + emoji impl
    reports/                progress series (progress.py) and the SLP summary PDF:
                            slp_summary.py, charts.py (SVG), templates/ (stage 3)
  content/
    phonemes.yaml           norms
    processes.yaml          phonological processes
    approaches.yaml         treatment approaches
    carriers.yaml           phrase/sentence templates per level
    age_defaults.yaml       per-age-band child settings
    words/*.yaml            word bank, grouped by category
    pairs.yaml              hand-authored minimal pairs (override derived ones)
  migrations/               Alembic
  evals/                    LLM eval cases and recorded replies (make llm-eval)
  tests/
  web/                      Vite + React + TS
    src/api/schema.d.ts     generated from /openapi.json
    src/api/serverCodes.ts  generated from app/messages.py (3.1)
    src/activities/         React component per activity id
    src/kid/ src/parent/    the two modes
    src/text/               text dictionary: every word the UI shows (3.1)
  media/                    uploads + recordings (gitignored; path from env)
  backlog/                  tickets, docs (doc-1 is this spec) and decisions (Backlog.md)
  Makefile                  dev, test, types, llm-eval, export-reference, build
```

### 3.1 Text dictionary

Every word parent mode and kid mode show comes from one dictionary in `web/src/text/`, not from strings inline in components, so wording can change, and be swapped at runtime, in one place. It is typed TypeScript, not JSON fetched at runtime: `tsc` rejects an unknown key, there is no loading state, and no i18n dependency.

- **Parts.** `common.ts` holds wording that does not change with the terms setting: buttons, headings, hints, errors the app writes itself, and all of kid mode (the bigger parent screens keep their entries in `text/parent/*.ts`, spread into `common`). `plain.ts` and `clinical.ts` hold the term-bearing wording: levels, target kinds, positions, activity names, the distortion and other error types, and norm and age-norm flag phrasing. The two term sets have exactly the same keys.
- **Active dictionary.** `{...common, ...sets[terms]}`, held in React context by `TextProvider`; components read it through `useText()`, which gives `t()`, `tRich()` and `tList()`. Changing the set (the terms toggle below, or a whole other bundle such as another language) re-renders every consumer without a reload. Helpers outside React take `t` as a parameter. A screen rendered outside the provider gets the plain set.
- **Keys.** Dot paths by area, screen, element in lowerCamel (`parent.childPage.startPractice`, `kid.feedback.praise`). Enum-driven keys end in the stored id (`term.level.isolation`) so code builds them as a template over a known family (`term.level.${level}`); a key is never passed through a variable.
- **Values.** A string with `{name}` placeholders; a plural `{one, other}` picked from the `count` variable through `Intl.PluralRules`; or a list of strings (kid praise lines). A sentence that holds a link or another element is one value with element slots, filled by `tRich()`, not split into fragments.
- **Checks.** `text.test.tsx` scans the app's source for every key used (literals, plus each template family expanded over its enum values) and fails if one is missing from `common` or from either term set, if the two term sets differ in keys, if a value is empty, if a plain value and its clinical counterpart use different placeholders, or if `t()` is called with a key that isn't a literal or a known family. Kid feedback lines in the dictionary are checked against `FEEDBACK_BANNED` (10) in every set.
- **Terms toggle.** The household display setting `terms: "plain" | "clinical"` (6), default plain, picks the term set, chosen on the Settings screen as Everyday words or Clinical terms. There are two providers: an outer `TextProvider` above the session gives the login screen and session errors the plain set (no household yet, and `SessionProvider` itself reads the dictionary), and an inner one inside `HouseholdProvider` passes the household's `terms`, so a change re-renders every screen at once and follows the household across devices. A `TextProvider` without a prop inherits it from the one above. Plain and clinical names of processes, approaches and phonemes live with their definitions in `content/*.yaml` and come through the API (5); `useText().refName` (or `useRefName()`) picks `plain_name` or `name` for an entry, and `refDescription` picks `plain_description` with a fallback to `description`; every place a reference name shows goes through them (target titles, `RefLabel`, the error-type choices, phoneme names, the approach, pattern and sound selects). Levels, kinds, positions, activities, scheduler names and their config keys are term keys here (`term.level.*` for labels, `term.levelShort.*` inside a sentence, `term.scheduler.*`, `term.schedulerConfig.*`); goal statuses and the session look are common keys (`parent.goalStatus.*`, `parent.settingsList.lookValue.*`), so no stored enum id reaches a parent screen as a word. The plain set holds the owner-reviewed wording (TASK-34.3): say what you would hear or do, "your child", short sentences, sentence case, one name per thing across screens (blend, word pairs, age group, sticker). A few screen strings that name a clinical idea (word pairs, blends, sound pattern, the sound-recording intro) are term keys too, so clinical terms keep the clinical word. In everyday words a sound's letters inside a sentence are quoted through `term.soundInText` (Record “s” on its own; “th” (as in thin) at the start), not in pick lists or pattern names; scheduler config values are term templates with `{value}`, and fractions show as whole percentages in everyday words (moves up at 80% right). The child page's approach summary gives the scheduler's rule in one sentence (`term.schedulerRule.*`: about 8 in 10 right lately in everyday words, 80% accuracy in clinical terms) and keeps the scheduler name and every config value behind an Exact settings detail (TASK-57). In everyday words SLP is spelled out as speech therapist (SLP), IEP and IFSP as school plan and early intervention plan, and motor planning is explained (TASK-57). The "What did you hear?" panel (10) names a process by its `plain_heard` in everyday words and by `name` in clinical terms; for a sound target, a process whose substitutions for exactly that sound turn it into consonants, or drop it, is named from those substitutions instead: swaps name every sound it becomes in one line (Says “t” for “s”, Says “w” or “y” for “l”), drops of one kind give Leaves out “s” or Drops “s” from a blend, and a process that both swaps and drops the sound keeps its `plain_heard`. When every substitution in such a line is limited to the same positions, the line keeps them (Says “z” for “s” at the start), so a process that acts only at the start is not picked for a swap heard at the end; substitutions limited to different positions, or any acting anywhere, give the line without a position (TASK-42, builder decision on the owner's behalf). On a word pair's heard option, everyday words leave the process out (Heard “tea”), since its heard line is the next button.
- **Server text.** Text the server sends that a parent can see goes through the dictionary too (TASK-34.4). The server sends a stable code plus parameters next to its English, which stays for logs, tests and old clients: an HTTP error a parent can see answers `{detail, code, params}` (`detail` is the English, or the object or list it was before: the 409 with skip reasons, the attempt-batch 422, FastAPI's validation list under code `invalid_request`); planner skips carry `code` and `params` beside `reason`; goal `unmapped` items beside `reason`; `recording_needs` beside `message`; and goal `notes` are `{text, code, params}` (notes stored before codes existed have `code: null` and show as written). Codes live in `app/messages.py` (`CODES`); every parent-facing error is raised as a `Problem` there, and only ops endpoints (health) raise a bare `HTTPException`. Parameters are ids and numbers, never display names, so the frontend names them in either term set: approaches, processes and phonemes through `refName`, levels through `term.levelShort.*`, kinds through `term.kindShort.*`, activities, goal statuses, and a `target` object through the target title. The dictionary holds each code as `server.<code>` in both term sets; `web/src/api/serverText.ts` words a coded message under the active set (with the household's reference data from `HouseholdProvider`), and a response with no code, or a code this build doesn't know, shows its English as sent. API errors are kept as data (`ApiError.said`) and worded when shown, so `useLoad`, `useAction`, kid mode and the session screens follow a terms switch or a bundle swap on a screen that is already open; nothing in `api/hooks.ts` binds the dictionary at module load. Errors the app writes itself (`error.*` in the common part: `CLIENT_ERRORS` in `api/hooks.ts`, such as `error.unreachable` when a call never reached the server) are kept as their key and variables the same way, so a bundle swap rewords them on an open screen too (TASK-42). The LLM's own unmapped reason is free text and stays as written (code `llm_reason`) in both term sets, so in everyday words it can read clinically; its reply schema and prompts are unchanged and clinical (16). Decision (TASK-42, builder on the owner's behalf): leave it. The reason sits next to the SLP's own text it explains, which is clinical anyway; a plain reason would need a second reply field in every goals prompt, new replay recordings and a live eval run per model, for a line the parent reads once per import. In everyday words a recording warning keeps the dictionary sentence of TASK-34.3; clinical terms word the server's need from `server.needs_recording`. A need with no sounds (`sound_level_no_sound`, 9.2) reads `parent.soundModel.noSound` in everyday words and `server.sound_level_no_sound` in clinical terms, with no record link. Checks: `make types` writes the codes to `web/src/api/serverCodes.ts`; pytest fails if that file is stale, if a code has no `server.<code>` key in both term sets (or a key outlives its code), if a code is raised that isn't registered, or if parent-facing code raises a bare `HTTPException`; tsc rejects a code with no key, and `text.test.tsx` expands the `server.` family over every code.

### 3.2 Look and styles

All styling lives in `web/src/styles.css`. Components use its shared classes and never inline styles or per-component colors.

- **Tokens on `:root`.** Every color, radius, shadow, font and spacing value the parent UI uses is a custom property on `:root`, in groups: palette (`--bg`, `--panel`, `--panel-tint`, `--ink`, `--muted`, `--line` for decorative dividers, `--field-line` and `--field-bg`, `--accent`, `--accent-ink`, `--accent-soft`, `--focus`, `--on-danger`, `--glass` for the translucent parent parts of kid mode, `--scrim` behind dialogs); states (`--ok-*`, `--warn-*`, `--error-*`, `--info-*`, each `-bg`, `-ink` and `-line`, plus `--neutral-bg`); shape and depth (`--radius`, `--radius-control`, `--radius-field` for inputs, which follows `--radius-control` unless a style sets it, `--radius-sm`, `--shadow-sm`, `--shadow`, `--panel-border`); type (`--font-body`, `--font-heading`, `--heading-weight`); spacing and touch (`--gap`, `--pad`, `--page-pad`, `--tap`).
- **Chart series (TASK-17).** `--chart-1` to `--chart-5`, `--chart-other` and `--chart-untagged` on `:root` color chart series in that fixed order (`#2a78d6`, `#c4501f`, `#008670`, `#6250d6`, `#b83f72`). `--chart-other` is `var(--field-line)` and colors folded values, and `--chart-untagged` is `var(--muted)` and colors misses with nothing picked, so both follow each style's own greys (TASK-38). They pass the color-blind separation check for adjacent slots, and `styles.test.ts` checks each at 3:1 on `--panel` in every style, that the two greys resolve to that style's `--field-line` and `--muted`, and that they differ; a style may override them like any token. The PDF prints the soft style's values as literals (`app/reports/charts.py`), and a pytest keeps them equal to the `:root` tokens. Chart code passes them as `var(--chart-n)`; chart text uses `--ink` and `--muted`, never a series color.
- **No literals.** No color literal (hex, `rgb()`/`hsl()` and the like, or a named color) appears outside a custom property of a token block: `:root`, a `:root[data-style]` block, or the `.kid` block. `transparent` and `currentColor` are allowed anywhere. Tints derived from a token use `color-mix()` on it.
- **Switching.** A style is an attribute on the root element: `<html data-style="<id>">`. Each style other than the default is a `:root[data-style="<id>"]` block of token overrides only (no component rules); a missing or unknown attribute shows the default. No framework and no rebuild.
- **Soft (the default).** Warm cream background and off-white panels, sprout-green accent, soft shadows instead of hard grey borders (panels keep a transparent 1px border so forced-colors mode still draws edges), 18px panel radius and 14px control radius, rounded system fonts (`ui-rounded` first, so iPhone and iPad get SF Pro Rounded; no web font is downloaded), 16px gaps. Error, warning and info differ by hue and by shape: a banner has a 4px left edge in its state's line color, and badges and status pills keep their text.
- **Other styles (TASK-35.2).** The household picks one in Settings, Display, Look (the `style` display setting, section 6); `HouseholdProvider` sets `data-style` on `<html>` when the settings load and whenever they change, and removes it when it unmounts, so sign-out and the login screen show soft. On a household switch the previous household's attribute stays until the new household's settings arrive, so the loading line keeps the old look instead of flashing soft (TASK-43). If those settings fail to load, the attribute is removed and the error screen (with Try again) shows soft, as a failed first load does, since the new household's look is unknown; a failed reference load with the settings known keeps the household's look. Each changes tokens only, and the states keep their hue families:
  - **Playful:** sunnier background and tint, a violet accent (`#6447b8`, not orange, so it never reads as error or warning), 24px panels, pill-shaped buttons and nav links (`--radius-control` 999px; inputs keep 16px through `--radius-field`), slightly larger shadows, 800-weight headings.
  - **Calm:** cool grey-green background and panels, a teal-grey accent (`#2d6a6e`), lower-saturation state backgrounds in the same hues, 16px panels and 12px controls, faint shadows.
  - **Plain:** close to the look before TASK-35: the plain system font stack, white panels with 1px `--line` borders and no shadows, 12px panels and 10px controls, today's green accent (`#2f7d4f`), 12px gaps and tighter padding.
  `web/src/session.tsx` exports `STYLE_IDS`, the list Settings offers; `styles.test.ts` fails if the `:root[data-style]` blocks are not exactly those ids minus soft, and every style must pass the checks below.
- **Kid mode keeps its own look.** Its child-facing colors (cards, glass, shadows, text, the per-interest theme colors set from `kid/themes.ts` or the child's pastel scheme, 10 Colors) are tokens on `.kid` and the `[data-kid-colors]` blocks that no style changes, and kid mode uses the rounded font on its own. `.kid` sets its own text color and font and re-declares the heading tokens (`--font-heading`, `--heading-weight`), so neither inheritance from `:root` nor a shared element rule such as `h1` or `button` carries a style into the child's screens. Child-facing rules read only `.kid` tokens; the one exception is the no-speech status line under the play button, which the grown-up reads and which keeps the warning colors. The kid tokens `--kid-ink`, `--kid-muted` and `--kid-line` equal the soft style's `--ink`, `--muted` and `--line` as set in TASK-35.1 (not the darker pre-35.1 values), on purpose, so kid mode matches the default look without following a style (TASK-43). Only the parent-facing parts read the shared tokens: the score buttons (ok, warn, info), the parent zone and parent cards (`--glass`, and they set `color: var(--ink)` again), the gate (`--panel`, `--scrim`) and the hold fill (`--accent`). Those parent-facing cards inside kid mode (the gate, the scoring-tips card, parent details) keep the kid font and heading tokens on purpose, so a style changes their colors and shapes but not their `--font-body`, `--font-heading` or `--heading-weight`.
- **Shared layout (TASK-43).** A fieldset's legend is the panel's first line, inside the panel (floated full width and cleared by what follows), not a label on its top edge, in every style. The parent nav row wraps onto a second line on a phone instead of scrolling sideways, so no link is clipped at 390 px. The Approved goal status pill uses the ok state colors (`--ok-bg`, `--ok-ink`) in every style, so it never sits on the accent tint.
- **Checkboxes and radios (TASK-83).** One rule sizes every `input[type="checkbox"]` and `input[type="radio"]` as a control: 24px square, no field padding or 44px minimum height, `accent-color: var(--accent)`; the whole row stays the tap target. Each one sits in a `label.check` row (or `label.word-pick` for word cards), beside its text, never above it; `web/src/check-rows.test.ts` checks the rule and scans every component for a checkbox or radio outside such a row.
- **Disabled buttons (TASK-88).** A disabled button (`disabled` or `aria-disabled`, every variant: plain, primary, secondary, danger, small and the score buttons, and `.button` links) is drawn by one state rule with the tokens `--disabled-bg` (a neutral fill, `var(--neutral-bg)`), `--disabled-ink` (a grey label, `var(--muted)`) and `--disabled-line` (a dashed edge, `var(--field-line)`), never with opacity, so the label stays readable (at least 4.5:1 on its fill and on `--bg`, `--panel` and `--panel-tint` in every style) while the dashed edge (at least 3:1 on the fill in every style; plain's `--field-line` is `#808a7d` for this) and grey label still say it is unavailable. A disabled link button keeps no fill and no edge. Child-facing kid buttons are never disabled, so the kid themes never meet this state; the parent-facing buttons in kid mode use the shared tokens.
- **Checks.** `web/src/styles.test.ts` parses the stylesheet and, for every style block, checks WCAG AA contrast for a table of token pairs (text 4.5:1, non-text 3:1 for field edges, focus ring, secondary button edge and state lines), that `--tap` is 44px and set only on `:root`, that error, warning and info backgrounds are at least 40 degrees apart in hue and the accent at least 30 from error and warning, the no-literals rule, that a `:root[data-style]` block holds only token overrides, and that every `var()` a rule reads is a declared token. For kid mode it lists every child-facing element (tag and classes), works out the declarations that win the cascade for each (shared element rules included), and fails if any of them reads a token a style could override; it also fails if kid mode renders a class it has not classified as child-facing or parent-facing.

### 3.3 Forms (TASK-49)

A parent form whose submit needs more input says what is missing instead of only greying the button.

- **Held back, not disabled.** While a field blocks it, the submit button is `aria-disabled`: it looks disabled but can still be focused and tapped. Real `disabled` is kept for a request in flight, which never shows field messages. A button stays plainly disabled for a reason that is not a field and that the screen already explains (the LLM not set up on the paste screen).
- **When messages show.** Nothing is flagged on first load. Trying to submit (the button, or Enter in a field) or focusing the held-back button shows a short message under each blocking field and highlights it; a submit attempt also moves focus to the first one. A message goes as soon as its field is filled, and once nothing blocks the form starts quiet again (a form cleared after a save is not flagged).
- **Tied to the field.** An input, select or textarea gets `aria-invalid` and `aria-describedby` naming its message. A list or picker that blocks as a whole (ticked patterns, a word's sounds, a goal's targets) gets `aria-describedby` and the `field-invalid` highlight, since ARIA does not allow `aria-invalid` on a group. Messages come from the text dictionary (`parent.fieldHint.*`; the ones naming a term are in both term sets).
- **Examples are not placeholders.** An example value is a visible line after the field (`Example: cookie`), tied with `aria-describedby`, and the input starts empty, so an example never reads as a filled-in value. The mix-up quick-add has a one-line explainer above its pair of fields.
- **Where.** `web/src/fieldHints.tsx` (`useFieldHints`, `ExampleHint`) is used by the mix-up quick-add, pattern analysis (Make a goal), paste goals (Check, Send), goal from lists (Make a draft), goal review (Approve), household words (Find the sounds, Add the word, Save the sounds), the household delete (password), typed check words, and the approach switch (archive confirmation).

## 4. Engine overview

```mermaid
flowchart TD
    REF[["Reference data<br/>phonemes, processes,<br/>approaches, words, carriers"]]
    PROF["Child profile<br/>age, interests, settings,<br/>approach"]

    subgraph GoalSources["Goal sources"]
        G1["Pick from lists"]
        G2["Paste SLP goals"]
        G3["Confusion log"]
        G4["Intelligibility"]
    end

    LLMS["LLM proposal<br/>(IDs from reference only)"]
    REVIEW{"Parent reviews<br/>and approves"}
    FLAGS["Age-norm flags<br/>(deterministic)"]
    TGT["Targets<br/>pattern / sound / sound+position<br/>+ level + word list"]
    SCHED["Scheduler<br/>(chosen by approach)"]
    PLAN["Session plan<br/>targets, activity mix,<br/>attempt count"]
    ACT["Activity round builders<br/>minimal_pairs, say_it, listening"]
    UI["Kid UI + parent scoring"]
    LOG[("Attempt log")]
    SUG["Suggestions<br/>level up, rotate, resolved"]

    G1 --> REVIEW
    G2 --> LLMS
    G3 --> LLMS
    G4 --> LLMS
    REF --> LLMS
    LLMS --> REVIEW
    REF --> FLAGS
    PROF --> FLAGS
    FLAGS --> REVIEW
    REVIEW -->|approved| TGT
    TGT --> SCHED
    PROF --> SCHED
    SCHED --> PLAN --> ACT
    REF --> ACT
    ACT --> UI --> LOG
    LOG --> SCHED
    SCHED --> SUG -->|parent approves| TGT
```

## 5. Reference data

All reference data lives in `content/` as YAML, is versioned in git, and is validated by Pydantic at startup. Startup fails loudly on any invalid file or broken cross-reference. Per-child changes are stored in the database as overrides; base files are never edited for one child.

Every clinical entry carries a `source` (citation) and a `review` block so the app can show which values the SLP has checked.

Names parents see come in two forms (TASK-34.2): the clinical `name` and an everyday `plain_name`, which parent mode shows by default (the household's `terms` display setting, section 6, switches to the clinical one; 3.1). Processes and approaches require `plain_name` and may add `plain_description`, which falls back to `description`. Processes also require `plain_heard`, what a parent would hear with one example, the error-type label on the "What did you hear?" panel in everyday words (10, TASK-34.3); consonants require `plain_name` ("k", "sh", "th (as in thin)"); vowels may leave it out and show as /ipa/. A missing or empty required plain form fails validation at startup like any other broken entry. Stored ids, the engine, schedulers, LLM prompts (16) and evals use only the ids and clinical names. `ReviewRef` (the `{id, name, plain_name, review_status}` inside children, goals, targets and recording needs) carries both forms, and `make export-reference` shows both. Parent mode shows the review labels only when the household's `show_review_badges` display setting is on (section 6); it is off by default.

```python
class Review(BaseModel):
    status: Literal["unreviewed", "reviewed", "changed"]
    reviewer: str | None = None        # role, not a personal name (e.g. "child's SLP")
    date: date | None = None
    note: str | None = None
```

### 5.1 Phonemes and developmental norms

Ages of mastery are based on published norms (Crowe & McLeod 2020 cross-study summary) and grouped by Shriberg's Early, Middle and Late 8. The numeric ages are filled in from the sources during stage 1 and checked by the SLP; they are not invented.

Shriberg groupings: Early 8 /m b j n w d p h/, Middle 8 /t ŋ k ɡ f v tʃ dʒ/, Late 8 /ʃ θ s z ð l ɹ ʒ/.

```python
class Phoneme(BaseModel):
    id: str                    # "k", "sh", "th_voiceless", "iy"
    ipa: str                   # "k", "ʃ", "θ", "i"
    plain_name: str | None     # "k", "sh", "th (as in thin)"; required for consonants, vowels show /ipa/
    kind: Literal["consonant", "vowel"]
    place: Place | None        # consonants: bilabial, alveolar, velar, ...
    manner: Manner | None      # consonants: stop, fricative, affricate, nasal, liquid, glide
    voiced: bool
    shriberg: Literal["early", "middle", "late"] | None   # consonants only
    mastery_age_months: int | None                         # consonants only; vowels carry no norm
    source: str
    review: Review
```

Vowels are in `phonemes.yaml` too, because word transcriptions are lists of phoneme IDs and the cross-file check must resolve every one. They carry no norms and are never targets in stage 1.

Vocalic r (`er`, `axr`, as in bird and tiger) counts as the /r/ sound for target word selection and position detection, though as a vowel it carries no norm. Its position is taken from the whole word: initial when the word starts with it (earth), final when it ends the word (tiger, her), medial otherwise (bird, turtle); it is never in a cluster.

### 5.2 Phonological processes

Initial list: final consonant deletion, initial consonant deletion, velar fronting, backing, stopping, cluster reduction, gliding, weak syllable deletion, deaffrication, consonant harmony (assimilation), vocalization, prevocalic voicing, devoicing. Each has a typical age of elimination from the cited source, or null with a review note when none can be sourced.

```python
class Substitution(BaseModel):
    from_: str = Field(alias="from")       # phoneme id, or a class like "velar"
    to: str | None                         # None = deletion
    positions: list[Position] | None = None
    in_cluster: bool | None = None         # True: clusters only; False: singletons only; None (absent): either

class Process(BaseModel):
    id: str                                # "fronting"
    name: str                              # clinical: "Velar fronting"
    plain_name: str                        # everyday: "Saying t for k and d for g"
    plain_heard: str                       # what a parent hears: "Says t for k or d for g (tat for cat)"
    description: str                       # parent-friendly
    plain_description: str | None = None   # falls back to description
    examples: list[Example]                # {target: "key", produced: "tea"}
    elimination_age_months: int | None     # None = no sourced age (e.g. an atypical process); review.note says why
    substitutions: list[Substitution]      # drives pair derivation, error typing, log analysis
    source: str
    review: Review
```

### 5.3 Treatment approaches

```python
class Approach(BaseModel):
    id: str                                # "traditional", "minimal_pairs", "cycles"
    name: str                              # clinical: "Minimal pairs"
    plain_name: str                        # everyday: "Word pairs (key and tea)"
    description: str
    plain_description: str | None = None   # falls back to description
    activities: list[str]                  # activity ids allowed
    session_template: list[str]            # ordered activity ids per session
    target_kinds: list[TargetKind]         # which target kinds it works with
    scheduler: SchedulerRef                # {id, config}; config validated by Scheduler.Config
    source: str
    review: Review
```

```yaml
- id: traditional
  activities: [say_it, listening]
  session_template: [say_it]
  scheduler: { id: accuracy, config: { threshold: 0.8, window_attempts: 20, step_back_threshold: 0.3, close_weight: 0.5 } }

- id: minimal_pairs
  activities: [minimal_pairs, listening]
  session_template: [listening, minimal_pairs]
  scheduler: { id: accuracy, config: { threshold: 0.8, window_attempts: 20, step_back_threshold: 0.3, close_weight: 0.5 } }

- id: cycles
  activities: [listening, say_it]
  session_template: [listening, say_it, listening]   # bombardment at start and end
  scheduler: { id: time_based, config: { rotate_every_sessions: 3, probe_attempts: 5, resolved_threshold: 0.8 } }
```

Config values above are starting defaults to confirm with the SLP. Each scheduler's `Config` (in `app/engine/schedulers/`) validates its approaches' configs when the reference data loads, through the scheduler registry; an unknown id or key stops startup. `time_based` also takes `close_weight` (default 0.5) for its probe.

### 5.4 Word bank

Every word carries a syllabified IPA transcription. Targets, positions and minimal pairs are computed from it, so nothing is hand-tagged.

```python
class Word(BaseModel):
    id: str                         # "key"
    word: str
    ipa: list[list[str]]            # [["k", "i"]]; syllables → phoneme ids
    picture_key: str                # resolved by the picture provider
    audio_key: str | None = None    # seed-shipped model, if any; parent recordings live in WORD_RECORDING
    min_age_months: int | None = None
    categories: list[str] = []      # "animals", "food", "vehicles": for interest theming
    source: Literal["seed", "household"]
```

- **Seed bank:** 150 to 300 picturable words from typical early vocabulary, transcribed from CMUdict (BSD license, US English) and hand-checked.
- **Household words:** parents can add words in the UI (a pet's name, a favorite toy). IPA comes from CMUdict automatically, with an LLM or manual fallback for words not in the dictionary. Stored in the database, scoped to the household, with the same `categories`, `min_age_months` and `picture_key` as seed words so theming and pair derivation treat both alike. How it works (TASK-15):
  - **Routes** (all household-scoped, 404 across households): `GET /api/households/{household_id}/household-words` lists the live words oldest first (`id`, `word_id` = `hw:<id>`, `word`, `ipa`, `ipa_source`, `categories`, `min_age_months`, `picture_key`, resolved `picture`); `POST .../household-words/transcription {word}` previews where the sounds come from and saves nothing; `POST .../household-words {word, ipa?, categories, min_age_months, picture_key}` adds one (201); `PATCH .../household-words/{household_word_id}` changes `ipa`, `categories`, `min_age_months` or `picture_key` (only the fields sent; `min_age_months: null` clears it); `DELETE` on the same path removes it (204). The spelling can't be edited: delete the word and add it again.
  - **Spelling:** letters of any script, with single spaces, hyphens or apostrophes between them, at most 40 characters (422 `household_word_spelling`). Spaces are collapsed and the parent's case is kept ("Biscuit"). Categories are trimmed, lower-cased and de-duplicated (at most 10); `min_age_months` is 1 to 216 or null.
  - **Resolution order** (the preview, and saving without `ipa`): (1) the bank: a seed word or a live household word whose spelling normalises the same (lower case, punctuation dropped, as the confusion log normalises, 12) is a duplicate, refused with 409 `household_word_duplicate` (`word` = that word's id), never a second entry; (2) the CMUdict file at `CMUDICT_PATH` when it is readable (a phrase word by word, every word known; an unreadable path is the warning of 12 and falls through); (3) the LLM task `transcription` (16) when the LLM is configured and `LLM_API_KEY` is set, and none of the household's redactors (each child's name and nicknames, and the redaction list, 16) changes the word: a private word is never sent; (4) manual. The preview answers `{word, route, ipa, confirmed}`: `route` is `dictionary` (confirmed), `assistant` (a suggestion for the parent to check, not confirmed) or `manual` (`ipa` null). A missing key, a missing model, a provider failure or replies that never validate all fall through to manual quietly (logged as a warning), never an error. Saving without `ipa` takes the dictionary's transcription, or answers 422 `household_word_needs_sounds` when the dictionary lacks the word, so an assistant suggestion is only ever stored after the parent has seen it.
  - **Checks on every transcription**, whatever produced it (the parent's, the LLM's reply, a dictionary line): at least one syllable (422 `transcription_empty`), only phoneme ids from `phonemes.yaml` (422 `transcription_unknown_phoneme` with `phoneme_id`), and exactly one vowel per syllable, as the seed bank and the CMUdict syllabifier have it (422 `transcription_syllable_vowel` with the 1-based `syllable`). The stored `ipa_source` is `dictionary` when the transcription equals the dictionary's for that word, otherwise `parent` (an assistant suggestion the parent kept, or sounds they picked).
  - **Manual picker:** the parent enters the sounds from the phoneme list, syllable by syllable: a sound goes into the current syllable, a syllable break starts the next one, and any sound can be taken out. Vowels are listed with an example word ("ee (see)"; clinical "/i/ (see)"), consonants as in every sound list. The same picker corrects a saved word's sounds. Save is held back until every syllable has exactly one vowel (3.3).
  - **Pictures:** `picture_key` is an emoji key (`emoji:🐶`, 422 `bad_picture_key` otherwise) or empty; a photo is uploaded through the picture route with the word's id (`PUT /api/households/{household_id}/pictures/hw:<id>`, 17). A word with neither is unpicturable: it is left out of word lists and pairs and listed with the seed words that need a picture (17).
  - **Delete rule:** refused with 409 `household_word_in_use` (`targets`, `drafts`) while an active target's word list or a draft goal names the word, so practice never loses a word silently; the parent edits the draft's words or puts the target away first. Otherwise its uploaded picture and recordings are deleted, and the row too when nothing else names it. When history does (attempts, a mastered or archived target, a goal), the row is kept with `deleted_at` so the `hw:` id stays valid for history, the startup check (6) and late attempt batches; it leaves the bank, the list and every new word list, and the spelling is free to add again (a new id). A target reactivated later just plays without it.
  - **Screen:** a panel on the words page (Your own words; Household words in clinical terms) with the add form (word, Find the sounds, the route line: "from the dictionary", "suggested by the assistant: check them", "enter the sounds"; topics, youngest age; a Picture group with an emoji or a photo, saying a word without a picture can't appear in pictured practice yet), then each word with its sounds, where they came from, its topics and, when it has no picture, a note that it can't appear in pictured practice yet with an Add picture upload, Change the sounds and Delete (after a confirm). Adding, changing or deleting reloads the page's word lists. **Fewer decisions (TASK-69):** a dictionary hit shows its sounds in one line with Change the sounds, which opens the picker; the assistant's suggestion and manual entry open the picker straight away. In the picker, each beat (syllable) with sounds but no vowel or more than one is outlined and named under the picker ("Beat 2 has 2 vowel sounds. Each beat needs exactly one."), and Save stays disabled until every beat has one. A photo chosen in the form is uploaded through the picture route (17) right after the word is saved; if that upload fails the word stays added without a picture and the error is shown. After saving, a status line says the word is added and, without a picture, that it can't appear in pictured practice until one is added in its row.
- **Carriers:** phrase and sentence levels use templates from `carriers.yaml` ("I see a ___", "My ___ is big"), filtered so the carrier itself doesn't contain sounds that compete with the target.

### 5.5 Minimal pairs

```python
class PairSet(BaseModel):
    id: str
    word_a: str
    word_b: str
    contrast: Contrast            # {from: "k", to: "t"}; to = None for a deletion pair
    position: Position
    in_cluster: bool = False
    process_id: str | None
    source: Literal["derived", "manual"]
```

Derived pairs: two words whose transcriptions are one edit apart (one substitution, or one insertion or deletion), at a known position, where that edit matches a process substitution. Substitutions give swap pairs (fronting: key/tea, goat/dote); deletions give presence/absence pairs (final consonant deletion: boat/bow; cluster reduction: snow/no). A substitution whose `from` is a class like `velar` is expanded to its member phonemes by place or manner before matching. Hand-authored pairs in `pairs.yaml` override or add to them. Both words must have a resolved picture; a pair whose words lack one is listed in the parent UI as "needs a picture" rather than used.

### 5.6 Age defaults

```yaml
# content/age_defaults.yaml (editable; copied into the child's settings at creation)
- max_age_months: 47        # under 4
  session_minutes: [3, 5]
  attempt_goal: [10, 20]
  show_text: false
  reward_every: 3
  visual_complexity: simple
  listening_items: 6        # words per listening slot (9.3)
- max_age_months: 59        # 4 to 5
  session_minutes: [5, 10]
  attempt_goal: [20, 40]
  show_text: false
  reward_every: 5
  visual_complexity: game
  listening_items: 8
- max_age_months: null      # 5 and up
  session_minutes: [10, 15]
  attempt_goal: [30, 50]
  show_text: optional
  reward_every: 8
  visual_complexity: game
  listening_items: 10
```

`listening_items` is the number of words each listening slot of a session plays (9.3); like the other settings it is copied into the child's settings and editable per child. Settings stored before it existed have no key: a child on age-default settings gets its band's value the next time the child is read (no band-move notice, since the band is unchanged), and a child with custom settings reads as 8.

## 6. Data model

```mermaid
erDiagram
    HOUSEHOLD ||--o{ MEMBERSHIP : has
    USER ||--o{ MEMBERSHIP : has
    HOUSEHOLD ||--o{ CHILD : has
    HOUSEHOLD ||--o{ HOUSEHOLD_WORD : owns
    HOUSEHOLD ||--o{ WORD_RECORDING : owns
    HOUSEHOLD ||--o{ MEDIA_FILE : owns
    HOUSEHOLD ||--o{ PICTURE_UPLOAD : owns
    HOUSEHOLD ||--o{ REDACTION_TERM : owns
    HOUSEHOLD ||--o{ AUDIT_EVENT : logs
    USER ||--o{ AUTH_SESSION : has
    CHILD ||--o{ GOAL : has
    GOAL ||--o{ TARGET : produces
    TARGET ||--o{ TARGET_WORD : uses
    TARGET ||--o{ LEVEL_CHANGE : records
    CHILD ||--o{ SESSION : has
    SESSION ||--o{ ATTEMPT : contains
    TARGET ||--o{ ATTEMPT : scored_for
    CHILD ||--o{ CONFUSION_ENTRY : logs
    CHILD ||--o{ MEDIA_FILE : "attempt recordings"
    CHILD ||--o{ CONFUSION_ANALYSIS : has
    CHILD ||--o{ INTELLIGIBILITY_PROBE : has
    INTELLIGIBILITY_PROBE ||--o{ PROBE_RATING : rated_by
    CHILD ||--o{ SUGGESTION : receives

    HOUSEHOLD {
        int id PK
        string name
        json settings
        json display_settings
    }
    USER {
        int id PK
        string email
        string password_hash
        bool intro_seen
    }
    MEMBERSHIP {
        int user_id FK
        int household_id FK
        string role
    }
    CHILD {
        int id PK
        int household_id FK
        string name
        json nicknames
        date dob
        json interests
        string approach_id
        json settings
        string settings_source
        string settings_band
        string settings_moved_from "nullable"
        json scheduler_state
        bool auto_assist
        string kid_colors
    }
    HOUSEHOLD_WORD {
        int id PK
        int household_id FK
        string word
        json ipa
        string ipa_source
        string picture_key
        json categories
        int min_age_months
        datetime deleted_at
    }
    WORD_RECORDING {
        int id PK
        int household_id FK
        string word_id
        string recording_key
        datetime created_at
    }
    GOAL {
        int id PK
        int child_id FK
        string source
        text input_text
        json proposal
        string status
        datetime created_at
        datetime approved_at
    }
    TARGET {
        int id PK
        int child_id FK
        int goal_id FK
        string kind
        string process_id
        string phoneme_id
        string position
        bool in_cluster "nullable"
        string level
        string status
        json scheduler_state
    }
    TARGET_WORD {
        int target_id FK
        string word_id
        string role
        string pair_set_id
    }
    SESSION {
        int id PK
        int child_id FK
        datetime started_at
        datetime ended_at
        json plan
    }
    ATTEMPT {
        int id PK
        string client_id UK
        int session_id FK
        int target_id FK
        string word_id
        string activity_id
        string level
        string heard_word_id
        string result
        string error_process_id
        string scorer
        json auto_suggestion
        string recording_key
        datetime created_at
    }
    LEVEL_CHANGE {
        int id PK
        int target_id FK
        string from_level
        string to_level
        string from_status "nullable"
        string to_status "nullable"
        string reason
        datetime at
    }
    CONFUSION_ENTRY {
        int id PK
        int child_id FK
        string meant
        string heard
        string audio_key
        datetime created_at
    }
    CONFUSION_ANALYSIS {
        int id PK
        int child_id FK
        json entry_ids
        json result
        datetime created_at
    }
    INTELLIGIBILITY_PROBE {
        int id PK
        int child_id FK
        string kind
        string recording_key
        json items
        string rater_token
        datetime rater_token_expires
        datetime recorded_at
    }
    PROBE_RATING {
        int id PK
        int probe_id FK
        string rater_relation
        int words_total
        int words_understood
        json items
        datetime rated_at
    }
    AUTH_SESSION {
        string id PK "sha256 of the cookie token"
        int user_id FK
        datetime created_at
        datetime expires_at
    }
    MEDIA_FILE {
        string key PK
        int household_id FK
        string kind
        string content_type
        int size
        datetime created_at
        int child_id FK
    }
    PICTURE_UPLOAD {
        int id PK
        int household_id FK
        string word_id
        string media_key FK
        datetime created_at
    }
    REDACTION_TERM {
        int id PK
        int household_id FK
        string kind
        string text
    }
    SUGGESTION {
        int id PK
        int child_id FK
        int target_id FK
        string kind
        json detail
        string status
        datetime created_at
        datetime resolved_at
    }
```

Notes:

- Reference IDs (`phoneme_id`, `process_id`, `word_id`, `approach_id`, `activity_id`) are strings pointing into YAML, so they can't be database foreign keys. A startup check reports rows that point at IDs no longer in the reference data. `word_id` can also point at a household word (`hw:<id>`), and `WORD_RECORDING.word_id` (and the `word_id` of attempts on it) at an isolation or syllable model (`model:<level>:<phoneme_id>:<label>`); the startup check accepts both forms, checking `hw:` ids against the household's words and the phoneme in `model:` ids against the reference data.
- `Attempt.client_id` is a UUID generated on the client and unique, so a batch retried after a timeout never double-logs.
- Every media row (`WORD_RECORDING`, uploads, attempt recordings, probes) records its owning household and is served only through the media endpoint in section 18, never from a path under `media/`.
- `Literal` fields use SQLAlchemy `Enum(native_enum=False)` so Alembic handles them.
- `HOUSEHOLD_WORD.ipa_source` is `dictionary` or `parent` (5.4; rows from before 1.37 read as `parent`); `picture_key` is an `emoji:` key or empty; `deleted_at` is set on a deleted word that history still names, which keeps its `hw:` id valid and keeps it out of the bank (5.4 delete rule).
- Support tables: `AUTH_SESSION` holds server-side logins (section 18), keyed by the SHA-256 of the random cookie token. `MEDIA_FILE` lists every stored file with its owning household and sniffed content type, and for an attempt recording the child whose session it came through (`child_id`, null for every other kind; migration `e2b6c8d4f1a3` fills it from the attempt that names the recording); the media endpoint serves only keys listed there, from `media/<household_id>/<key>`. `PICTURE_UPLOAD` maps a household's uploaded picture to a word id, so it resolves before the word's own picture key (section 17).
- `Child.settings` holds the child's copy of the age-band settings (5.6): `session_minutes`, `attempt_goal`, `show_text`, `reward_every`, `visual_complexity` and `listening_items` (TASK-11; a stored object without it reads as 8).
- `Child.settings_band` names the age band (`to_47`, `to_59`, `open`) the settings were last copied from or offered for; it is a band label, not an age. When the child's current band differs, `age_default` settings move to the new band and `custom` settings get an offer (section 7). `Child.settings_moved_from` holds the band an automatic move came from until the parent acknowledges it, so the UI can say the settings changed.
- `Child.auto_assist` (TASK-20) is the child's auto-assist opt-in (15), default false; a column of its own, not a key of `Child.settings`, so an age-band move or offer never changes it and turning it on or off never makes the settings custom. `Attempt.auto_suggestion` is null, or the assessor's suggestion for that attempt: `{provider, result, score, phonemes, created_at}` (`result` correct/close/not_yet, `score` 0 to 100, `phonemes` a list of `{phoneme_id, score}`, possibly empty); it is never written over, and `Attempt.result` stays the parent's tap. Attempts that auto-assist assessed keep `scorer: parent`; `auto` stays unused.
- `Child.record_attempts` (TASK-36) says whether the child's tries may be recorded (18), default true (migration `f5a1c7e3d9b2` sets it on for existing children); a column like `auto_assist`, not a key of `Child.settings`, because an age-band move rebuilds the settings from the band and would turn it back on.
- `Child.kid_colors` (TASK-51) is kid mode's color scheme, picked by the parent (10, Colors): `theme` (default; the colors of the child's interest theme) or one of the pastel schemes `blue`, `pink`, `mint`, `lavender`, `sunny`, `peach`. Migration `b4d9e2a7c6f1` sets `theme` for existing children, so their kid mode looks as before. A plain string column like `record_attempts`, not a key of `Child.settings`, so a band move never changes it and picking one never makes the settings custom. `ChildOut` reads a stored value this release doesn't know as `theme`; `PATCH /api/children/{child_id}` refuses an unknown value (422). It is in the child and household exports with the rest of the child row (18).
- `AUDIT_EVENT` (TASK-36, 18) records who exported or deleted what, and when: `household_id`, `user_id`, `action` (`export_child`, `export_household`, `delete_child`, `delete_household`, `retention_change`), `target_id` (the child for a child action, else the household), `detail` (a retention change's new window, else null) and `created_at`. No content. `household_id` and `user_id` are plain integers, not foreign keys, so a household delete's own event outlives the household; the arrow in the diagram is logical. Because the log keeps these ids after their rows are gone, `household`, `user` and `child` ids are never reused (SQLite `AUTOINCREMENT`, migration `a8c2e4f6b1d3`, which also raises each table's sequence past the ids existing events name): a new household never inherits a deleted household's events, and a new child or login is never named on events about a deleted one.
- `Household.settings` holds household settings that are not display preferences: today only `recording_retention` (17, TASK-22); `{}` reads as every default. It stays as the home for later household settings that are not display preferences (an untyped JSON object, read with a default per key, so a new key needs no migration); display preferences go in `display_settings` (TASK-43).
- `User.intro_seen` (TASK-50, default false): this login has finished or skipped the app intro (18). Per user, not per household or device, so it shows once per person and never again on another device or after signing out. Read in `GET /api/auth/me` (and the login answer) and changed by `PATCH /api/auth/me` with `{intro_seen}`, which refuses any other field (422). Migration `b9d4e6a2c8f1` adds it as false for existing logins, so each sees the intro once.
- `Household.display_settings` holds the household's parent-mode display preferences as one typed object (`DisplaySettings`), read and changed through `GET`/`PATCH /api/households/{id}/display-settings` and edited on the parent Settings screen. They are per household, not per device, so they follow the parent across devices, and the app reads them once after sign-in and applies a change at once. A key missing from the stored JSON reads as its default, so existing households get the default and a new key needs no data migration; a PATCH changes only the keys sent and refuses unknown keys. Keys today: `show_review_badges` (default false): the Unreviewed and SLP changed labels on reference data (section 5); `terms` (`"plain"` or `"clinical"`, default `"plain"`): everyday words or clinical terms for reference names, levels, kinds and other term-bearing wording in parent mode (3.1, 5); display only, stored ids and everything the server does stay clinical; `walkthrough` (default true): the getting-started tips (TASK-32), the lines that say why a step is needed under the next-step prompts (child page: check and approve the newest draft whenever the child has one, even beside an approved goal (TASK-52), else make a goal while none is approved; goal review: start practice, on an approved goal), plus one-time tips such as the kid-mode scoring card. The prompts' titles and links always show and go away once their step is done; every tip has a Hide tips link that saves `walkthrough: false`, and Settings has a Show getting-started tips checkbox; `walkthrough_seen` (list of step ids, default empty, only `"scoring"` today): one-time tips already seen. A PATCH replaces the whole list and refuses an unknown step id (422); a stored id this version doesn't know is dropped on read; a repeated id is stored once. Turning tips on from Settings sends `{walkthrough: true, walkthrough_seen: []}`, so the one-time tips show again; `style` (`"soft"`, `"playful"`, `"calm"` or `"plain"`, default `"soft"`, TASK-35.2): the parent UI's look (3.2), picked from four radios under Look in Settings; a stored value this version doesn't know reads as `"soft"`, and a PATCH refuses an unknown value or null (422). Kid mode's child-facing look never changes with it. Later display preferences join this object.
- `CONFUSION_ANALYSIS.entry_ids` are the entries the run read (entries deleted later stay named; reads report `new_entries` and `removed_entries` against the current log). `result` holds the per-entry labels, `unmapped_words`, `inconsistent_words`, the threshold used (`min_heard_forms`) and `mention_to_slp` (`{text, code, params}` or null). The ranked `processes` and `substitutions` are not stored: every read counts them from the labels (12); rows stored before 1.54 still hold a copy, which reads ignore. A run whose `mention_to_slp` is set also stores it as a `SUGGESTION` of that kind (12, TASK-13), so it shows with the scheduler's suggestions. Target suggestions are not stored: they are recomputed for the child's current approach on every read (12).
- `INTELLIGIBILITY_PROBE.kind` is `naming` or `free_speech`; `items` is a list of `{word_id, word}` (`word_id` a seed word id for picture naming, null for a typed free-talk word); `recording_key` is a `MEDIA_FILE` key of kind `probe` in the child's household, or null until recorded; `recorded_at` is when the probe was created, then when its recording was last replaced; `rater_token` (unique, `secrets.token_urlsafe(32)`, stored as issued so the parent can see the link again) and `rater_token_expires` are null when there is no link (13, 18). `PROBE_RATING.items` is a list of `{word, understood, heard}` in the probe's item order (`heard` is the rater's transcription, up to 80 characters, or null); `rater_relation` is 1 to 40 characters and there is no name column; `words_total` and `words_understood` are kept in step with `items`, but every read counts from `items` (13). Deleting a probe deletes its ratings and recording; deleting the child deletes its probes. No migration was needed for TASK-16: the tables and the `probe` media kind were in the first schema.
- `CONFUSION_ENTRY.meant` and `heard` are what the parent typed, trimmed, 1 to 80 characters; `audio_key` is a `MEDIA_FILE` key of kind `confusion_audio` in the child's household, or null; `created_at` is set by the server (12).
- `REDACTION_TERM` is the household's redaction list (section 16): `kind` is `slp`, `clinic`, `school`, `sibling` or `other`. `Child.nicknames` lists other names the child goes by; the redactor strips them with the name.
- `GOAL.proposal` holds the reviewed targets and word lists, `unmapped` (items the LLM couldn't map, each `{text, reason, code, params}`) and `suggested_approach_id` (the LLM's suggestion, never applied by itself) and `notes` (what the app changed in the LLM's proposal: a duplicate target merged, a level moved to one the approach runs; each `{text, code, params}`, 3.1; an intelligibility goal also has one `intelligibility_reason` note per proposed target, `{target, reason}`, which the review screen shows apart as why the app suggests it, 8); never age-norm flags. `GOAL.source` is `lists`, `slp_text`, `confusion` or `intelligibility`. `GOAL.input_text` for `slp_text` goals is the redacted text that was sent.
- `LevelChange.from_status`/`to_status` are set when a manual override or an approach change changes a target's status (mastered, archived); otherwise null.
- `LevelChange.reason`: `manual`, `approach_change`, `scheduler`.
- `Child.scheduler_state` and `Target.scheduler_state` belong to the child's scheduler (11): `{}` under the accuracy scheduler; under Cycles the child holds the rotation (`cycle`, `order`, `turn`, `sessions_in_turn`, `turn_number`, `turn_after_session_id`) and each target `turns_done` and its newest `probe` (`turn_number`, `cycle`, `accuracy`). An approach change resets both to `{}` (7).
- `SUGGESTION.detail` always holds `from_level` and `to_level`, null when there is none: `to_level` is null with `to_status: "mastered"` when the move is to mastered (a `level_up` at the top, every `resolved`), and both are null for `mention_to_slp`. Scheduler suggestions add `accuracy` and `attempts` (what it was judged on), `cycle` for `resolved`, and `session_id`, the session whose end raised it. A `mention_to_slp` has no target (`target_id` null) and holds `analysis_id` (the run that raised it), the run's `code`, `params` and `text` (the wording of 12), and `words`, the inconsistent meant words it was raised for (normalised, sorted). Rows start `open` with `created_at`; `resolved_at` is set when the row leaves `open`: `approved` or `dismissed` by the parent, or `stale`, closed by the app because the target changed since (11, TASK-13).
- Every child-scoped query goes through a dependency that checks household membership. A test suite asserts no endpoint returns another household's data.
- Values used in the schemas above:
  - `Level`: `isolation`, `syllable`, `word`, `phrase`, `sentence`
  - `Position`: `initial`, `medial`, `final`, by the word's vowels: consonants before the first vowel are initial, after the last vowel final, otherwise medial. Cluster membership is a separate `in_cluster` flag on targets and pair sets (a consonant next to another consonant in the same syllable), so /s/ in "stop" (initial, in a cluster) and /s/ in "sun" (initial, singleton) are distinct targets. On a target, `in_cluster` is nullable: true clusters only, false singletons only, null either (a whole-sound target such as /s/ anywhere).
  - `TargetWord.role`: `target` (a word to practice) or `contrast` (the other word of a pair set, with `pair_set_id`). Derived pair set ids are `derived:<process_id>:<word_a>:<word_b>`, stable across restarts.
  - `Target.status`: `active`, `mastered`, `archived`.
  - Isolation and syllable models (9.2) are `WORD_RECORDING` rows whose `word_id` is `model:<level>:<phoneme_id>:<label>` (e.g. `model:isolation:s:sss`); attempts on them log that id as `word_id`.
  - `TargetKind`: `pattern`, `sound`, `sound_position`
  - `Attempt.result`: `correct`, `close`, `not_yet`, or null for unscored activities (a listening exposure, 9.3); the attempt endpoint refuses null for a scored activity and a result for an unscored one. An exposure's `level` is the target's level and its `scorer` is null.
  - `Attempt.scorer`: `parent`, `auto`
  - `Goal.status`: `draft`, `approved`, `archived`
  - `Suggestion.kind`: `level_up`, `step_back`, `resolved`, `mention_to_slp`
  - `Suggestion.status`: `open`, `approved`, `dismissed`, `stale` (no migration: the column is a VARCHAR with no check constraint and the longest value is unchanged)

## 7. Child profiles

- Multiple children per household.
- Fields: name, date of birth, interests, goals, selected approach, settings, and the auto-assist opt-in (15; off by default, not an age-band setting).
- Adding a child never picks the approach silently (TASK-68): the approach select starts on the first approach in `approaches.yaml` (traditional), marked suggested, and a line asks the parent to check it, keep the suggested one if unsure, or choose the one their speech therapist uses, changeable later on the child page.
- Age is computed from date of birth every time it's needed; nothing stores an age.
- Settings start from the age band in `age_defaults.yaml` (`settings_source: age_default`). Editing any setting switches the child to `custom`. When a child crosses into a new age band, a profile still on age-default settings follows its band automatically, and the app tells the parent the settings moved (shown until acknowledged). A profile with custom settings is offered the new defaults, which are never applied silently; the parent applies or dismisses the offer.
- Interests drive the theme (colors, reward characters) and word preference within a target. The parent can swap the theme's colors for a pastel scheme in the child form (10, Colors); the stickers and words still follow the interests (a dinosaur fan gets dinosaur words first when there's a choice).
- Changing the approach keeps every target whose kind the new approach lists in `target_kinds`, at its current level, and resets its scheduler state. A kept target whose level the new approach can't run for it (no activity supports the level, or it is isolation or syllable with no recorded model, 9.2) moves to the nearest level it can run there (the next lower such level, else the next higher), so no target sits at a level it can't be practised at (section 9); the preview lists those targets with their old and new level. Targets of a kind the new approach doesn't support are shown to the parent and archived on confirmation: `POST /api/children/{child_id}/approach` answers 409 `approach_change_confirm` (with the count) and changes nothing until it is sent again with `archive_unsupported: true`; the child page also sends `unsupported_ids`, the targets its preview listed, and when the targets the switch would put away are no longer exactly those (a goal approved or a target put away in another tab since) the answer is 409 `approach_change_confirm` again with the new count and nothing changes, so the page shows the new preview to be confirmed (without `unsupported_ids`, as the previous shell sends, the switch uses the targets as they are then); `GET /api/children/{child_id}/approach-change?approach_id=` is the preview (kept, level moves, unsupported) and changes nothing. Each kept target gets a `LevelChange` with `reason = approach_change` so the history shows the switch (a moved one records its old and new level); kept targets keep their status, so a mastered target stays mastered, and a kept mastered target moves like an active one, so reactivating it later finds it at a level it can run. The child's scheduler state is reset too, so the next session plans with the new approach's scheduler from a fresh start, and practice from before the switch counts toward no window or probe after it (11). Choosing the approach the child already has changes nothing. On the child page the preview lists each kept target with its level (or its old and new level), and the targets put away; after the switch the targets and the suggestions panel reload (14).
- A target's kind must be one the child's approach lists in `target_kinds`: goals can't draft or approve other kinds, and an archived target can't be made active again under an approach that doesn't take its kind; a draft made under the previous approach is checked again at approval (422 `kind_not_in_approach`).
- The add and edit child form asks before leaving with unsaved edits (TASK-67, see Unsaved edits in section 8).
- **Child page layout (TASK-65).** `/parent/children/<id>` reads as a daily hub, top to bottom in one order for eye, keyboard and screen reader: the name with Start practice beside it, the age line, then a Quick actions row (Log a mix-up to the confusion log, Review drafts (N) while the child has draft goals, opening the goal when there is one and jumping to the goals section when there are several, See progress); the next-step panel and the suggestions panel (14) when they apply; What your child is practising (the targets); Practice setup; then goals, the mix-ups panel (12), how well others understand (13), the scoring helper (15), the data export and removal. Practice setup shows the approach and where the settings came from on one line, and the age-band notices above (settings moved, new defaults offered) stay visible there; the settings panel and the approach panel with its switch sit in a fold that starts closed. The quick actions wrap at phone width (375 px).

## 8. Goals

A child can have any combination of the four goal sources. Every goal becomes a set of **targets**, each with a level, a word list and (for minimal pairs) pair sets.

While a child has no approved goal and no draft, the child page's make-a-goal prompt (6, TASK-32.1) asks where the parent is starting from and offers three ways in, in plain words in both term sets, each a link with one line under it (TASK-68): written goals from a speech therapist (paste, source 2), a sound the parent already knows (pick from lists, source 1), or not sure yet (the confusion log, to note mix-ups first; its analysis can then suggest targets, source 3). The goals panel keeps its own Pick from lists and Paste SLP goals buttons.

1. **Pick from lists:** choose processes, sounds, or sound + position from the reference data. Word lists are built by the engine with no LLM. The common choice comes first: the sound picker (or the pattern picker, when the approach takes only patterns); what to practice, position, blends and starting level sit in a closed More specific options disclosure (open when regenerating a draft) with their usual defaults (sound, either, word level), so choosing a sound and adding it is enough. A recording warning for the chosen level shows outside the disclosure (TASK-68).
2. **Paste SLP goals:** paste evaluation, plan of care, IEP/IFSP or update text. The LLM maps it onto reference IDs.
3. **From the confusion log:** the analysis (section 12) proposes targets ranked by how much confusion each pattern causes. `POST /api/children/{child_id}/goals/from-confusion {process_ids, replaces_goal_id?}` turns chosen suggestions of the newest analysis into a draft at word level, in ranking order, through the same engine path as pasted SLP goals (word lists from the bank, merged duplicates and moved levels as notes, kinds the approach can't take as not mapped); a suggestion with no target for the approach is listed as not mapped with its reason. There is no second LLM call: the analysis already labelled the entries, so the draft has no suggested approach or LLM word suggestions. 409 `confusion_no_analysis` before any analysis, 422 `not_in_analysis` for a process the newest analysis didn't suggest. Regenerate on the review screen goes back to the confusion log page.
4. **Intelligibility:** the LLM proposes patterns that merge the most common words for this child, using confusion log data if any. `POST /api/children/{child_id}/goals/from-intelligibility {replaces_goal_id?}` (TASK-16) builds the input from the child's 12 newest rated probes (13): per word, how many ratings had it and how many missed it, with up to 3 heard forms and its IPA (bank, then CMUdict, else none); the 15 bank words the child has attempted most in practice (the most common words for this child, with IPA and attempt counts); the totals; the age in months; and the process ids of the newest confusion analysis, if any. Items, heard text and the practised words (household words included) go through the child's redactor and anything it changes is left out, so a practised household word that is the child's name, a nickname or a listed sibling never reaches the prompt. The new LLM task `intelligibility` (16) returns targets with a `reason` each, unmapped items and an optional suggested approach; the draft goes through the same engine path as pasted SLP goals (word lists from the bank, merges and level moves as notes, kinds the approach can't take as not mapped), and each target's reason is stored as an `intelligibility_reason` note. 409 `intelligibility_no_ratings` before any probe has a rating, with no LLM call; LLM failures store nothing and use the task's own codes (`intelligibility_llm_not_configured` and `intelligibility_llm_unavailable`, 503; `intelligibility_llm_invalid_reply`, 502). The intelligibility page offers it once a probe has a rating; Regenerate on the review screen goes back to that page with `?replaces=`.

For sources 2 and 4 the LLM proposes targets, positions, starting level, a suggested approach, and age-appropriate picturable word lists and pair sets (source 3 makes no second LLM call: the engine drafts from the analysis, see above). Everything goes into a `draft` goal for the parent to review, edit and approve. "Regenerate" makes a new draft from new or edited input; the old one is archived.

### Proposal flow

```mermaid
sequenceDiagram
    actor P as Parent
    participant UI as React UI
    participant API as FastAPI
    participant R as Redactor
    participant L as LLM (LiteLLM + instructor)
    participant E as Engine

    P->>UI: Paste SLP goal text
    UI->>API: POST /children/{id}/goals/redact {text}
    API->>R: Strip child's name, DOB, other identifiers
    R-->>API: Redacted text + age in months
    API-->>UI: Redacted text (nothing sent yet)
    P->>UI: Check and edit the redacted text
    UI->>API: POST /children/{id}/goals/from-slp-text {text, replaces_goal_id?}
    API->>R: Redact again (names typed back in)
    API->>L: Prompt + output schema (enums = reference IDs)
    L-->>API: Proposal JSON
    alt Fails validation
        API->>L: Retry with validation errors (max 2)
    end
    API->>E: Check IDs, build word lists from word bank,<br/>derive pair sets, compute age-norm flags
    E-->>API: Draft goal (targets, words, flags, unmapped items)
    API-->>UI: Draft goal
    UI->>P: Review screen: targets, levels, words,<br/>flags, items the LLM couldn't map
    P->>UI: Edit, then Approve
    UI->>API: POST /goals/{id}/approve
    API->>E: Create targets + scheduler state
```

### Rules

- **LLM output is restricted to reference IDs.** The output schema is built at runtime from the loaded reference data (`Literal[*phoneme_ids]` and so on). Anything the LLM can't map is shown to the parent as "not mapped" rather than dropped.
- **Age-norm flags are deterministic.** The engine compares the child's current age in months with `mastery_age_months` and `elimination_age_months`:
  - `typical_for_age`: the child is younger than the typical mastery or elimination age. Shown as information ("many 4-year-olds still do this").
  - `beyond_typical`: the child is older. Shown as "past the typical age".
  - A null `mastery_age_months` or `elimination_age_months` gives no flag.
  - They are never stored; the engine recomputes them whenever they're displayed, so they change as the child gets older.
- **Targets fit the child's approach.** A proposed target of a kind the child's approach doesn't practise is listed as not mapped, with the reason and the approaches that take it; a level the approach can't run moves to the nearest supported one (section 7). A duplicate target (same kind, ids, position and cluster limit, any level) is merged into the first. Each move and merge is listed in the draft's notes, so nothing from the SLP text changes silently.
- **Regenerate** (`replaces_goal_id` on either create route) archives the old draft only once the new one is saved, after re-checking that it is still a draft (409 if it was approved meanwhile); a failed LLM call changes nothing. Each goal keeps its own `source`.
- **Approve saves pending edits (TASK-54).** On the review screen, edits to a draft (levels, words, removed targets) stay on the page until saved. Save changes stores them without approving; Approve with unsaved edits first stores them through `PUT /api/goals/{id}/targets` and then approves, in one tap, so Approve is never disabled by pending edits (a hint under the buttons says approving saves them first). If the save fails, approve is not called: the goal stays a draft, the edits stay on screen and the error shows. If the save succeeds and approval is refused (a level that needs a recording, say), the edits stay saved and the error shows. With no edits, Approve only approves.
- **Unsaved edits are protected (TASK-67).** Leaving a page with unsaved edits asks first: the goal review screen with draft edits, paste SLP goals once text is pasted or changed from what it started with (or the checked text edited), and the add and edit child form once a field differs from what was saved. It asks for in-app links and buttons and for the browser's back and forward buttons (the page stays and the history is put back if the parent says no), and the browser's own prompt covers a close or reload. A page's own save, send or regenerate leaves without asking. On the review screen, Remove this target shows a Removed line with Undo for 8 seconds; Undo puts the target back in its place exactly as it was, unticked words included, and the draft counts as unsaved only if it already was or was edited since. The picture and recording links on the review screen carry `?goal=<id>` (a numeric id only, 18), and the Words & pictures page then shows Back to the goal, kept while searching.
- **Drafts and approved goals apart (TASK-52).** The child page's goals panel groups the goals: Waiting for your review (drafts, each marked not practiced yet, under a line that drafts are not practiced until approved) and Added to practice (approved), newest first in each; a group with no goals is left out, and old (archived) goals show as their own group behind the Show old goals toggle. The review screen's approve button reads Approve and add to practice. While a draft exists the child page's next-step prompt points at the newest one, also when another goal is already approved; Start practice stays the primary button once any goal is approved (6).
- **Word lists come from the word bank.** The LLM may suggest words, but only words that exist in the bank (or are accepted as new household words with a CMUdict transcription) are used. That keeps every word picturable and transcribed.

## 9. Activities

Each activity is a Python round builder plus a React component, registered under the same id.

```mermaid
classDiagram
    class RoundBuilder {
        <<abstract>>
        +id: str
        +levels: frozenset~Level~
        +scored: bool
        +Round: type~BaseModel~
        +build(ctx: RoundContext) BaseModel
    }
    class MinimalPairsBuilder
    class SayItBuilder
    class ListeningBuilder
    RoundBuilder <|-- MinimalPairsBuilder
    RoundBuilder <|-- SayItBuilder
    RoundBuilder <|-- ListeningBuilder

    class ActivityComponent {
        <<React>>
        +round: Round~K~
        +onAttempt(AttemptEvent)
        +onDone()
    }
    MinimalPairsBuilder ..> ActivityComponent : "minimal_pairs"
    SayItBuilder ..> ActivityComponent : "say_it"
    ListeningBuilder ..> ActivityComponent : "listening"
```

- Builders register with `@register_activity`. The session endpoint returns rounds as a union discriminated on `activity_id`, so the generated TypeScript is a tagged union.
- The frontend registry is typed as `satisfies { [K in ActivityId]: ActivityComponent<K> }`, so a backend activity with no React component is a compile error.
- `RoundContext` contains the target, level, the target's word list, pair sets, the child's settings and interests, and recent attempts (to avoid repeating the same word too often).
- Every activity declares the levels it supports (`levels`) and whether it is `scored`. The scheduler only offers level changes to levels that at least one scored activity in the child's approach supports (listening plays at any level but practises none, 9.3), and a manual override to an unsupported level is refused with an explanation, so a target can never sit at a level with no way to practice it.

### 9.1 Minimal pairs

Two pictures that differ by one sound (key / tea). The child says one word; the parent taps the picture they **heard**.

```mermaid
flowchart TD
    A["Show two pictures<br/>highlight intended word"] --> B["Tap plays the model<br/>(recorded or TTS)"]
    B --> C["Child says the word"]
    C --> D{"Parent taps what<br/>they heard"}
    D -->|"Intended word"| E["Praise + animation<br/>result = correct"]
    D -->|"Other word"| F["Show the picture the child<br/>'asked for': 'You said tea!'<br/>result = not_yet,<br/>error = pair's process"]
    D -->|"Neither / unclear"| G["'Let's try again'<br/>result = close or not_yet<br/>(parent's choice)"]
    F --> H["Neutral encouragement,<br/>model again, retry once"]
    E --> I{"Reward due?"}
    G --> I
    H --> I
    I -->|yes| J["Reward"] --> K["Next item"]
    I -->|no| K
```

The mismatch is the teaching moment: the child sees that the other word means something else. The error type is filled in automatically from the pair set's process.

How "the parent taps what they heard" fits the three-button bar of section 10: scoring stays with the parent, on the bar (Correct, Close, Not yet). Correct means the intended word was heard. Not yet's optional second tap lists "Heard tea (process)" first, which takes the mismatch path above; Close and the other error types log without a heard word. The pictures are not buttons: they are the child's biggest targets, and a child pointing at them must never log a score. When the attempt that reaches the session goal is a mismatch, the session ends after the "You said tea!" picture has shown, not before.

### 9.2 Say it

A picture and a model pronunciation (recorded or TTS), the child says the word, and the parent scores it. Phrase and sentence levels wrap the word in a carrier template. Isolation and syllable levels need IPA-capable TTS or a parent recording (browser TTS can't say an isolated /k/ correctly), so until Azure is set up they only run when the household has a recorded model (section 6) of one of the target's sounds at that level: the target's sound, or any sound its pattern acts on. The parent records these under Words & pictures, "Sounds on their own".

- **Drafts warn, approval refuses.** Pick from lists, pasted SLP goals and review edits may put a target at such a level with no model: the pick and review screens label the level "needs your recording first" and say which sound to record, with a link to the recording place, so the parent can record before approving. Approving the goal, a manual level change and reactivating a target at such a level are refused with the same plain explanation until a model exists. The API enforces this, not just the UI; goal and target responses list the levels each target can't run yet (`recording_needs`).
- **The SLP's level is kept.** An LLM proposal at isolation or syllable stays there in the draft with the warning; it is not moved, because recording a model is the usual fix.
- **A model deleted later** leaves the target where it is: practice skips it (section 10) and the child's page marks it with what to record.
- **No sound to record (TASK-42).** A pattern whose substitutions have no `from` sound (weak syllable deletion, consonant harmony) has nothing to say on its own, so say-it never runs it at isolation or syllable and no recording changes that. Its `recording_needs` entries for those levels have `sounds` empty and code `sound_level_no_sound`; the pick and review screens label the level "(choose words instead)", the warning says to use the word level and has no record link, the child page says it is skipped at this level, and approval, a level change and the planner refuse it with the same reason. `SayItBuilder.build` raises `ActivityError` carrying the same coded reason as `why_not` (needs_recording, sound_level_no_sound or no_picturable_words), so no engine wording reaches a parent whatever the call order.

### 9.3 Listening (auditory bombardment)

A short list of target words with pictures, played one after another. No production and no scoring. It logs one attempt per word with `result = null` so exposure can be counted. Exposures count toward neither the session's attempt goal, `reward_every`, nor any accuracy calculation; the plan gives listening its own item count.

- **Builder.** `ListeningBuilder` (`scored = False`) builds a round from the target's picturable words (`role = target`) at any of the five levels, since the child only listens: a target at phrase level, or at isolation with a recorded model, still hears its words. Because it practises no level, it never makes a level runnable for an approach (9, 11). Interest words come first, as for say-it; each word appears once, so a target with fewer words than the count plays a shorter list. A parent's word recording plays instead of TTS. A target with no picturable word is skipped with `no_picturable_words`.
- **Item count.** Each listening slot of the approach's `session_template` plays the child's `listening_items` words (5.6), shared evenly by the targets in that slot, the remainder going one each to the first targets (as the attempt goal's split does), at least one word each. The attempt goal is split over the scored entries only. Entries are placed target by target, so cycles' `[listening, say_it, listening]` bombards before and after each target's practice. A target gets listening only when one of its scored entries is planned, so a session is never only listening; the scored entry's skip says why.
- **Word rotation.** Exposures are not recent use: the word rotation (9) ignores them (they are left out before its window of recent attempts is taken), so the words a child just heard are still the ones practised next.
- **Kid mode.** One tap on Listen starts the list (17); each word shows its picture, plays, and after a short pause the next follows by itself, with "n of total" under the picture and a line for the parent that the child needn't say the words. There is no score bar, feedback or sticker. If speech can't play, the parent is told and the words still move on. Each word logs its exposure (`scorer` null) through the same batched attempt queue once it has played.
- **Counts.** Session summaries report `attempt_count` (scored attempts only) and `exposure_count` (words heard); kid mode's end-of-session summary for the parent adds "Heard N words in listening".

## 10. Sessions and scoring

```mermaid
sequenceDiagram
    actor P as Parent
    actor C as Child
    participant UI as Kid mode UI
    participant API as FastAPI
    participant S as Scheduler

    P->>UI: Pick child, start session (parent mode)
    UI->>API: POST /children/{id}/sessions
    API->>S: plan_session(state, config)
    S-->>API: SessionPlan (targets, activities, attempt goal)
    API-->>UI: Rounds (tagged by activity_id)
    UI->>C: Kid mode: big pictures, themed
    loop Each item
        C->>UI: Says the word
        P->>UI: One-tap score (+ optional error type)
        UI->>API: POST /attempts (batched with client UUIDs,<br/>retried if offline)
        UI->>C: Praise or neutral encouragement
    end
    UI->>C: End-of-session reward
    UI->>API: POST /sessions/{id}/end
    API->>S: evaluate(state, recent attempts)
    S-->>API: Suggestions
    API-->>UI: Summary + suggestions (shown behind the parent gate)
    P->>UI: Approve or dismiss (parent menu, or later on the child page)
    UI->>API: POST /suggestions/{id}/approve or /dismiss
```

### Scoring

- **Parent scoring, one-handed:** three large buttons, `correct`, `close`, `not yet`, at the bottom edge of the screen. An optional second tap picks an error type from a short list: the processes relevant to this target first, then `distortion` and `other`. In everyday words each process is labelled by what you would hear (`plain_heard`, or a line for the target's own sound; 3.1, 5.2); clinical terms show the process name.
- **Child-facing feedback is always praise or neutral encouragement.** Words like "wrong" or "no" never appear, and no sound plays that signals failure. `not yet` gets "Good try! Let's say it again."
- **Close** counts as `close_weight` (default 0.5) in accuracy calculations.
- **Second-tap timeout (TASK-62):** the "What did you hear?" panel skips by itself (logging the try with no error type) after 12 seconds. The countdown pauses while a finger or mouse is down on the panel or focus is inside it, and starts again from the full 12 seconds once both end, so a parent reading it is never cut off; its timer bar stops with it. While the Grown-ups gate or the parent menu is open it stops too, but keeps the time it had left (TASK-70). Skip and the choices close it at once.
- **First-session explainer (TASK-32.2):** while getting-started tips are on and `"scoring"` is not in `walkthrough_seen` (6), the kid-mode start screen shows a "For grown-ups" card above Let's play, not in its way. It explains the three buttons with the score bar's own labels and icons (Close as nearly right, with no claim about how it counts, since `close_weight` may be 0, TASK-42), says a "What did you hear?" choice may follow Close or Not yet and is optional (tap one, Skip, or let it close by itself), and that the child only ever hears praise or encouragement. Got it, or starting the session while the card shows, adds `"scoring"` to `walkthrough_seen`, so the card shows once per household; its Hide tips link saves `walkthrough: false`. In the session started while the card showed, the first "What did you hear?" panel adds a one-line hint that it is optional and waits instead of closing by itself; later panels, and every other session, close by themselves as before (the timeout below). Turning tips back on in Settings clears `walkthrough_seen`, so the card shows again at the next start. The card is parent-facing text on the start screen, never shown mid-session.

### Parent gate

Kid mode hides navigation and settings. The parent gate is three quick taps followed by a simple adult question (e.g. "7 + 6"). Taps are counted on pointerdown from any pointer (finger, mouse or pen; primary button and primary pointer only). The third tap arms on pointerup from that same pointer over the button, but does not open the question yet: the existing button stays in the DOM until the click following pointerup is handled, and that click opens the question. This keeps the tap's click from targeting the newly rendered Continue or Back to practice button. If no click arrives within 400 ms, a fallback opens the question. Cancellation or release outside the button resets the count without opening. Accepted touch pointerdowns prevent default compatibility mousedown and mouseup events so they cannot blur the newly focused question input; they do not suppress click. A click counts and completes a tap only when no accepted pointerdown came in the previous 1000 ms (keyboard, or browsers without pointer events); the click completing an armed third tap is not a fourth tap. Each pointerdown must follow the last within 700 ms; a longer pause resets the count, including an unfinished third tap. One or two taps tint the button faintly and the third press fills it; the tint fades when the count resets. The tap buttons use `touch-action: none`, so the browser never takes a tap for a pan or a double-tap zoom. Three taps, not two, because a four-year-old produces a double tap by accident too easily; they replaced a 2-second hold that never worked reliably on a phone (TASK-45). Scoring buttons are visible during practice without the gate, because the parent sits with the child. The Grown-ups button in the top corner stays reachable while a sticker shows: it sits above the full-screen sticker overlay (and below the gate), so a grown-up can tap it mid-sticker; the sticker also clears by itself after 2.5 seconds or on a tap (TASK-43). During practice the parent menu leads with the action a grown-up comes for: Finish and save practice is the primary button (it ends the session and shows the end screen), then Save and go to the parent area (it also finishes and saves the session, then opens the child page), then Keep practicing, a secondary button that closes the menu (TASK-89); once the session has ended, it offers Back to the parent area and Close instead. After a session ends, the parent menu behind the gate shows the summary and the suggestions that session's end raised, each with Approve and Dismiss (TASK-13); one already resolved elsewhere says so. Nothing about suggestions shows on the child's screens. The end screen's button reads Back to the start (it returns to the kid start screen), and a quiet line under it tells the grown-up to tap Grown-ups in the corner three times to see how the session went (TASK-60).

While the gate or the parent menu is open, the session is paused (TASK-70). Every timer that paces the child's session stops with the time it had left and goes on from there when the dialog closes: the time limit, the sticker, the child's feedback, the "What did you hear?" timeout and the pause between listening words. Time spent behind the gate therefore does not count toward the session's length (the server stores no session duration; the time limit is the client's only clock). Playback in progress is held too: the shared audio element is paused and speech is paused, and both resume on close; a carrier phrase whose speech ends anyway (a browser that ignores `speechSynthesis.pause()`) waits to play its recorded word until the dialog closes. Ending the session or leaving from the menu stops playback, and closing then resumes nothing. Activities read the pause from a clock kid mode provides (`kid/pause.tsx`); outside kid mode that clock never pauses. The gate and the menu are real modals: on open, focus moves into the dialog (the adult question's input when it shows, else the dialog itself, never a button such as End now); Tab and Shift+Tab cycle inside it; Escape closes it (the gate goes back to practice, the menu closes and practice goes on); on close, focus returns to the element that had it, when that element is still on the page.

### Rewards

On average every `reward_every` attempts there's a small reward (a sticker or animation themed by interests), plus a bigger end-of-session reward. The timing is random so the child can't predict the next sticker: scored tries are split into blocks of `reward_every` and each block gets one sticker on a random try in it, so the gap between stickers runs from 1 to 2 × `reward_every` − 1 tries, averages `reward_every`, and after n tries the count is n / `reward_every` rounded down, or one more (TASK-47). `reward_every` of 0 turns stickers off. Practice settings say the rate is on average (Sticker every (tries, on average); every n tries on average). The session ends at the attempt goal or the time limit, whichever comes first. Listening exposures count toward neither (9.3). When the goal or the time limit is reached in a scored round that a listening round for the same target follows (cycles' closing bombardment), the listening rounds for that target straight after it play before the session ends; the next target's opening listening round never plays then. At the time limit any other listening round stops after the word playing.

### Colors

Kid mode's colors are the child's own (TASK-51), picked by the parent in the child form under Colors in kid mode (`Child.kid_colors`, 6): Match interests (`theme`, the default: the interest theme's colors from `kid/themes.ts`, stars when nothing matches) or one of six pastel schemes, Baby blue, Soft pink, Mint, Lavender, Sunny yellow and Peach. Each radio shows a swatch (the Match interests swatch uses the interests typed in the form) and a one-line hint; names and hints are dictionary keys shared by both term sets (`parent.childForm.kidColors*`). The app never picks a scheme from the child's name, interests or anything else. A pastel scheme is a `[data-kid-colors="<id>"]` token block in `styles.css` that overrides only `--theme-bg` and `--theme-accent` on top of `.kid`; kid mode sets the attribute on its `<main>` and then sets no inline theme colors, so the scheme reaches the background, the Start button, the progress bar, the picture and play-button rings and the done screen. Stickers and words still follow the interests. Every scheme, every interest theme and the stars fallback pass the same checks (`styles.test.ts`): kid ink and muted text on the background at 4.5:1, the white Start text on the accent at 4.5:1, and the accent at 3:1 on the background and on the white cards; the interest themes' accents were darkened (same hues) in 1.72 to pass them. The score buttons are parent-facing and read no scheme token, so right, close and not yet look the same in every scheme (their backgrounds are 40 degrees or more apart in hue in every style). A stored value the client doesn't know shows Match interests.

### Targets that can't run

A target whose level can't run (isolation or syllable with no recorded model, 9.2) is left out of the session plan with a reason in plain words: what to record and where, or which level to choose. The reason travels as a code with parameters and is worded from the dictionary in the active term set (3.1). The session runs with the other targets. If nothing is left, kid mode shows "Nothing to practise yet" with those reasons behind a "Why (for grown-ups)" toggle, never an engine error.

**Before handing over (TASK-63).** `GET /api/children/{id}/practice-check` is a read-only dry run of the plan Start would make: `{ready, skipped}`, with the same coded skips, and nothing stored (no session closed or opened, no scheduler state saved). While practice can't run, the child page's primary action names the setup step instead of Start practice and links to it: make a goal (no active target), check the newest draft goal (drafts only), add a recording (a `needs_recording` skip, to the recorder in Words & pictures, preselected), or add pictures (a missing-picture skip, to Words & pictures). With practice ready, an unknown reason or no answer from the check, Start practice shows and Start decides. Start stays the authority: when kid mode still gets "Nothing to practise yet", a "Grown-ups: fix this" button opens the full parent gate and, once passed, goes straight to the place that fixes the first known reason (the child page for goals, whose next-step panel knows about drafts) instead of the parent menu.

### Session lifecycle

Tabs get closed mid-session, so the server never relies on the client to end one. Starting a new session for a child closes any session still open, setting `ended_at` to its last attempt time and running `evaluate` then, before the new session is planned. `POST /sessions/{id}/end` does the same when it does arrive. Both paths are idempotent: a session is evaluated once, when it closes (the close is claimed with a conditional update on `ended_at`, so of two closes racing only one evaluates), and its summary (on every end call and in the session list) lists the suggestions its end raised. Attempt batches are idempotent through `client_id`; scored attempts that arrive after their session closed count toward later evaluations, not that session's.

Unsent attempts are kept in the browser's localStorage (attempt fields only, never the child's name) until the server accepts them, so a closed tab, a reload, starting the next session or practising offline loses nothing. Each session's queue keeps sending in the background, in order and batch by batch, and posts the session's end once it is empty; the end call is itself recorded on the device (`ss:session-end:<id>`) until the server answers it, so an end that could not be sent offline is sent on the next app start. On app start, once the parent is logged in, any stored attempts or ends that no other open tab is sending are delivered and their sessions ended. A reload is the same tab, so it sends its own attempts at once; a session another tab holds is tried again once that tab's lease could have expired. How the queue answers each response (401 pauses, 422 keeps the refused tries for the parent, a hung request is cut off and resent) is in 19.1.

## 11. Progression schedulers

```python
class Scheduler(ABC):
    id: ClassVar[str]
    Config: ClassVar[type[BaseModel]]
    def plan_session(self, state: ChildPracticeState, cfg) -> PlanResult: ...          # plan + new child state
    def evaluate(self, state: ChildPracticeState, recent: list[RecentAttempt], cfg) -> Evaluation: ...
    def progress(self, state: ChildPracticeState, recent: list[RecentAttempt], cfg) -> dict[str, TargetProgress]: ...
```

Schedulers register with `@register_scheduler` (`app/engine/schedulers/`) and never touch the database: `app/progress.py` maps rows onto `ChildPracticeState` (the child, the approach, each active target with its state and the levels it can run, the child's state) and writes results back. Per-target state is JSON on the target; per-child state (the Cycles rotation position) is JSON on the child (6).

- **Placement is shared.** A scheduler only chooses which targets a session practises; the planner (`app/engine/planner.py`) places them: template order, listening slots and their word counts, the attempt goal over scored entries, targets that can't run left out with reasons (9.3, 10).
- **History.** `recent` holds each active target's scored attempts made since its last `LevelChange` (any reason), newest first, with their session ids, so a window or probe starts again after a level change or an approach change, even back at a level held before. "Since" is decided on server facts: attempts in sessions the server started at or after the change, never the device's `Attempt.created_at`; attempts reaching a session started before the change (late, or during it) count toward the old level. Every `LevelChange` also resets the target's scheduler state (`Target.scheduler_state`), so under Cycles the first turn after a manual change, an archive and reactivation, or an approval has a fresh baseline probe.
- **Suggestions** are stored as `Suggestion` rows (`open`, timestamped) and returned in the end response; nothing is applied until the parent approves (TASK-13). Storing follows these rules, in order, per target:
  - **Same as open:** an open suggestion of the same kind for the same target with the same `from_level`, `to_level` and `to_status` is not stored again, so repeated session ends don't pile up copies.
  - **Dismissed stays dismissed:** a suggestion the parent dismissed is not raised again (same kind, `from_level`, `to_level`, `to_status`, and for `resolved` the same `cycle`) until the target's next `LevelChange` of any reason. A later cycle may suggest "looks resolved" again; a different suggestion (a step back after a dismissed level up) is raised as usual.
  - **Newest judgement wins:** a new suggestion for a target closes that target's other open suggestions as `stale`, so a target has at most one open suggestion: an open level up and a later step back never both wait for the parent.
  - **Stale after a change:** any `LevelChange` on a target (a manual override, an approach change, an approved suggestion) closes that target's other open suggestions as `stale` (`resolved_at` set). An approach change logs one for every target it keeps or archives (7), so it closes all of the child's open scheduler suggestions; `mention_to_slp` has no target and stays.
- **Approving and dismissing** (TASK-13): `GET /api/children/{child_id}/suggestions` lists the child's open suggestions newest first (`include_resolved=true` adds the resolved ones, newest 200 in all); `POST /api/suggestions/{id}/approve` and `/dismiss` answer the updated suggestion. All three are household-scoped (404 across households, 18). Approving re-checks that the suggestion still applies (approving and dismissing claim the suggestion with a conditional update on `status = open`, so of two answers racing only one applies; the other is 409 `suggestion_resolved`): it must be open (else 409 `suggestion_resolved`), its target still active at `from_level` (else the suggestion is closed as `stale` and the answer is 409 `suggestion_stale`), and a `to_level` must be one the target can run under the child's current approach (else 409 with the same reason a manual change gets, `needs_recording` or `level_not_in_approach`, and the suggestion stays open, since recording a model fixes it). It then moves the target to `to_level`, or marks it mastered for `to_status: "mastered"`, logs `LevelChange(reason = scheduler)` (with `from_status`/`to_status` for a status move), which also starts the target's history window again, and sets the suggestion `approved` with `resolved_at`. Approving a `mention_to_slp` only records that the parent noted it. Dismissing sets `dismissed` and `resolved_at`; dismissing one already resolved is 409 `suggestion_resolved`.
- **Progress.** Target responses carry `progress` for active targets, shown on the child page's target cards: "needs N more tries" until the accuracy window fills, then how often it was right over the window; under Cycles, which target is practising now and the cycle ("round") number.

- **Scored attempts only.** Accuracy, windows and probes count attempts with a result; listening exposures (`result = null`, 9.3) are dropped first, so they never fill a window, shift a percentage or count toward "needs N more". `app/engine/scoring.py` (`scored_attempts`, `window`, `weighted_accuracy`) is the one place this is computed.
- **Accuracy-based** (traditional articulation, minimal pairs): suggests moving up a level once weighted accuracy reaches `threshold` (default 0.8) over the target's last `window_attempts` scored attempts at its current level (default 20). The window is counted in attempts per target, not sessions, because a 4-year-old's 20 to 40 attempts per session are shared across every active target and a session-based window might never fill. Until the window is full the dashboard shows "needs N more tries" rather than nothing. It suggests stepping back when windowed accuracy is below `step_back_threshold` (default 0.3). Suggestions are not applied until the parent approves. Every active target is planned each session. When a session ends, only the targets practised in it are judged (nothing new is known about the others). Moving up goes to the next level up the target can run (isolation passes over syllable when only an isolation model is recorded); with none above (sentence, or minimal pairs at word, its only level) the suggestion is `level_up` to mastered (`to_status`). Stepping back goes only to the level just below, when the target can run it.
- **Time-based** (Cycles): rotates through the active targets every `rotate_every_sessions` sessions, whatever the accuracy. After the last target it starts a new cycle. Rotation is automatic, because the rotation is the method. Rotation order and current position are child-level and live in `Child.scheduler_state`. The **probe** is the first `probe_attempts` (default 5) scored say-it attempts on a target each time its turn comes around; when probe accuracy reaches `resolved_threshold` (default 0.8) at the start of a new cycle the scheduler suggests "looks resolved". In detail (TASK-12):
  - A turn is one target. Only that target is planned; the whole attempt goal goes to it. The order is the active targets of a kind the approach takes, oldest first; new targets join at the end, and a target that stops being active leaves it (if it held the turn, the next one in the order takes over, a target that joined since included, or a new cycle starts after the last).
  - A session counts toward the turn when it has a scored attempt on the turn's target, counted when the session closes (either end path). The session's own attempts decide this, not the History window, so a session open across a level change of the turn's target still counts. A session with none (opened and closed, only listening) doesn't use up the turn.
  - A turn's target that can't run (9.2) passes the turn to the next one that can at planning time, with the skip reason kept; if none can run, the plan is empty with every reason and the rotation stays put.
  - The probe is judged once per turn, when it fills (it may span the turn's sessions), and stored on the target. "At the start of a new cycle" means from the target's second turn on, after a cycle of practice; its first turn's probe is a baseline and never a suggestion, and so is the first turn after the target's history starts again (History, above). Close counts as `close_weight`.
  - "Looks resolved" is a `resolved` suggestion whose approval marks the target mastered (`to_status`). Cycles suggests no level moves.
- **Manual override:** the parent can set any target's level or status at any time, logged as a `LevelChange` with `reason = manual`; it closes the target's open suggestions as `stale` (above).
- **Only levels that can run.** No scheduler moves or suggests moving a target to a level it can't run: one no activity in the approach supports, or isolation or syllable with no recorded model of the target's sound (9.2). A step back from word with no model skips the move rather than landing on syllable. The same rule covers manual overrides and approach changes (section 7).

```mermaid
stateDiagram-v2
    [*] --> word : default start
    [*] --> isolation : when the SLP's goal says so
    isolation --> syllable
    syllable --> word
    word --> phrase
    phrase --> sentence
    sentence --> mastered
    syllable --> isolation : step back
    word --> syllable : step back
    phrase --> word : step back
    sentence --> phrase : step back
    mastered --> [*]

    note right of word
        "mastered" is Target.status, not a level.
        Moves need parent approval
        (accuracy) or happen by rotation (Cycles).
        Manual override can jump to any level
        that an activity in the approach supports.
    end note
```

## 12. Confusion log (stage 2)

A phone-first quick-add screen for real-life misunderstandings:

- Two fields, **meant** ("cookie") and **sounded like** ("tootie"), plus an optional recording made with the shared recorder (17). One tap saves it. It should take a few seconds.
- The child is preselected; the timestamp is automatic.
- **Where (TASK-9):** the child page has a confusion log panel (Mix-ups in everyday words, Confusion log in clinical terms) with the three newest entries, a Log a mix-up button (Log an entry in clinical terms) that opens `/parent/children/<id>/confusion` and, once there are entries, See all and a link to the analysis panel on that page (its title, `#patterns`): the quick-add form with a hint to log a few over several days before looking for patterns, then every recent entry newest first with meant, sounded like, when, a play control when there is audio, and Delete (after a confirm), then the analysis panel (below the list since TASK-53, so a new entry is in view). Saving and deleting reload the list from the server.
- **After saving (TASK-53):** the form clears and a message under it gives the next step: what was saved, how many are logged once the reloaded list has the new entry ("100 or more" when the list is at its default limit), that this doesn't change practice yet, and two buttons: Log another (hides the message and focuses the first field) and Go to patterns (scrolls the analysis panel into view and focuses it). Focus moves to Log another, not the first field, so a phone keyboard doesn't cover the message. Under 5 logged, Log another is the primary button; from 5, Go to patterns is. The `#patterns` link from the child page scrolls once the list above the panel has loaded, so the panel doesn't move down after the scroll. Clinical terms say entries and analysis instead of mix-ups and patterns.
- **Recording:** the shared recorder (17), recording the child's voice: tap to start, tap to stop, then play it back, record again or remove it. The clip waits in the form and goes up with the entry's Save; a failed save keeps it, with what was typed, for another try. Hold-to-record is gone (TASK-66): the first-use microphone prompt could swallow the hold. The clip is household media of kind `confusion_audio` (17, 18).
- **API:** `POST /api/children/{child_id}/confusion` is one multipart request (`meant`, `heard`, optional `file`), so saving is one tap; `meant` and `heard` are trimmed and must be 1 to 80 characters (a word or a short phrase); `created_at` is the server's time. `GET` on the same path lists entries newest first, `limit` 1 to 500 (default 100). `DELETE /api/confusion/{entry_id}` removes an entry and its recording, and deleting the child removes all of them: the parent can remove what they logged (18). All three answer 404 across households.

Analysis:

1. The engine adds the IPA for the `meant` word (CMUdict).
2. The LLM gets entries as meant word, meant IPA and heard spelling, and returns for each entry the phoneme substitutions and process IDs (restricted to reference IDs).
3. **Counting is deterministic.** The engine adds up instances per process and per substitution ("fronting: 14 instances, mostly /k/ → /t/"), ranks patterns by how many entries they explain, and suggests targets in that order.
4. **Inconsistency check (deterministic):** if the same meant word is logged with different heard forms often enough (threshold in config), the app adds a `mention_to_slp` suggestion: "Some words come out differently each time. Mention this to your SLP: very inconsistent errors can point to a motor-planning difference that needs a different approach."

How the analysis is built (TASK-10):

- **API:** `POST /api/children/{child_id}/confusion/analysis` analyses every entry in the log (no cap; the entries sent to the LLM go in chunks of at most 100 per call, each numbered from 0, and any call failing fails the run) and stores the result as a `CONFUSION_ANALYSIS` (6); `GET` on the same path returns the newest one, or `null` before the first run. A run with no entries is refused (422 `confusion_no_entries`); an LLM failure stores nothing and answers like the goal proposal routes (16): 503 when the LLM is not configured or the provider fails, 502 when no reply validates after the retries. The codes are the analysis's own (`analysis_llm_not_configured`, `analysis_llm_unavailable`, `analysis_llm_invalid_reply`) because the goal codes' wording talks about reading SLP goals.
- **Normalising:** `meant` and `heard` are compared and looked up lower-cased, hyphens as spaces, punctuation dropped except apostrophes inside words, spaces collapsed ("Cookie!" is "cookie"). The inconsistency check also ignores apostrophes ("dont" and "don't" are one word).
- **Step 1, transcription:** the word bank first (seed and household words, CMUdict-transcribed and hand-checked; a phrase matches a bank entry whole), then a CMUdict text file when `CMUDICT_PATH` is set (16; a phrase is looked up word by word and every word must be known). CMUdict is not shipped yet (household words, 5.4, is the other user; where it comes from is an open item, 22): until it is, production transcribes word-bank words only. A `CMUDICT_PATH` that is set but is not a readable file is logged as a warning at startup and on first use, and analysis falls back to the bank. An entry whose meant word neither knows is not sent and is listed under `unmapped_words` with reason `not_in_dictionary`, never dropped silently.
- **Privacy:** meant and heard go through the child's redactor (16); an entry the redactor changes (the child's name or a nickname, a date) is not sent and is listed with reason `private`. The LLM gets the meant word, its phoneme ids and the heard spelling, plus the age in months.
- **Step 2, labels:** the existing analysis task and its reference-id schema (16). A label naming an index outside the input, or one already seen, is ignored; an entry the reply leaves out counts as unexplained.
- **Step 3, counting:** per process, the entries it explains (an id repeated in one entry counts once), the substitution instances attributed to it and its most common attributed substitutions. **Attribution:** in each entry a labelled process gets the substitutions its reference rules match (`processes.yaml` `substitutions`: the `from` phoneme or place/manner class and the `to`, or a deletion, as pair derivation reads them; positions and `in_cluster` are not checked because the labels don't say where the change happened), so sock/tot labelled stopping and fronting gives stopping s → t and fronting k → t. A labelled process that matches nothing in the entry (consonant harmony has no rules, or the LLM named a change the rules don't list) gets the entry's leftover substitutions, the ones no labelled process matches, which may be none: it still explains the entry, with 0 instances there. A substitution two labelled processes match counts for both; per substitution, the entries with it and its instances (cookie/tootie has two /k/ → /t/). Patterns rank by entries explained, then instances, then reference order. The counts are worked out again from the stored labels on every read, so analyses stored before 1.31 read with attributed counts without a re-run. **Suggestions** are worked out on every read from that ranking and the child's current approach (like age-norm flags, so an approach change is followed): an approach that practises patterns gets the process; a sounds-only approach (traditional) gets the consonant the pattern changes most often in these entries; with no such consonant the suggestion has no target and says why (`confusion_no_target`).
- **Step 4, threshold:** `inconsistency_min_heard_forms` in `content/analysis.yaml` (optional file, default 3, at least 2): a meant word logged with at least that many different heard forms is listed under `inconsistent_words` and adds `mention_to_slp` (server code `mention_to_slp`, the wording above).
- **Stored as a suggestion (TASK-13):** a run with `mention_to_slp` also stores a `Suggestion` of kind `mention_to_slp` (no target; `detail` in 6), shown with the scheduler's suggestions on the child page with Approve (noted) and Dismiss, which only record the resolution. It is not stored when an open one with the same text exists, nor when the newest resolved one already named every inconsistent word of this run; a run that finds a new inconsistent word raises it again. The analysis result itself is unchanged.
- **Screen:** the confusion log page has a panel (Patterns in the mix-ups, or Confusion log analysis in clinical terms) with Look for patterns / Look again, when it last ran and how many entries were logged since, the ranked patterns ("explains 2 mix-ups, mostly “t” for “k”"; clinical "mostly /k/ → /t/") each with up to three of the meant/heard pairs it explains (the counted entries in order, else the labels naming it; TASK-64), the mention-to-SLP line with the words that came out different ways, entries no pattern explained, and the entries not looked at with the reason (a closed list, open when it holds every entry; then, instead of "No pattern explained the mix-ups looked at", the panel says none of the mix-ups could be looked at and why, TASK-48). When Look again fails, the error shows above the stored result and the when-line says it is the earlier result ("Looking again didn't work. Below is the earlier result, from …"). The top three suggestions with a target start ticked, and the panel says so and that one mix-up can fit more than one pattern (TASK-64); Make a draft goal (you check it first) creates the source 3 draft (8). With nothing logged yet the run button is disabled and the panel says to log a first mix-up (a first entry in clinical terms), so the 422 `confusion_no_entries` is not reached from the screen. A run refused with `analysis_llm_not_configured` or `analysis_llm_unavailable` adds a link to pick goals from the lists for the child (8); a 502 invalid reply does not, since trying again may work.

## 13. Intelligibility tracking (stage 3)

- **Probe:** about once a week, a short recording of the child naming 10 to 20 pictures or talking freely.
- **Rating:** ideally by someone less familiar with the child. The parent shares a rater link (no account needed): a random token stored on the probe with an expiry (default 14 days) that serves only that probe's recording and item list. The rater listens and marks each word understood or not, or transcribes what they heard; each item's verdict and transcription are stored on the rating (`items`), not just the totals. The rater's relation is recorded ("grandparent", "family friend") but not their name.
- **Metric:** % of words understood per probe, graphed over time per child, with rater relation shown.
- The **Intelligibility** goal source uses this data to prioritize patterns.

How it is built (TASK-16):

- **Picture naming items:** 10 to 20 (default 15) seed words that are one word, old enough for the child (`min_age_months`) and picturable. Household words are left out: a pet's or a relative's name is household data and the item list is what an outside rater sees (18). Interest words fill at most half the list, the rest is shuffled, so weekly probes don't repeat. Too few qualifying words is 409 `probe_too_few_words` (`available`, `needed`).
- **Free talk items:** after recording, the parent types what the child said (as meant); each word is an item (punctuation around it dropped, at most 100 words, 422 `probe_items_empty` / `probe_items_too_many`); the rater sees these words, so words the child's redactor changes (the child's name or nicknames, anything on the redaction list, a date) are refused with 422 `probe_items_private` (`words`: those words, or the shortest run of words for a term of several words), and the page says that the listener sees the typed words; the rater marks each typed word understood or not and may write what they heard. There is no rater-only transcription mode. `probe_items_naming` (409) refuses typed items on a naming probe.
- **Order:** a probe is created first (`POST /api/children/{child_id}/probes {kind, item_count}`), so the parent sees the pictures before recording; the recording is uploaded next (`PUT /api/probes/{probe_id}/recording`, multipart `file`, household media of kind `probe`, replacing any earlier one), free-talk words with `PUT /api/probes/{probe_id}/items {text}`. Once a probe has a rating its recording and items are fixed (409 `probe_rated`). While an unexpired link is out they are fixed too (409 `probe_link_live`): a rater may have the page open, and their verdicts must be stored against the words they saw; the parent page says to stop the link first, and a new link carries the new words. `GET /api/children/{child_id}/probes` lists probes newest first with their link and ratings; `GET` and `DELETE /api/probes/{probe_id}` read and delete one (with its ratings and recording). All of them answer 404 across households.
- **Rater link:** `POST /api/probes/{probe_id}/rater-link {days}` (1 to 60, default 14) needs a recording and items (409 `probe_not_ready`, `missing`) and issues a new token each time, so renewing kills the old link; `DELETE` on the same path stops it; deleting the probe stops it too. The parent page shows the full URL (`/rate/<token>`) with a Copy button and says that anyone with the link can hear the recording until it expires.
- **Rater page and API:** `/rate/<token>` is outside parent mode and needs no login; it is always in everyday words. `GET /api/rate/{token}` returns the kind, the item words (no ids), whether there is a recording, whether someone rated already and the expiry; `GET /api/rate/{token}/recording` streams the recording; `POST /api/rate/{token} {rater_relation, items: [{understood, heard?}]}` stores a rating (one verdict per item in order, else 422 `rating_items_mismatch` with `expected`; unknown fields such as a name are refused). Several people may rate one link, up to 10 ratings per probe (409 `rating_limit`). An unknown, malformed, expired, revoked or deleted token is the same 404, which the page shows as "This link has expired". The parent can delete a rating (`DELETE /api/probe-ratings/{rating_id}`).
- **Metric:** each rating has `words_understood`, `words_total` and `percent` (one decimal), and each probe `percent_understood` over all its ratings pooled, always counted from the stored verdicts. TASK-17 graphs it through the progress route (14), which pools the same verdicts per rated probe by `recorded_at` and leaves unrated probes out.
- **Screens:** the child page has a panel (How well others understand, or Intelligibility in clinical terms) with the latest rated percent and an Open link to `/parent/children/<id>/intelligibility`: start a check (kind), the pictures, the recording of the child through the shared recorder (17), the typed words for free talk, the listening link, the answers with relation, percent and the words not understood with what was heard, Remove for an answer, Delete for a check, and Make a goal from the answers (8).

## 14. Progress and reporting (stage 3)

- Per child: accuracy over time per target and level, error-type trends, practice volume, intelligibility trend.
- Suggestions appear on the parent dashboard ("/k/ initial looks ready for phrases", "fronting looks resolved") with approve and dismiss buttons. Built in TASK-13: a Suggestions panel near the top of the child page lists the open ones (shown only when there are some), each with its target, a headline per kind from the term set (everyday words: "Ready to try phrases?", "Step back to words?", "Looks learned", "Looks resolved", "Mention to the SLP"; clinical terms name the level and status), what it was judged on, and Approve and Dismiss; approving reloads the targets and the list, and so does an approach change (TASK-14), since both close suggestions on the server. The same list shows behind the parent gate after a session (10).
- **SLP summary PDF:** one click. The server renders an HTML template with SVG charts to PDF using WeasyPrint. It covers the date range, targets and levels, accuracy per target, error trends, intelligibility, confusion log highlights, any `mention_to_slp` notes, and a line stating that parent scoring at home is not a clinical assessment.
- Charts in the UI use Recharts.

How progress is built (TASK-17):

- **One route:** `GET /api/children/{child_id}/progress?start&end&group&tz` answers every series at once (`ChildProgress`, `app/reports/progress.py`), household-scoped like every child route (404 across households). The SLP summary PDF builds its charts from the same `child_progress` call on the server; the screen only draws what it gets. Nothing is stored: every series is worked out from attempts, level changes and ratings on each read, the aggregation in `app/engine/trends.py` and accuracy through `scoring.weighted_accuracy` (10, 11).
- **Range:** whole days `start` to `end` on the calendar of `tz`, an IANA zone name (the screen sends the device's own, so an evening session counts on the day the family practised; default `UTC`). Left out, `end` is today there and `start` the Monday 11 weeks before `end`'s week: 12 whole weeks, the current one last. At most 731 days; a start after the end or a longer range is 422 `progress_range_invalid` (`max_days`), an unknown zone 422 `unknown_timezone` (`tz`).
- **Periods:** `group` is `week` (Monday to Sunday, the default) or `day`; a period is named by its first day. `periods` lists every period in the range; errors and volume have a row for each (zeros included), so gaps show as gaps. With an explicit `start` mid-week the first week is partial.
- **Response:** `{child_id, start, end, group, tz, first_practice, periods, close_weight, targets, errors, volume, intelligibility}`.
  - `first_practice` is the day of the child's first logged try ever (scored or listening) on the calendar of `tz`, whatever the range asked, or null before any (TASK-61); the screen picks its opening range from it.
  - `close_weight` is how a Close counts in accuracy under the child's current approach (default 0.5).
  - `targets`: the active targets, plus any other target with a point or a level change in the range, by id. Each is `{target_id, kind, process_id, phoneme_id, position, in_cluster, level, status, points, level_changes}` (`level` and `status` are now). `points` are `{period, level, attempts, correct, close, not_yet, accuracy}`, one per period and level the target had scored attempts at (a level change inside a period gives two points there), `accuracy` weighted from 0 to 1; listening exposures and attempts whose target was deleted are left out. `level_changes` are the target's `LevelChange` rows in the range, `{at, period, from_level, to_level, from_status, to_status, reason}`.
  - `errors`: `{error_types, periods}`; `error_types` lists every error type picked in the range (a process id, `distortion` or `other`), most often first, then by id; each period is `{period, missed, untagged, counts}`: `missed` counts Close and Not yet results, `untagged` those with no error type picked, `counts` the picks per type (types with none left out). Error types come from what the parent picked after scoring; confusion log entries are not in this series (the PDF lists their highlights apart).
  - `volume`: per period `{period, sessions, scored_attempts, exposures}`; `sessions` counts sessions started in the period with at least one attempt logged (one opened and closed with nothing logged doesn't count), attempts and exposures count by when they happened.
  - `intelligibility`: one point per probe recorded in the range that has a rating with verdicts, oldest first: `{probe_id, recorded_at, kind, words_understood, words_total, percent_understood, ratings}`, pooled over its ratings and counted from the stored verdicts (13); `ratings` are `{rater_relation, rated_at, words_understood, words_total, percent}`. Unrated probes are left out. No probe item word and no rater transcription is ever in the response (free-talk words can be household data, 18).
- **Screen:** `/parent/children/<id>/progress`, from a See progress link on the child page's targets panel. A Show choice picks the last 4 weeks by day, or the last 12 weeks, 6 months or year by week. It opens on 12 weeks, unless the child's `first_practice` is null or falls inside the last 4 weeks' range (from the Monday three weeks back): then it opens on 4 weeks by day, so a new family sees days rather than one weekly dot. The page asks for 12 weeks first and asks again for 4 before drawing anything, so the longer range never flashes; a range the parent picks always wins (TASK-61). Above the charts one plain line says this week's sessions and scored tries (the volume periods from this Monday, on the device's calendar) and names the active targets, or says there is nothing to practice yet (keys `parent.progress.summary*`, TASK-61). Four panels, each with its own empty state and a Show the numbers table, so nothing is read from color alone: accuracy per target (one small line chart per target, a line per level, a dashed marker at each level or status change with the change listed in words, the current level in the heading, and how a Close counts); what was heard on misses (stacked bars per period: the five most frequent types, the rest folded into one from the sixth type on, and Nothing picked); practice (sessions and tries as two charts, never two axes; tries split into scored and listening); and the intelligibility trend (percent understood per rated check, with who answered). Chart titles that name a clinical idea follow the terms setting (3.1). Accuracy shows with one decimal (62.5%, a whole value without the .0) in the chart, its tooltip and the numbers table alike, and so does the PDF (TASK-38), rounded half up from the 0 to 1 accuracy's shortest decimal form on both sides, so a tie such as 0.0625 is 6.3% everywhere (TASK-38 fix round 1). The Show choice's label sits above its select. **One fold rule (TASK-38):** the screen (`TOP_ERROR_TYPES` in `ProgressPage.tsx`) and the PDF (`FOLD_AFTER` in `app/reports/charts.py`) both draw five error types and fold from the sixth; with exactly five nothing is folded. The folded series is `--chart-other` and Nothing picked is `--chart-untagged`, never a sixth series color; a pytest reads the screen's constant and fails if the two differ. Series colors are five categorical tokens (`--chart-1` to `--chart-5`, plus `--chart-other`) checked for color-blind separation and 3:1 on the panel, used in a fixed order (3.2).

How the SLP summary is built (TASK-18):

- **Route:** `GET /api/children/{child_id}/slp-summary.pdf?start&end&tz` answers `application/pdf` (`Cache-Control: private, no-store`), household-scoped through `ChildDep` (404 across households). Range, defaults and the 422s (`progress_range_invalid`, `unknown_timezone`) are the progress route's; grouping is always by week. The file is `slp-summary-<start>-to-<end>.pdf`: never the child's name.
- **Build:** `app/reports/slp_summary.py` assembles the page from the same `child_progress` call, plus the confusion highlights and notes below; the Jinja2 template `app/reports/templates/slp_summary.html` draws it with inline SVG charts from `app/reports/charts.py` (pure Python, no browser and no Recharts); WeasyPrint (pinned in `pyproject.toml`; needs Pango, installed by `deploy/install.sh` on the VM and with Homebrew on a Mac, Backlog doc-2) turns the HTML into a Letter-size PDF. WeasyPrint is imported only when a PDF is made, so the app starts without Pango. When WeasyPrint or Pango cannot be loaded (an ImportError or an OSError on import, for example between the deploy that ships the PDF and the owner re-running `install.sh`), the route logs why and answers 503 `pdf_unavailable` (`Cache-Control: no-store`, text in both term sets) instead of a plain 500 (TASK-38). The download is a plain link, so the browser reports a failed download; the code is there for a client that fetches the file.
- **Content:** the date range, the child's age in years and months (never the name or date of birth; a footer line says the name is left off on purpose, with a line to write it on), sessions and scored attempts, how a Close counts, and the not-a-clinical-assessment line near the top, at the end and in every page footer. Then: targets with current level, status and the level changes in the range with their reason; accuracy per target per week (a line per level, a dashed marker at each change) with a numbers table; error types on missed attempts (stacked bars per week of the five most frequent types, the rest folded into one, and Not tagged) with a numbers table and the total per type; the intelligibility trend (percent understood per rated check, the kind, and who rated it); confusion log highlights; and the `mention_to_slp` notes. A week the range cuts is labelled "part week".
- **Clinical terms** whatever the household's term set, since the reader is an SLP: process names (`name`), phoneme symbols between slashes, level names and English labels written in `slp_summary.py`. The server keeps no term-set text; the summary needs none.
- **Confusion highlights:** the entries logged in the range, recounted from the newest analysis's stored labels for just those entries (`counted`, 12): the top five processes with entries explained, instances and their most common substitutions, the top five substitutions, and the meant words logged in the range with at least `inconsistency_min_heard_forms` different heard forms. Like the analysis (12), an entry whose meant or heard the redactor changes is dropped whole before heard forms are counted, so a printed word always shows every form it was counted with (TASK-38). Before any analysis the page says how many were logged and that they are not analysed. **Household words (owner decision, TASK-38):** household words (5.4) are not filtered from the PDF confusion words; a parent who wants one hidden adds it to the redaction list.
- **Notes:** `mention_to_slp` suggestions created in the range (any status, with it: not yet read, noted, dismissed, replaced), with their text and words.
- **Privacy (16, 18):** everything free-text goes through the child's redactor: a note's text prints redacted, and a word the redactor changes (the child's name, a nickname, a redaction-list term, a date) is left out of a note's words and of the confusion words. A rater relation the redactor changes prints as "listener"; relations are grouped ignoring case and printed as first typed. Probe item words and rater transcriptions are never printed (the progress series does not carry them).
- **Screen:** the progress page has a Download link (term keys `term.progress.slpSummary` and `term.progress.slpSummaryHint`: Download a summary for the speech therapist (PDF) in everyday words, Download SLP summary (PDF) in clinical terms) for the range on screen and the device's time zone; a plain GET the browser downloads. The child page's targets panel has the same link for the progress page's default range (the last 12 weeks), with a line saying so (TASK-38).

## 15. Auto-assist scoring (stage 4)

- Optional per child. A cloud pronunciation API (Azure pronunciation assessment) scores the recording and **suggests** a score to the parent. The parent's tap is still the score of record.
- Auto-assist never gives feedback to the child, so a misrecognized child voice can't produce negative feedback.
- **Accuracy check per child:** agreement between auto suggestions and parent scores (percent agreement and Cohen's kappa), shown on the parent dashboard so parents can see whether it's useful for their child.

How auto-assist is built (TASK-20; the Azure provider is TASK-19):

- **Provider interface:** `PronunciationAssessor` in `app/speech/assess.py` (17): `name`, `ready`, and `assess(audio, content_type, expected, age_months) -> AssessResult`, where `expected` is `ExpectedSpeech {text, phonemes}` (the word's text and its phoneme ids in order, syllables flattened: a seed word from the bank, a household word's own spelling and transcription, an isolation or syllable model's label and phoneme) and `AssessResult` is `{result, score, phonemes}`: the suggested result (correct, close, not yet), an overall score from 0 to 100 and optional per-phoneme scores. `result_from_score` maps a score to a result (80 and up correct, 50 and up close, else not yet) for providers that answer a score only.
- **Providers and config:** `AUTO_ASSIST_PROVIDER` (16, 19) picks one at startup into `app.state.assessor`: `none` (the default) is `NoneAssessor`, not ready, so nothing is ever assessed or stored; `fake` is `FakeAssessor`, deterministic and offline (a recording whose bytes hold `FAKE:correct`, `FAKE:close` or `FAKE:not_yet` gets that result with score 90, 65 or 20; any other gets a score from a hash of the audio and the word), for tests and local development; `azure` stops the app at startup with an error naming TASK-19 until that ticket builds it. Nothing in this ticket makes a network call.
- **Opt-in:** `Child.auto_assist` (6, 7), default off, set by `PATCH /api/children/{child_id}` `{auto_assist}` and shown in `ChildOut`. In parent mode it is a checkbox in the child's edit form (term keys `term.autoAssist.toggle` and `term.autoAssist.toggleHint`); it is not one of the practice settings.
- **Recordings:** `POST /api/sessions/{session_id}/recordings` stores a recording of the child's try as household media of kind `attempt_recording` (18) and answers its key, which an attempt then names as `recording_key`. The media row also names the child (`MediaFile.child_id`, 6), so the recording goes with the child even when no attempt ever names it (the tab closed or the device went offline between the two calls, the batch was refused). An ended session takes no new uploads: 409 `session_ended`, nothing stored (TASK-39), checked before the file is read and again before the commit, so an end or next start that commits during the read still rolls back the stored file and row, because a recording no attempt can name yet is where orphans come from; the session's attempts themselves still land after it closed (10), including ones naming a recording uploaded while it was open. An attempt may name only a recording of this child's own try: media of kind `attempt_recording` of the session's household whose `MediaFile.child_id` is the session's child (any of the child's sessions). A parent's word recording, confusion or probe audio, a picture, another child's or household's recording, or a row naming no child is refused 422 `invalid_attempt_recording` with the per-attempt list in `detail` and nothing of the batch stored; this code is used only when every other field of the batch is valid (otherwise `invalid_attempts`), so a client can resend the tries without their keys. `delete_child` and the child export follow the same rule for attempt rows stored before it: they take only `attempt_recording` media an attempt names whose `MediaFile.child_id` is this child or none, so a parent's model or a sibling's try named by an old attempt stays with its owner. Kid mode does not record tries yet; the plan for capturing them during practice (opt-in, offline clip queue, upload before the attempt, retention) is Backlog doc-4 (kid-mode try capture plan), waiting for the owner's approval (TASK-39 AC #2), and must skip recording when the child's `record_attempts` is off. With it off the upload answers 422 `recording_disabled` and stores nothing (18, TASK-36), so auto-assist has nothing to assess for that child.
- **Gate (server side):** an attempt is assessed only when its child has opted in, the provider is ready (not `none`), the attempt was scored by the parent (`scorer: parent`, a result) and its recording is `attempt_recording` media of the child's household. Listening exposures, attempts with no recording and attempts naming a parent's model recording are never assessed, so a parent's own voice is never sent.
- **When and where it is stored:** right after an attempt batch commits, as a background task of that request, for the attempts the batch logged (a resent batch logs nothing new, so nothing is assessed twice). The suggestion goes into `Attempt.auto_suggestion` (6) and is never written over; `Attempt.result` is never touched. An assessor, file-read or store failure (the child deleted while it ran, the database busy) is logged by its class name only, without audio, words or the suggestion, the attempt simply has no suggestion and the rest of the batch goes on; practice never waits for an assessor.
- **Agreement:** `GET /api/children/{child_id}/auto-assist/agreement?start&end&tz` (household-scoped through `ChildDep`, 404 across households) answers `{child_id, enabled, provider, ready, start, end, tz, min_pairs, n, agreed, percent_agreement, kappa, counts, recent}`, worked out on every read from the child's parent-scored attempts with a stored suggestion (`app/engine/agreement.py`): `percent_agreement` is agreed pairs over n (0 to 1); `kappa` is Cohen's kappa over the three results, (p_o - p_e) / (1 - p_e), null when chance agreement is 1 (both sides gave one and the same result throughout); `counts[parent][suggested]` is the 3x3 table; `recent` is the 20 newest pairs `{attempt_id, session_id, created_at, word_id, word, level, parent_result, suggested_result, score}`. `start` and `end` are whole days in `tz` (default UTC), either left out is open; a start after the end is 422 `agreement_range_invalid`, an unknown zone 422 `unknown_timezone`. Turning the opt-in off keeps what was stored.
- **Minimum n:** `percent_agreement` and `kappa` are null below 20 pairs (`MIN_PAIRS`): with three results a handful of tries agrees 100% or 0% by luck and kappa swings widely. `n` and the suggestions themselves always show.
- **Display:** on the child page, while the child has opted in, a panel (term keys `term.autoAssist.*` in both term sets: Scoring helper in everyday words, Auto-assist scoring in clinical terms) says when no provider is set up, then either how many pairs there are of the 20 needed, or "It agrees with you X% of the time, over N tries" with kappa to two places and its Landis and Koch band in words behind a "What about lucky matches?" detail (clinical: inline, "Percent agreement X% (n = N). Cohen's kappa K (band)."), or that kappa can't be worked out (TASK-57); then the recent suggestions as a table of word, the parent's score and the suggested score. The parent's attempt list (`GET /api/sessions/{session_id}/attempts`) carries `auto_suggestion` beside `result`.
- **Never child-facing:** no session, round, attempt-batch or end payload carries anything of auto-assist (an API test scans their keys), kid mode never loads the agreement route or shows a suggestion, not even in the gated parent menu (a vitest renders an opted-in child's session and scans the screen and the calls), and no kid-mode or activity source mentions it.
- **Privacy (16, 18):** a recording leaves the server only to the configured provider, only for a child whose parent opted in, and only from TASK-19 on; the provider receives the audio, the expected word and the child's age in months, never the name or date of birth.

## 16. LLM layer

- **LiteLLM** routes calls to any provider. **instructor** asks for JSON-schema output where the provider supports it, validates every reply against the Pydantic schema, and retries with the validation errors if needed.
- **Config (`.env`):**

  ```
  LLM_MODEL=openai/deepseek-v4-pro        # OpenCode Go is OpenAI-compatible
  LLM_API_KEY=...
  LLM_API_BASE=https://opencode.ai/inference/go/openai/v1   # Go; empty for a provider's default
  LLM_MODEL_GOALS=                        # optional per-task overrides
  LLM_MODEL_ANALYSIS=
  LLM_MODEL_TRANSCRIPTION=
  LLM_MODEL_INTELLIGIBILITY=
  LLM_TIMEOUT=60                          # seconds per call; then the endpoint answers 503
  CMUDICT_PATH=                           # optional CMUdict text file for words not in the bank (12)
  DATABASE_URL=sqlite:///sound-sprouts.db
  COOKIE_SECURE=true                      # false only for plain-http local dev
  AUTO_ASSIST_PROVIDER=none               # none | fake | azure (15; azure arrives with TASK-19)
  ```

  Every call sends `x-opencode-session` (a new UUID per task run, kept across that run's retries; OpenCode Go refuses calls without it) and `User-Agent: sound-sprouts/<version>`. Other providers ignore both.

  Later: `LLM_MODEL=anthropic/claude-sonnet-5-5` with an Anthropic key.
- **Tasks:** `goals` (SLP goal text to targets, 8), `analysis` (confusion entry labels, 12), `intelligibility` (TASK-16: rated probe words, the child's most practised words and confusion patterns to targets with a reason each, 8 source 4) and `transcription` (TASK-15: one household word the dictionary lacks to syllables of phoneme ids, 5.4). Each has a prompt in `app/llm/tasks.py`, a reply schema built from the reference ids in `app/llm/schemas.py` (the transcription reply is `{syllables: [[phoneme_id]]}`, every id a `Literal` of `phonemes.yaml` and one vowel per syllable, so instructor retries anything else), an optional per-task model override (`LLM_MODEL_GOALS`, `LLM_MODEL_ANALYSIS`, `LLM_MODEL_TRANSCRIPTION`, `LLM_MODEL_INTELLIGIBILITY`), eval cases and hand-written replay recordings. The transcription prompt gets the word only, after the household's redactors left it unchanged; it is asked only when `LLM_API_KEY` is set, and its failures fall back to manual entry instead of an error (5.4).
- **Names:** prompts list processes, approaches and phonemes by id with their clinical names and IPA; the plain names and the household's `terms` setting never reach a prompt (a test checks). The LLM's free-text reasons for unmapped items are shown as written in both term sets (3.1, TASK-42 decision), so no prompt or eval change follows from the terms setting. The reply schema has no dictionary fields: codes for unmapped items and notes are added after the reply validates (3.1).
- **Calls:** instructor's JSON mode (the schema in the prompt, `response_format: json_object`), which most providers support; at most two retries with the validation errors. The reply schemas require `targets` and `unmapped` even when empty, so a reply that skips the input is retried. Provider failures (connection, auth, quota, timeout) are not retried.
- **Eval:** `make llm-eval MODEL=...` runs a fixture set of sample SLP goal texts and confusion log entries with expected target IDs and processes, and reports precision and recall per model. A provider change happens only after running it. Cases live in `evals/cases/` (goal texts already in redacted form, with expected target keys including any cluster limit, optional expected levels, and unmapped counts; the report also shows levels right and unmapped items beyond the expected count; confusion entries with expected process ids; household words with the expected syllables, right only when every syllable matches; intelligibility sets of missed words with ratings and heard forms, common words and confusion process ids, with expected target keys, scored like goals); `RECORD=1` saves a live run's replies under `evals/recordings/<model>/`, and `make llm-eval REPLAY=evals/recordings/<name>` scores recorded replies with no network, which is how the test suite runs it.
- **Privacy:** the redactor removes the child's name and nicknames (from the profile), dates of birth and other date-like strings, email addresses and phone numbers, and anything on a per-household redaction list the parent maintains (the SLP's name, clinic, school, siblings). Names match as whole words, ignoring case and accents, with a space, hyphen, apostrophe or nothing between parts; the child's own date of birth is matched in every common rendering as a backstop to the date patterns. It is a pattern pass and misses identifiers it hasn't been told about, so the parent sees the redacted text and can edit it before anything is sent: pasting is two calls, a redaction preview that sends nothing, then the proposal with the parent-approved text, which is redacted again. Fractions such as "4/5 trials", percentages and bare years are clinical wording and stay. The LLM gets age in months, never DOB or name. Prompts and responses are logged locally with the redacted text only (the `app.llm` logger at INFO to stderr, kept by the service journal).
- **Supply chain:** LiteLLM and all Python dependencies are pinned exactly in `uv.lock` with hashes; no loose version ranges. Every package, transitive dependencies included, resolves to a release at least two weeks old: `[tool.uv] exclude-newer` in `pyproject.toml` holds the cutoff date, moved forward deliberately on upgrades. LiteLLM uses its bundled model cost map (set when `app.llm` is imported), so importing it makes no network call.
- **Failure handling:** if the LLM is unavailable, picking goals from lists and all practice still work. Proposal endpoints return a clear error and the parent can retry: 503 when the LLM isn't configured (`LLM_MODEL` empty) or the provider fails, 502 when no reply validates after the retries. The redaction preview says whether the LLM is configured.

## 17. Speech and pictures

Both sit behind provider interfaces so implementations can change without touching the rest of the app.

- **TTS, stage 1:** browser `speechSynthesis` for words, phrases and sentences, US English voice. Parents can record their own model per word (stored in `WORD_RECORDING`, scoped to the household), and recordings take priority over TTS. Audio never auto-plays: iOS Safari speaks only after a user gesture and loads voices asynchronously, so the session start tap primes `speechSynthesis` with a silent utterance and each model plays on a tap. Listening is the one sequence: a tap on Listen starts it and the words after the first play on their own (9.3).
- **TTS, later:** Azure Speech with SSML `<phoneme alphabet="ipa">` for isolation and syllable models; generated audio is cached in `media/` by text and voice.
- **Recording:** `MediaRecorder` (works in iOS Safari; mp4/aac there, webm elsewhere). Every parent-mode recorder (mix-up audio, 12; a word's or a sound's recorded model on Words & pictures, 9.2; a listener check, 13) is one shared control (`parent/RecordClip.tsx`, TASK-66): a line says whose voice it records (the child by name, or you); tap Start, tap Stop, then play the clip back with Save, Record again and Remove. Record again keeps the current clip until the new one is stopped, so a refused microphone loses nothing, and a refused microphone says how to allow it. A failed upload keeps the clip, shows the error and offers Try saving again. On the mix-up form the clip has no Save of its own: it is sent with the entry. A browser that can't record says so on a listener check and on Sounds on their own; the mix-up form and each word card leave the control out. Stored with a retention setting per household (default: keep until deleted).
- **Retention (TASK-22):** `Household.settings["recording_retention"]` is `keep` (the default, also what a missing or unknown value reads as, so existing households need no migration), `30_days`, `90_days` or `1_year`, read and set through `GET`/`PATCH /api/households/{household_id}/retention` (`{recording_retention, removed}`). It covers recordings of the child's voice only: media kinds `attempt_recording`, `confusion_audio` and `probe`. A parent's word recordings and pictures are not child data and stay until the parent deletes them. A recording is older than the window by `MediaFile.created_at`. The job (`app/retention.py`) deletes the file and its `MediaFile` row and clears the key on the row that named it (`Attempt.recording_key`, `ConfusionEntry.audio_key`, `IntelligibilityProbe.recording_key`); the attempt with its score and auto suggestion, the entry, and the check with its items and ratings stay. A check recording out on a live listening link waits until the link ends. It runs once at app startup (a failure is logged by class name and never stops the app), daily from `sound-sprouts-retention.timer` at 03:00 (`python -m app.retention`, before the 03:30 media backup; it exits without creating a database when none exists), and for one household at once when a PATCH changes its window, which answers how many recordings went. It logs counts only. Settings shows the four choices under "Recordings of your child"; saving a shorter window asks first, since older recordings go at once.
- **Pronunciation assessment:** `PronunciationAssessor.assess(audio, content_type, expected, age_months)` in `app/speech/assess.py`, chosen by `AUTO_ASSIST_PROVIDER` (`none`, `fake`; Azure with TASK-19). It only ever suggests a score to the parent (15).
- **Pictures:** `PictureProvider.resolve(picture_key, *, word_id=None)`. Picture keys are `emoji:<emoji>` or `upload:<media_key>`. Stage 1 chains two providers: parent uploads (per household, in `media/`) then emoji; `word_id` lets an upload replace a seed word's picture. A word with neither is unpicturable and is left out of pair derivation and word lists until a parent adds a picture; the parent UI lists those words. Later options: a symbol set (Mulberry, CC BY-SA, commercial use OK; ARASAAC is non-commercial only) or AI images generated once per word and cached.

## 18. Auth, households and privacy

- **Accounts:** email and password (argon2), server-side sessions in SQLite, `HttpOnly` + `Secure` + `SameSite=Lax` cookie, CSRF protection through a required custom header (`X-Requested-With`, any value) on state-changing requests. Logins last 30 days (`SESSION_DAYS`).
- **Households:** users belong to households through `Membership` (`owner`, `member`). Stage 1 seeds one household and one login; signup stays closed until the gate below is passed.
- **Adding a second login (TASK-46):** an operator command, `make add-member HOUSEHOLD=<id> EMAIL=<email> [ROLE=member|owner]`, calls `scripts/add_member.py` and adds a `Membership` to an existing household. If the email has no login, the command creates one with an argon2 hash from `SEED_PASSWORD` or an interactive prompt (the password is asked for twice, never echoed, and only when the email has no login yet; it is never printed). If the email already has a login, that login is attached unchanged and no password is read or required. The command refuses an unknown household id, an invalid role, or an email that is already a member of that household, each with a clear message and no database change. The new login can read, score and edit that household's children. The operator acts on the household owner's behalf, so the audit event (below) names the first owner as the actor and the added login as the target; if the household has no owner, the added login is recorded as the actor. Signup and invitations for other households stay closed until the release gate below is passed.
- **App intro (TASK-50):** while the signed-in user's `intro_seen` (6) is false, parent mode opens a step-by-step intro over the page (so at first sign-in, before the children page): welcome, children and goals, the child page's areas (mix-ups or confusion log, how well others understand or intelligibility, progress), words and pictures, privacy and settings, practice with your child, and getting back through the Grown-ups gate (three quick taps, then a sum). Back and Next move between steps, Skip intro is on every step, Done ends the last one and Escape skips; finishing or skipping saves `intro_seen: true`, and a failed save keeps it open with the error. It is a modal dialog (the header and page behind it are `inert` and hidden from screen readers), fits a 375px screen, moves focus to each step's heading and, when it closes, back to what had focus (the Settings button) or the page's heading. Kid mode never shows it. Settings, Getting started, has Show the intro again: it turns the getting-started tips back on as their checkbox does (`walkthrough: true, walkthrough_seen: []`, 6) and saves `intro_seen: false`, which opens the intro at once. Its wording is `parent.intro.*` in `common`; the two term-bearing area names are filled from `term.confusionLog` and `term.intelligibility`, so it follows the terms setting (3.1).
- **Media access:** every stored file (recordings, uploads, cached TTS) has an owning household. `GET /api/media/{key}` checks the caller's membership in that household and streams the file; nothing under `media/` is served directly. Rater links are the one exception: `GET /api/rate/{token}` and its recording endpoint accept a probe's unexpired token instead of a session and expose only that probe's recording and item list.
- **Rater token gate (TASK-16):** a token is 256 random bits (`secrets.token_urlsafe(32)`), so there is no rate limit; the lookup is by the unique index, then a constant-time compare, then the expiry. Every failure is one 404 body. The three `/api/rate` routes have no CSRF header check (no cookie rides on them, and the rater's browser is not our app) and are the only routes that take a token; the token is not a login anywhere else (as a cookie, bearer header or query parameter every other route still answers 401), and the isolation tests sweep this. The recording is checked to belong to the probe's household and is sent `private, no-store` with `nosniff`, a sandbox CSP and `Referrer-Policy: no-referrer`; the app's pages send no referrer (`<meta name="referrer" content="no-referrer">`) so the token in the page path never leaves as a Referer. The uvicorn access log writes `/rate/[token]` instead of the token, and so do Caddy's access and runtime logs: the shipped `deploy/caddy/Caddyfile` wraps the console encoder in a `filter` encoder with a `regexp` on `request>uri`, which must be live on the VM before a link is shared (Backlog doc-2). Cloudflare's own request logs are outside the repo and may keep paths.
- **Before inviting other families** (release gate):
  - data export and delete per household and per child (done, TASK-22; below)
  - recording retention controls (done, TASK-22; 17)
  - a privacy policy and terms (drafts at `/privacy` and `/terms`, marked as drafts, waiting for the owner's review and the bracketed details)
  - a review of children's-privacy obligations (COPPA treats a child's voice recordings as personal information): the engineering review is Backlog doc-3 (COPPA), not legal advice; its checklist lists what the owner still has to decide
  - LLM provider switched to Anthropic, or another provider with acceptable data terms (the owner's decision and key)
  - a second restore drill (19), and only then signup or an invite path (signup stays closed until every item is done)
- **Export (TASK-22):** `GET /api/children/{child_id}/export` and `GET /api/households/{household_id}/export` (household-scoped through `ChildDep`/`HouseholdDep`, 404 across households) answer a streamed zip, `private, no-store`, `nosniff`, named `sound-sprouts-child-<id>-<date>.zip` or `sound-sprouts-household-<id>-<date>.zip` (ids and the date only, never a name). It holds `data.json` (`format` `sound-sprouts-export`, `version` 1, `scope`, `exported_at`, `household` (household export only: id, name, `settings`, `display_settings`, `recording_retention`, `members` as email and role; null for a child) and `tables`, one list per table with each row's stored columns: `child`, `goal`, `target`, `target_word`, `level_change`, `session`, `attempt` (with `auto_suggestion`), `suggestion`, `confusion_entry`, `confusion_analysis`, `intelligibility_probe`, `probe_rating`, `household_word`, `redaction_term`, `word_recording`, `picture_upload`, `media_file`, `audit_event` (TASK-36; household export only)), the files under `media/<key>.<ext>` (each `media_file` row's `file` names its path, or null when the file was missing), and `README.txt` describing the layout. A child's export has the child's rows and every recording of the child (attempt recordings naming the child or named by its attempts, confusion audio, check recordings) and empty household tables. Left out: password hashes, logins (`auth_session`) and rater tokens (a live credential to a recording; the expiry stays). Every table is named as exported or not exported in `app/data_rights.py`, and a test fails on a new table that is neither. The parent UI links both as downloads (child page: "<name>'s data"; Privacy page: "Your household's data"), so the browser fetches them with the login cookie.
- **Delete (TASK-22):** `DELETE /api/children/{child_id}` removes the child's rows and every recording made of the child, attempt recordings by `MediaFile.child_id` whether or not an attempt names them (and any `attempt_recording` an older attempt names, when its row names this child or no child; never another kind or a sibling's, 15), confusion and probe recordings; a test fills every child-scoped table and counts every table and file before and after. `DELETE /api/households/{household_id}` takes `{password}`: only the household's `owner` (403 `owner_only`), and only with the signed-in owner's password checked again (403 `reauth_failed`, nothing deleted), so a stolen cookie or a tab left open can't do it. It removes every file under the household's media folder (rows or not), the memberships, the household row with everything the database cascades from it (children and all their rows, household words, word recordings, pictures, the redaction list, media rows), and every user who then belongs to no household, whose logins cascade; it clears the login cookie. A user who belongs to another household keeps their login. The Privacy page shows the owner a Delete your household panel that says what goes and that it can't be undone, asks for the password, then signs out. A test fills every table for the household, with a second household present, and checks that every table and the media folder are back to exactly where they were. Backups are not rewritten: the database's replica keeps deleted rows until its snapshots age out (14 days, 19), and the nightly media sync moves deleted files into the bucket's `media-deleted/<date>/`, which the same run prunes after `MEDIA_DELETED_DAYS` (default 90, 19).
- **Delete ordering (TASK-36):** every route that deletes a stored file (household delete, child delete, household word delete, picture delete and replace, word recording delete, confusion entry delete, probe delete and recording replace) and the retention job commit the database change first and remove files only after the commit succeeds: `app/media.py` queues the paths on the session and removes them in SQLAlchemy's `after_commit` hook, and forgets them when the transaction rolls back or the session closes without a commit; releasing a SAVEPOINT (`begin_nested`) does neither, only the outer commit or rollback acts. A file stored by an upload in a transaction that then rolls back is removed with it. So a failed commit (a database locked past the busy timeout) leaves rows and files both in place, never rows naming files that are gone; a file left over after a failed removal is the lesser failure and goes with its household folder. Tests force the commit to fail for household delete, the retention job, child delete, household word delete, picture delete and replace, word recording delete, confusion entry delete and probe delete, check every table count and file, then repeat the call with a working commit. A refused household delete (`reauth_failed`, `owner_only`) is tested the same way: every table count, every file, the memberships and both logins unchanged.
- **Audit log (TASK-36):** exports, deletes, retention changes and adding a household member are recorded in `AUDIT_EVENT` (6) in the same transaction as the action, so a failed action leaves no event; saving the same retention window again is not a change, and the retention job's own deletions are not logged as events (it logs counts). An `add_member` event names the acting user: the household's owner when one exists, otherwise the added login, with the added login as the target. Child delete keeps the household's events. Household delete removes the household's events and adds its own `delete_household` event, the one row that outlives the household (two ids and a time). `GET /api/households/{household_id}/audit-events` lists the latest 100, newest first, for the household's owner only (403 `owner_only`), with the member's email (null once that login is gone) and a child action's child name while the child exists, and it shows the added login's email for an `add_member` event while that login still exists (ids are never reused, 6, so a later child or login is never named instead); the Privacy page shows owners a Downloads and deletes list. The household export includes the household's events as `tables.audit_event` (a child export has none).
- **No recordings switch (TASK-36):** each child has Record tries (`Child.record_attempts`, default on; child form, both term sets). Off, `POST /api/sessions/{session_id}/recordings` refuses with 422 `recording_disabled` and nothing is stored, so auto-assist has nothing to assess; parent scores are logged as usual. Confusion log audio and check recordings are made only when the parent records them, so the switch does not cover them. Turning it off does not delete recordings already made (delete them with the retention window, 17, or the child).
- **Privacy policy and terms (TASK-22):** public pages at `/privacy` and `/terms` (no login, the plain set, like the rater page), linked from the login screen and the Privacy page, each with a draft banner. The wording is in `web/src/text/policy.ts` and describes the app as built: what is stored, where, what leaves the household (the redacted LLM text, the scoring helper once it exists, rater links, Cloudflare, backups), how long it is kept and the parent's choices (export, delete, retention). Bracketed items (owner name and contact, server region, LLM and speech providers, backup and log periods, the COPPA statement, liability and governing law) are for the owner before publishing.
- **On the device (TASK-21, 19.1):** the browser keeps only what offline practice needs, and none of it holds the child's name, DOB or nicknames. localStorage: `ss:attempts:<session_id>` (unsent attempts: client id, time, activity, target and word ids, level, result, error type), `ss:attempts-refused:<session_id>` (attempts the server refused, with the HTTP status and error code, until the parent sends them again or discards them), `ss:attempts-owner:<session_id>` (a tab id and a time), `ss:session-end:<session_id>` (an end still to send) and `ss:sync-last` (when tries last reached the server); sessionStorage `ss:tab-id`. Cache Storage: `ss-shell-<version>` (the built app files, no household data) and `ss-media` (household pictures and the parent's word recordings fetched while signed in). Memory only, for the session in progress: the planned rounds and copies of their pictures and recordings, released when the next session starts and on sign-out; a copy still loading when they are released is dropped when it arrives. Sign-out deletes `ss-media` and the in-memory copies; so does a login that expires. The browser's own HTTP cache may still hold media files fetched while signed in, but `/api/media/...` is sent `private, no-cache` (19) and both the worker and kid mode fetch it with `cache: "no-cache"`, so a kept file is handed back only after the server's household check answers 304: signed out, or signed in to another household, the browser gets the 401 or 404 instead (TASK-37). One gap is transitional: a file the browser stored before 1.49, under the old `private, max-age=86400`, can still be answered from the HTTP cache without the server for what is left of its 24 hours when the load does not go through the worker or kid mode's copy (an `<img>` or `<audio>` on a page the worker does not yet control, such as the first load after install or a hard reload, or a browser without the worker), so for up to a day after that deploy a signed-out page can still show such a picture; every file stored after it revalidates. The attempt queue is not deleted on sign-out or expiry, so tries made offline or before a login lapsed still reach the server after the next sign-in; signing in to another household on the same device sends them to sessions that household cannot see, which answer 404 and are kept as refused tries for the parent to discard. Deleting the household (TASK-36) clears that household's keys on the device it is deleted from: before the delete the page asks the server which session ids stored on the device belong to the household (`GET /api/children`, then `GET /api/sessions/{id}` for each stored id), and after a successful delete it stops their queues and removes `ss:attempts:`, `ss:attempts-refused:`, `ss:attempts-owner:` and `ss:session-end:` for those ids; a queue whose post was out when the delete succeeded writes nothing back when the reply comes. Sessions of another household or login, and any the server could not be asked about, stay. On other devices the household's tries can no longer be sent and stay as refused or paused tries until a parent discards them. Kid mode holds the child's name in memory for the start screen, as before; it is never written to storage or a cache.
- **Data minimization:** the only identifiers stored are the child's first name and DOB. Auto-assist (15) sends a child's attempt recordings to a pronunciation provider only when that child is opted in and a provider is configured (none is, until TASK-19), with the expected word and age in months only. The LLM receives redacted text and age in months only, with the parent-checked redaction in section 16; a pasted report still carries the SLP's own wording, so this holds only as well as that review.

## 19. Deployment and operations

```mermaid
flowchart LR
    DEV["Developer<br/>push to main"] --> GH["GitHub Actions"]
    subgraph CI["CI pipeline"]
        T1["ruff + pytest"]
        T2["tsc + vitest"]
        T3["OpenAPI types up to date?"]
        B["vite build → web/dist"]
    end
    GH --> T1 --> T2 --> T3 --> B
    B -->|"rsync over SSH"| VM["Linode VM"]
    VM --> MIG["alembic upgrade head"]
    MIG --> RS["systemctl restart sound-sprouts"]
    USERS["Users"] --> CFL["Cloudflare<br/>(proxied DNS, Full strict TLS)"] --> CAD["Caddy :443"] --> UV["uvicorn"]
```

- **VM:** small Linode, Ubuntu 24.04 LTS (its Python is the 3.12 the app pins). uvicorn runs under systemd on loopback, behind Caddy. The `deploy` user owns the code (`/opt/sound-sprouts/releases/<id>`, `current` symlink) and may only start the migration unit and restart the app; the `sound-sprouts` service user owns the data (`/var/lib/sound-sprouts`) and runs the app and the backups.
- **TLS:** Cloudflare proxies the hostname with SSL mode Full (strict); Caddy serves a Cloudflare Origin CA certificate and requires Cloudflare's client certificate (Authenticated Origin Pulls), so the origin answers only Cloudflare. No ACME on the VM; the firewall allows 22 and 443.
- **Serving:** the app, not Caddy, owns status codes and cache headers: unknown `/api` paths (bare `/api` included) are JSON 404s, hashed `/assets/*` are cached for a year as immutable, a missing asset or file-like path is a 404 rather than the SPA index, and `index.html` is `no-cache`. For the PWA (19.1): `/sw.js` and `/manifest.webmanifest` are `no-cache` (so a deploy's new service worker is found on the next check; browsers fetch the worker script past their HTTP cache anyway, and Cloudflare does not store `no-cache`), the manifest is `application/manifest+json`, and icons under `/icons/` are `no-cache` like other unhashed files. The worker lives at the root, so its default scope is `/` and no `Service-Worker-Allowed` header is needed. Anything that carries a rater token is `no-store`: the SPA index served at `/rate/<token>`, and every `/api/rate/...` answer, the 404 included. The SLP summary PDF and the rater recording stay `private, no-store`; `/api/media/...` is `private, no-cache` with its ETag: a browser may keep the file but asks the server before every use, and a matching `If-None-Match` is answered 304 only after the household check (TASK-37). Tests: `tests/test_pwa.py`.
- **Deploy:** after CI passes on `main`, the deploy job rsyncs the runtime files into a new release directory, then `uv sync`, `alembic upgrade head` and `systemctl restart sound-sprouts`, with a health check and rollback to the previous release when the migration, the restart or the health check fails. The health check opens the database and checks that every model table exists. Migrations must stay compatible with the previous release for one deploy. SQLite DDL is not transactional through the driver, so before a pending migration the database is copied with `VACUUM INTO` to a fixed `pre-migrate.db` beside it (overwriting the previous copy), and a migration that failed part way is undone by restoring that copy (Backlog doc-2); a failed migration leaves a marker that blocks further snapshots and migrations until the copy is restored or the operator clears it, so the next deploy cannot overwrite the copy. Migrations run with SQLite foreign keys off (`migrations/env.py` turns them off on the connection before alembic's transaction begins; the app's own connections keep them on): batch mode rebuilds a table with `DROP TABLE` and a rename for many changes, and with foreign keys on that drop would fire every `ON DELETE CASCADE` and `SET NULL` pointing at the table, emptying sessions, attempts or recordings while the migration still succeeds. Before the run commits, `PRAGMA foreign_key_check` must return no row, or the migration fails and the snapshot is restored. New migrations avoid needless rebuilds (a plain value as an added column's `server_default`, not a SQL expression), and `tests/api/test_migrations.py` steps every revision up and down over a database with a row in every table and checks that every row and value stays. When the database is already at a revision the release does not know (a manual rollback to an older release), the migration is skipped and the older code runs on the newer schema.
- **System libraries for the PDF (TASK-18, TASK-38):** WeasyPrint loads Pango and HarfBuzz from the system. `deploy/install.sh` installs `libpango-1.0-0 libharfbuzz0b libpangoft2-1.0-0 libharfbuzz-subset0 fonts-dejavu-core` on the VM (re-run it once after the deploy that first ships the PDF; until then the PDF route answers 503 `pdf_unavailable`, 14), and CI installs the same packages with an apt step before the tests, so the real-PDF test runs there. On a Mac, `brew install pango` (Backlog doc-2).
- **Journal retention (TASK-36):** `install.sh` installs `deploy/journald/sound-sprouts.conf` as a journald drop-in: entries older than 30 days are deleted (`MaxRetentionSec=30day`) and the journal is capped at 500 MB (`SystemMaxUse=500M`). The journal holds the app's, Caddy's and the jobs' logs, which carry no recordings or child names (16, 18).
- **Recording retention:** `sound-sprouts-retention.timer` runs `python -m app.retention` daily at 03:00 as the service user, enabled by hand once the database exists (like the backups, so a fresh VM before its restore never gets an empty database); the app also runs it at startup (17).
- **Backups:** Litestream replicates SQLite continuously to Linode Object Storage (the app runs SQLite in WAL mode with a busy timeout, which Litestream needs); media is synced nightly with rclone, keeping locally deleted files under a dated prefix, `media-deleted/<date>/`. After each sync the same run (`deploy/media-backup.sh`) purges the date folders older than `MEDIA_DELETED_DAYS` (in `backup.env`, default 90; the folder's date is when the file left the server, since an object's own time is the original file's) and logs counts only; `media-backup.sh prune --dry-run` shows what would go (TASK-36). A restore from Object Storage to a fresh VM is tested in stage 1, before daily use starts, and again before inviting anyone else; Backlog doc-2 (DEPLOY) holds the procedure and the log of restore tests.
- **Auto-assist provider:** `AUTO_ASSIST_PROVIDER` in `.env` is `none` by default, so production assesses nothing until TASK-19 adds Azure and its key; `fake` is for local development only; `azure` refuses to start until then (15).
- **Secrets:** `.env` on the server, readable only by the service user; the backup credentials sit in a separate file of the same kind that only the backup jobs load. GitHub Actions holds only the deploy SSH key; host and host key are plain variables. Third-party actions are pinned by commit SHA, and server binaries by version and sha256, under the same two-week rule as the dependencies.

### 19.1 PWA and offline practice (TASK-21)

The app installs to a phone's or iPad's home screen and keeps a session going without a network once it has started online. Starting a session, parent mode and the rater page still need the network.

- **Manifest.** `web/public/manifest.webmanifest`, linked from `index.html`: `id`, `start_url` and `scope` `/`, `display: standalone`, name Sound Sprouts, short name Sprouts, `background_color` the soft style's `--bg` (`#faf6ef`) and `theme_color` its `--accent` (`#2f7350`) (a test keeps them equal to the `:root` tokens), icons 192 and 512 (`any`), a 512 `maskable` with the sprout inside the safe zone, and the SVG. `index.html` also carries `theme-color`, `apple-touch-icon` (180), `apple-mobile-web-app-capable`, `mobile-web-app-capable`, `apple-mobile-web-app-title` and `apple-mobile-web-app-status-bar-style`. The icon is a simple sprout drawn by `scripts/make_icons.py`, which writes the SVG and renders the PNGs with Pillow (no trademarked art; rerun it after changing the drawing).
- **Service worker.** Hand-written (`web/src/pwa/sw.ts`), no Workbox: its rules are pure functions in `web/src/pwa/rules.ts` that the unit tests read directly. A small Vite plugin (`web/src/pwa/plugin.ts`) runs after `vite build`: it lists every file in `web/dist` except `sw.js` and source maps with a content hash (`precache.ts`), derives the version from that list, and builds `sw.ts` as one IIFE file at `dist/sw.js` with the list and version inlined, so any change to the app changes the worker's bytes. It is registered only in production builds, from `/sw.js` with scope `/`, never on `/rate/*` pages (a rater's browser gets no worker).
  - **Precache:** on install every listed file goes into `ss-shell-<version>`, keyed by URL and revision; files whose revision is already in an older shell cache are copied, not downloaded. Activation deletes older `ss-shell-*` caches and claims open pages.
  - **Requests it answers:** same-origin GETs only. A precached file comes from the shell cache. A navigation to an SPA route (no file extension, not under `/api` or `/rate`) gets the cached `index.html`, so the app opens offline. `/api/media/<key>` (a household picture or recording) is network first with a 5 second limit, fetched with `cache: "no-cache"` so the browser's HTTP cache revalidates instead of answering; a 200 without `no-store` is stored in `ss-media` (at most 300 entries, oldest dropped; storing is best effort, so when the store or the trim fails, for example a full disk, the page still gets the server's 200), and the cache answers only when the network fails or is slow. Online, every media request reaches the server's household check. Range requests (how Safari loads audio) take the same route (TASK-37): online the server answers them (its 206 is never stored); when the cache answers, one `bytes=` range is cut from the stored file as a 206 with `Content-Range`, `Accept-Ranges` and `Content-Length`, a range past the end is a 416, and several ranges get the whole file; with nothing stored the network error stands. So a recording without an in-memory copy (the 8 second wait passed, the 60 MB cap, a failed copy) still plays offline once it is in `ss-media`. The route lives in `web/src/pwa/mediaRoute.ts` with the cache and fetch passed in, and a network failure after the cache has answered is caught.
  - **Never touched:** any non-GET, other origins, `/rate` and `/rate/*`, `/api/rate/*`, every other `/api/*` path (JSON, the PDF, auth), and any response with `no-store` in `Cache-Control`. The server's own headers (19) are the second line.
  - **Messages:** `SKIP_WAITING` (activate the waiting version) and `CLEAR_MEDIA` (delete `ss-media`).
- **Updates.** The page checks for a new worker when it becomes visible and every hour. A new version installs in the background and waits; parent mode then shows "A new version is ready" with a Reload button, which tells the waiting worker to take over and reloads that tab once it has. Kid mode never shows the prompt and never reloads itself, so a session in progress is not interrupted; a tab that did not ask for the update keeps running the version it loaded until it is reloaded. So the attempt batch, session start and session end must accept the previous release's payloads for at least one deploy cycle (the deploy checklist in Backlog doc-2, TASK-37); otherwise an old tab's queued tries come back 422 as refused tries.
- **Install hint.** Settings has an Install section: a button that calls the saved `beforeinstallprompt` event where the browser offers one (Chrome, Edge, Android); on iPhone and iPad (Safari, including iPadOS reporting itself as a Mac) the Add to Home Screen steps; "installed" when the app already runs standalone; otherwise a pointer to the browser's menu. The event is captured at startup, before any screen mounts.
- **Offline practice.** Starting a session needs the server (the plan is made there, 10); offline, kid mode says so in friendly words and offers Try again. Once a session starts, kid mode fetches every picture upload and word recording its rounds name into memory (object URLs, at most 60 MB, waiting up to 8 seconds before the first round) and plays from those copies, so the rounds, pictures and recordings keep working with the network gone; the same fetches also fill `ss-media` through the worker. Scoring taps go into the attempt queue (10), which is written to localStorage synchronously in the tap, so nothing waits on an async store. When the session ends offline the reward still shows; the parent menu shows the tally counted on the device and says the full summary and any suggestions arrive once the tries are sent. A reload while offline ends practice for that session (the plan lived in memory); its tries are kept and sent later.
- **Sync.** Each session's queue posts its tries in order, at most 100 per batch, retrying with backoff (1 to 30 seconds), at once on the `online` event, and on every app start after sign-in (10). The queue and the end call use a client without the app's global 401 handler, so a login that lapses mid-session never pulls the child's screen to the login form. Responses: 2xx accepted or duplicate ids leave the queue (a resend after a lost reply is answered as duplicates, SPEC 10 idempotency); a request with no answer after 20 seconds is aborted and resent with the same client ids; network errors, 5xx, 408, 409 and 429 retry; 401 pauses the queue (no retries) and keeps everything until a parent signs in, then it resumes; 422 resends the batch one try at a time and keeps each try refused on its own in `ss:attempts-refused:<id>` with its status and code; 403 or 404 (the session is not this login's) keeps the whole queue there the same way. Nothing is dropped without the parent seeing it.
- **Sync indicator.** Parent mode (under the top bar) and the kid-mode parent menu show the number of tries waiting, when tries last reached the server, and why they are waiting (offline, retrying, or sign in again, with a Sign in button); refused tries show as an error with Try again (put them back in the queue) and Discard. The login screen says how many tries are waiting to send after sign-in. Nothing shows when everything is sent.
- **Sign-out.** Deletes `ss-media` and the in-memory copies (18); the attempt queue stays. When tries are still waiting, a session end is still to send or refused tries are kept, parent mode's Sign out first says so (they stay on this device and are sent after the next sign-in; refused ones wait for the parent; another household's sign-in can't send them) with Sign out anyway and Cancel (TASK-37).
- **What only a real device can check** (owner test list in the TASK-21 notes): install from Safari on iPhone and iPad and from Chrome on Android, the standalone window and icons, the worker installing and serving the app offline, offline practice with airplane mode (including a large word recording played offline without its in-memory copy, which now comes from `ss-media` through the Range answer above: built and unit-tested, not yet checked on an iPad, TASK-37), the update prompt after a deploy, and storage eviction (iOS may clear a site's storage after weeks without use; an installed app is exempt).

## 20. Development workflow

- **Python:** `uv` for environments and the lockfile, `ruff` for lint and format, `pytest`.
- **Frontend:** Vite, React, TypeScript (strict), Vitest. Needs Node 22.12+ (Vitest 5); on this machine the default Node is 18, so frontend commands put a newer Node on `PATH` per command. npm has no `exclude-newer`, so frontend dependencies are added or refreshed with `npm install --before=<date at least two weeks back>` (Backlog doc-2, Dependency updates).
- **Dev loop:** `make dev` runs uvicorn with reload and the Vite dev server, which proxies `/api` to uvicorn.
- **API types:** `make types` regenerates `web/src/api/schema.d.ts` from `/openapi.json` and `web/src/api/serverCodes.ts` from `app/messages.py`; CI fails if either is out of date.
- **Reference data:** `make export-reference` produces a printable table of norms and processes with sources and review status, and each name in its clinical and plain form (plus each process's what-you-hear label), for the SLP to mark up.
- **Tests that matter most:** reference cross-checks (including the required plain names), pair derivation, position detection, age-norm flags, scheduler decisions, household isolation, media authorization, attempt idempotency, LLM output validation (with recorded fixtures, no live calls in CI), the offline queue's replay and failure states and the service worker's caching rules (read from `rules.ts`, not a running worker; 19.1), the media route's revalidation, offline answers and Range slicing (`mediaRoute.ts` with a stand-in cache and fetch), media headers and the 304 after the household check, and media leaving the device on sign-out, an `/api/auth/me` 401 and any other 401, including copies in flight (18, TASK-37), and deletes that leave rows and files whole when the commit fails, with every table and file counted (18). For progress and the SLP summary (14, TASK-38): the error fold at exactly five and six types on screen and in the PDF, one-decimal accuracy, the chart greys in every style, a close weight other than 0.5 from an accuracy and a time-based approach, 23 h and 25 h days and an attempt in the repeated hour, the 503 `pdf_unavailable` with WeasyPrint's import failing (ImportError and OSError), and the confusion highlights leaving out labelled entries before the range and private heard forms before counting. For attempt recordings (15, TASK-39): a parent word recording, confusion and probe audio, a picture, a sibling's and another household's attempt recording and a row naming no child are refused 422 `invalid_attempt_recording` while the child's own (from any of the child's sessions) is accepted; the parent's model and a sibling's attempt recording survive `delete_child` and are left out of the child export, also when an attempt from before the rule names them; an ended session (by its end call, by the next start, or by an end that commits while the upload is read) refuses uploads with 409 `session_ended` and stores nothing while late attempts, one naming an earlier upload included, still land; and the retention job clears attempt recordings made through the upload route and attachment (files, rows, `Attempt.recording_key`, an unattached upload too) while the attempts, parent scores and stored suggestions stay. For schedulers and suggestions (11, TASK-40): the history cutoff with a device clock behind and ahead, two closes of one session evaluating once, a Cycles target leaving while another joins in the same gap, `turns_done` after an archive and reactivation, two approvals (or an approval and a dismissal) of one suggestion applying once, a Cycles "looks resolved" approved end to end, an approach change bound to the previewed set, a kept mastered target moved, stored settings with unknown keys, and suggestion cards after 409 `suggestion_stale` or `suggestion_resolved` and with two answers in flight. For the confusion log and analysis (12, TASK-41): a log longer than one chunk sent in chunks numbered from 0 with the labels merged back onto the right entries, an index outside its chunk ignored rather than given to the next chunk, a failing chunk storing nothing (503 `analysis_llm_unavailable`), the stored result holding no `processes` or `substitutions` while reads still count them, a delete that finishes while a save is in flight staying deleted, and the hold-to-record button ignoring a secondary button and a second finger, keeping a captured recording when the finger slides off and ending it on slide-off once capture is lost or was refused; also a reactivated target planning without a deleted household word (5.4), `VOWEL_IDS` matching `content/phonemes.yaml`, and `probe_items_private` listing its words with and in both term sets. For parent text (3.1, 9.2, TASK-42): weak syllable deletion and consonant harmony at isolation and syllable get `sound_level_no_sound` needs with no sounds (a recorded model changes nothing) and approval refuses them, with the warning, level labels, pick hint and child page saying to use words and showing no record link in both term sets; `SayItBuilder.build` raising the coded reason without `why_not` first; a client-written error rewording on a mounted screen when the bundle is swapped; a term-bearing line on the mounted Settings screen rewording when the terms toggle changes; the recording link naming the sound in each term set; heard lines keeping a shared position limit and dropping mixed ones; and a goal stored with plain-string notes and unmapped items reading back through `GET /api/goals/{id}` with `code: null`. For kid mode and the styles (3.2, 10, TASK-43): `styles.test.ts` reads `styles.css` for what jsdom cannot lay out: `touch-action: none` on `.hold` (the confusion page's hold-to-record: a pan would cancel the hold on a phone) and on `.taps` (the gate's tap buttons, TASK-45), the Grown-ups corner above the sticker overlay and below the gate, legends floated inside their panel, the parent nav wrapping rather than scrolling, and the Approved pill on the ok colors; and a household switch keeping the previous `data-style` until the new household's settings arrive, and dropping it (soft) when they fail to load. For the parent gate's triple tap (10, TASK-45): `kid/gate.test.tsx` checks three quick taps opening it once, one or two taps doing nothing but the faint tint, a pause longer than the window starting the count again, mouse, touch and pen alike, the third pointerdown leaving the question hidden and a click on the backdrop neither submitting nor closing it, only the matching pointerup over the button opening it, pointercancel or release outside resetting without opening, a tap counted once when its pointerdown and click both arrive, the 1000 ms click suppression boundary, touch pointerdowns default-prevented without cancelling mouse pointerdowns, keyboard clicks counting, and the right button and a second finger ignored; `kidmode.test.tsx` opens the gate with three taps from the corner and at the back button's tap step. For the sticker schedule (10, TASK-47): `kid/stickerSchedule.test.ts` uses a seeded random source to check gaps between 1 and 2 × `reward_every`, the count staying within one of tries / `reward_every` at every try, the long-run average gap, a gap that varies, and no stickers at 0. For pausing behind the gate (10, TASK-70): `kid/pause.test.tsx` checks the clock keeping a timer's time left across one or several pauses, a timer set while paused starting on resume, cancel while running or paused, and the hook restarting when it turns on again; `kid/audio.test.ts` checks a held recording and held speech resuming where they were, a stop while held resuming nothing, and a carrier phrase's recorded word waiting while held; `kid/gatepause.test.tsx` checks the time limit, feedback, the "What did you hear?" timeout, the sticker and the listening gap not running while the gate or menu is open, speech paused and resumed (and not resumed after End now), and focus moving in, Tab and Shift+Tab trapped, Escape closing and focus returning, for the gate's question and tap steps and the menu.

- **TASK-45 parent-gate regressions (10):** the third touch pointerup keeps the tap button mounted until its following click, so a click at the future Continue/Back location cannot submit or close the gate; a missing click opens through the fallback, keyboard clicks and the corner gate still work, and the third-press fill remains visible. Covered by `gate.test.tsx` and `styles.test.ts`.
- **TASK-46 add-member (18):** `app.seed.add_member` creates a user with an argon2 hash and the requested `Membership`, attaches an existing login without changing its password, and refuses unknown household, invalid role and duplicate membership with no row changes. The audit event is written in the same transaction and absent on failure. A user with two memberships can read and modify children in each household and still cannot see a third household's data. Household export lists the added member; household delete removes a login that then belongs to no household and keeps one that does. `scripts/add_member.py` handles its arguments and refusals. Covered by `tests/api/test_add_member.py`, `tests/api/test_isolation.py`, `tests/api/test_data_rights.py` and `tests/test_add_member_script.py`.
- **TASK-51 kid-mode colors (6, 10):** `tests/api/test_kid_colors.py` covers the `theme` default (not picked from the name or interests), saving every scheme, a PATCH without the key or with null keeping it, 422 on an unknown value, a stored unknown value read as `theme`, the scheme surviving a settings edit and an age-band reset, per-child and per-household isolation, and the child and household exports; `test_migrations.py` upgrades and downgrades an existing child. `styles.test.ts` checks the `[data-kid-colors]` blocks against `KID_COLOR_IDS` (only `--theme-bg` and `--theme-accent`, after `.kid`), contrast for every scheme, interest theme and the stars fallback, that the score buttons read no scheme token and keep right, close and not yet 40 degrees apart in hue in every style. `kid/colors.test.tsx` covers kid mode's default theme colors, a scheme applied on the start and play screens with the interest stickers kept, the unknown-value fallback, and the child form (swatches, the theme swatch following typed interests, saving only `kid_colors`, an unchanged pick sending nothing).

## 21. Build stages

| Stage | Scope | Done when |
|---|---|---|
| 1 | Project scaffold, auth (one household), child profiles with age defaults, reference data + loader + SLP export, word bank seed (CMUdict + emoji + parent picture uploads), parent word recordings, goal setup by picking from lists and pasting SLP goals (LLM via LiteLLM, with the eval harness so the model is chosen on evidence), say-it (word, phrase and sentence levels) and minimal pairs activities, parent scoring, idempotent attempt logging, parent gate, rewards, deploy to Linode with a tested restore | A parent can set up the child, approve targets, and run a say-it or minimal pairs session on a phone or iPad with every attempt logged. |
| 2 | Confusion log + analysis + inconsistency flag, Listening, accuracy and time-based schedulers, suggestions, approach switching, household words | The three approaches all run end to end; the confusion log produces ranked target suggestions. |
| 3 | Intelligibility probes and rater links, progress views, SLP PDF export | A one-click PDF covers a date range with charts. |
| 4 | Azure Speech (IPA TTS, pronunciation assessment), auto-assist scoring with the per-child agreement check | Auto suggestions show to the parent with an agreement score; isolation and syllable levels use IPA TTS. |
| Later | PWA install and offline practice (done, TASK-21, 19.1), release gate for other families, symbol set or AI picture source | |

## 22. Open items

- **Pictures:** decide whether a symbol set or AI images should replace uploads plus emoji, once the upload path shows which words are missing.
- **First child's targets:** 3 to 5 real examples of words and how they come out, or the SLP's written goals. Until then the seed word bank covers common processes for a 4-year-old. This also decides whether say-it or minimal pairs carries the first sessions: "enunciation" at 4 is often a distortion (/s/, /r/, /l/, "th"), which is say-it territory.
- **SLP review** of seed norms, processes and approach defaults.
- **Speech:** create an Azure account before stage 4 (or earlier, if isolation and syllable levels are needed sooner).
- **LLM model:** pick the starting model on the Go plan from the eval results, after confirming the Go plan's terms allow API calls from LiteLLM outside the opencode CLI.
- **Name:** domain and trademark check before going public.
- **CMUdict:** decide where the dictionary file comes from (which release, licence note) and how it reaches production (`CMUDICT_PATH` on the VM, through the deploy, or shipped in the repo). Until then confusion analysis (12) transcribes only word-bank words, and household words (5.4) come from the LLM suggestion or the parent's manual entry.

## Changelog

- 1.0 (2026-11-05): initial agreed spec.
- 1.1 (2026-11-05): review fixes. Parent recordings and household-owned media get their own table and a guarded media endpoint; `Position` drops `cluster` for an `in_cluster` flag; vowels join `phonemes.yaml`; attempts carry client UUIDs and stale sessions auto-close; the accuracy scheduler windows by attempts per target and shows "needs N more"; Cycles keeps rotation state on the child and defines its probe; pair derivation covers deletions and phoneme classes; age-norm flags are never stored; approach switching and unsupported levels are defined; redaction is parent-reviewed and the privacy claim narrowed; parent picture uploads, say-it, parent recordings, the LLM eval harness and a restore test move into stage 1; listening exposures don't count toward goals; rater ratings store per-item results; suggestions get timestamps; audio plays on tap for iOS.
- 1.2 (2026-11-05): Approach gets source and review so the SLP's review of approach defaults is recorded; age_defaults is a product setting and carries no review block.
- 1.3 (2026-11-05): frontend toolchain needs Node 22.12+ (Vitest 5 chosen in TASK-1); section 20 updated from 20.19+.
- 1.4 (2026-11-05): `Substitution` gets an optional `in_cluster` flag so cluster reduction's deletions (snow/no) apply only inside clusters and don't also derive singleton pairs (sun/un); version line at the top brought up to date (it still read 1.2 after 1.3).
- 1.5 (2026-11-05): Process.elimination_age_months is nullable so atypical or unsourced processes ship without an invented age; the engine treats a null age as no age-norm flag.
- 1.6 (2026-11-05): age-norm flags: a null mastery or elimination age gives no flag; cluster-reduction example is snow/no; Substitution.in_cluster false means singletons only; vocalic r (er, axr) counts as the /r/ sound for target word selection and position detection though it carries no norm.
- 1.7 (2026-11-05): TASK-3 engine decisions: vocalic r position rule (5.1); position and cluster definitions; `Target.in_cluster` nullable (null = either); `TargetWord.role` values and stable derived pair ids; `Target.status` values; isolation and syllable recorded models keyed `model:<level>:<phoneme_id>:<label>` in `WORD_RECORDING`.
- 1.8 (2026-11-05): PictureProvider.resolve takes an optional word_id so an upload can replace a seed picture (upload:<media_key> keys); WORD_RECORDING.word_id may also be model:<level>:<phoneme_id>:<label> for isolation and syllable models, and the dangling-id startup check must accept hw: and model: ids.
- 1.9 (2026-11-05): TASK-4 data model decisions: support tables `AUTH_SESSION`, `MEDIA_FILE` and `PICTURE_UPLOAD`; `Child.settings_band` for band-crossing offers; `LevelChange.from_status`/`to_status` and reason values; `GOAL.created_at`; CSRF header named; `DATABASE_URL` and `COOKIE_SECURE` in `.env`; a households router for words, pictures and recordings, and attempts under the sessions router.
- 1.10 (2026-11-05): TASK-4 review: on an approach change a kept target at a level the new approach can't run moves to the nearest supported level (next lower, else next higher), shown in the preview; targets must be of a kind the child's approach takes (drafts, approval, reactivation); a band crossing moves age-default settings automatically and tells the parent (`Child.settings_moved_from`, until acknowledged), while custom settings only get an offer.
- 1.11 (2026-11-05): TASK-5 LLM layer: `Child.nicknames` and a `REDACTION_TERM` table for the household redaction list; pasting SLP goals is two calls (redaction preview, then the proposal with the parent-approved text, redacted again); `GOAL.proposal` gains structured `unmapped` items and `suggested_approach_id`; proposed targets of a kind the approach doesn't take become unmapped with a reason, unsupported levels move to the nearest supported one; instructor JSON mode with required `targets`/`unmapped`; 503/502 errors; eval cases and recordings under `evals/` with a replay mode; the redactor also strips emails and phone numbers and keeps fractions, percentages and bare years.
- 1.12 (2026-11-05): TASK-5 review: the two-week supply-chain rule covers transitive dependencies (`[tool.uv] exclude-newer`); `LLM_TIMEOUT`; `GOAL.proposal.notes` for merged duplicates and moved levels; regenerate re-checks the old draft before archiving it; LLM prompt/reply logging goes to stderr; eval keys carry the cluster limit, with level and extra-unmapped columns; the redactor covers more date forms, the child's own DOB renderings, unseparated phone numbers, and name variants (hyphens, apostrophes, accents).
- 1.13 (2026-11-06): TASK-7 review: minimal-pairs pictures are a tappable shortcut beside the three-button bar (9.1); a session that reaches its goal on a mismatch ends after the mismatch picture; unsent attempts live in localStorage and are delivered on app start after login (10).
- 1.14 (2026-11-06): TASK-7 review round 2: replaces 1.13's tappable minimal-pairs pictures; the pictures are not buttons and the mismatch is scored through Not yet's "Heard tea" option (9.1). A reload keeps its tab's lease on unsent attempts, so they are sent at once (10).
- 1.15 (2026-11-06): TASK-8 deploy: section 19 spells out the server layout (deploy and service users, release directories), TLS through a Cloudflare Origin CA certificate with Authenticated Origin Pulls, the app owning 404s and cache headers for the SPA and assets, the deploy job's health check and rollback, SQLite WAL mode for Litestream, a separate backup credentials file, and SHA-pinned actions; section 20 records how npm dependencies follow the two-week rule.
- 1.16 (2026-11-06): TASK-8 review: the deploy rolls back on a failed restart too; the health check covers the database schema; a pre-migration `VACUUM INTO` snapshot undoes a half-applied migration (DDL is not transactional); the migration is skipped when the database is at a revision the release does not know, so a manual rollback works after a schema change (19). A failed migration blocks the next snapshot and migration until restored or cleared (TASK-8 review round 2).
- 1.17 (2026-11-06): TASK-31: SLP review labels (Unreviewed, SLP changed) become a household display setting, `show_review_badges`, off by default for new and existing households (2, 5); `Household.display_settings` holds the household's parent-mode display preferences, edited on a parent Settings screen (6).
- 1.18 (2026-11-06): TASK-30: isolation and syllable levels need a recorded model of one of the target's sounds: drafts may hold them with a warning and a link to record (Words & pictures, Sounds on their own); approval, manual level changes, reactivation and approach-change moves need a level that can run (9.2, 7); practice skips a target that can't run and explains it in plain words (10); schedulers never move a target to a level that can't run (11).
- 1.19 (2026-11-06): TASK-34.1: all parent- and kid-mode wording comes from a typed text dictionary in `web/src/text` (common part plus plain and clinical term sets, swapped at runtime through React context), with a test that fails on a missing key; the planned `terms` display setting (TASK-34.2) picks the set; server-sent text stays outside it for now (3.1).
- 1.20 (2026-11-06): TASK-34.2: processes, approaches and consonants carry an everyday `plain_name` (and processes and approaches an optional `plain_description`) next to the clinical name, required at startup (5); `ReviewRef` carries both; a household `terms` display setting (`plain` by default, or `clinical`) picks which one parent mode shows, from a two-option control on the Settings screen through an inner `TextProvider` (3.1, 6); levels, scheduler names, goal statuses and the session look shown on parent screens now come from the dictionary too (3.1); prompts unchanged (16).
- 1.21 (2026-11-07): TASK-34.3: the owner-reviewed plain-language wording pass. Processes require `plain_heard` (what a parent would hear, with an example), which labels error types on the "What did you hear?" panel in everyday words, with a sound-specific line for a sound target; clinical terms keep the process name (5, 5.2, 10). In everyday words: sound letters inside a sentence are quoted, scheduler config fractions show as percentages, recording warnings use the dictionary sentence instead of the server's /ipa/ message, and a word pair's heard option leaves the process out; a few screen strings that name a clinical idea move into the term sets (3.1).
- 1.22 (2026-11-07): TASK-34.3 fix round 1: a sound target's heard line names every sound the process swaps it for (Says “w” or “y” for “l” under gliding), and a process that both swaps and drops the sound uses `plain_heard` (3.1). Section 5 wording: the `description` fallback belongs to `plain_description`; `plain_heard` is required and has none.
- 1.23 (2026-11-07): TASK-34.4: server text a parent can see goes through the dictionary. HTTP errors a parent sees answer `{detail, code, params}`; planner skips, goal unmapped items and recording needs carry `code` and `params` beside their English, and goal notes become `{text, code, params}`; codes are registered in `app/messages.py` and generated into `web/src/api/serverCodes.ts` by `make types`; the frontend words each `server.<code>` in the active term set, and API errors are worded when shown rather than when caught (3.1, 10, 16, 20).
- 1.24 (2026-11-07): TASK-32.1: household display settings gain `walkthrough` (getting-started tips, default true) and `walkthrough_seen` (one-time tips seen, default empty); the child page shows a next-step panel (make a goal, or check and approve the newest draft) until a goal is approved, with Start practice secondary meanwhile, and an approved goal's review points on to Start practice; tips hide from a Hide tips link and come back from Settings (6).
- 1.25 (2026-11-07): TASK-32.2: the kid-mode start screen shows a one-time "For grown-ups" scoring card (the three buttons, the optional "What did you hear?" choice, praise only) while tips are on and `"scoring"` is unseen; Got it or starting marks it seen, and the first "What did you hear?" panel of that session shows an optional hint and does not close by itself (10).
- 1.26 (2026-11-07): TASK-35.1: new 3.2 Look and styles: every color, radius, shadow, font and spacing is a token on `:root`, no color literal outside a token block (checked by `web/src/styles.test.ts` with AA contrast pairs, the 44px `--tap` and state hues), styles switch by `data-style` on `<html>` with token-only override blocks, the warm soft default ships, and kid mode keeps its own child-facing tokens on `.kid`.
- 1.27 (2026-11-07): TASK-35.1 fix round 1: kid mode's isolation is now guaranteed, not only intended: `.kid` sets its own text color and re-declares `--font-heading` and `--heading-weight`, so the shared `h1` and `button` rules and inheritance from `:root` no longer carry a style into the child's screens; new `.kid` tokens `--kid-ink`, `--kid-muted`, `--kid-line`; parent-facing kid parts set `color: var(--ink)` again; `styles.test.ts` checks every child-facing element against the cascade and adds contrast pairs for text on state surfaces and edges on `--panel-tint` (3.2).
- 1.28 (2026-11-07): TASK-35.2: three more styles, playful, calm and plain, as `:root[data-style]` token blocks, picked per household from a Look choice in Settings through a new `style` display setting (default soft, unknown stored value read as soft); `HouseholdProvider` sets `data-style` on `<html>`; new `--radius-field` token so playful's pill buttons leave inputs rounded but not pills; `styles.test.ts` checks the style blocks by name against `STYLE_IDS`; 3.2 states that parent cards inside kid mode keep the kid font (3.2, 6).
- 1.29 (2026-11-07): TASK-9: confusion log quick-add. Where it lives (a child-page panel and `/parent/children/<id>/confusion`), hold-to-record behaviour, one multipart create request, `meant` and `heard` trimmed to 1 to 80 characters, list newest first with a `limit`, and delete of an entry with its recording (also on deleting the child) (12, 6).
- 1.30 (2026-11-07): TASK-10: confusion log analysis. `POST`/`GET /api/children/{child_id}/confusion/analysis` (run and store, newest), normalising rules, transcription from the word bank then an optional `CMUDICT_PATH` file, unmapped words reported as `not_in_dictionary` or `private` (redacted entries are not sent), counting and ranking rules, suggestions recomputed for the current approach (sounds-only approaches get the most-changed consonant), the inconsistency threshold `inconsistency_min_heard_forms` (default 3) in `content/analysis.yaml`, analysis-specific LLM error codes, the panel on the confusion log page (12); `CONFUSION_ANALYSIS` contents (6); goal source 3 through `POST .../goals/from-confusion` with no second LLM call (8); `CMUDICT_PATH` (16).
- 1.31 (2026-11-07): TASK-10 fix round 1: step 3 attributes each substitution to the labelled processes whose reference rules match it (leftovers to a labelled process that matches nothing), so per-process instances, the "mostly" line and the sounds-only suggestion use only that process's changes; counts are recomputed from stored labels on read (12). A set but unreadable `CMUDICT_PATH` is logged at startup and on first use (12); where CMUdict comes from is a new open item (22). Source 3 no longer listed with the LLM-proposal sources (8).
- 1.32 (2026-11-07): TASK-11: listening (auditory bombardment). `ListeningBuilder` is unscored, plays a target's picturable words once each at any level, and never makes a level runnable (9, 9.3); a new child setting `listening_items` (6, 8, 10 by age band, 8 for settings stored without it) gives each listening slot its word count, shared by the slot's targets, while the attempt goal goes to scored entries only; a target gets listening only with planned scored practice; exposures are not recent use for word rotation (5.6, 6, 9.3). Kid mode: one tap starts the list, words advance by themselves (17); exposures log with `result` and `scorer` null and count toward neither the goal nor stickers; the closing bombardment after the goal still plays (10). Summaries add `exposure_count` and `attempt_count` excludes exposures; accuracy is computed in one place that drops null results (11).
- 1.33 (2026-11-07): TASK-11 fix round 1: the closing bombardment after the goal or time limit is only the same target's listening straight after the scored round, never the next target's opening one (10); exposures are left out before the word rotation's window of recent attempts is taken (9.3); a slot's listening words share their remainder among the first targets instead of dropping it (9.3); an age-default child stored without `listening_items` gets its band's value on read, a custom one reads as 8 (5.6).
- 1.34 (2026-11-07): TASK-12: the accuracy and time-based schedulers. The interface returns a plan with new child state, an evaluation (suggestions plus state) and per-target progress, with placement shared through the planner and configs validated through the registry (5.3, 11). Accuracy: only targets practised in the ended session are judged; the window counts attempts since the target's last level change; level up goes to the next runnable level or to mastered at the top. Cycles: one target per turn, a session counts when it has scored practice on it, a target that can't run passes its turn, the probe is judged once per turn and "looks resolved" comes from a target's second turn on; `close_weight` for the probe (5.3, 11). Suggestions are stored on both end paths, deduplicated while open, and listed in the summary of the session that raised them (10, 11); scheduler state and suggestion detail contents (6); target responses carry `progress` for the child page's cards (11).
- 1.35 (2026-11-07): TASK-13: suggestions. List, approve and dismiss routes; approval re-checks status, the target's level and status and that `to_level` can run, then applies the move with `LevelChange(reason = scheduler)`; dismissing records `resolved_at` (11). New status `stale`: any `LevelChange` on a target, or a newer suggestion for it, closes its open suggestions, so a target has at most one open; a dismissed suggestion is not raised again until the target's next level change (for `resolved`, in the same cycle) (6, 11). `detail` always has `from_level` and `to_level` (6). A confusion analysis run stores its `mention_to_slp` as a suggestion with no target, deduplicated on the text and on the words already noted (6, 12). The child page shows a Suggestions panel and the kid-mode parent menu the session's suggestions, both with Approve and Dismiss (10, 14).
- 1.36 (2026-11-07): TASK-14: approach switching audited against 7, 9 and 11, no rule changed. Section 7 now states the routes, the 409 `approach_change_confirm` until `archive_unsupported`, that kept targets keep their status (a mastered one stays mastered), that the child's scheduler state resets and pre-switch practice counts toward nothing after it, that the same approach is a no-op, and that a draft from the previous approach is re-checked at approval (7). The child page reloads its suggestions with its targets, after an approach change or an approval, and a level move in the preview reads as the nearest level the new approach can practise, which is also true when the move is for a missing recording (7, 14).
- 1.37 (2026-11-07): TASK-15: household words. Section 5.4 now states the routes, the spelling rule, the resolution order (bank duplicate refused with 409 `household_word_duplicate`, then `CMUDICT_PATH`, then the new LLM task `transcription` only with `LLM_API_KEY` set and a word no household redactor changes, else manual; LLM failures fall back to manual quietly), the checks every transcription passes (reference phoneme ids, one vowel per syllable), `ipa_source`, the manual phoneme picker with syllable breaks, emoji or uploaded pictures, the delete rule (409 `household_word_in_use` while an active target or a draft goal names the word; otherwise hard delete, or `deleted_at` when history names it so `hw:` ids stay valid) and the words-page panel. Section 6: `HOUSEHOLD_WORD` gains `ipa_source` and `deleted_at` (migration `c4e8a1f2b7d6`). Section 16 lists the three LLM tasks, `LLM_MODEL_TRANSCRIPTION` and the transcription eval cases. Section 22's CMUdict item: until it ships, household words come from the LLM or the parent.
- 1.38 (2026-11-07): TASK-16: intelligibility probes and rater links. Section 13 now states how probes are built (seed-word picture items, typed free-talk items, create then record, fixed once rated), the parent routes, the rater link (renew issues a new token, stop, needs a recording and items), the public rater page and its three token routes with up to 10 ratings per probe, the metric (per rating and pooled per probe, counted from verdicts) and what TASK-17 reads. Source 4 (8) gets its route, input, the new LLM task `intelligibility` with `LLM_MODEL_INTELLIGIBILITY` and eval cases (16), its codes and `intelligibility_reason` notes shown as why on the review screen (6). Section 18 gets the token gate, the no-CSRF rule for rater routes, the referrer policy and the access log filter. Section 6 states the probe and rating JSON; no migration.
- 1.39 (2026-11-07): TASK-16 fix round 1. Source 4 runs the practised words through the child's redactor too (8); typed free-talk words the redactor changes are refused with `probe_items_private` and the page says the listener sees them, and a probe's recording and words are fixed while an unexpired link is out (`probe_link_live`) (13); Caddy's access and runtime logs filter the rater token, so only Cloudflare's logs are outside (18, Backlog doc-2).
- 1.40 (2026-11-08): TASK-17: progress views. One route, `GET /api/children/{child_id}/progress`, answers accuracy per target and level, level changes, error types, practice volume and the intelligibility trend over a date range in the device's time zone (default the last 12 weeks, weekly), worked out on every read and reused by the SLP summary PDF; codes `progress_range_invalid` and `unknown_timezone`; the progress screen with Recharts charts, empty states and numbers tables, linked from the child page (14). Section 13's metric line now points at the progress route. Chart color tokens join the style tokens (3.2).
- 1.41 (2026-11-08): TASK-18: SLP summary PDF. `GET /api/children/{child_id}/slp-summary.pdf` renders the weekly progress series, targets and level changes, accuracy and error charts with tables, the intelligibility trend, confusion highlights recounted for the range and `mention_to_slp` notes through a Jinja2 template with Python-drawn SVG charts and WeasyPrint; clinical terms always, age not name, free text through the redactor, a name-free file name; Download link on the progress page (14). WeasyPrint and Jinja2 pinned; Pango needed on the VM and Mac (3, Backlog doc-2).
- 1.42 (2026-11-08): TASK-20: auto-assist scoring with the agreement check. Section 15 now states the `PronunciationAssessor` interface (`app/speech/assess.py`) with the `none` (default) and deterministic `fake` providers and `azure` refused until TASK-19, `AUTO_ASSIST_PROVIDER` (16, 19), the per-child opt-in `Child.auto_assist` (a column, migration `d7a3f9e1c2b5`; 6, 7), the attempt recording upload, the server gate, suggestions stored in `Attempt.auto_suggestion` after each batch and never over the parent's result, the agreement route with percent agreement and Cohen's kappa (null below 20 pairs; code `agreement_range_invalid`), the child page panel and form checkbox in both term sets, and that nothing of it reaches kid mode. Section 18 notes what leaves the household.
- 1.43 (2026-11-08): TASK-20 fix round 1. An attempt recording's media row names its child (`MediaFile.child_id`, migration `e2b6c8d4f1a3`, 6), and deleting the child removes every attempt recording uploaded through the child's sessions, attached to an attempt or not (15, 18); uploads to an ended session stay allowed for queued attempts; a failed suggestion store is logged by class name only and the batch goes on (15).
- 1.44 (2026-11-08): TASK-20 fix round 2. Migrations run with SQLite foreign keys off and fail on any `PRAGMA foreign_key_check` row, so a batch table rebuild no longer cascades deletes (`b31d5e7a9c40` emptied everything under `household`, `d7a3f9e1c2b5` sessions and attempts, `e2b6c8d4f1a3` model recordings and picture uploads); `d7a3f9e1c2b5` adds its column in place; every revision is tested up and down for kept rows (19).
- 1.45 (2026-11-08): TASK-21: PWA install and offline practice. New 19.1: manifest and icons, a hand-written service worker built by a Vite plugin (precached app shell, SPA navigation fallback, network-first household media cache, nothing under `/rate` or other `/api` paths and nothing `no-store`), the update prompt that never interrupts kid mode, the install hint in Settings, offline practice of a session started online (media copied into memory at the start), and the sync rules: 401 pauses, a hung post is aborted and resent, refused tries are kept for the parent, the end call is stored until sent, and a sync indicator. Platform row (2), session lifecycle (10), on-device storage (18), PWA and rater-token cache headers (19), tests (20).
- 1.46 (2026-11-08): TASK-22 (release gate, the buildable part). Data export per child and per household (a zip of `data.json`, `media/` and `README.txt`), household delete with an owner password check, a completeness test for child and household delete over every table and file (18); recording retention per household for the child's voice (`keep`, 30 days, 90 days, 1 year) with a daily job and timer (17, 19); draft privacy policy and terms pages at `/privacy` and `/terms`; the COPPA engineering review in Backlog doc-3 (COPPA). The provider switch, the second restore drill and opening signup stay with the owner (18).
- 1.47 (2026-11-09): TASK-36. Deletes commit the database change first and remove files after the commit; a failed commit leaves rows and files, and an upload in a rolled-back transaction is removed (18). A refused household delete is tested over every table, file, membership and login (18, 20). Deleting the household clears its unsent tries from that device (18). The audit log of exports, deletes and retention changes (`AUDIT_EVENT`, owner-only list on the Privacy page, in the household export) and the per-child Record tries switch (`Child.record_attempts`, 422 `recording_disabled`), migration `f5a1c7e3d9b2` (6, 15, 18). The media backup prunes `media-deleted/` after `MEDIA_DELETED_DAYS` (default 90) and the journal keeps 30 days (19). The consent step for signup and invites still waits on the owner's choice of method (18).
- 1.48 (2026-11-09): TASK-36 fix round 1. Household, user and child ids are never reused (SQLite `AUTOINCREMENT`, migration `a8c2e4f6b1d3` rebuilds the three tables and raises their sequences past ids the audit log names), so a new household never inherits a deleted household's audit events and a later child or login is never named on a deleted one's events (6, 18). An attempt queue closed by a household delete while a post was out writes nothing back (18). The after-commit file hook ignores SAVEPOINT releases (18).
- 1.49 (2026-11-09): TASK-37. Household media is sent `private, no-cache` with its ETag and a matching `If-None-Match` gets a 304 only after the household check; the worker and kid mode fetch it with `cache: "no-cache"`, so the HTTP cache never hands a file stored after this release back without the server (18, 19, 19.1); a file stored under the old `max-age=86400` can still answer a load outside the worker until its 24 hours run out (18, fix round 1). Releasing the in-memory copies drops copies still loading. Range requests for media go through the worker's media route and are answered from `ss-media` as a 206 when offline or slow (the iPad airplane-mode check stays an owner step). Sign-out warns when tries are still on the device. API changes must accept the previous shell's payloads for a deploy cycle (Backlog doc-2). The build splits React and the other dependencies into their own chunks, all precached (20: new tests). Fix round 1: storing a media 200 in `ss-media` is best effort (a failed put or trim no longer turns it into a network error), an offline Range answer slices the stored body as a Blob, and the deploy rule also keeps the response fields the previous shell reads (19.1, Backlog doc-2).
- 1.50 (2026-11-09): TASK-38. The progress screen folds error types from the sixth like the PDF (five drawn, one shared rule pinned by tests), folded values use `--chart-other` and misses with nothing picked the new `--chart-untagged`; `--chart-other` is `var(--field-line)` so calm and plain get their own grey, and the PDF's greys match the soft tokens (3.2, 14). Accuracy is one decimal in chart, tooltip, table and PDF, half up on both sides so ties such as 6.25% print 6.3% on screen and in the PDF (14). The PDF route answers 503 `pdf_unavailable` when WeasyPrint or Pango cannot load; the PDF confusion highlights drop entries with a private meant or heard before counting heard forms; household words stay unfiltered in the PDF confusion words by owner decision; `SlpSummary.notes` (never used) is removed (14). The child page links the SLP summary for the last 12 weeks, and the Show label sits above its select (14). SPEC 19 names the VM's and CI's Pango packages; new tests listed in 20.
- 1.51 (2026-11-09): TASK-39. An attempt's `recording_key` must name an `attempt_recording` of the session's own child (422 `invalid_attempt_recording`, a new code in both term sets), and `delete_child` and the child export take only `attempt_recording` media that attempts name, so an older attempt naming a parent's model no longer deletes or exports it (15, 18). Uploads to an ended session are refused with 409 `session_ended` (new code); this replaces 1.43's rule that an ended session still takes uploads; attempts still reach an ended session (10, 15). The kid-mode try capture plan is Backlog doc-4 (kid-mode try capture plan), waiting for the owner (15). New tests listed in 20. Fix round 1: the legacy-row rule in `delete_child` and the child export also requires the named recording to name this child or none, so a sibling's try named by an old attempt stays (15, 18), and the upload checks `ended_at` again after the file is read, rolling back the stored file and row (15).
- 1.52 (2026-11-09): TASK-40. The scheduler history cuts at a `LevelChange` by session start (server clock), not the device's attempt time, and every `LevelChange` resets the target's scheduler state, so a Cycles probe after one is a baseline (11). Closing a session and answering a suggestion claim the row with a conditional update, so racing requests evaluate or apply once (10, 11). A Cycles turn whose target leaves passes to a target that joined in the same gap (11). The approach change POST takes `unsupported_ids` and answers 409 `approach_change_confirm` again when the previewed set changed; a kept mastered target moves like an active one (7). Stored child settings with keys this release doesn't know still load (a rollback); request bodies stay strict. Suggestion cards treat 409 `suggestion_stale` and `suggestion_resolved` as resolved (10, 14). New tests listed in 20.
- 1.53 (2026-11-09): TASK-40 fix round 1. A target archived by an approach change has its scheduler state reset too, as every `LevelChange` does (11); a Cycles session counts toward the turn from its own scored attempts on the turn's target, so one open across that target's level change still counts (11).
- 1.54 (2026-11-09): TASK-41. `CONFUSION_ANALYSIS.result` no longer stores `processes` and `substitutions`: reads always counted them from the labels, and older rows' copies are ignored (6, 12). The analysis sends the log to the LLM in chunks of at most 100 entries per call (12). The child page's confusion log panel links to the analysis, and its Log a mix-up button reads Log an entry in clinical terms; the quick-add list reloads from the server after a save or delete, and the hold-to-record button follows only the pointer that started it (12). New tests listed in 20.
- 1.55 (2026-11-09): TASK-42. A pattern with no sound to record (weak syllable deletion, consonant harmony) gets `sound_level_no_sound` needs at isolation and syllable: the parent is told to use the word level and gets no record link (9.2, new code). `SayItBuilder.build` raises with the coded reason, not engine wording (9.2). The scoring tips' Close line no longer says how a Close counts (10). Client-written errors follow a bundle swap (3.1). Settings shows a term-bearing example under the terms choice. Owner decisions taken by the builder: everyday heard lines keep a position every substitution shares (3.1); LLM unmapped reasons stay as written in everyday words, no prompt or eval change (3.1, 16). New tests listed in 20.
- 1.56 (2026-11-09): TASK-43. A household switch keeps the previous `data-style` until the new settings arrive; the kid tokens are stated to equal the 35.1 soft values; fieldset legends sit inside their panel, the parent nav wraps instead of scrolling at phone width, and the Approved pill uses the ok colors in every style (builder decision on the owner's behalf) (3.2). The Grown-ups corner sits above the sticker overlay (10). `Household.settings` stays, documented as the home for non-display household settings (6). Tests (20).
- 1.57 (2026-11-09): TASK-43 fix round 1. When a switched-to household's display settings fail to load, the error screen drops the previous household's `data-style` and shows soft; a failed reference load with the settings known keeps the look (3.2). Test (20).
- 1.58 (2026-11-09): TASK-45. The parent gate opens on three quick taps (700 ms at most between taps, the count resets after a longer pause) instead of a 2-second press-and-hold: the owner found the hold still did nothing on the phone after TASK-33 and TASK-43 and asked for a double or triple tap instead; triple, because a double tap is too easy for a four-year-old to hit by accident. The back button's gate step is the same triple tap; the adult question and everything behind the gate are unchanged (10). Tests (20).
- 1.59 (2026-11-10): TASK-45 fix round 1. The third gate tap completes on release by the same pointer over the button, with cancellation or release outside resetting the count. The question stays hidden during the third press, and accepted touch pointerdowns prevent compatibility mouse events from blurring its input; the 700 ms pointerdown window and 1000 ms click rule stay (10). Regression tests cover release, cancellation, stray backdrop clicks and the click boundary (20).
- 1.60 (2026-11-10): TASK-45 fix round 2. The third pointerup arms the gate but leaves the tap button mounted until the following click opens the question, preventing that click from reaching the newly rendered form; a 400 ms fallback opens if no click arrives. A click completing the armed tap is not counted as another tap, keyboard activation and touch compatibility mouse suppression remain, and the third-press acknowledgement stays filled (10). Tests cover the real pointerup-then-click order, the fallback, keyboard and corner paths, and the fill rule (20).

- 1.61 (2026-11-10): TASK-46. `make add-member HOUSEHOLD=<id> EMAIL=<email> [ROLE=member|owner]` adds a login to an existing household, creating the login when the email is new or attaching an existing one unchanged (no password read or required for an existing login); it refuses unknown household, invalid role and duplicate membership with no database change, and never prints the password. Adding a member is logged as an `add_member` audit event in the same transaction, with the household owner as the actor and the added login as the target (or the added login as both when there is no owner). The owner's audit list shows the added login's email for `add_member` while that login exists. Signup and invites for other households stay closed (18).

- 1.62 (2026-11-11): TASK-47. The reward sticker comes on a variable schedule: one sticker on a random try in each block of `reward_every` scored tries, so gaps run from 1 to 2 × `reward_every` − 1 and average `reward_every`; 0 still means no stickers; the Practice settings wording says on average (10). Tests cover the schedule with a seeded random source (20).

- 1.63 (2026-11-11): TASK-48. The confusion log's patterns panel says plainly when every entry was skipped (not in the dictionary or private): no mix-ups could be looked at and why, instead of "No pattern explained the mix-ups looked at", with the not-looked-at list open. A failed Look again labels the result still on screen as the earlier one. No API change: the result already tells the case apart (no labels, some unmapped words) (12).

- 1.64 (2026-11-11): TASK-50. An app intro opens over parent mode at a user's first sign-in, covering the parent areas, kid mode and the Grown-ups gate, skippable at every step; finishing or skipping is saved per user as `User.intro_seen` (migration `b9d4e6a2c8f1`, `PATCH /api/auth/me`), and Settings' Show the intro again clears it and turns the getting-started tips back on (6, 18).

- 1.65 (2026-11-11): TASK-54. Approve on the goal review screen saves unsaved edits and then approves in one tap instead of being disabled until Save; a failed save leaves the draft unapproved with the error shown (8).

- 1.66 (2026-11-11): TASK-65. The child page is a daily hub: quick actions under the name (Start practice, Log a mix-up, Review drafts with the draft count, See progress), the targets next, then Practice setup, which folds the settings and approach panels away while keeping the approach, the settings source and the age-band notices visible, then goals and the logs (7).

- 1.67 (2026-11-11): TASK-69. Household words take fewer decisions: a dictionary hit keeps the phoneme picker collapsed behind Change the sounds, a beat that breaks the one-vowel rule is outlined and named, and the picture (emoji or photo) is part of the add form, with the add confirmation and the word's row saying a word without a picture can't appear in pictured practice yet and offering an upload in the row (5.4). Tests (20).

- 1.68 (2026-11-11): TASK-56. The confusion analysis panel disables Look for patterns with zero entries and says to log a first one; a 503 run (LLM not configured or unavailable) links to the goal from lists screen (12).

- 1.69 (2026-11-11): TASK-66. One recorder control for parent mode (17): start, stop, preview, save, record again and remove, with a line saying whose voice it records. A failed upload keeps the clip and offers Try saving again. Mix-ups drop hold-to-record for it (12); word and sound models no longer save on Stop; listener checks (13) use the same control.

- 1.70 (2026-11-11): TASK-61. The progress route answers `first_practice` (the day of the child's first logged try, in the request's zone); the progress screen opens on the last 4 weeks by day when that is recent or missing and on 12 weeks otherwise, and shows a one-line summary of this week's sessions and scored tries and the targets being practiced above the charts (14).

- 1.71 (2026-11-11): TASK-63. `GET /api/children/{id}/practice-check` dry-runs the session plan without storing anything; the child page's primary action names the setup step that blocks practice (make a goal, check the draft, add a recording, add pictures) and links to it instead of Start practice, and kid mode's empty screen gains a "Grown-ups: fix this" button that leads through the parent gate straight to that place (10).

- 1.72 (2026-11-11): TASK-57. Everyday wording drops clinical leftovers: the scoring helper leads with percent agreement and puts kappa behind a detail (15); the approach summary gives the scheduler's rule in plain words (about 8 in 10 right lately) with the exact settings behind a detail, in both term sets; SLP, IEP/IFSP and motor planning are spelled out or explained in the plain set and on the paste-goals screen (3.1).

- 1.73 (2026-11-11): TASK-59. Each display setting that saves at once (review labels, tips, terms, look) shows a short Saved. status next to the control that changed, or that control's own error if the save failed, replacing the one error banner under the Display section (6). The recording retention control says from the start that a new choice takes effect only when Save is pressed, and shows a Not saved yet notice while the pick differs from the stored window; the Save and confirm flow is unchanged (18). Tests in `settings.test.tsx` and `data-rights.test.tsx` (20).

- 1.74 (2026-11-11): TASK-62. "What did you hear?" panel timeout 6 s to 12 s; the countdown pauses while the panel is touched or focused and restarts from the full time on release (10).

- 1.75 (2026-11-11): TASK-53. After saving a mix-up the confusion log page shows a next step instead of a one-line Saved: how many are logged, that practice doesn't change yet, and Log another or Go to patterns (scrolls to and focuses the analysis panel); focus moves to Log another. Recent entries move above the analysis panel (the `#patterns` link now scrolls after the list loads), and a hint under the intro says to log a few over several days before looking for patterns (12).

- 1.76 (2026-11-11): TASK-67. Leaving goal review, paste SLP goals or the child form with unsaved edits asks first, for in-app navigation, back and forward, and close or reload; the page's own save, send or regenerate does not ask. Removing a target on goal review can be undone for 8 seconds, restoring it exactly (unticked words included). Picture and recording links from goal review carry `?goal=<id>` and Words & pictures offers Back to the goal (7, 8).

- 1.77 (2026-11-11): TASK-64. Each pattern in the confusion log analysis lists up to three of the meant/heard pairs it explains; the panel says why the top patterns start ticked and that one mix-up can fit more than one pattern; the make-goal button reads Make a draft goal (you check it first). No API change.

- 1.78 (2026-11-11): TASK-52. The child page's goals panel groups drafts (Waiting for your review, each marked not practiced yet) apart from approved goals (Added to practice), with old goals as a third group behind the toggle; the approve button on the goal review reads Approve and add to practice; the next-step prompt to check and approve the newest draft now shows whenever a draft exists, also beside an approved goal (the owner missed a later draft on 2026-11-11), while Start practice stays the primary action once a goal is approved, rather than the TASK-63 setup link for the draft (6, 8).

- 1.79 (2026-11-11): TASK-51. Kid mode's colors are picked per child by the parent: `Child.kid_colors` (`theme`, the default, or the pastel schemes `blue`, `pink`, `mint`, `lavender`, `sunny`, `peach`; a stored unknown value reads as `theme`, an unknown PATCH value is 422), migration `b4d9e2a7c6f1`, in the child export (6, 7, 18). The child form's Colors in kid mode radios with swatches; each pastel scheme is a `[data-kid-colors]` token block over `--theme-bg` and `--theme-accent`, and stickers and words still follow the interests (3.2, 10 Colors). The interest themes' accents (and the stars fallback on `.kid`) are darkened, same hues, so every scheme and theme passes AA for the Start button text and 3:1 for the accent marks (10 Colors). Tests (20).

- 1.80 (2026-11-11): TASK-49. Parent forms say which fields hold their submit back: the button is `aria-disabled` rather than `disabled` (real `disabled` only while a request is in flight), and a submit attempt or focus on it shows a message under each blocking field, tied with `aria-invalid` and `aria-describedby`, focusing the first; nothing is flagged on first load. Example values are visible "Example: ..." lines tied to their inputs instead of placeholders, and the mix-up quick-add explains its pair of fields (3.3, 5.4).

- 1.81 (2026-11-11): TASK-68. The child page's make-a-goal prompt offers three plain-word ways in (written goals from a speech therapist, a sound the parent knows, not sure yet: the confusion log) instead of two equal buttons (8). Pick from lists shows the sound first, with what to practice, position, blends and level behind More specific options (8). Adding a child marks the first approach as suggested and asks the parent to check it instead of defaulting silently (7). Tests (20).

- 1.82 (2026-11-11): TASK-70. While the Grown-ups gate or the parent menu is open the session is paused: the time limit, the sticker, feedback, the "What did you hear?" timeout and the listening gap keep their time left and go on when the dialog closes, so time behind the gate does not count toward the session's length; playback is held and resumed, and an End now or leaving in between resumes nothing. The gate and the menu trap focus, close with Escape and return focus on close (10). Tests (20).

- 1.83 (2026-11-11): TASK-83. Checkboxes and radios render at 24px with the accent color beside their label on every screen: a shared rule in `styles.css` replaces the text-field size they had, and the confusion analysis pattern rows, the listener check kind radios and the rater page radios use the `label.check` row (3.2). Tests (20).

- 1.84 (2026-11-11): TASK-90. A setting with an explanation (the review labels and getting-started tips checkboxes, the Look radios) is a row with the control beside the bold setting name on the first line and the explanation under the name, instead of the control centered against the whole paragraph. The control is named by the setting name and described by the explanation; the whole row stays the label, so tapping the text still toggles it.

- 1.85 (2026-11-11): TASK-86. The privacy list's Save the list is held back (TASK-49 pattern: `aria-disabled`, reason shown on a try or on focus) while what it would send, trimmed with blank rows dropped, matches the list as last loaded or saved; a blank new row says to type a name first and a try focuses it; an empty list says "add a name first". While the list is empty and unchanged, Add a name is the primary button and Save the secondary one; after removing every name, Save keeps the lead (37).

- 1.86 (2026-11-11): TASK-89. The kid-mode parent menu during practice puts Finish and save practice first as the primary button, relabels leaving as Save and go to the parent area (it finishes and saves the session too), and makes Keep practicing the last, secondary button (10). Tests (20).

- 1.87 (2026-11-11): TASK-84. Destructive buttons are quieter: the button that starts a per-row delete (a mix-up entry, a household word, a sound model or word recording, a listener check or answer), Throw away draft on goal review, the shorter-retention save and discarding refused sync items are a red outline (`ConfirmButton danger="quiet"`), not solid red, and no longer stretch full width. The confirm step is unchanged and its confirm button stays solid red. Remove child, and Delete everything in the privacy danger zone, keep the solid red start.

- 1.88 (2026-11-11): TASK-88. Disabled buttons use a neutral fill, a grey label and a dashed edge from new `--disabled-bg`, `--disabled-ink` and `--disabled-line` tokens instead of 50% opacity, which faded white-on-green below 3:1; the label passes 4.5:1 and the edge 3:1 in every style (plain's `--field-line` darkened to `#808a7d`), and `styles.test.ts` checks the state rule wins over every button variant (3.2).

- 1.89 (2026-11-11): TASK-85. A reference or target name followed by a hidden review label no longer leaves a space before the punctuation after it ("One sound at a time." rather than "One sound at a time .", and "k sound:" in the approach-change preview); the space comes only with a shown label (5). Tests (20).

- 1.90 (2026-11-16): TASK-109. This spec moved from `docs/SPEC.md` into Backlog as doc-1, the deploy runbook (`docs/DEPLOY.md`) as doc-2, the COPPA engineering review (`docs/COPPA.md`) as doc-3 and the kid-mode try capture plan (`docs/plans/kid-mode-try-capture.md`) as doc-4; the files are gone, and references to them now name the doc. "SPEC n" in code, comments and tickets means section n of doc-1.
