"""Add a login to an existing household (`make add-member`).

    uv run python scripts/add_member.py --household 1 --email other@example.com --role member

The household id and email may also come from the HOUSEHOLD and EMAIL environment variables;
the role from ROLE (default member). The password comes from SEED_PASSWORD, or is asked for
(twice, not echoed) when that is unset and the email has no login yet. Nothing is hard-coded
and the password is never printed. Run `make migrate` first.
"""

import argparse
import getpass
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlmodel import Session, select

from app.config import get_settings
from app.db import make_engine
from app.models import Household, Membership, User
from app.seed import MIN_PASSWORD_LENGTH, add_member, normalize_email


def _get_password() -> str:
    """Read and confirm a password, never echoing it."""
    password = getpass.getpass("Password: ")
    if password != getpass.getpass("Again: "):
        print("Passwords don't match.", file=sys.stderr)
        sys.exit(1)
    return password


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

    email = normalize_email(args.email)
    if "@" not in email:
        print(f"Not added: not an email address: {email!r}", file=sys.stderr)
        return 1

    engine = make_engine(get_settings().database_url)
    with Session(engine) as db:
        household = db.get(Household, household_id)
        if household is None:
            print(f"Not added: no household with id {household_id}", file=sys.stderr)
            return 1

        # The operator acts on the owner's behalf. If the household has no owner,
        # the added user is recorded as the actor.
        owner = db.exec(
            select(Membership)
            .where(Membership.household_id == household_id, Membership.role == "owner")
            .order_by(Membership.user_id)
        ).first()

        existing_user = db.exec(select(User).where(User.email == email)).first()
        if existing_user is not None:
            audit_user_id = owner.user_id if owner is not None else existing_user.id
            password = ""
        else:
            audit_user_id = owner.user_id if owner is not None else None
            password = os.environ.get("SEED_PASSWORD")
            if not password:
                try:
                    password = _get_password()
                except EOFError:
                    print(
                        "Not added: a password is required when creating a new login.",
                        file=sys.stderr,
                    )
                    return 1
            if len(password) < MIN_PASSWORD_LENGTH:
                print(
                    f"Not added: password must be at least {MIN_PASSWORD_LENGTH} characters",
                    file=sys.stderr,
                )
                return 1

        try:
            user = add_member(
                db,
                household_id,
                email,
                password,
                args.role,
                now=datetime.now(UTC),
                audit_user_id=audit_user_id,
            )
        except ValueError as e:
            print(f"Not added: {e}", file=sys.stderr)
            return 1
        print(f"Added {user.email} to household {household_id} as {args.role}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
