import type { AutoAssistAgreement, Child, Goal, Me, Reference, Round, SessionStart, SessionSummary, Suggestion, Target, Word } from "../api/types";

/** Obviously fake test data. No real child's name, birth date or session data. */

export const me: Me = {
  id: 1,
  email: "parent@example.test",
  households: [{ id: 7, name: "Test Household", role: "owner" }],
  // Seen, so screens open straight away; intro.test.tsx covers the first sign-in (TASK-50).
  intro_seen: true,
};

const unreviewed = { status: "unreviewed" as const };

export const reference: Reference = {
  activities: {
    say_it: { id: "say_it", levels: ["isolation", "syllable", "word", "phrase", "sentence"], scored: true },
    minimal_pairs: { id: "minimal_pairs", levels: ["word"], scored: true },
  },
  age_defaults: [
    { max_age_months: 47, session_minutes: [3, 5], attempt_goal: [10, 20], show_text: false, reward_every: 3, visual_complexity: "simple", listening_items: 6 },
    { max_age_months: 59, session_minutes: [5, 10], attempt_goal: [20, 40], show_text: false, reward_every: 5, visual_complexity: "game", listening_items: 8 },
    { max_age_months: null, session_minutes: [10, 15], attempt_goal: [30, 50], show_text: "optional", reward_every: 8, visual_complexity: "game", listening_items: 10 },
  ],
  approaches: {
    traditional: {
      id: "traditional",
      name: "Traditional articulation",
      plain_name: "One sound at a time",
      description: "Practise a sound through the levels.",
      activities: ["say_it"],
      session_template: ["say_it"],
      target_kinds: ["sound", "sound_position"],
      scheduler: { id: "accuracy", config: { threshold: 0.8 } },
      source: "test",
      review: unreviewed,
    },
    minimal_pairs: {
      id: "minimal_pairs",
      name: "Minimal pairs",
      plain_name: "Word pairs (key and tea)",
      description: "Contrast word pairs.",
      activities: ["minimal_pairs"],
      session_template: ["minimal_pairs"],
      target_kinds: ["pattern", "sound_position"],
      scheduler: { id: "accuracy", config: { threshold: 0.8 } },
      source: "test",
      review: { status: "reviewed", reviewer: "child's SLP" },
    },
  },
  carriers: {},
  process_sounds: { fronting: ["k"] },
  phonemes: {
    k: { id: "k", ipa: "k", plain_name: "k", kind: "consonant", manner: "stop", place: "velar", voiced: false, shriberg: "middle", mastery_age_months: 42, source: "test", review: unreviewed },
    s: { id: "s", ipa: "s", plain_name: "s", kind: "consonant", manner: "fricative", place: "alveolar", voiced: false, shriberg: "late", mastery_age_months: 60, source: "test", review: { status: "reviewed" } },
  },
  processes: {
    fronting: {
      id: "fronting",
      name: "Velar fronting",
      plain_name: "Saying t for k and d for g",
      plain_heard: "Says t for k or d for g (tat for cat)",
      description: "Back sounds come out at the front: key becomes tea.",
      examples: [{ target: "key", produced: "tea" }],
      elimination_age_months: 42,
      substitutions: [{ from: "velar", to: "alveolar" }],
      source: "test",
      review: unreviewed,
    },
  },
};

export function child(overrides: Partial<Child> = {}): Child {
  return {
    id: 3,
    household_id: 7,
    name: "Testy",
    nicknames: ["Bug"],
    dob: "2022-01-15",
    age_months: 50,
    interests: ["dinosaurs"],
    approach: { id: "traditional", name: "Traditional articulation", plain_name: "One sound at a time", review_status: "unreviewed" },
    settings: { session_minutes: [5, 10], attempt_goal: [20, 40], show_text: false, reward_every: 5, visual_complexity: "game", listening_items: 8 },
    settings_source: "age_default",
    band_offer: null,
    settings_moved_from: null,
    auto_assist: false,
    record_attempts: true,
    kid_colors: "theme",
    ...overrides,
  };
}

export const words: Word[] = [
  { id: "key", word: "key", ipa: [["k", "iy"]], categories: [], min_age_months: null, source: "seed", picture: { kind: "emoji", value: "🔑" } },
  { id: "tea", word: "tea", ipa: [["t", "iy"]], categories: [], min_age_months: null, source: "seed", picture: { kind: "emoji", value: "🍵" } },
  { id: "cup", word: "cup", ipa: [["k", "ah", "p"]], categories: [], min_age_months: null, source: "seed", picture: { kind: "emoji", value: "☕" } },
  { id: "kite", word: "kite", ipa: [["k", "ay", "t"]], categories: [], min_age_months: null, source: "seed", picture: null },
];

export function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 11,
    child_id: 3,
    source: "slp_text",
    status: "draft",
    input_text: "[CHILD] fronts /k/ in initial position.",
    created_at: "2026-11-01T10:00:00Z",
    approved_at: null,
    approach: { id: "traditional", name: "Traditional articulation", plain_name: "One sound at a time", review_status: "unreviewed" },
    targets: [
      {
        kind: "sound_position",
        phoneme_id: "k",
        phoneme: { id: "k", name: "/k/", plain_name: "k", review_status: "unreviewed" },
        process_id: null,
        process: null,
        position: "initial",
        in_cluster: false,
        level: "word",
        words: [
          { word_id: "key", role: "target" },
          { word_id: "cup", role: "target" },
        ],
        pair_sets: [],
        pairs_needing_picture: [
          { id: "derived:fronting:kite:tight", word_a: "kite", word_b: "tight", contrast: { from: "k", to: "t" }, position: "initial", in_cluster: false, process_id: "fronting", source: "derived" },
        ],
        flags: [
          { kind: "beyond_typical", norm: "mastery", norm_age_months: 42, child_age_months: 50, source_id: "k", review_status: "unreviewed", review_note: null },
        ],
        recording_needs: [],
      },
    ],
    unmapped: [
      {
        text: "Improve narrative retell",
        reason: "Language goal, not a speech sound",
        code: "llm_reason",
        params: { reason: "Language goal, not a speech sound" },
      },
    ],
    // A note stored before notes had codes (TASK-34.4): shown as sent.
    notes: [{ text: "Moved /s/ from isolation to word: the approach has no activity at isolation.", code: null, params: {} }],
    suggested_approach: { id: "minimal_pairs", name: "Minimal pairs", plain_name: "Word pairs that differ by one sound", review_status: "reviewed" },
    target_ids: [],
    unpicturable_words: ["kite"],
    ...overrides,
  };
}

/** A /k/ say-it round at word level: key (recorded model) and cup (TTS). */
export function sayItRound(overrides: Partial<Extract<Round, { activity_id: "say_it" }>> = {}): Round {
  return {
    activity_id: "say_it",
    target_id: "21",
    level: "word",
    items: [
      { word_id: "key", label: "key", text: "key", carrier_id: null, picture: { kind: "emoji", value: "🔑" }, model_recording_key: "rec0000000000000001" },
      { word_id: "cup", label: "cup", text: "cup", carrier_id: null, picture: { kind: "emoji", value: "☕" }, model_recording_key: null },
    ],
    ...overrides,
  };
}

/** A listening round for the /k/ target: key (recorded model), cup and car (TTS). */
export function listeningRound(overrides: Partial<Extract<Round, { activity_id: "listening" }>> = {}): Round {
  return {
    activity_id: "listening",
    target_id: "21",
    level: "word",
    items: [
      { word_id: "key", word: "key", picture: { kind: "emoji", value: "🔑" }, model_recording_key: "rec0000000000000001" },
      { word_id: "cup", word: "cup", picture: { kind: "emoji", value: "☕" }, model_recording_key: null },
      { word_id: "car", word: "car", picture: { kind: "emoji", value: "🚗" }, model_recording_key: null },
    ],
    ...overrides,
  };
}

/** A fronting minimal-pairs round: key/tea, intended key, shown tea first. */
export function pairsRound(overrides: Partial<Extract<Round, { activity_id: "minimal_pairs" }>> = {}): Round {
  return {
    activity_id: "minimal_pairs",
    target_id: "22",
    level: "word",
    items: [
      {
        pair_set_id: "derived:fronting:key:tea",
        intended_word_id: "key",
        words: [
          { word_id: "tea", word: "tea", picture: { kind: "emoji", value: "🍵" }, model_recording_key: null },
          { word_id: "key", word: "key", picture: { kind: "emoji", value: "🔑" }, model_recording_key: null },
        ],
        contrast: { from: "k", to: "t" },
        position: "initial",
        in_cluster: false,
        process_id: "fronting",
      },
    ],
    ...overrides,
  };
}

export function sessionStart(rounds: Round[], plan: Partial<SessionStart["plan"]> = {}): SessionStart {
  return {
    id: 99,
    child_id: 3,
    started_at: "2026-11-05T10:00:00Z",
    ended_at: null,
    plan: { approach_id: "traditional", attempt_goal: 4, time_limit_minutes: 5, activities: [], skipped: [], ...plan },
    rounds,
  };
}

export function sessionSummary(attempts = 0, exposures = 0): SessionSummary {
  return {
    id: 99,
    child_id: 3,
    started_at: "2026-11-05T10:00:00Z",
    ended_at: "2026-11-05T10:04:00Z",
    attempt_count: attempts,
    exposure_count: exposures,
    scored: { correct: attempts, close: 0, not_yet: 0 },
    suggestions: [],
  };
}

/** A level-up suggestion for target 21 (TASK-13). */
export function suggestion(overrides: Partial<Suggestion> = {}): Suggestion {
  return {
    id: 51,
    kind: "level_up",
    target_id: 21,
    detail: { from_level: "word", to_level: "phrase", accuracy: 0.85, attempts: 20, session_id: 99 },
    status: "open",
    created_at: "2026-11-05T10:04:00Z",
    resolved_at: null,
    ...overrides,
  };
}

export function target(overrides: Partial<Target> = {}): Target {
  return {
    id: 21,
    child_id: 3,
    goal_id: 11,
    kind: "sound_position",
    phoneme: { id: "k", name: "/k/", plain_name: "k", review_status: "unreviewed" },
    process: null,
    position: "initial",
    in_cluster: false,
    level: "word",
    status: "active",
    words: [],
    recording_needs: [],
    ...overrides,
  };
}

/** Auto-assist agreement for the child page (TASK-20): opted out, nothing stored. */
export function agreement(overrides: Partial<AutoAssistAgreement> = {}): AutoAssistAgreement {
  const zero = { correct: 0, close: 0, not_yet: 0 };
  return {
    child_id: 3,
    enabled: false,
    provider: "none",
    ready: false,
    start: null,
    end: null,
    tz: "UTC",
    min_pairs: 20,
    n: 0,
    agreed: 0,
    percent_agreement: null,
    kappa: null,
    counts: { correct: { ...zero }, close: { ...zero }, not_yet: { ...zero } },
    recent: [],
    ...overrides,
  };
}
