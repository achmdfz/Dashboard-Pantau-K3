"""
Database engine + session factory.
Uses asyncpg driver via SQLAlchemy asyncio.
"""

import os
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase

# ── Connection URL ────────────────────────────────────────────────────────────
# Reads from environment. Example:
#   DATABASE_URL=postgresql+asyncpg://pln_apd:secret@localhost:5432/pln_apd_db
DATABASE_URL: str = os.environ["DATABASE_URL"]

# ── Engine ────────────────────────────────────────────────────────────────────
engine = create_async_engine(
    DATABASE_URL,
    echo=False,           # set True for SQL debug output
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,   # detect stale connections
)

# ── Session factory ───────────────────────────────────────────────────────────
AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

# ── Declarative base ──────────────────────────────────────────────────────────
class Base(DeclarativeBase):
    pass


async def init_db() -> None:
    """
    Create all tables if they don't exist.
    In production use Alembic migrations (`alembic upgrade head`) instead.
    """
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def get_db() -> AsyncSession:  # type: ignore[return]
    """FastAPI dependency — yields an async DB session."""
    async with AsyncSessionLocal() as session:
        yield session
