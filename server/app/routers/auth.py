"""
POST /auth/login
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    ACCESS_TOKEN_EXPIRE_SECONDS,
    audit,
    create_access_token,
    verify_password,
)
from app.db import get_db
from app.models import User
from app.schemas import LoginRequest, LoginResponse, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(User).where(User.username == payload.username.lower().strip())
    )
    user: User | None = result.scalar_one_or_none()

    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username atau kata sandi salah.",
        )

    token = create_access_token({"sub": user.username})

    # Audit login event
    await audit(db, user, action="login", target=user.username)
    await db.commit()

    return LoginResponse(
        access_token=token,
        expires_in=ACCESS_TOKEN_EXPIRE_SECONDS,
        user=UserOut(username=user.username, name=user.name, role=user.role),
    )
