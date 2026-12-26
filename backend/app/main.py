import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.api.routes import router
from app.config import get_settings
from app.guard import Guard

# One JSON line per agent, printed beside the server's own log.
agent_log = logging.getLogger("campusnest.agents")
if not agent_log.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(name)s %(message)s"))
    agent_log.addHandler(handler)
    agent_log.setLevel(logging.INFO)

public = get_settings().app_env == "production"
app = FastAPI(
    title="CampusNest API",
    version="1.0.0",
    docs_url=None if public else "/docs",
    redoc_url=None if public else "/redoc",
    openapi_url=None if public else "/openapi.json",
)
# The last one added runs first, so errors and refusals also get CORS headers. Without them
# the browser would hide the message from the page.
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)
app.add_middleware(Guard, settings=lambda: get_settings())
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
    expose_headers=["Retry-After"],
)
app.include_router(router)
