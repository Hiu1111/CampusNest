import zlib
from collections.abc import Iterator
from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic_core import to_json

from app.agents.workflow import SearchOutcome, Services, run_agent_search, search_events
from app.config import get_settings
from app.models.schemas import (
    AssistantReply,
    AssistantRequest,
    Campus,
    CampusSearchResponse,
    DescribedPreferences,
    DescribeRequest,
    Health,
    ImportResult,
    Listing,
    ListingLookup,
    ListingLookupResult,
    SearchRequest,
    SearchResponse,
)
from app.repositories.campuses import CampusProvider, CatalogCampusProvider
from app.services.ai import get_ai
from app.services.ai_notes import NoteWriter, get_note_writer
from app.services.assistant import respond
from app.services.described import read_description
from app.services.importer import MAX_BYTES, ImportRejected, import_listings
from app.services.providers import get_listing_provider, get_repository
from app.services.providers.base import ListingProvider

router = APIRouter()

LOOPBACK_CLIENTS = {"127.0.0.1", "::1"}
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
IMPORT_FORMATS: dict[str, Literal["csv", "json"]] = {"text/csv": "csv", "application/json": "json"}

Listings = Annotated[ListingProvider, Depends(get_listing_provider)]
Campuses = Annotated[CampusProvider, Depends(CatalogCampusProvider)]


def get_services(
    campuses: Campuses,
    listings: Listings,
    writer: Annotated[NoteWriter | None, Depends(get_note_writer)],
) -> Services:
    return Services(campuses, listings, writer)


Agents = Annotated[Services, Depends(get_services)]

# A search such as "university" matches thousands.
MOST_CAMPUSES = 20

CAMPUS_NOT_FOUND = "That campus is not in the catalog. Choose one from the list."
CAMPUS_AMBIGUOUS = "More than one campus matches. Choose one."
SEARCH_FAILED = "We couldn’t finish this search."


@router.get("/health")
def health() -> Health:
    return Health(
        status="ok",
        listing_mode=get_settings().listing_mode,
        ai_enabled=get_ai() is not None,
    )


@router.get("/api/campuses")
def campuses(
    provider: Campuses, q: str = Query(default="", max_length=100)
) -> CampusSearchResponse:
    found = provider.find(q)
    return CampusSearchResponse(query=q, candidates=found[:MOST_CAMPUSES], total=len(found))


@router.get("/api/campuses/{campus_id}")
def campus(campus_id: str, provider: Campuses) -> Campus:
    found = provider.get(campus_id)
    if found is None:
        raise HTTPException(404, CAMPUS_NOT_FOUND)
    return found


@router.post("/api/preferences/describe")
def describe(request: DescribeRequest) -> DescribedPreferences:
    """Settings read from a sentence, for the user to check. Never starts a search."""
    return read_description(request.text, get_ai(), date.today())


@router.post("/api/assistant")
def assistant(request: AssistantRequest, campuses: Campuses) -> AssistantReply:
    """Reads one message into search settings. Never searches, and stores nothing."""
    return respond(request, campuses, get_ai(), date.today())


@router.post("/api/search")
def search(request: SearchRequest, services: Agents) -> SearchResponse:
    outcome = run_agent_search(request, services)
    if outcome.response:
        return outcome.response
    if outcome.status == "campus_not_found":
        raise HTTPException(404, CAMPUS_NOT_FOUND)
    if outcome.status == "campus_ambiguous":
        choices = [c.model_dump(mode="json") for c in outcome.campus_choices[:MOST_CAMPUSES]]
        raise HTTPException(409, {"message": CAMPUS_AMBIGUOUS, "candidates": choices})
    raise HTTPException(500, SEARCH_FAILED)


@router.post("/api/search/stream")
def search_stream(
    request: SearchRequest, services: Agents, http_request: Request
) -> StreamingResponse:
    """The same search, as one JSON object per line while the agents work.

    `agent` lines report an agent starting or finishing. The last line is `result`,
    `choose_campus` or `error`.
    """

    def lines() -> Iterator[bytes]:
        for event in search_events(request, services):
            if isinstance(event, SearchOutcome):
                yield to_json(_last_line(event)) + b"\n"
            else:
                yield to_json({"type": "agent", "run": event}) + b"\n"

    # X-Accel-Buffering asks proxies to pass each line on at once.
    headers = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
    body = lines()
    if "gzip" in http_request.headers.get("accept-encoding", ""):
        headers |= {"Content-Encoding": "gzip", "Vary": "Accept-Encoding"}
        body = _gzip_lines(body)
    return StreamingResponse(body, media_type="application/x-ndjson", headers=headers)


def _gzip_lines(lines: Iterator[bytes]) -> Iterator[bytes]:
    """Compresses line by line. The usual middleware would hold progress back until the end."""
    gzip = zlib.compressobj(5, zlib.DEFLATED, 16 + zlib.MAX_WBITS)
    for line in lines:
        yield gzip.compress(line) + gzip.flush(zlib.Z_SYNC_FLUSH)
    yield gzip.flush()


def _last_line(outcome: SearchOutcome) -> dict[str, Any]:
    if outcome.response:
        return {"type": "result", "data": outcome.response}
    if outcome.status == "campus_ambiguous":
        return {
            "type": "choose_campus",
            "message": CAMPUS_AMBIGUOUS,
            "candidates": outcome.campus_choices[:MOST_CAMPUSES],
        }
    missing = outcome.status == "campus_not_found"
    return {
        "type": "error",
        "code": outcome.status,
        "message": CAMPUS_NOT_FOUND if missing else SEARCH_FAILED,
    }


@router.get("/api/listings/{listing_id}")
def listing(listing_id: str, provider: Listings) -> Listing:
    found = provider.find_listings({listing_id})
    if not found:
        raise HTTPException(404, "Listing not found.")
    return found[0]


@router.post("/api/listings/lookup")
def lookup(request: ListingLookup, provider: Listings) -> ListingLookupResult:
    """The current details of homes a student saved. Never asks an outside service."""
    return ListingLookupResult(listings=provider.find_listings(set(request.ids)))


def require_local_import(request: Request) -> None:
    """Imports work only in imported mode and only from this computer.

    The Host check stops other websites from reaching us through DNS tricks, and a
    forwarding header means a proxy is relaying someone else's request.
    """
    local = (
        request.client is not None
        and request.client.host in LOOPBACK_CLIENTS
        and request.url.hostname in LOOPBACK_HOSTS
        and "x-forwarded-for" not in request.headers
        and "forwarded" not in request.headers
    )
    settings = get_settings()
    if settings.listing_mode != "imported" or settings.app_env == "production" or not local:
        raise HTTPException(403, "Importing is available only on this computer, in imported mode.")


@router.post("/api/import/listings", dependencies=[Depends(require_local_import)])
async def import_file(
    request: Request,
    campuses: Campuses,
    source_name: str = Query(min_length=1, max_length=80),
    permission_confirmed: bool = Query(),
) -> ImportResult:
    """Send the file as the raw request body, as text/csv or application/json.

    Browsers can't send those types across sites without a CORS check, so another
    website can't trigger an import.
    """
    if not permission_confirmed:
        raise HTTPException(422, "Confirm that you may use these listings.")
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    file_format = IMPORT_FORMATS.get(content_type)
    if file_format is None:
        raise HTTPException(415, "Upload a CSV or JSON file.")
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BYTES:
            raise HTTPException(413, "The file is larger than 1 MB.")
    try:
        return await run_in_threadpool(
            import_listings, bytes(body), file_format, source_name, get_repository(), campuses
        )
    except ImportRejected as rejected:
        raise HTTPException(
            422,
            {
                "message": rejected.message,
                "errors": [e.model_dump() for e in rejected.errors],
            },
        ) from rejected
