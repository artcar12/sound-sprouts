import type { Entry } from "./index";

/**
 * Wording of the rater page (rate/RatePage.tsx, SPEC 13, TASK-16): the public page a listener
 * opens from a rater link, with no login and no household. It is always in everyday words (no
 * term keys; it renders under the outer, plain TextProvider). Keys: rate.*.
 */
export const rateText = {
  "rate.title": "How much could you understand?",
  "rate.intro.naming":
    "This is a short recording of a young child naming pictures. Listen, then mark each word you could understand.",
  "rate.intro.free_speech":
    "This is a short recording of a young child talking. Listen, then mark each word you could understand.",
  "rate.listenFirst": "Try to listen once before you read the words, and answer as you would in an everyday chat.",
  "rate.recordingAria": "The recording",
  "rate.noRecording": "The recording isn't available.",
  "rate.alreadyRated": "Someone has already answered for this recording. You can still add your own answer.",
  "rate.wordsTitle": "The words",
  "rate.wordAria": "Word {n}: “{word}”",
  "rate.word": "“{word}”",
  "rate.understood": "I understood it",
  "rate.notUnderstood": "I didn't understand it",
  "rate.heard": "What did you hear? (optional)",
  "rate.relation": "How do you know the child?",
  "rate.relationHint": "For example grandparent, neighbour or teacher. Please don't write your name.",
  "rate.remaining": { one: "1 word left to mark.", other: "{count} words left to mark." },
  "rate.send": "Send my answer",
  "rate.sending": "Sending",
  "rate.thanksTitle": "Thank you!",
  "rate.thanks": "Your answer has been saved. You can close this page.",
  "rate.expiredTitle": "This link has expired",
  "rate.expired": "The link is too old or has been stopped. Ask the person who sent it for a new one.",
} satisfies Record<string, Entry>;
