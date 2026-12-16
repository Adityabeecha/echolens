# Multi-stage build: compile native wheels in builder, keep runtime image slim.
FROM python:3.11-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential libpq-dev && rm -rf /var/lib/apt/lists/*

# Install pinned dependencies before copying source so code edits hit layer cache.
COPY pyproject.toml constraints.txt ./
RUN mkdir -p echolens && touch echolens/__init__.py && \
    pip install --no-cache-dir --prefix=/install -c constraints.txt . && \
    rm -rf echolens


FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 && rm -rf /var/lib/apt/lists/*

COPY --from=builder /install /usr/local
COPY pyproject.toml constraints.txt ./
COPY echolens ./echolens
RUN pip install --no-cache-dir --no-deps -e .

ENV ECHOLENS_ENV=production
EXPOSE 8000

# Migrations run in the app's lifespan (init_db). Honour $PORT when the platform
# injects one, otherwise 8000 — the port Northflank should be told to expose.
#
# One uvicorn worker on purpose: the collector scheduler is in-process, and
# with RUN_INVESTIGATIONS_IN_WEB=true (the default) so are investigations.
# Multiple uvicorn workers would mean multiple schedulers racing on one DB.
#
# ECHOLENS_PROCESS=worker runs the investigation worker instead of the API —
# the same image as a second service (DEPLOY.md, "Worker"). It serves no port.
#
# --proxy-headers: behind Northflank's load balancer every request arrives from
# the proxy, so without this the rate limiter — which keys on the client IP —
# sees ONE address for the whole internet and every visitor shares a single
# bucket. Measured: get_remote_address returned the proxy's 10.0.0.1 for a
# client at 9.9.9.9, and with ProxyHeadersMiddleware it returns 9.9.9.9.
# A handful of demo visitors would otherwise throttle each other out.
#
# --forwarded-allow-ips='*' is safe ONLY because the container is reachable
# solely through that proxy. If the port is ever exposed directly, a client
# could spoof X-Forwarded-For and dodge the rate limit entirely.
CMD ["sh", "-c", "if [ \"$ECHOLENS_PROCESS\" = worker ]; then exec echolens worker; else exec uvicorn echolens.api.app:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1 --proxy-headers --forwarded-allow-ips='*'; fi"]
