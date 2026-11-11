"""LLM layer with recorded replies only: no test here (or anywhere) talks to a provider."""

import json
import logging
import sys
import typing
import uuid

import litellm
import pytest
from pydantic import SecretStr, ValidationError

from app.config import APP_VERSION, REPO_ROOT, Settings
from app.llm import (
    LLMClient,
    LLMInvalidReply,
    LLMNotConfigured,
    LLMUnavailable,
    ReplayCompletion,
)
from app.llm.schemas import confusion_labels_model, goal_proposal_model
from app.llm.tasks import ConfusionInput, label_confusions, propose_goals
from app.reference import Reference, load_reference


@pytest.fixture(scope="module")
def ref() -> Reference:
    return load_reference(REPO_ROOT / "content")


def settings(**kw: typing.Any) -> Settings:
    return Settings(_env_file=None, **({"llm_model": "replay/model"} | kw))  # type: ignore[call-arg]


def reply(**kw: typing.Any) -> str:
    return json.dumps({"targets": [], "unmapped": [], "suggested_approach_id": None} | kw)


K_INITIAL = {"kind": "sound_position", "phoneme_id": "k", "position": "initial"}

# --- config ----------------------------------------------------------------------------------


def test_empty_env_values_become_none(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("LLM_API_KEY", "LLM_API_BASE", "LLM_MODEL_GOALS", "LLM_MODEL_ANALYSIS"):
        monkeypatch.setenv(name, "")
    monkeypatch.setenv("LLM_MODEL", "")
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.llm_api_key is None
    assert s.llm_api_base is None
    assert s.llm_model_goals is None
    assert s.llm_model_analysis is None
    assert s.llm_model == ""
    assert not LLMClient(s).configured


def test_env_values_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LLM_MODEL", "provider/main")
    monkeypatch.setenv("LLM_API_KEY", "not-a-real-key")
    monkeypatch.setenv("LLM_API_BASE", "https://llm.example.test/v1")
    monkeypatch.setenv("LLM_MODEL_GOALS", "provider/goals")
    monkeypatch.setenv("LLM_MODEL_INTELLIGIBILITY", "provider/rated")
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.llm_api_key == SecretStr("not-a-real-key")
    client = LLMClient(s)
    assert client.model_for("goals") == "provider/goals"
    assert client.model_for("analysis") == "provider/main"
    assert client.model_for("intelligibility") == "provider/rated"


# --- schemas ---------------------------------------------------------------------------------


def test_goal_schema_ids_come_from_reference(ref: Reference) -> None:
    schema = goal_proposal_model(ref)
    assert goal_proposal_model(ref) is schema  # cached per reference
    js = json.dumps(schema.model_json_schema())
    target = schema.model_json_schema()["$defs"]["ProposedTarget"]["properties"]
    phonemes = target["phoneme_id"]["anyOf"][0]["enum"]
    consonants = [p.id for p in ref.phonemes.values() if p.kind == "consonant"]
    assert phonemes == consonants
    assert target["process_id"]["anyOf"][0]["enum"] == list(ref.processes)
    approaches = schema.model_json_schema()["properties"]["suggested_approach_id"]
    assert approaches["anyOf"][0]["enum"] == list(ref.approaches)
    assert '"initial"' in js and '"sentence"' in js


@pytest.mark.parametrize(
    "target",
    [
        {"kind": "sound", "phoneme_id": "zz"},  # not a reference id
        {"kind": "sound", "phoneme_id": "aa"},  # a vowel
        {"kind": "pattern", "process_id": "talking_fast"},
        {"kind": "pattern", "process_id": "fronting", "phoneme_id": "k"},
        {"kind": "sound_position", "phoneme_id": "k"},  # position missing
        {"kind": "sound", "phoneme_id": "k", "position": "final"},
        {"kind": "sound", "phoneme_id": "k", "level": "paragraph"},
    ],
)
def test_goal_schema_rejects(ref: Reference, target: dict[str, typing.Any]) -> None:
    with pytest.raises(ValidationError):
        goal_proposal_model(ref).model_validate({"targets": [target], "unmapped": []})


def test_goal_schema_requires_targets_and_unmapped(ref: Reference) -> None:
    with pytest.raises(ValidationError):
        goal_proposal_model(ref).model_validate({})


def test_goal_schema_accepts_and_converts_to_picks(ref: Reference) -> None:
    p = goal_proposal_model(ref).model_validate(
        {
            "targets": [
                K_INITIAL | {"level": "phrase", "source_text": "initial /k/ in phrases"},
                {"kind": "pattern", "process_id": "fronting"},
            ],
            "unmapped": [{"text": "use 3-word utterances", "reason": "language goal"}],
            "suggested_approach_id": "minimal_pairs",
        }
    )
    picks = [t.pick() for t in p.targets]
    assert picks[0].phoneme_id == "k" and picks[0].level == "phrase"
    assert picks[1].process_id == "fronting"
    assert p.unmapped[0].text == "use 3-word utterances"


def test_confusion_schema(ref: Reference) -> None:
    schema = confusion_labels_model(ref)
    ok = schema.model_validate(
        {
            "entries": [
                {
                    "entry": 0,
                    "substitutions": [{"from_phoneme": "k", "to_phoneme": "t"}],
                    "process_ids": ["fronting"],
                }
            ]
        }
    )
    assert ok.entries[0].process_ids == ["fronting"]
    with pytest.raises(ValidationError):
        schema.model_validate({"entries": [{"entry": 0, "process_ids": ["mumbling"]}]})


# --- client ----------------------------------------------------------------------------------


def test_not_configured(ref: Reference) -> None:
    replay = ReplayCompletion([])
    with pytest.raises(LLMNotConfigured):
        propose_goals(LLMClient(settings(llm_model=""), replay), ref, "x", 52)
    assert replay.calls == []


def test_valid_reply_first_time(ref: Reference) -> None:
    replay = ReplayCompletion([reply(targets=[K_INITIAL])])
    s = settings(llm_model_goals="replay/goals", llm_api_base="https://llm.example.test")
    proposal = propose_goals(LLMClient(s, replay), ref, "Produce /k/ initially.", 52)
    assert [t.phoneme_id for t in proposal.targets] == ["k"]
    assert len(replay.calls) == 1
    call = replay.calls[0]
    assert call["model"] == "replay/goals"
    assert call["api_base"] == "https://llm.example.test"
    assert "api_key" not in call
    assert "52 months" in call["messages"][-1]["content"]


def test_invalid_reply_retried_with_errors(ref: Reference) -> None:
    bad = reply(targets=[{"kind": "sound", "phoneme_id": "kk"}])
    replay = ReplayCompletion(["not json at all", bad, reply(targets=[K_INITIAL])])
    proposal = propose_goals(LLMClient(settings(), replay), ref, "Produce /k/.", 52)
    assert proposal.targets[0].phoneme_id == "k"
    assert len(replay.calls) == 3
    last = replay.calls[2]["messages"]
    # The validation error for the bad id went back to the model.
    assert any("kk" in m["content"] and m["role"] == "user" for m in last[2:])


def test_gives_up_after_two_retries(ref: Reference) -> None:
    bad = reply(targets=[{"kind": "pattern", "process_id": "nope"}])
    replay = ReplayCompletion([bad, bad, bad, reply()])
    with pytest.raises(LLMInvalidReply):
        propose_goals(LLMClient(settings(), replay), ref, "x", 52)
    assert len(replay.calls) == 3  # first try + two retries


@pytest.mark.parametrize(
    "error",
    [
        litellm.APIConnectionError(message="down", llm_provider="replay", model="m"),
        litellm.AuthenticationError(message="bad key", llm_provider="replay", model="m"),
        litellm.RateLimitError(message="quota", llm_provider="replay", model="m"),
        litellm.Timeout(message="slow", model="m", llm_provider="replay"),
        litellm.ServiceUnavailableError(message="503", llm_provider="replay", model="m"),
    ],
)
def test_provider_failure_is_unavailable(ref: Reference, error: Exception) -> None:
    replay = ReplayCompletion([error])
    with pytest.raises(LLMUnavailable) as e:
        propose_goals(LLMClient(settings(api_key=None), replay), ref, "x", 52)
    assert type(error).__name__ in str(e.value)
    assert len(replay.calls) == 1


def test_unmapped_kept(ref: Reference) -> None:
    replay = ReplayCompletion(
        [reply(unmapped=[{"text": "Will answer wh- questions", "reason": "language"}])]
    )
    proposal = propose_goals(LLMClient(settings(), replay), ref, "x", 52)
    assert proposal.targets == []
    assert proposal.unmapped[0].text == "Will answer wh- questions"


def test_api_key_passed_but_never_logged(ref: Reference, caplog: pytest.LogCaptureFixture) -> None:
    replay = ReplayCompletion([reply(targets=[K_INITIAL])])
    s = settings(llm_api_key=SecretStr("sk-not-a-real-key"))
    with caplog.at_level(logging.INFO, logger="app.llm"):
        propose_goals(LLMClient(s, replay), ref, "[CHILD] will produce /k/.", 52)
    assert replay.calls[0]["api_key"] == "sk-not-a-real-key"
    assert "sk-not-a-real-key" not in caplog.text
    assert "[CHILD] will produce /k/." in caplog.text  # the (redacted) prompt
    assert '"phoneme_id": "k"' in caplog.text  # and the reply


def test_label_confusions(ref: Reference) -> None:
    labels = {
        "entries": [
            {
                "entry": 0,
                "substitutions": [{"from_phoneme": "k", "to_phoneme": "t"}],
                "process_ids": ["fronting"],
            }
        ]
    }
    replay = ReplayCompletion([json.dumps(labels)])
    s = settings(llm_model_analysis="replay/analysis")
    out = label_confusions(
        LLMClient(s, replay),
        ref,
        [ConfusionInput(meant="cookie", meant_ipa=[["k", "uh"], ["k", "iy"]], heard="tootie")],
        52,
    )
    assert out.entries[0].process_ids == ["fronting"]
    assert replay.calls[0]["model"] == "replay/analysis"
    assert "k uh . k iy" in replay.calls[0]["messages"][-1]["content"]


def test_opencode_headers_sent_and_stable_across_retries(ref: Reference) -> None:
    replay = ReplayCompletion(["not json", reply(targets=[K_INITIAL])])
    propose_goals(LLMClient(settings(), replay), ref, "x", 52)
    assert len(replay.calls) == 2  # one retry
    headers = [c["extra_headers"] for c in replay.calls]
    assert headers[0]["User-Agent"] == f"sound-sprouts/{APP_VERSION}"
    session = headers[0]["x-opencode-session"]
    assert str(uuid.UUID(session)) == session
    assert headers[1] == headers[0]  # the retry keeps the run's session id

    again = ReplayCompletion([reply(targets=[K_INITIAL])])
    propose_goals(LLMClient(settings(), again), ref, "x", 52)
    assert again.calls[0]["extra_headers"]["x-opencode-session"] != session  # new run, new id


def test_timeout_is_sent(ref: Reference) -> None:
    replay = ReplayCompletion([reply(targets=[K_INITIAL])])
    propose_goals(LLMClient(settings(llm_timeout=12.5), replay), ref, "x", 52)
    assert replay.calls[0]["timeout"] == 12.5
    replay = ReplayCompletion([reply()])
    propose_goals(LLMClient(settings(), replay), ref, "x", 52)
    assert replay.calls[0]["timeout"] == 60


def test_llm_log_records_reach_a_handler(
    ref: Reference, capsys: pytest.CaptureFixture[str]
) -> None:
    """Under uvicorn nothing configures the root logger; create_app sends app.llm to stderr."""
    from app.main import create_app

    create_app(settings())
    create_app(settings())  # idempotent: one handler
    logger = logging.getLogger("app.llm")
    ours = [h for h in logger.handlers if getattr(h, "_sound_sprouts", False)]
    assert len(ours) == 1 and logger.isEnabledFor(logging.INFO)
    ours[0].setStream(sys.stderr)  # capsys swaps stderr per test
    propose_goals(LLMClient(settings(), ReplayCompletion([reply()])), ref, "[CHILD] /k/", 52)
    err = capsys.readouterr().err
    assert "app.llm INFO llm request" in err and "[CHILD] /k/" in err


def test_prompts_use_clinical_names_only(ref: Reference) -> None:
    """TASK-34.2 AC #5: the terms setting is display only; prompts keep the clinical names."""
    from app.llm.tasks import (
        IntelligibilityInput,
        MissedWord,
        analysis_messages,
        goals_messages,
        intelligibility_messages,
    )

    entries = [ConfusionInput(meant="key", meant_ipa=[["k", "iy"]], heard="tea")]
    rated = IntelligibilityInput(
        age_months=52,
        words_understood=1,
        words_total=2,
        missed=[MissedWord(word="key", ipa=[["k", "iy"]], missed=1, rated=1, heard=["tea"])],
        common_words=[],
    )
    built = (
        goals_messages(ref, "fake goal text", 52),
        analysis_messages(ref, entries, 52),
        intelligibility_messages(ref, rated),
    )
    for messages in built:
        system = messages[0]["content"]
        assert "Velar fronting" in system
        for plain in (
            ref.processes["fronting"].plain_name,
            ref.processes["fronting"].plain_heard,
            ref.approaches["minimal_pairs"].plain_name,
            ref.phonemes["th_voiceless"].plain_name,
        ):
            assert plain and plain not in system


def test_transcription_prompt_lists_ids_and_ipa_only(ref: Reference) -> None:
    """TASK-15: the household word prompt names phonemes by id and IPA, never by plain name,
    and sends nothing but the word."""
    from app.llm.tasks import transcription_messages

    messages = transcription_messages(ref, "Mochi")
    system, user = messages[0]["content"], messages[1]["content"]
    assert "- th_voiceless: /θ/" in system and "- axr: /ɚ/" in system
    assert ref.phonemes["th_voiceless"].plain_name not in system
    assert user == "Word: 'Mochi'"
