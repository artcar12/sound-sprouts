"""Create one household and its owner login (`make seed`).

    uv run python scripts/seed.py --household "Our household" --email parent@example.com

The email may also come from SEED_EMAIL and the household name from SEED_HOUSEHOLD. The password
comes from SEED_PASSWORD, or is asked for (twice, not echoed) when that is unset. Nothing is
hard-coded and the password is never printed. Run `make migrate` first.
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
from app.seed import seed_household


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--household", default=os.environ.get("SEED_HOUSEHOLD"))
    parser.add_argument("--email", default=os.environ.get("SEED_EMAIL"))
    args = parser.parse_args()
    if not args.household or not args.email:
        parser.error("--household and --email (or SEED_HOUSEHOLD and SEED_EMAIL) are required")
    password = os.environ.get("SEED_PASSWORD")
    if not password:
        password = getpass.getpass("Password: ")
        if password != getpass.getpass("Again: "):
            print("Passwords don't match.", file=sys.stderr)
            return 1
    engine = make_engine(get_settings().database_url)
    with Session(engine) as db:
        try:
            household, user = seed_household(db, args.household, args.email, password)
        except ValueError as e:
            print(f"Not seeded: {e}", file=sys.stderr)
            return 1
        print(f"Created household {household.id} ({household.name}) with login {user.email}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
