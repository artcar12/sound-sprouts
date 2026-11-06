"""deploy/release.sh against a fake server tree, with sudo, systemctl, uv and curl stubbed
(TASK-8). Covers the symlink switch, migrate-then-restart order, rollback on a failed
migration, restart or health check, and pruning of old releases."""

import os
import shutil
import subprocess
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
RELEASE_SH = REPO / "deploy" / "release.sh"

pytestmark = pytest.mark.skipif(
    shutil.which("bash") is None or shutil.which("python3") is None, reason="needs bash, python3"
)

# Shell functions loaded through BASH_ENV, so they shadow the real commands without writing
# new executables (which macOS scans on first run, making each call slow).
STUBS = r"""
sudo() { [ "$1" = -n ] && shift; "$@"; }
systemctl() {
  echo "systemctl $*" >> "$STUB_LOG"
  if [ "$1 $2" = "start sound-sprouts-migrate.service" ] && [ -n "$STUB_FAIL_MIGRATE" ]; then
    return 1
  fi
  # The restart fails while `current` points at the release named in STUB_FAIL_RESTART.
  if [ "$1 $2" = "restart sound-sprouts.service" ] && [ -n "$STUB_FAIL_RESTART" ]; then
    local target
    target=$(readlink "$APP_ROOT/current")
    [ "${target##*/}" = "$STUB_FAIL_RESTART" ] && return 1
  fi
  return 0
}
uv() { echo "uv $* (in $PWD)" >> "$STUB_LOG"; mkdir -p .venv; }
# Healthy unless `current` points at the release named in STUB_BAD_RELEASE.
curl() {
  local target
  target=$(readlink "$APP_ROOT/current")
  if [ -n "$STUB_BAD_RELEASE" ] && [ "${target##*/}" = "$STUB_BAD_RELEASE" ]; then return 7; fi
}
sleep() { :; }
"""


@pytest.fixture
def server(tmp_path: Path) -> Path:
    root = tmp_path / "opt"
    (root / "releases").mkdir(parents=True)
    (tmp_path / "stubs.sh").write_text(STUBS)
    return root


def add_release(root: Path, name: str, age_s: int = 0) -> Path:
    release = root / "releases" / name
    release.mkdir()
    if age_s:
        t = time.time() - age_s
        os.utime(release, (t, t))
    return release


def run(root: Path, release_id: str, **env: str) -> subprocess.CompletedProcess[str]:
    log = root.parent / "calls.log"
    full_env = {
        "PATH": "/usr/bin:/bin",
        "BASH_ENV": str(root.parent / "stubs.sh"),
        "HOME": str(root.parent),
        "APP_ROOT": str(root),
        "HEALTH_TRIES": "2",
        "STUB_LOG": str(log),
        "STUB_FAIL_MIGRATE": "",
        "STUB_BAD_RELEASE": "",
        "STUB_FAIL_RESTART": "",
        **env,
    }
    return subprocess.run(
        ["bash", str(RELEASE_SH), release_id],
        env=full_env,
        capture_output=True,
        text=True,
        check=False,
    )


def calls(root: Path) -> list[str]:
    log = root.parent / "calls.log"
    return log.read_text().splitlines() if log.exists() else []


def current(root: Path) -> str:
    return os.readlink(root / "current")


def test_first_release_syncs_migrates_restarts(server: Path) -> None:
    add_release(server, "r1")
    result = run(server, "r1")
    assert result.returncode == 0, result.stdout + result.stderr
    assert current(server) == "releases/r1"
    log = calls(server)
    assert log[0].startswith("uv sync --locked --no-dev --python python3.12")
    assert log[0].endswith(f"(in {server / 'releases' / 'r1'})")
    assert log[1:] == [
        "systemctl start sound-sprouts-migrate.service",
        "systemctl restart sound-sprouts.service",
    ]
    assert not (server / ".current.new").exists()


def test_failed_migration_rolls_back(server: Path) -> None:
    add_release(server, "r1")
    add_release(server, "r2")
    (server / "current").symlink_to("releases/r1")
    result = run(server, "r2", STUB_FAIL_MIGRATE="1")
    assert result.returncode == 1
    assert current(server) == "releases/r1"
    assert "migration failed" in result.stdout
    assert calls(server)[1:] == [
        "systemctl start sound-sprouts-migrate.service",
        "systemctl restart sound-sprouts.service",  # back on r1
    ]


def test_failed_health_check_rolls_back(server: Path) -> None:
    add_release(server, "r1")
    add_release(server, "r2")
    (server / "current").symlink_to("releases/r1")
    result = run(server, "r2", STUB_BAD_RELEASE="r2")
    assert result.returncode == 1
    assert current(server) == "releases/r1"
    assert "health check failed" in result.stdout
    assert calls(server).count("systemctl restart sound-sprouts.service") == 2


def test_failed_restart_rolls_back(server: Path) -> None:
    # Review finding 3: under set -e a failing restart used to exit without rolling back.
    add_release(server, "r1")
    add_release(server, "r2")
    (server / "current").symlink_to("releases/r1")
    result = run(server, "r2", STUB_FAIL_RESTART="r2")
    assert result.returncode == 1
    assert current(server) == "releases/r1"
    assert "restart failed" in result.stdout
    assert "rolling back to releases/r1" in result.stdout
    assert calls(server)[1:] == [
        "systemctl start sound-sprouts-migrate.service",
        "systemctl restart sound-sprouts.service",  # r2, fails
        "systemctl restart sound-sprouts.service",  # back on r1
    ]


def test_failed_first_release_has_nothing_to_roll_back_to(server: Path) -> None:
    add_release(server, "r1")
    result = run(server, "r1", STUB_BAD_RELEASE="r1")
    assert result.returncode == 1
    assert "no previous release" in result.stdout


def test_old_releases_are_pruned_keeping_current_and_previous(server: Path) -> None:
    # r0 is the oldest but is the previous release, so it survives pruning.
    for i in range(8):
        add_release(server, f"r{i}", age_s=1000 - i * 100)
    (server / "current").symlink_to("releases/r0")
    result = run(server, "r7", KEEP_RELEASES="3")
    assert result.returncode == 0, result.stdout + result.stderr
    left = sorted(p.name for p in (server / "releases").iterdir())
    assert left == ["r0", "r5", "r6", "r7"]


@pytest.mark.parametrize("bad", ["../etc", "a b", "r1;rm"])
def test_bad_release_id_is_refused(server: Path, bad: str) -> None:
    result = run(server, bad)
    assert result.returncode == 2
    assert calls(server) == []


def test_missing_release_is_refused(server: Path) -> None:
    result = run(server, "nope")
    assert result.returncode == 2
