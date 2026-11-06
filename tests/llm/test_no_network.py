"""Importing the LLM layer and LiteLLM makes no network call (SPEC 16 supply chain, SPEC 20)."""

import os
import subprocess
import sys

from app.config import REPO_ROOT

PROBE = """
import socket
attempts = []
def refuse(*args, **kwargs):
    attempts.append(args[:2])
    raise OSError("network blocked in this test")
socket.socket.connect = refuse
socket.socket.connect_ex = refuse
socket.getaddrinfo = refuse
socket.create_connection = refuse

import app.llm  # sets the local cost map before litellm is imported
import litellm
from app.llm import ReplayCompletion
ReplayCompletion(["{}"])(model="replay/x", messages=[])
assert litellm.model_cost, "bundled cost map missing"
print("attempts", len(attempts))
"""


def test_import_litellm_without_network() -> None:
    env = {k: v for k, v in os.environ.items() if k != "LITELLM_LOCAL_MODEL_COST_MAP"}
    out = subprocess.run(
        [sys.executable, "-c", PROBE],
        cwd=REPO_ROOT,
        env=env | {"PYTHONPATH": str(REPO_ROOT)},
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert out.returncode == 0, out.stderr[-2000:]
    assert out.stdout.strip().endswith("attempts 0"), out.stdout + out.stderr[-2000:]
