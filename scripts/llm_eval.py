"""LLM eval (SPEC 16): precision and recall per model over evals/cases.

Live (needs LLM_API_KEY in .env; costs tokens):
    make llm-eval MODEL="opencode_go/deepseek-v4-pro anthropic/claude-sonnet-5-5"
    uv run python scripts/llm_eval.py --model M [--model M2] [--record]
  --record writes each model's replies to evals/recordings/<model with / as __>/.
Replay (no network; recorded replies):
    make llm-eval REPLAY=evals/recordings/handwritten
    uv run python scripts/llm_eval.py --replay evals/recordings/handwritten
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import REPO_ROOT, Settings
from app.llm.evaluate import (
    check_cases,
    live_clients,
    load_cases,
    load_intelligibility_cases,
    load_transcription_cases,
    replay_clients,
    report,
    run_eval,
)
from app.reference import load_reference

EVALS = REPO_ROOT / "evals"


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    p.add_argument("--model", action="append", default=[], help="LiteLLM model string (live)")
    p.add_argument("--replay", action="append", default=[], type=Path, help="recordings dir")
    p.add_argument("--record", action="store_true", help="save live replies for replay")
    p.add_argument("--cases", type=Path, default=EVALS / "cases")
    args = p.parse_args(argv)
    if not args.model and not args.replay:
        p.error("give --model (live) or --replay (recorded); see `make llm-eval`")

    settings = Settings()
    ref = load_reference(settings.content_dir)
    goals, confusion = load_cases(args.cases)
    words = load_transcription_cases(args.cases)
    rated = load_intelligibility_cases(args.cases)
    check_cases(ref, goals, confusion, words, rated)

    results = {}
    for recordings in args.replay:
        if not recordings.is_dir():
            p.error(f"no recordings at {recordings}")
        results[f"replay:{recordings.name}"] = run_eval(
            ref, goals, confusion, replay_clients(recordings), words, rated
        )
    for model in args.model:
        if not settings.llm_api_key:
            p.error("LLM_API_KEY is not set (.env); live runs call the provider")
        record = EVALS / "recordings" / model.replace("/", "__") if args.record else None
        results[model] = run_eval(
            ref, goals, confusion, live_clients(model, record, settings), words, rated
        )
    print(
        f"LLM eval: {len(goals)} goal texts, {len(confusion)} confusion sets, "
        f"{len(words)} household words, {len(rated)} intelligibility sets\n"
    )
    print(report(results))
    return 0


if __name__ == "__main__":
    sys.exit(main())
