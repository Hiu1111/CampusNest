# The API only. Build from this folder: docker build -t campusnest-api backend
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv/backend

COPY requirements.txt requirements-ai.txt constraints.txt ./
# Optional AI is left out unless you ask: --build-arg WITH_AI=true
ARG WITH_AI=false
RUN pip install -r requirements.txt -c constraints.txt \
    && if [ "$WITH_AI" = "true" ]; then pip install -r requirements-ai.txt -c constraints.txt; fi

COPY app ./app

# Mount a permanent disk at /data for anything but demo mode: it holds the request counts that
# keep RentCast free.
RUN useradd --uid 10001 --no-create-home nest && mkdir /data && chown nest /data
USER nest

ENV APP_ENV=production LISTING_MODE=demo DATABASE_URL=sqlite:////data/campusnest.db
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD \
    ["python", "-c", "import os,urllib.request as u; u.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", 8000)}/health', timeout=4)"]

# One process, because the per-visitor limit is kept in memory. No access log, so visitors'
# addresses aren't recorded. TRUSTED_PROXIES, not uvicorn, decides what to believe about them.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --no-proxy-headers --no-server-header --no-access-log --limit-concurrency 100"]
