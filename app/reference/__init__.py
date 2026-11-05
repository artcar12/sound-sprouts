"""Reference data: Pydantic models, YAML loader and cross-file checks (SPEC.md section 5)."""

from app.reference.loader import Reference, ReferenceDataError, load_reference

__all__ = ["Reference", "ReferenceDataError", "load_reference"]
