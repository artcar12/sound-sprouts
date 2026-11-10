"""Add a login to an existing household (`make add-member`).

    uv run python scripts/add_member.py --household 1 --email other@example.com --role member

The household id and email may also come from the HOUSEHOLD and EMAIL environment variables;
the role from ROLE (default member). The password comes from SEED_PASSWORD, or is asked for
(twice, not echoed) when that is unset. Nothing is hard-coded and the password is never printed.
Run `make migrate` first.
"""

import argparse
import getpass
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlmodel import Session

from app.config import get_settings
from app.db import make_engine
from app.seed import add_member


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--household", default=os.environ.get("HOUSEHOLD"))
    parser.add_argument("--email", default=os.environ.get("EMAIL"))
    parser.add_argument("--role", default=os.environ.get("ROLE", "member"))
    args = parser.parse_args()
    if not args.household or not args.email:
        parser.error("--household and --email (or HOUSEHOLD and EMAIL) are required")
    try:
        household_id = int(args.household)
    except ValueError:
        parser.error(f"--household must be an integer: {args.household!r}")
    password = os.environ.get("SEED_PASSWORD")
    if not password:
        password = getpass.getpass("Password: ")
        if password != getpass.getpass("Again: "):
            print("Passwords don't match.", file=sys.stderr)
            return 1
    engine = make_engine(get_settings().database_url)
    with Session(engine) as db:
        try:
            user = add_member(db, household_id, args.email, password, args.role)
        except ValueError as e:
            print(f"Not added: {e}", file=sys.stderr)
            return 1
        print(f"Added {user.email} to household {household_id} as {args.role}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
