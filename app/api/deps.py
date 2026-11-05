"""Shared FastAPI dependencies."""

from typing import Annotated

from fastapi import Depends, Request

from app.reference import Reference


def get_reference(request: Request) -> Reference:
    """The reference data loaded at startup (SPEC.md section 5)."""
    return request.app.state.reference


ReferenceDep = Annotated[Reference, Depends(get_reference)]
