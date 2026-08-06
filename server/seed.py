"""
DB seed script — run once on first deployment.
Creates 3 default users with bcrypt-hashed temporary passwords.
Idempotent: skips if users already exist.

Usage:
    python seed.py
"""

import asyncio
import os
import sys

# Ensure app package is importable
sys.path.insert(0, os.path.dirname(__file__))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import hash_password
from app.db import AsyncSessionLocal, engine
from app.models import Base, User

SEED_USERS = [
    {
        "username": "admin",
        "password": "PLN@Admin2024",   # ROTATE IMMEDIATELY AFTER FIRST LOGIN
        "name": "Administrator",
        "role": "admin",
        "avatar": "A",
    },
    {
        "username": "k3spv",
        "password": "PLN@K3spv2024",   # ROTATE IMMEDIATELY AFTER FIRST LOGIN
        "name": "K3 Supervisor",
        "role": "manager",
        "avatar": "K",
    },
    {
        "username": "operator",
        "password": "PLN@Ops2024",     # ROTATE IMMEDIATELY AFTER FIRST LOGIN
        "name": "Operator",
        "role": "operator",
        "avatar": "O",
    },
]


async def seed():
    # Create tables if not present
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        for u in SEED_USERS:
            existing = (
                await db.execute(select(User).where(User.username == u["username"]))
            ).scalar_one_or_none()

            if existing:
                print(f"[seed] User '{u['username']}' already exists — skipping.")
                continue

            user = User(
                username=u["username"],
                password_hash=hash_password(u["password"]),
                name=u["name"],
                role=u["role"],
                avatar=u["avatar"],
            )
            db.add(user)
            print(f"[seed] Created user '{u['username']}' ({u['role']})")

        await db.commit()
    print("[seed] Done.")


if __name__ == "__main__":
    asyncio.run(seed())
