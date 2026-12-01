# ECLMS API image (modular monolith, Python 3.11).
# Multi-stage build for minimal attack surface.

FROM python:3.15.2-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Install build dependencies only.
RUN apt-get -o Acquire::Retries=5 update && apt-get -o Acquire::Retries=5 install -y --no-install-recommends \
    gcc \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml backend/README.md ./
COPY . .

# Install in an isolated virtualenv for the clean runtime copy.
RUN python -m venv /venv \
    && /venv/bin/pip install --no-cache-dir -e .

FROM python:3.15.2-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/venv/bin:$PATH

WORKDIR /app

# Runtime dependencies only.
RUN apt-get -o Acquire::Retries=5 update && apt-get -o Acquire::Retries=5 install -y --no-install-recommends \
    libpq5 \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /venv /venv
COPY --from=builder /app /app

RUN useradd --create-home --shell /usr/sbin/nologin eclms \
    && mkdir -p /app/var/storage \
    && chown -R eclms:eclms /app/var

USER eclms

EXPOSE 8000

CMD ["/venv/bin/uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--no-server-header"]