"""Static checks on the deploy config in deploy/ and the CI workflow (TASK-8, SPEC 19)."""

import configparser
import re
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[2]
DEPLOY = REPO / "deploy"
WORKFLOW = REPO / ".github" / "workflows" / "ci.yml"
SCRIPTS = sorted(DEPLOY.glob("*.sh"))


def unit(name: str) -> configparser.ConfigParser:
    parser = configparser.ConfigParser(interpolation=None, strict=False)
    parser.optionxform = str  # keys are case-sensitive in systemd
    parser.read(DEPLOY / "systemd" / name)
    return parser


def test_every_action_is_pinned_by_commit_sha() -> None:
    uses = re.findall(r"^\s*-?\s*uses:\s*(.+)$", WORKFLOW.read_text(), re.M)
    assert uses
    for line in uses:
        assert re.fullmatch(r"[\w.-]+/[\w.-]+@[0-9a-f]{40} # v\d+(\.\d+)*", line.strip()), line


def test_deploy_runs_after_ci_on_main_with_only_the_ssh_key() -> None:
    workflow = yaml.safe_load(WORKFLOW.read_text())
    deploy = workflow["jobs"]["deploy"]
    assert deploy["needs"] == "ci"
    assert "refs/heads/main" in deploy["if"]
    assert "github.event_name == 'push'" in deploy["if"]
    secrets = set(re.findall(r"secrets\.(\w+)", WORKFLOW.read_text()))
    assert secrets == {"DEPLOY_SSH_KEY"}
    run = "\n".join(step.get("run", "") for step in deploy["steps"])
    assert "deploy/push.sh" in run
    assert "StrictHostKeyChecking=yes" in run


@pytest.mark.parametrize("script", SCRIPTS, ids=lambda p: p.name)
def test_shell_scripts_parse_and_are_executable(script: Path) -> None:
    assert script.stat().st_mode & 0o111, f"{script.name} is not executable"
    assert script.read_text().startswith("#!/usr/bin/env bash\n")
    assert "set -euo pipefail" in script.read_text() or script.name == "backup-check.sh"
    subprocess.run(["bash", "-n", str(script)], check=True)


def test_release_runs_migrate_then_restart_named_in_sudoers() -> None:
    # The order (migrate, then restart) is covered by test_release_script.py.
    release = (DEPLOY / "release.sh").read_text()
    sudoers = (DEPLOY / "sudoers").read_text()
    for unit_name in ("sound-sprouts-migrate.service", "sound-sprouts.service"):
        assert (DEPLOY / "systemd" / unit_name).is_file()
    assert "/usr/bin/systemctl start sound-sprouts-migrate.service" in sudoers
    assert "/usr/bin/systemctl restart sound-sprouts.service" in sudoers
    assert "MIGRATE=sound-sprouts-migrate.service" in release
    assert "SERVICE=sound-sprouts.service" in release


def test_migrate_unit_snapshots_then_upgrades_as_the_service_user() -> None:
    # Review findings 1 and 2; the behaviour is covered by test_migrate.py.
    service = unit("sound-sprouts-migrate.service")["Service"]
    venv_python = "/opt/sound-sprouts/current/.venv/bin/python"
    assert service["Type"] == "oneshot"
    assert service["User"] == "sound-sprouts"
    assert service["EnvironmentFile"] == "/etc/sound-sprouts/.env"
    assert service["WorkingDirectory"] == "/opt/sound-sprouts/current"
    assert service["ExecStartPre"] == f"{venv_python} -m app.migrate snapshot"
    assert service["ExecStart"] == f"{venv_python} -m app.migrate upgrade"
    assert service["ReadWritePaths"] == "/var/lib/sound-sprouts"


def test_caddy_passes_the_client_ip_not_the_edge_to_uvicorn() -> None:
    # Review finding 5: uvicorn trusts only 127.0.0.1 and takes the rightmost untrusted
    # X-Forwarded-For entry, so the header must hold the client IP alone.
    caddyfile = (DEPLOY / "caddy" / "Caddyfile").read_text()
    block = re.search(r"reverse_proxy 127\.0\.0\.1:8000 \{\n(.*?)\n\t\}", caddyfile, re.S)
    assert block, "reverse_proxy needs a block with header_up"
    assert re.search(r"^\s*header_up X-Forwarded-For \{client_ip\}\s*$", block.group(1), re.M)
    assert "client_ip_headers CF-Connecting-IP" in caddyfile
    app_unit = unit("sound-sprouts.service")["Service"]["ExecStart"]
    assert "--forwarded-allow-ips 127.0.0.1" in app_unit


def test_restore_removes_litestreams_local_state_beside_the_db() -> None:
    # Review finding 6: Litestream 0.5 keeps .<db name>-litestream next to the database.
    restore = (DEPLOY / "restore.sh").read_text()
    assert 'DB="$DATA_DIR/sound-sprouts.db"' in restore
    assert 'rm -rf "$DATA_DIR/.$(basename "$DB")-litestream"' in restore
    assert '"$DB-litestream"' not in restore


def test_app_unit_listens_on_loopback_only_with_env_file() -> None:
    service = unit("sound-sprouts.service")["Service"]
    assert service["User"] == "sound-sprouts"
    assert service["EnvironmentFile"] == "/etc/sound-sprouts/.env"
    assert "--host 127.0.0.1 --port 8000" in service["ExecStart"]
    assert service["ReadWritePaths"] == "/var/lib/sound-sprouts"
    assert service["ProtectSystem"] == "strict"
    caddyfile = (DEPLOY / "caddy" / "Caddyfile").read_text()
    assert "reverse_proxy 127.0.0.1:8000 {" in caddyfile


def test_backup_units_use_backup_env_and_app_does_not() -> None:
    for name in ("sound-sprouts-litestream.service", "sound-sprouts-media-backup.service"):
        service = unit(name)["Service"]
        assert service["User"] == "sound-sprouts"
        assert service["EnvironmentFile"] == "/etc/sound-sprouts/backup.env"
    assert "backup.env" not in (DEPLOY / "systemd" / "sound-sprouts.service").read_text()
    assert "BACKUP_" not in (DEPLOY / "env.example").read_text().replace("# ", "")


def test_media_backup_runs_nightly() -> None:
    timer = unit("sound-sprouts-media-backup.timer")["Timer"]
    assert timer["OnCalendar"].startswith("*-*-* ")
    assert timer["Persistent"] == "true"


def test_litestream_replicates_the_database_the_app_uses() -> None:
    config = yaml.safe_load((DEPLOY / "litestream.yml").read_text())
    env = (DEPLOY / "env.example").read_text()
    db_url = re.search(r"^DATABASE_URL=sqlite:///(.+)$", env, re.M)
    assert db_url
    (db,) = config["dbs"]
    assert db["path"] == db_url.group(1)
    assert db["replica"]["type"] == "s3"
    # Account details and keys come from backup.env, never from the repo.
    for value in (
        config["access-key-id"],
        config["secret-access-key"],
        db["replica"]["bucket"],
        db["replica"]["endpoint"],
    ):
        assert re.fullmatch(r"\$\{BACKUP_[A-Z_]+\}", value), value


def test_no_secrets_in_env_templates() -> None:
    for name in ("env.example", "backup.env.example"):
        for line in (DEPLOY / name).read_text().splitlines():
            if re.match(r"^[A-Z_]*(KEY|SECRET)[A-Z_]*=", line):
                assert line.endswith("="), line


def test_pinned_downloads_have_sha256() -> None:
    install = (DEPLOY / "install.sh").read_text()
    for tool in ("CADDY", "LITESTREAM", "RCLONE", "UV"):
        assert re.search(rf"^{tool}_VERSION=\d+\.\d+\.\d+$", install, re.M), tool
        assert re.search(rf"^{tool}_SHA256=[0-9a-f]{{64}}$", install, re.M), tool
    assert "sha256sum -c" in install


def test_install_brings_the_libraries_weasyprint_needs() -> None:
    """The SLP summary PDF (SPEC 14, TASK-18): WeasyPrint's wheel loads Pango and HarfBuzz from
    the system (its docs list these for Ubuntu), and the PDF needs a font."""
    install = (DEPLOY / "install.sh").read_text().replace("\\\n", " ")
    lines = [ln for ln in install.splitlines() if ln.startswith("apt-get install")]
    packages = {word for ln in lines for word in ln.split()}
    for pkg in (
        "libpango-1.0-0",
        "libharfbuzz0b",
        "libpangoft2-1.0-0",
        "libharfbuzz-subset0",
        "fonts-dejavu-core",
    ):
        assert pkg in packages, pkg


@pytest.mark.skipif(shutil.which("rsync") is None, reason="needs rsync")
def test_rsync_filter_ships_runtime_files_only(tmp_path: Path) -> None:
    src = tmp_path / "src"
    files = {
        # shipped
        "app/main.py": True,
        "app/api/__init__.py": True,
        "content/phonemes.yaml": True,
        "migrations/env.py": True,
        "migrations/versions/1_x.py": True,
        "scripts/seed.py": True,
        "deploy/release.sh": True,
        "alembic.ini": True,
        "pyproject.toml": True,
        "uv.lock": True,
        ".python-version": True,
        "web/dist/index.html": True,
        "web/dist/assets/index-abc.js": True,
        # left behind
        "tests/test_app.py": False,
        "evals/cases/x.yaml": False,
        "web/src/main.tsx": False,
        "web/package.json": False,
        "web/node_modules/x/index.js": False,
        ".env": False,
        "sound-sprouts.db": False,
        "media/rec.webm": False,
        ".venv/bin/python": False,
        "app/__pycache__/main.cpython-312.pyc": False,
        "docs/notes.md": False,
        "backlog/tasks/x.md": False,
        ".git/HEAD": False,
    }
    for rel in files:
        (src / rel).parent.mkdir(parents=True, exist_ok=True)
        (src / rel).write_text("x")
    dst = tmp_path / "dst"
    subprocess.run(
        ["rsync", "-r", f"--filter=merge {DEPLOY / 'rsync-filter'}", f"{src}/", f"{dst}/"],
        check=True,
    )
    for rel, shipped in files.items():
        assert (dst / rel).exists() == shipped, rel


@pytest.mark.skipif(shutil.which("rsync") is None, reason="needs rsync")
def test_rsync_delete_keeps_the_release_venv(tmp_path: Path) -> None:
    src = tmp_path / "src"
    (src / "app").mkdir(parents=True)
    (src / "app" / "main.py").write_text("x")
    dst = tmp_path / "dst"
    (dst / ".venv" / "bin").mkdir(parents=True)
    (dst / ".venv" / "bin" / "python").write_text("x")
    (dst / "app").mkdir()
    (dst / "app" / "stale.py").write_text("x")
    subprocess.run(
        [
            "rsync",
            "-r",
            "--delete",
            f"--filter=merge {DEPLOY / 'rsync-filter'}",
            f"{src}/",
            f"{dst}/",
        ],
        check=True,
    )
    assert (dst / ".venv" / "bin" / "python").exists()
    assert not (dst / "app" / "stale.py").exists()


def test_caddy_logs_never_keep_a_rater_token() -> None:
    # TASK-16 fix round 1 (SPEC 18): every Caddy log (the site's access log and the default
    # runtime log) wraps the console encoder in a filter that rewrites /rate/<token>. No Caddy
    # binary here, so the shape is checked and the pattern run through Python's re (the
    # pattern uses only RE2-compatible syntax); install.sh runs `caddy validate` on the VM.
    caddyfile = (DEPLOY / "caddy" / "Caddyfile").read_text()
    logs = re.findall(r"^\t+log \{\n(.*?)\n\t+\}\n", caddyfile, re.S | re.M)
    assert len(logs) == 2, "a global (runtime) log and the site's access log"
    assert "format console" not in caddyfile  # every log goes through the filter
    rule = re.compile(r'^\s*request>uri regexp "([^"]+)" "([^"]+)"\s*$', re.M)
    for block in logs:
        assert re.search(r"^\s*format filter \{$", block, re.M)
        assert re.search(r"^\s*wrap console$", block, re.M)
        found = rule.search(block)
        assert found, block
        pattern, replacement = found.groups()
        token = "A1b2_C3d4-" * 4 + "xyz"
        for uri in (
            f"/rate/{token}",
            f"/api/rate/{token}",
            f"/api/rate/{token}/recording",
            f"/api/rate/{token}?x=1",
        ):
            out = re.sub(pattern, replacement, uri)
            assert token not in out and "/rate/[token]" in out
        assert re.sub(pattern, replacement, "/api/children/3/probes") == "/api/children/3/probes"


def test_retention_runs_daily_as_the_service_user_before_the_media_backup() -> None:
    """SPEC 17, TASK-22: the job runs the app's module with the app's environment, and the
    timer fires before the 03:30 media backup so deleted recordings leave the next backup."""
    service = unit("sound-sprouts-retention.service")["Service"]
    assert service["User"] == "sound-sprouts"
    assert service["EnvironmentFile"] == "/etc/sound-sprouts/.env"
    assert service["ExecStart"].endswith("python -m app.retention")
    assert service["ReadWritePaths"] == "/var/lib/sound-sprouts"
    timer = unit("sound-sprouts-retention.timer")["Timer"]
    assert timer["OnCalendar"] == "*-*-* 03:00:00"
    assert timer["Persistent"] == "true"
    # Enabled by hand once the database exists, like the backups: a timer firing on a fresh
    # VM before its restore must not leave a database behind.
    install = (DEPLOY / "install.sh").read_text()
    assert "systemctl enable --now sound-sprouts-retention.timer" in install


FAKE_RCLONE = """#!/usr/bin/env bash
echo "$*" >>"$RCLONE_LOG"
case "$1 $2" in
  "lsf --dirs-only") for f in $FOLDERS; do printf '%s/\\n' "$f"; done ;;
  "lsf -R") printf 'a1\\nb2\\n' ;;
esac
"""


def run_media_backup(
    tmp_path: Path, *args: str, days: str = "90", folders: list[str] | None = None
) -> tuple[str, list[str]]:
    """Run media-backup.sh against a fake rclone. Its media-deleted/ listing holds `folders`,
    by default one ancient date folder, today's and a folder not named by a date."""
    from datetime import UTC, datetime

    today = datetime.now(UTC).date().isoformat()

    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    fake = bin_dir / "rclone"
    fake.write_text(FAKE_RCLONE)
    fake.chmod(0o755)
    log = tmp_path / "rclone.log"
    log.unlink(missing_ok=True)
    env = {
        "PATH": f"{bin_dir}:/usr/bin:/bin",
        "RCLONE_LOG": str(log),
        "FOLDERS": " ".join(folders or ["2000-01-01", today, "not-a-date"]),
        "MEDIA_DIR": str(tmp_path / "media"),
        "MEDIA_DELETED_DAYS": days,
        "BACKUP_BUCKET": "fake-bucket",
        "BACKUP_ENDPOINT": "https://fake.example.test",
        "BACKUP_ACCESS_KEY_ID": "fake",
        "BACKUP_SECRET_ACCESS_KEY": "fake",
    }
    out = subprocess.run(
        ["bash", str(DEPLOY / "media-backup.sh"), *args],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    calls = log.read_text().splitlines() if log.exists() else []
    return f"{out.returncode}\n{out.stdout}{out.stderr}", calls


def test_media_backup_prunes_deleted_files_older_than_the_window(tmp_path: Path) -> None:
    """SPEC 18, 19, TASK-36: after the sync, media-deleted/<date>/ folders older than
    MEDIA_DELETED_DAYS are purged; recent and non-date folders stay. Counts only in the log."""
    out, calls = run_media_backup(tmp_path)
    assert out.startswith("0\n"), out
    assert calls[0].startswith("sync ")
    assert "--backup-dir backup:fake-bucket/media-deleted/" in calls[0]
    purges = [c for c in calls if c.startswith("purge")]
    assert purges == ["purge backup:fake-bucket/media-deleted/2000-01-01"]
    assert "removed 2 files in 1 folders older than 90 days" in out
    assert "a1" not in out and "2000-01-01" not in out


def test_media_backup_prune_dry_run_deletes_nothing(tmp_path: Path) -> None:
    out, calls = run_media_backup(tmp_path, "prune", "--dry-run")
    assert out.startswith("0\n"), out
    assert not any(c.startswith(("purge", "sync", "delete")) for c in calls)
    assert "would remove 2 files in 1 folders" in out


def test_media_backup_prune_keeps_the_folder_dated_exactly_the_window_ago(tmp_path: Path) -> None:
    """The boundary (TASK-36 fix round 1): with a 90-day window, the folder dated today minus
    90 days stays and the one a day older goes."""
    from datetime import UTC, datetime, timedelta

    today = datetime.now(UTC).date()
    edge, older = today - timedelta(days=90), today - timedelta(days=91)
    out, calls = run_media_backup(
        tmp_path, folders=[older.isoformat(), edge.isoformat(), (edge + timedelta(1)).isoformat()]
    )
    assert out.startswith("0\n"), out
    purges = [c for c in calls if c.startswith("purge")]
    assert purges == [f"purge backup:fake-bucket/media-deleted/{older.isoformat()}"]


@pytest.mark.parametrize("mode", [(), ("sync",), ("prune",)])
@pytest.mark.parametrize("days", ["0", "ninety", "-5"])
def test_media_backup_refuses_a_bad_window(tmp_path: Path, days: str, mode: tuple) -> None:
    """A bad MEDIA_DELETED_DAYS stops every mode before rclone runs, the nightly sync included."""
    out, calls = run_media_backup(tmp_path, *mode, days=days)
    assert out.startswith("2\n"), out
    assert calls == []


def test_media_deleted_window_is_in_the_backup_env_template() -> None:
    assert "MEDIA_DELETED_DAYS=90" in (DEPLOY / "backup.env.example").read_text()


def test_journal_keeps_30_days_and_install_puts_the_drop_in_in_place() -> None:
    """SPEC 19, TASK-36: the journal (app, Caddy, jobs) has a documented retention."""
    conf = configparser.ConfigParser(interpolation=None)
    conf.optionxform = str  # type: ignore[assignment,method-assign]
    conf.read(DEPLOY / "journald" / "sound-sprouts.conf")
    assert conf["Journal"]["MaxRetentionSec"] == "30day"
    assert conf["Journal"]["SystemMaxUse"] == "500M"
    install = (DEPLOY / "install.sh").read_text()
    assert (
        'install -m 0644 "$here/journald/sound-sprouts.conf" '
        "/etc/systemd/journald.conf.d/sound-sprouts.conf" in install
    )
    assert "systemctl restart systemd-journald" in install
