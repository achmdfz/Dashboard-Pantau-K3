# ── Stage 1: dependency builder ───────────────────────────────────────────────
FROM python:3.11-slim AS builder

WORKDIR /build
COPY requirements.txt .
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt


# ── Stage 2: runtime ──────────────────────────────────────────────────────────
FROM python:3.11-slim

# Non-root user for security
RUN groupadd -r pln && useradd -r -g pln -d /app -s /sbin/nologin pln

WORKDIR /app
COPY --from=builder /install /usr/local
COPY . .

# Create snapshot directory with correct ownership
RUN mkdir -p /opt/pantau-apd/snapshots && chown -R pln:pln /opt/pantau-apd

USER pln

EXPOSE 8000

# Run with uvicorn — Nginx terminates TLS in front
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
