"""`GET /api/media/{key}`: the only way to read a stored file (SPEC 18).

The key must look like a media key (no slashes or dots), must have a MEDIA_FILE row, and the
caller must belong to that row's household; anything else is a 404. The file is streamed with
the content type sniffed at upload and `nosniff`, so the browser never reinterprets it.
"""

from fastapi import APIRouter
from fastapi.responses import FileResponse

from app.api.deps import SettingsDep, UserDep, require_member
from app.db import DbDep
from app.media import KEY_RE, file_path
from app.messages import Problem
from app.models import MediaFile

router = APIRouter(tags=["media"])


@router.get(
    "/media/{key}",
    operation_id="getMedia",
    response_class=FileResponse,
    responses={200: {"content": {"application/octet-stream": {}}}},
)
def get_media(key: str, db: DbDep, user: UserDep, settings: SettingsDep) -> FileResponse:
    if not KEY_RE.match(key):
        raise Problem(404, "not_found", "Not Found")
    row = db.get(MediaFile, key)
    if row is None:
        raise Problem(404, "not_found", "Not Found")
    require_member(db, user, row.household_id)
    path = file_path(settings.media_dir, row)
    if not path.is_file():
        raise Problem(404, "not_found", "Not Found")
    return FileResponse(
        path,
        media_type=row.content_type,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=86400",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )
