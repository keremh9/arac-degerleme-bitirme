"""SQLAlchemy ORM modelleri.

Şema beş tablodan oluşur:

* ``users`` — klasik e-posta/şifre hesabı ve/veya Google hesabı. Aynı kişi iki
  yolla da giriş yapabilsin diye ``google_sub`` benzersiz ama nullable'dır;
  e-posta ikinci bir bağ olarak kullanılır. ``role`` sütunu üçlü yetki
  modelini taşır (``admin`` | ``dealer`` | ``user``).
* ``listings`` — satıcının ilanı. Model tahmini, güven aralığı ve fırsat
  göstergeleri ilan **oluşturulduğu anda dondurulur** (snapshot). Böylece
  model güncellendiğinde geçmiş ilanların "fırsat" etiketi sessizce değişmez.
* ``saved_listings`` — kullanıcı ↔ ilan favori ilişkisi (bileşik birincil
  anahtar, aynı ilanın iki kez kaydedilmesini veritabanı düzeyinde engeller).
* ``valuation_history`` — her değerleme isteğinin kaydı; piyasa trendi ve
  kullanım analizi için.
* ``dealer_applications`` — bireysel üyelerin onaylı galeri hesabına geçiş
  başvurusu (Faz 3 yetkilendirmesi).
* ``email_verification_codes`` — kayıtta e-postaya gönderilen 6 haneli
  tek kullanımlık doğrulama kodları (hash'lenmiş, süreli, deneme sayacı).
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

# --- Rol sabitleri ---------------------------------------------------------
# Tek kaynak burasıdır: şema, yetki kuralları ve API şemaları bu üç değeri
# kullanır. Serbest metin karşılaştırması yapılmaz.
ROLE_ADMIN = "admin"
ROLE_DEALER = "dealer"
ROLE_USER = "user"
ROLES: tuple[str, ...] = (ROLE_USER, ROLE_DEALER, ROLE_ADMIN)

# Rol başına **aktif** ilan üst sınırı. ``None`` sınırsız demektir.
LISTING_LIMITS: dict[str, int | None] = {
    ROLE_USER: 3,
    ROLE_DEALER: 30,
    ROLE_ADMIN: None,
}

# --- Galeri başvurusu durumları -------------------------------------------
APPLICATION_PENDING = "pending"
APPLICATION_APPROVED = "approved"
APPLICATION_REJECTED = "rejected"
APPLICATION_STATUSES: tuple[str, ...] = (
    APPLICATION_PENDING,
    APPLICATION_APPROVED,
    APPLICATION_REJECTED,
)


def _utcnow() -> datetime:
    """Saat dilimi bilinçli UTC zaman damgası (depolama standardı)."""
    return datetime.now(UTC)


class Base(DeclarativeBase):
    """Tüm ORM modellerinin ortak tabanı."""


class User(Base):
    """Platform kullanıcısı."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    # E-posta her iki giriş yöntemi için de zorunludur ve benzersizdir.
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    full_name: Mapped[str | None] = mapped_column(String(200), nullable=True)

    # Klasik giriş: yalnızca e-posta/şifre ile kayıt olanlarda doludur.
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # Google girişi: Google'ın kararlı kullanıcı kimliği (``sub``).
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True)

    # --- İletişim (Faz 2.5) ----------------------------------------------
    # Telefon numarası opsiyoneldir: Google ile giriş yapan kullanıcıda boş
    # gelir ve profilinden eklenebilir. ``allow_phone_contact`` kullanıcının
    # **açık rızasıdır**: varsayılan ``False`` olduğu için hiçbir numara
    # kullanıcı onaylamadan ilanlarda gösterilmez.
    phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    allow_phone_contact: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    # --- Rol tabanlı yetkilendirme (Faz 3) --------------------------------
    # Üçlü rol modeli. Sütun NOT NULL ve varsayılanı 'user'dır; mevcut tüm
    # hesaplar hafif göçle bu değeri alır (veri kaybı yok).
    role: Mapped[str] = mapped_column(
        String(16), default=ROLE_USER, nullable=False, index=True
    )
    # Onaylı galerinin ticari ünvanı ve logosu ('dealer' rolünde anlamlı).
    dealer_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    dealer_logo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # İlan detayında satıcı kartında gösterilen **opsiyonel** galeri adresi
    # (Faz 5.2). Yalnızca onaylı galeri hesaplarında doldurulur ve telefon
    # izninden bağımsızdır: adres ticari bir bilgidir, kişisel cep numarası
    # gibi rıza gerektirmez. Boş bırakılırsa detayda adres satırı çizilmez.
    dealer_address: Mapped[str | None] = mapped_column(String(300), nullable=True)

    # --- E-posta doğrulaması ------------------------------------------------
    # E-posta/şifre kayıtlarında False başlar ve 6 haneli kodla doğrulanınca
    # True olur. Google ile giriş yapan kullanıcılar Google adresi zaten
    # doğruladığı için otomatik True'dur. Göçle eklenen mevcut hesaplar
    # doğrulanmış (1) sayılır; kimse dışarıda kalmasın.
    email_verified: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    listings: Mapped[list[Listing]] = relationship(back_populates="owner", cascade="all, delete-orphan")
    saved: Mapped[list[SavedListing]] = relationship(back_populates="user", cascade="all, delete-orphan")
    dealer_applications: Mapped[list[DealerApplication]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    verification_codes: Mapped[list[EmailVerificationCode]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Listing(Base):
    """Satıcının yayımladığı araç ilanı."""

    __tablename__ = "listings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)

    # --- Araç özellikleri (model girdisiyle birebir) ----------------------
    brand: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    model: Mapped[str] = mapped_column(String(150), nullable=False, index=True)
    model_year: Mapped[float] = mapped_column(Float, nullable=False)
    km: Mapped[float] = mapped_column(Float, nullable=False)
    engine_cc: Mapped[float | None] = mapped_column(Float, nullable=True)
    engine_power_hp: Mapped[float | None] = mapped_column(Float, nullable=True)
    door_count: Mapped[float | None] = mapped_column(Float, nullable=True)
    equipment: Mapped[str | None] = mapped_column(String(255), nullable=True)
    fuel_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    transmission: Mapped[str | None] = mapped_column(String(50), nullable=True)
    body_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    color: Mapped[str | None] = mapped_column(String(50), nullable=True)
    city: Mapped[str | None] = mapped_column(String(80), nullable=True)
    seller_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    drive_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    damage_record: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    damage_unspecified: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Kapak fotoğrafı. Her zaman ``photo_urls``ın ilk elemanıdır; ayrı sütun
    # olarak durur çünkü liste kartları yalnızca kapak görselini ister ve
    # eski kayıtlar bu alanı kullanmaya devam eder.
    photo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Satıcının yüklediği tüm fotoğraflar, JSON dizi metni olarak.
    # (SQLite'ta JSON sütun tipi yoktur; metin + yardımcı okuyucu kullanılır.)
    photo_urls: Mapped[str | None] = mapped_column(Text, nullable=True)

    # --- Satıcının istediği fiyat ----------------------------------------
    asking_price: Mapped[float] = mapped_column(Float, nullable=False)

    # --- Modelin o an ürettiği değerleme (snapshot) ----------------------
    predicted_price: Mapped[float] = mapped_column(Float, nullable=False)
    lower_bound: Mapped[float] = mapped_column(Float, nullable=False)
    upper_bound: Mapped[float] = mapped_column(Float, nullable=False)

    # Piyasa farkı: (istenen - tahmin) / tahmin * 100. Negatif = tahminden ucuz.
    diff_pct: Mapped[float] = mapped_column(Float, nullable=False)
    is_deal: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )

    owner: Mapped[User] = relationship(back_populates="listings")
    saved_by: Mapped[list[SavedListing]] = relationship(
        back_populates="listing", cascade="all, delete-orphan"
    )


class SavedListing(Base):
    """Kullanıcının favori ilanı.

    Bileşik birincil anahtar, aynı ilanın aynı kullanıcı tarafından iki kez
    kaydedilmesini veritabanı düzeyinde imkânsız kılar (uygulama katmanında
    yarış koşulu olsa bile).
    """

    __tablename__ = "saved_listings"
    __table_args__ = (UniqueConstraint("user_id", "listing_id", name="uq_saved_user_listing"),)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    listing_id: Mapped[int] = mapped_column(
        ForeignKey("listings.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    user: Mapped[User] = relationship(back_populates="saved")
    listing: Mapped[Listing] = relationship(back_populates="saved_by")


class ValuationHistory(Base):
    """Her değerleme isteğinin denetim kaydı.

    Kullanıcı bilgisi **nullable**'dır: ziyaretçiler de değerleme yapabilir.
    Kayıt, piyasa trendi ve model kullanım analizi için tutulur.
    """

    __tablename__ = "valuation_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )

    brand: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    model: Mapped[str] = mapped_column(String(150), nullable=False, index=True)
    model_year: Mapped[float] = mapped_column(Float, nullable=False)
    km: Mapped[float] = mapped_column(Float, nullable=False)

    predicted_price: Mapped[float] = mapped_column(Float, nullable=False)
    lower_bound: Mapped[float] = mapped_column(Float, nullable=False)
    upper_bound: Mapped[float] = mapped_column(Float, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)


class DealerApplication(Base):
    """Bireysel üyenin "Onaylı Galeri" hesabına geçiş başvurusu.

    Akış: üye ``POST /users/me/dealer-application`` ile başvurur (``pending``),
    yönetici ``POST /admin/dealer-applications/{id}/decide`` ile sonuçlandırır.
    Onaylandığında kullanıcının rolü ``dealer`` olur ve başvurudaki galeri adı
    profiline yazılır. Aynı kullanıcının **bekleyen** tek başvurusu olabilir;
    bu kural uç noktada uygulanır.
    """

    __tablename__ = "dealer_applications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )

    # Başvuru formundaki ticari ünvan ve kurumsal galeri künyesi.
    dealer_name: Mapped[str] = mapped_column(String(200), nullable=False)
    # Eski "Vergi No / Kısa Bilgi" kutusu. Yeni formda vergi no,
    # ``vergi_no`` sütununda ayrı tutulur; bu sütun artık yalnızca
    # serbest açıklama (``aciklama``) taşır ve geriye dönük okunur.
    tax_or_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Gerçek İETTS / EİDS galeri başvurusu künyesi (Faz 5.2). Eski satırlarda
    # NULL olabilir; yeni başvurularda şema zorunlu kılar.
    yetki_belgesi_no: Mapped[str | None] = mapped_column(String(50), nullable=True)
    vergi_dairesi: Mapped[str | None] = mapped_column(String(150), nullable=True)
    vergi_no: Mapped[str | None] = mapped_column(String(11), nullable=True)
    adres: Mapped[str | None] = mapped_column(String(500), nullable=True)

    status: Mapped[str] = mapped_column(
        String(16), default=APPLICATION_PENDING, nullable=False, index=True
    )

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)

    user: Mapped[User] = relationship(back_populates="dealer_applications")


class EmailVerificationCode(Base):
    """Bir kullanıcı için gönderilmiş tek kullanımlık doğrulama kodu.

    Kod **düz metin saklanmaz**: PBKDF2 ile tuzlanıp hash'lenir. Satır
    oluşturulduğu anda ``expires_at`` (varsayılan 10 dk) hesaplanır ve kaç
    yanlış deneme yapıldığı ``attempts`` alanında tutulur. Doğrulama başarılı
    olduğunda kullanıcının tüm kodları silinir; yeni kod istenirse eski
    kullanılmamış kodlar geçersiz kılınır (``superseded`` / silinir).

    Neden ayrı tablo? Tek kullanımlık kodların geçmişi denetlenebilir kalır
    ve yeni kod göndermek kullanıcı satırını değiştirmek zorunda kalmaz.
    """

    __tablename__ = "email_verification_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )

    # ``hash_password`` biçimiyle aynı: pbkdf2_sha256$<iterasyon>$<tuz>$<hash>.
    code_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Kaç yanlış deneme yapıldı? Sınır aşılınca kod kullanılamaz olur.
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Kodun üretildiği an; yeniden gönderme (60 sn) bekleme süresi buradan
    # hesaplanır ve yeni kod eskisinin yerine geçer.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)

    user: Mapped[User] = relationship(back_populates="verification_codes")
