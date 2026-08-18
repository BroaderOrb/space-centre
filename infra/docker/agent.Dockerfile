# Daily Agent image. Build context is the repository root.
# Fly scheduled Machine: start, `python -m agent`, exit 0/1. No HTTP. No DATABASE_URL.
FROM python:3.12-slim-bookworm

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SC_PROMPTS_DIR=/app/packages/prompts

COPY apps/agent/pyproject.toml apps/agent/pyproject.toml
COPY apps/agent/src apps/agent/src
COPY packages/prompts packages/prompts

RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir ./apps/agent \
    && useradd --system --uid 1000 --home-dir /app --no-create-home agent \
    && chown -R agent:agent /app

USER agent

CMD ["python", "-m", "agent"]
