"""FastAPI bağımlılıkları: veritabanı oturumu ve zorunlu/opsiyonel kimlik."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from backend.db.database import get_db
from backend.db.models import User
from backend.security import decode_access_token

# auto_error=False: belirteç yoksa da hata fırlatmaz. Bu sayede aynı bağımlılık
# hem "giriş zorunlu" hem "giriş opsiyonel" uç noktalarda kullanılabilir.
_bearer = HTTPBearer(auto_error=False, description="JWT erişim belirteci")

DbSession = Annotated[Session, Depends(get_db)]
Credentials = Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]


def get_current_user_optional(
    credentials: Credentials,
    db: DbSession,
) -> User | None:
    """Belirteç geçerliyse kullanıcıyı döndürür, aksi hâlde ``None``.

    Ziyaretçiye açık uç noktalar bunu kullanır: giriş yapmış kullanıcı için
    kişiselleştirilmiş yanıt (örn. "kaydedildi mi?"), ziyaretçi için genel
    yanıt üretilir. Geçersiz belirteç **hata değil**, ziyaretçi muamelesi görür.
    """
    if credentials is None or not credentials.credentials:
        return None

    payload = decode_access_token(credentials.credentials)
    if not payload:
        return None

    subject = payload.get("sub")
    if subject is None:
        return None

    try:
        user_id = int(subject)
    except (TypeError, ValueError):
        return None

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        return None
    return user


def get_current_user(
    user: Annotated[User | None, Depends(get_current_user_optional)],
) -> User:
    """Giriş zorunlu uç noktalar için: kullanıcı yoksa 401 döner."""
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Bu işlem için giriş yapmanız gerekiyor.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
OptionalUser = Annotated[User | None, Depends(get_current_user_optional)]
