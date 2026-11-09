"""`GET /api/media/{key}`: the only way to read a stored file (SPEC 18).

The key must look like a media key (no slashes or dots), must have a MEDIA_FILE row, and the
caller must belong to that row's household; anything else is a 404. The file is streamed with
the content type sniffed at upload and `nosniff`, so the browser never reinterprets it.

It is sent `private, no-cache` with an ETag (TASK-37): a browser may keep a copy, but asks again
before every use, and the household check runs before a matching `If-None-Match` is answered 304.
So a signed-out browser, or another household's login on the same device, never gets a stored
copy handed back without the server's say.
"""

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, Response

from app.api.deps import SettingsDep, UserDep, require_member
from app.db import DbDep
from app.media import KEY_RE, file_path
from app.messages import Problem
from app.models import MediaFile

router = APIRouter(tags=["media"])

CACHE_CONTROL = "private, no-cache"


@router.get(
    "/media/{key}",
    operation_id="getMedia",
    response_class=FileResponse,
    responses={200: {"content": {"application/octet-stream": {}}}},
)
def get_media(
    key: str, request: Request, db: DbDep, user: UserDep, settings: SettingsDep
) -> Response:
    if not KEY_RE.match(key):
        raise Problem(404, "not_found", "Not Found")
    row = db.get(MediaFile, key)
    if row is None:
        raise Problem(404, "not_found", "Not Found")
    require_member(db, user, row.household_id)
    path = file_path(settings.media_dir, row)
    if not path.is_file():
        raise Problem(404, "not_found", "Not Found")
    response = FileResponse(
        path,
        media_type=row.content_type,
        # Given the stat, FileResponse sets its ETag now rather than when it is sent.
        stat_result=path.stat(),
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": CACHE_CONTROL,
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )
    etag = response.headers.get("etag", "")
    if etag and _matches(request.headers.get("if-none-match", ""), etag):
        return Response(status_code=304, headers={"ETag": etag, "Cache-Control": CACHE_CONTROL})
    return response


def _matches(if_none_match: str, etag: str) -> bool:
    """RFC 9110 13.1.2: `*`, or any listed tag equal to ours under the weak comparison."""
    if if_none_match.strip() == "*":
        return True
    bare = etag.removeprefix("W/")
    return any(tag.strip().removeprefix("W/") == bare for tag in if_none_match.split(","))
