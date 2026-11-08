"""Agreement between auto-assist suggestions and the parent's scores (SPEC 15).

Pure: takes (parent result, suggested result) pairs and answers percent agreement and Cohen's
kappa over the three results. Kappa corrects the raw agreement for what two raters with the same
mix of scores would agree on by chance: kappa = (p_o - p_e) / (1 - p_e), p_o the share of pairs
that agree and p_e the sum over results of (parent share x suggestion share). When both sides
only ever gave one and the same result, p_e is 1 and kappa is undefined (None). The minimum
number of pairs before anything is shown is the API's rule, not this module's.
"""

from collections.abc import Iterable

from pydantic import BaseModel

from app.engine.inputs import AttemptResult

RESULTS: tuple[AttemptResult, ...] = ("correct", "close", "not_yet")


class AgreementStats(BaseModel):
    n: int
    agreed: int
    percent: float | None  # agreed / n, 0..1; None with no pairs
    kappa: float | None  # None with no pairs, or when chance agreement is 1
    # counts[parent][suggested]: how often the parent scored one result and the suggestion said
    # another (every result present, zeros included).
    counts: dict[AttemptResult, dict[AttemptResult, int]]


def agreement(pairs: Iterable[tuple[AttemptResult, AttemptResult]]) -> AgreementStats:
    counts: dict[AttemptResult, dict[AttemptResult, int]] = {
        p: dict.fromkeys(RESULTS, 0) for p in RESULTS
    }
    for parent, suggested in pairs:
        counts[parent][suggested] += 1
    n = sum(sum(row.values()) for row in counts.values())
    agreed = sum(counts[r][r] for r in RESULTS)
    if n == 0:
        return AgreementStats(n=0, agreed=0, percent=None, kappa=None, counts=counts)
    p_o = agreed / n
    p_e = sum(
        (sum(counts[r].values()) / n) * (sum(counts[p][r] for p in RESULTS) / n) for r in RESULTS
    )
    kappa = None if p_e >= 1 else (p_o - p_e) / (1 - p_e)
    return AgreementStats(n=n, agreed=agreed, percent=p_o, kappa=kappa, counts=counts)
