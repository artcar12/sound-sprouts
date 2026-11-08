"""Activities (SPEC.md section 9). Importing this package registers every built activity."""

from typing import Annotated

from pydantic import Field

from app.engine.activities import listening, minimal_pairs, say_it
from app.engine.activities.listening import ListeningRound
from app.engine.activities.minimal_pairs import MinimalPairsRound
from app.engine.activities.registry import (
    NOT_YET_IMPLEMENTED,
    ActivityError,
    ActivityRegistryError,
    RoundBuilder,
    RoundContext,
    activities,
    check_activity_ids,
    get_activity,
    register_activity,
)
from app.engine.activities.say_it import SayItRound

# The session endpoint returns rounds as this union, discriminated on activity_id (SPEC 9).
Round = Annotated[
    SayItRound | MinimalPairsRound | ListeningRound, Field(discriminator="activity_id")
]

__all__ = [
    "NOT_YET_IMPLEMENTED",
    "ActivityError",
    "ActivityRegistryError",
    "ListeningRound",
    "MinimalPairsRound",
    "Round",
    "RoundBuilder",
    "RoundContext",
    "SayItRound",
    "activities",
    "check_activity_ids",
    "get_activity",
    "listening",
    "minimal_pairs",
    "register_activity",
    "say_it",
]
