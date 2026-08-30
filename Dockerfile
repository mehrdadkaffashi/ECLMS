# ECLMS API image (modular monolith, Python 3.11).
# Multi-stage build for minimal attack surface.

# ---- Stage 1: Build ----
FROM python:3.11.9-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Install build dependencies only
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml backend/README.md ./
COPY . .

# Install in isolated virtualenv for clean runtime copy
RUN python -m venv /venv \
    && /venv/bin/pip install --no-cache-dir -e .

# ---- Stage 2: Runtime ----
FROM python:3.11.9-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Runtime deps only (PostgreSQL client libs, tzdata)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

# Copy virtualenv from builder
COPY --from=builder /venv /venv

# Copy application code
COPY --from=builder /app /app

# Non-root user
RUN useradd --create-home --shell /usr/sbin/nologin eclms \
    && mkdir -p /app/var/storage \
    && chown -R eclms:eclms /app/var

USER eclms

EXPOSE 8000

# Read-only root filesystem, drop capabilities
# NOTE: schema migrations run as a separate one-shot job (`migrate` service)
CMD ["/venv/bin/uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--no-server-header"]
