"""The LLM tasks: map SLP goal text onto reference ids (SPEC 8 source 2, task `goals`), label
confusion entries with substitutions and processes (SPEC 12 step 2, task `analysis`),
transcribe a household word the dictionary lacks (SPEC 5.4, task `transcription`) and propose
patterns from intelligibility ratings (SPEC 8 source 4, task `intelligibility`).

Inputs are redacted text and an age in months only (SPEC 18); the transcription task gets one
word that the household's redactors left unchanged, and nothing else. The prompts list the reference
ids with their names so the model can choose; the schemas (app.llm.schemas) enforce them.
"""

from collections.abc import Sequence
from typing import Any

from pydantic import BaseModel

from app.llm.client import LLMClient, Message
from app.llm.schemas import (
    confusion_labels_model,
    goal_proposal_model,
    intelligibility_proposal_model,
    transcription_model,
)
from app.reference import Reference

GOALS_SYSTEM = """\
You help a parent turn a speech-language pathologist's (SLP's) written goals for their child \
into practice targets. Map the goals onto the reference ids listed below and nothing else.

Target kinds:
- pattern: a phonological process the child should stop using. Set process_id only.
- sound: a consonant in any word position. Set phoneme_id only.
- sound_position: a consonant in one word position (initial, medial or final). Set phoneme_id \
and position.

Rules:
- Use only the ids listed below. Never invent an id.
- Anything you can't map onto these ids (language, grammar, fluency, voice, social or feeding \
goals, vowels, attendance, anything not listed) goes in `unmapped` with the original wording and \
a short reason. Never drop part of the input silently.
- in_cluster: true when the goal is about the sound in consonant clusters (blends, such as \
"s-blends"), false when it says singletons only, otherwise null.
- level: the level the goal names (isolation, syllable, word, phrase, sentence); "word" when \
it names none. Conversation counts as sentence.
- source_text: copy the words of the goal the target comes from.
- suggested_words: up to 10 simple words a young child knows that practise the target \
(optional).
- suggested_approach_id: the approach that fits the goals best, or null.
- Placeholders such as [CHILD], [DATE] and [SLP] stand for removed identifiers; ignore them.

Phonological processes (process_id: name: description):
{processes}

Consonants (phoneme_id: IPA):
{consonants}

Approaches (approach_id: name: target kinds it practises):
{approaches}
"""

ANALYSIS_SYSTEM = """\
You label a young child's speech errors. Each entry is a word the child meant (with its \
pronunciation as phoneme ids, syllables separated by " . ") and how it sounded to the parent \
(a spelling). For each entry, list the phoneme substitutions (from_phoneme -> to_phoneme, \
to_phoneme null for a deletion) and the ids of the phonological processes that explain them. \
Use only the ids listed below. If an entry can't be explained by these processes, say so in \
`unmapped` and leave process_ids empty. Return one item per entry, with its index.

Phonological processes (process_id: name: description):
{processes}

Phonemes (phoneme_id: IPA):
{phonemes}
"""


def _processes(ref: Reference) -> str:
    return "\n".join(f"- {p.id}: {p.name}: {p.description}" for p in ref.processes.values())


def goals_messages(ref: Reference, text: str, age_months: int) -> list[Message]:
    consonants = "\n".join(
        f"- {p.id}: /{p.ipa}/" for p in ref.phonemes.values() if p.kind == "consonant"
    )
    approaches = "\n".join(
        f"- {a.id}: {a.name}: {', '.join(a.target_kinds)}" for a in ref.approaches.values()
    )
    system = GOALS_SYSTEM.format(
        processes=_processes(ref), consonants=consonants, approaches=approaches
    )
    user = f"Child's age: {age_months} months.\n\nSLP goal text:\n<<<\n{text}\n>>>"
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def propose_goals(client: LLMClient, ref: Reference, text: str, age_months: int) -> Any:
    """The validated `GoalProposal` for redacted SLP text (see app.llm.schemas)."""
    schema = goal_proposal_model(ref)
    return client.structured("goals", goals_messages(ref, text, age_months), schema)


class ConfusionInput(BaseModel):
    meant: str
    meant_ipa: list[list[str]]  # syllables of phoneme ids, from the word bank or CMUdict
    heard: str


def analysis_messages(
    ref: Reference, entries: Sequence[ConfusionInput], age_months: int
) -> list[Message]:
    phonemes = "\n".join(f"- {p.id}: /{p.ipa}/" for p in ref.phonemes.values())
    system = ANALYSIS_SYSTEM.format(processes=_processes(ref), phonemes=phonemes)
    lines = [
        f"{i}. meant {e.meant!r} ({' . '.join(' '.join(s) for s in e.meant_ipa)}), "
        f"sounded like {e.heard!r}"
        for i, e in enumerate(entries)
    ]
    user = f"Child's age: {age_months} months.\n\nEntries:\n" + "\n".join(lines)
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def label_confusions(
    client: LLMClient, ref: Reference, entries: Sequence[ConfusionInput], age_months: int
) -> Any:
    """The validated `ConfusionLabels` for confusion entries (TASK-10 counts and ranks them)."""
    schema = confusion_labels_model(ref)
    return client.structured("analysis", analysis_messages(ref, entries, age_months), schema)


TRANSCRIPTION_SYSTEM = """\
You transcribe one English word or short name, as a parent in the United States would say it \
to a young child, into phoneme ids. A parent is adding it to their child's speech practice \
words: a pet's name, a favourite toy, a family word. It may be made up.

Rules:
- Use only the phoneme ids listed below. Never invent an id.
- Split the word into syllables. Each syllable is a list of phoneme ids with exactly one vowel.
- Put consonants between two vowels at the start of the next syllable when English allows that \
onset (pa . per, ba . sket).
- Unstressed "uh" is ax and unstressed "er" is axr; stressed ones are ah and er.
- Give the most common pronunciation only.

Vowels (phoneme_id: IPA):
{vowels}

Consonants (phoneme_id: IPA):
{consonants}
"""


def transcription_messages(ref: Reference, word: str) -> list[Message]:
    def listing(kind: str) -> str:
        return "\n".join(f"- {p.id}: /{p.ipa}/" for p in ref.phonemes.values() if p.kind == kind)

    system = TRANSCRIPTION_SYSTEM.format(vowels=listing("vowel"), consonants=listing("consonant"))
    user = f"Word: {word!r}"
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def transcribe_word(client: LLMClient, ref: Reference, word: str) -> Any:
    """The validated `Transcription` (syllables of phoneme ids) for one household word."""
    schema = transcription_model(ref)
    return client.structured("transcription", transcription_messages(ref, word), schema)


INTELLIGIBILITY_SYSTEM = """\
You help a parent choose speech-sound targets that would make their young child easier for \
other people to understand. Listeners heard short recordings of the child and marked each word \
understood or not, sometimes writing what they heard. You get the words listeners did not \
understand (with the intended pronunciation as phoneme ids, syllables separated by " . ", when \
known), the words the child practises most, and, when there is one, the patterns found in the \
parent's log of everyday mix-ups.

Propose at most 5 targets, most helpful first: the phonological processes or consonants whose \
errors explain the most missed words, favouring ones that also affect the child's most \
practised words. Map them onto the reference ids listed below and nothing else.

Target kinds:
- pattern: a phonological process the child should stop using. Set process_id only.
- sound: a consonant in any word position. Set phoneme_id only.
- sound_position: a consonant in one word position (initial, medial or final). Set phoneme_id \
and position.

Rules:
- Use only the ids listed below. Never invent an id.
- reason: name the missed words the target would make clearer, in a short sentence.
- level: "word" unless the evidence clearly points to another level.
- suggested_words: up to 10 simple words a young child knows that practise the target \
(optional).
- suggested_approach_id: the approach that fits the targets best, or null.
- Anything the data points to that these ids can't express (vowels, voice, fluency, words \
that are just unclear) goes in `unmapped` with a short reason.

Phonological processes (process_id: name: description):
{processes}

Consonants (phoneme_id: IPA):
{consonants}

Approaches (approach_id: name: target kinds it practises):
{approaches}
"""


class MissedWord(BaseModel):
    word: str
    ipa: list[list[str]] | None  # from the word bank or CMUdict; None when neither knows it
    missed: int  # times a listener did not understand it
    rated: int  # times a listener rated it
    heard: list[str] = []  # what listeners wrote, after redaction


class CommonWord(BaseModel):
    word: str
    ipa: list[list[str]]
    attempts: int  # scored practice tries


class IntelligibilityInput(BaseModel):
    age_months: int
    words_understood: int  # over every rating sent
    words_total: int
    missed: list[MissedWord]
    common_words: list[CommonWord]
    confusion_process_ids: list[str] = []  # the newest confusion analysis's ranking


def _ipa(ipa: list[list[str]] | None) -> str:
    return " . ".join(" ".join(s) for s in ipa) if ipa else "pronunciation not known"


def intelligibility_messages(ref: Reference, data: IntelligibilityInput) -> list[Message]:
    consonants = "\n".join(
        f"- {p.id}: /{p.ipa}/" for p in ref.phonemes.values() if p.kind == "consonant"
    )
    approaches = "\n".join(
        f"- {a.id}: {a.name}: {', '.join(a.target_kinds)}" for a in ref.approaches.values()
    )
    system = INTELLIGIBILITY_SYSTEM.format(
        processes=_processes(ref), consonants=consonants, approaches=approaches
    )
    missed = [
        f"- {m.word!r} ({_ipa(m.ipa)}): not understood {m.missed} of {m.rated} times"
        + (f"; heard as {', '.join(repr(h) for h in m.heard)}" if m.heard else "")
        for m in data.missed
    ]
    common = [f"- {c.word} ({_ipa(c.ipa)}): {c.attempts} tries" for c in data.common_words]
    lines = [
        f"Child's age: {data.age_months} months.",
        f"Listeners understood {data.words_understood} of {data.words_total} words.",
        "",
        "Words not understood:",
        *(missed or ["- none"]),
        "",
        "Words the child practises most:",
        *(common or ["- none yet"]),
        "",
        "Patterns in the mix-up log, most mix-ups first: "
        + (", ".join(data.confusion_process_ids) or "none logged"),
    ]
    return [{"role": "system", "content": system}, {"role": "user", "content": "\n".join(lines)}]


def propose_from_intelligibility(
    client: LLMClient, ref: Reference, data: IntelligibilityInput
) -> Any:
    """The validated `IntelligibilityProposal` (targets with reasons) for source 4."""
    schema = intelligibility_proposal_model(ref)
    return client.structured("intelligibility", intelligibility_messages(ref, data), schema)
