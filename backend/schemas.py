"""API istek/yanıt şemaları (Pydantic v2).

Şemalar üç gruba ayrılır: araç girdisi (modelin beklediği ham alanlar),
kimlik doğrulama ve ilan/servis yanıtları.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from backend.services.privacy import clean_phone, phone_display


# ---------------------------------------------------------------------------
# Araç girdisi
# ---------------------------------------------------------------------------
class VehicleInput(BaseModel):
    """Modelin ham girdisi. Sayısal teknik alanlar opsiyoneldir.

    Eksik bırakılan teknik alanlar modelde imputer ile doldurulur; bu yüzden
    zorunlu tutulmazlar. Marka/model/yıl/km ise kimlik ve değerin temelidir.
    """

    model_config = ConfigDict(extra="forbid")

    brand: str = Field(min_length=1, max_length=100, examples=["Volkswagen"])
    model: str = Field(min_length=1, max_length=150, examples=["Golf"])
    model_year: float = Field(ge=1950, le=2030, examples=[2021])
    km: float = Field(ge=0, le=2_000_000, examples=[60000])

    engine_cc: float | None = Field(default=None, ge=0, le=10_000)
    engine_power_hp: float | None = Field(default=None, ge=0, le=2_500)
    door_count: float | None = Field(default=None, ge=0, le=10)
    equipment: str | None = Field(default=None, max_length=255)
    fuel_type: str | None = Field(default=None, max_length=50)
    transmission: str | None = Field(default=None, max_length=50)
    body_type: str | None = Field(default=None, max_length=50)
    color: str | None = Field(default=None, max_length=50)
    city: str | None = Field(default=None, max_length=80)
    seller_type: str | None = Field(default=None, max_length=50)
    drive_type: str | None = Field(default=None, max_length=50)

    damage_record: int = Field(default=0, ge=0, le=1)
    damage_unspecified: int = Field(default=0, ge=0, le=1)

    @field_validator("brand", "model", "equipment", "fuel_type", "transmission",
                     "body_type", "color", "city", "seller_type", "drive_type")
    @classmethod
    def _strip_text(cls, value: str | None) -> str | None:
        """Metin alanlarını temizler; boş metin "yok" sayılır."""
        if value is None:
            return None
        text = value.strip()
        return text or None

    def to_model_dict(self) -> dict[str, Any]:
        """Modelin beklediği düz sözlüğe çevirir."""
        return self.model_dump()


class PredictionRequest(VehicleInput):
    """`/predict` ve `/explain` istek gövdesi."""

    coverage: float | None = Field(default=None, ge=0.5, le=0.99)
    # Plaka değişikliği istendiğinde gider özetine plaka basım ücreti eklenir.
    plaka_degisimi: bool = Field(
        default=False,
        description="Plaka değişikliği istendiğinde plaka basım ücreti ayrı kalem olarak eklenir.",
    )


class CatalogItem(BaseModel):
    """Katalog ağacındaki tek bir seçenek (marka, model, yıl veya paket)."""

    ad: str
    kayit_sayisi: int
    dusuk_veri: bool


class CatalogBrand(CatalogItem):
    pass


class CatalogModel(CatalogItem):
    # False: model veri setinde hiç yok, yalnızca tamamlayıcı katalogda.
    veri_setinde_var: bool = True


class CatalogYear(CatalogItem):
    yil: int


class CatalogPackage(CatalogItem):
    veri_setinde_var: bool = True


class CatalogList(BaseModel):
    """Bir katalog seviyesinin yanıtı."""

    seviye: Literal["marka", "model", "yil", "paket"]
    secim: dict[str, Any]
    secenekler: list[dict[str, Any]]
    dusuk_veri_esigi: int


class TeknikAlan(BaseModel):
    """Bir teknik künye alanı (yakıt, vites, kasa, motor hacmi…)."""

    etiket: str
    deger: Any = None
    metin: str | None = None


class CatalogSpecs(BaseModel):
    """Seçilen paketin teknik künyesi."""

    bulundu: bool
    veri_setinde_var: bool
    kayit_sayisi: int
    dusuk_veri: bool
    teknik: dict[str, TeknikAlan] = Field(default_factory=dict)
    vites_secenekleri: list[str] = Field(
        default_factory=list,
        description=(
            "Paketin veri setinde satıldığı vites tipleri, en yaygın olan başta. "
            "Tek elemanlıysa paket tek vitesli; birden fazlaysa arayüz seçim sunar."
        ),
    )


class WhatIfRequest(BaseModel):
    """`/predict/what-if`: baz araç + değiştirilen senaryo alanları."""

    model_config = ConfigDict(extra="forbid")

    base: VehicleInput
    changes: dict[str, Any] = Field(
        description="Baz araçta değiştirilecek alanlar (örn. km, model_year, damage_record)"
    )

    @field_validator("changes")
    @classmethod
    def _known_fields_only(cls, value: dict[str, Any]) -> dict[str, Any]:
        """Yalnızca araç şemasında tanımlı alanlar değiştirilebilir."""
        allowed = set(VehicleInput.model_fields)
        unknown = set(value) - allowed
        if unknown:
            raise ValueError(f"Bilinmeyen senaryo alanları: {sorted(unknown)}")
        return value


# ---------------------------------------------------------------------------
# Kimlik doğrulama
# ---------------------------------------------------------------------------
class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str | None = Field(default=None, max_length=200)
    # Faz 2.5: telefon opsiyoneldir; izin kutusu işaretlenmezse numara
    # saklanır ama ilanlarda **hiçbir zaman** gösterilmez.
    phone: str | None = Field(default=None, max_length=30)
    allow_phone_contact: bool = False

    @field_validator("phone")
    @classmethod
    def _clean_phone(cls, value: str | None) -> str | None:
        """Telefonu standart biçime getirir; geçersizse açık hata verir."""
        return clean_phone(value)


class ProfileUpdateRequest(BaseModel):
    """``PATCH /auth/me``: ad soyad, telefon, telefon izni ve galeri adı."""

    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    allow_phone_contact: bool | None = None
    # Yalnızca 'dealer' rolünde etkilidir; diğer rollerde 403 döner.
    dealer_name: str | None = Field(default=None, max_length=200)
    # İlan detayındaki satıcı kartında görünen opsiyonel galeri adresi.
    # Yalnızca 'dealer' (veya 'admin') rolünde yazılabilir; boş metin adresi siler.
    dealer_address: str | None = Field(default=None, max_length=300)

    @field_validator("phone")
    @classmethod
    def _clean_phone(cls, value: str | None) -> str | None:
        return clean_phone(value)

    @field_validator("full_name", "dealer_name", "dealer_address")
    @classmethod
    def _strip_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        text = value.strip()
        return text or None


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class GoogleLoginRequest(BaseModel):
    """``POST /auth/google``: Google OAuth erişim belirteci (veya demo belirteci)."""

    model_config = ConfigDict(extra="forbid")

    access_token: str = Field(
        min_length=1,
        max_length=4096,
        description="Google OAuth 2.0 access_token (veya geliştirme demo belirteci)",
    )


class VerifyEmailRequest(BaseModel):
    """``POST /auth/verify-email``: e-posta + 6 haneli kod."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")

    @field_validator("code")
    @classmethod
    def _strip_code(cls, value: str) -> str:
        return value.strip()


class ResendVerificationRequest(BaseModel):
    """``POST /auth/resend-verification``: yalnızca e-posta."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr


class UserOut(BaseModel):
    """Giriş yapan kullanıcının **kendi** profili.

    Telefon bilgisi yalnızca burada tam olarak döner: kullanıcı kendi
    numarasını görür. İlan yanıtlarında numara, satıcı izin verdiyse ve
    yalnızca okunabilir biçimde (``phone_display``) yer alır.
    """

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str | None
    phone: str | None = None
    allow_phone_contact: bool = False
    # --- Rol (Faz 3) ------------------------------------------------------
    # Kendi profilinde rol her zaman görünür: arayüz hesap bilgi kartında
    # ilan hakkını (3 / 30 / sınırsız) bu değere göre yazar.
    role: Literal["admin", "dealer", "user"] = "user"
    dealer_name: str | None = None
    dealer_logo_url: str | None = None
    # Opsiyonel galeri adresi (yalnızca galeri hesabında anlamlı).
    dealer_address: str | None = None
    # Kurucu süper yönetici mi? Arayüzde rol seçici kilitli gösterilir ve
    # hiçbir istek bu hesabın rolünü düşüremez (bkz. ``services/roles.py``).
    is_super_admin: bool = False
    # Bekleyen galeri başvurusu varsa durumu ("pending") — arayüz "Başvurunuz
    # yönetici incelemesinde" durumunu bununla gösterir.
    dealer_application_status: Literal["pending", "approved", "rejected"] | None = None
    # Google ile giriş yapmış ve henüz telefon eklememiş kullanıcı için
    # arayüzde yönlendirici bir uyarı gösterilir (bkz. ``auth._user_out``).
    needs_phone: bool = False
    # E-posta doğrulandı mı? E-posta/şifre kayıtlarında 6 haneli kodla
    # doğrulanana kadar False; Google hesapları ve eski hesaplar True'dur.
    email_verified: bool = True
    is_active: bool
    created_at: datetime

    @field_validator("phone", mode="after")
    @classmethod
    def _format_phone(cls, value: str | None) -> str | None:
        return phone_display(value)


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: UserOut


# ---------------------------------------------------------------------------
# Değerleme yanıtları
# ---------------------------------------------------------------------------
class ValuationOut(BaseModel):
    prediction: float
    lower: float
    upper: float
    coverage: float
    novelty_score: float
    notes: list[str] = Field(default_factory=list)


class PredictionResponse(BaseModel):
    valuation: ValuationOut
    vehicle: dict[str, Any]
    # 2026 gider ve vergi özeti (noter devir, plaka, MTV, sigorta).
    gider_ozeti: dict[str, Any] | None = None
    # Katalogda bu araç gerçekten var mı, kaç kayıtla?
    katalog: dict[str, Any] | None = None


class WhatIfResponse(BaseModel):
    base: ValuationOut
    scenario: ValuationOut
    changed_fields: dict[str, Any]
    delta_tl: float
    delta_pct: float
    summary: str


class FeatureFactor(BaseModel):
    feature: str
    label: str
    value: Any = None
    contribution: float


class ExplanationResponse(BaseModel):
    prediction: float
    base_value: float
    factors: list[FeatureFactor]
    top_positive: list[FeatureFactor]
    top_negative: list[FeatureFactor]
    total_positive: float
    total_negative: float
    additivity_error: float
    summary: str


# ---------------------------------------------------------------------------
# İlanlar
# ---------------------------------------------------------------------------
class ListingCreate(VehicleInput):
    """İlan oluşturma gövdesi: araç özellikleri + satıcının fiyatı."""

    asking_price: float = Field(gt=0, le=100_000_000, examples=[1_450_000])
    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    photo_url: str | None = Field(default=None, max_length=500)
    # Satıcının yüklediği fotoğraflar (en fazla 5). Boş bırakılabilir; bu
    # durumda ilan fotoğrafsız yayımlanır. ``photo_url`` boşsa ilk fotoğraf
    # kapak olarak atanır.
    photo_urls: list[str] = Field(default_factory=list, max_length=5)


class ListingUpdate(BaseModel):
    """Kısmi güncelleme. Verilmeyen alanlar değişmez."""

    model_config = ConfigDict(extra="forbid")

    asking_price: float | None = Field(default=None, gt=0, le=100_000_000)
    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    photo_url: str | None = Field(default=None, max_length=500)
    photo_urls: list[str] | None = Field(default=None, max_length=5)
    km: float | None = Field(default=None, ge=0, le=2_000_000)
    model_year: float | None = Field(default=None, ge=1950, le=2030)
    damage_record: int | None = Field(default=None, ge=0, le=1)
    damage_unspecified: int | None = Field(default=None, ge=0, le=1)
    # İlan formundaki şehir alanı düzenlemede güncellenebilir (boş = sil).
    city: str | None = Field(default=None, max_length=80)
    is_active: bool | None = None


class PricePreviewRequest(VehicleInput):
    """`/listings/preview-price`: kaydetmeden hızlı fiyat koçu."""

    asking_price: float | None = Field(default=None, gt=0, le=100_000_000)


class ListingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    brand: str
    model: str
    model_year: float
    km: float
    engine_cc: float | None
    engine_power_hp: float | None
    door_count: float | None
    equipment: str | None
    fuel_type: str | None
    transmission: str | None
    body_type: str | None
    color: str | None
    city: str | None
    seller_type: str | None
    drive_type: str | None
    damage_record: int
    damage_unspecified: int
    title: str | None
    description: str | None
    photo_url: str | None
    # Veritabanında JSON metni olarak durur; şema listeye çevirir.
    photo_urls: list[str] = Field(default_factory=list)
    asking_price: float
    predicted_price: float
    lower_bound: float
    upper_bound: float
    diff_pct: float
    is_deal: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime

    @field_validator("photo_urls", mode="before")
    @classmethod
    def _decode_photo_urls(cls, value: Any) -> list[str]:
        """ORM'den gelen JSON metnini listeye çevirir (liste ise olduğu gibi)."""
        from backend.services.uploads import loads_urls

        return loads_urls(value)


class ListingWithMeta(ListingOut):
    """İlan + kullanıcıya özel meta.

    **Gizlilik:** ``owner_email`` alanı Faz 2.5'te kaldırıldı — vitrinde ve
    detayda satıcının e-posta adresi hiçbir koşulda gösterilmez. Yerine
    yalnızca maskelenmiş ad (``owner_display_name``) ve satıcı açıkça izin
    verdiyse telefon numarası (``owner_phone``) döner.

    Faz 3: kartlardaki "Onaylı Galeri" rozeti ve galeri logosu için satıcının
    rolü ve galeri kimliği de eklenir. Bunlar herkese açık bilgidir; e-posta
    veya tam soyad yine gönderilmez.
    """

    is_saved: bool = False
    owner_display_name: str = "Satıcı"
    # Satıcı ``allow_phone_contact`` vermediyse daima ``None``.
    owner_phone: str | None = None
    # --- Satıcı rolü (Faz 3) ----------------------------------------------
    seller_role: Literal["admin", "dealer", "user"] = "user"
    # Yalnızca onaylı galeride dolu: kartta baş harf avatarı yerine logo ve
    # galeri adı gösterilir.
    dealer_name: str | None = None
    dealer_logo_url: str | None = None
    # Opsiyonel galeri adresi (galeri hesabı doldurduysa). Telefon gibi rıza
    # gerektirmez: ticari adrestir, kişisel iletişim numarası değildir.
    dealer_address: str | None = None


class PricePreviewOut(BaseModel):
    valuation: ValuationOut
    diff_pct: float | None
    is_deal: bool | None
    deal_threshold_pct: float
    summary: str


class ListingDetailOut(ListingWithMeta):
    comparison: dict[str, Any]
    comparables: list[dict[str, Any]]
    explanation: ExplanationResponse
    reason_summary: str
    # 2026 devir/MTV gider özeti; hesaplanamazsa boş kalır.
    gider_ozeti: dict[str, Any] | None = None


class ListingCompareRequest(BaseModel):
    listing_ids: list[int] = Field(min_length=2, max_length=3)


class ListingCompareOut(BaseModel):
    items: list[dict[str, Any]]
    cheapest_listing_id: int | None
    best_deal_listing_id: int | None
    summary: str


class SavedListingOut(BaseModel):
    listing: ListingOut
    created_at: datetime


# ---------------------------------------------------------------------------
# Kimlik numarası doğrulaması
# ---------------------------------------------------------------------------
def is_valid_tckn(value: str) -> bool:
    """11 haneli T.C. Kimlik Numarasını Mod-10 sağlamasıyla denetler.

    Kurallar: 11 rakam, ilk hane 0 olamaz; 10. hane
    ``((d1+d3+d5+d7+d9)*7 - (d2+d4+d6+d8)) mod 10``; 11. hane ilk on hanenin
    toplamının ``mod 10``'udur. Arayüzdeki kontrolün birebir karşılığıdır.
    """
    if not isinstance(value, str) or not re.fullmatch(r"\d{11}", value):
        return False
    if value[0] == "0":
        return False
    digits = [int(char) for char in value]
    odd_sum = digits[0] + digits[2] + digits[4] + digits[6] + digits[8]
    even_sum = digits[1] + digits[3] + digits[5] + digits[7]
    tenth = (odd_sum * 7 - even_sum) % 10
    if tenth != digits[9]:
        return False
    return sum(digits[:10]) % 10 == digits[10]


# ---------------------------------------------------------------------------
# Galeri başvurusu ve yönetim (Faz 3)
# ---------------------------------------------------------------------------
class DealerApplicationCreate(BaseModel):
    """``POST /users/me/dealer-application`` gövdesi.

    Gerçek İETTS / EİDS kurumsal galeri başvurusu: ticari ünvan, yetki belgesi
    no, vergi dairesi, VKN/TCKN ve işyeri adresi zorunludur. Boş veya yalnızca
    boşluk içeren değerler 422 ile reddedilir.
    """

    model_config = ConfigDict(extra="forbid")

    dealer_name: str = Field(min_length=3, max_length=200)
    yetki_belgesi_no: str = Field(min_length=5, max_length=50)
    vergi_dairesi: str = Field(min_length=3, max_length=150)
    vergi_no: str = Field(min_length=10, max_length=11)
    adres: str = Field(min_length=10, max_length=500)
    aciklama: str | None = Field(default=None, max_length=1000)
    # KVKK aydınlatma metni onayı **zorunludur**: eksik veya False gelirse
    # istek 422 ile reddedilir (true olmayan her değer reddedilir).
    kvkk_accepted: bool = Field(
        ...,
        description="KVKK aydınlatma metnini okudum ve bilgilerimin işlenmesini onaylıyorum.",
    )

    @field_validator("kvkk_accepted")
    @classmethod
    def _accept_kvkk(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("KVKK aydınlatma metni onayı zorunludur.")
        return True

    @field_validator("dealer_name")
    @classmethod
    def _clean_dealer_name(cls, value: str) -> str:
        text = value.strip()
        if len(text) < 3:
            raise ValueError("Galeri / ticari unvan en az 3 karakter olmalı.")
        return text

    @field_validator("yetki_belgesi_no")
    @classmethod
    def _clean_yetki(cls, value: str) -> str:
        text = value.strip()
        if len(text) < 5:
            raise ValueError("Yetki belgesi no en az 5 karakter olmalı.")
        return text

    @field_validator("vergi_dairesi")
    @classmethod
    def _clean_vergi_dairesi(cls, value: str) -> str:
        text = value.strip()
        if len(text) < 3:
            raise ValueError("Vergi dairesi en az 3 karakter olmalı.")
        return text

    @field_validator("vergi_no")
    @classmethod
    def _clean_vergi_no(cls, value: str) -> str:
        """VKN (10 hane) veya TCKN (11 hane, Mod-10 sağlaması geçerli)."""
        text = value.strip()
        if not re.fullmatch(r"\d{10,11}", text):
            raise ValueError("Vergi kimlik no (VKN/TCKN) yalnızca rakamlardan oluşmalı ve 10 veya 11 hane olmalı.")
        if len(text) == 11 and not is_valid_tckn(text):
            raise ValueError("11 haneli numara geçerli bir TCKN değil (Mod-10 sağlaması tutmuyor).")
        return text

    @field_validator("adres")
    @classmethod
    def _clean_adres(cls, value: str) -> str:
        text = value.strip()
        if len(text) < 10:
            raise ValueError("İşyeri / galeri adresi en az 10 karakter olmalı.")
        return text

    @field_validator("aciklama")
    @classmethod
    def _strip_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        text = value.strip()
        return text or None


class DealerApplicationOut(BaseModel):
    """Başvurunun kullanıcıya ve yöneticiye dönen hâli."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    dealer_name: str
    tax_or_note: str | None = None
    yetki_belgesi_no: str | None = None
    vergi_dairesi: str | None = None
    vergi_no: str | None = None
    adres: str | None = None
    status: Literal["pending", "approved", "rejected"]
    created_at: datetime
    # Yönetici panelinde başvuranı tanıtmak için (yalnızca yönetim yanıtı).
    user_full_name: str | None = None
    user_email: str | None = None
    # Başvuranın hesabında yüklü galeri logosu (varsa). Yönetim paneli başvuru
    # kartında önizleme gösterir; logoyu yüklememişse boş kalır.
    user_dealer_logo_url: str | None = None


class DealerApplicationDecision(BaseModel):
    """``POST /admin/dealer-applications/{id}/decide`` gövdesi."""

    model_config = ConfigDict(extra="forbid")

    action: Literal["approve", "reject"]


class AdminUserOut(BaseModel):
    """Yönetici panelindeki tek üye satırı."""

    id: int
    email: str
    full_name: str | None = None
    role: Literal["admin", "dealer", "user"]
    dealer_name: str | None = None
    dealer_logo_url: str | None = None
    dealer_address: str | None = None
    listing_count: int = 0
    created_at: datetime
    # Süper yönetici satırında rol seçici kilitli gösterilir.
    is_super_admin: bool = False


class AdminUsersOut(BaseModel):
    """``GET /admin/users``: üyeler + bekleyen galeri başvuruları."""

    users: list[AdminUserOut]
    applications: list[DealerApplicationOut]
    pending_application_count: int = 0


class RoleUpdateRequest(BaseModel):
    """``PATCH /admin/users/{id}/role`` gövdesi."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["admin", "dealer", "user"]


# ---------------------------------------------------------------------------
# Piyasa / sağlık
# ---------------------------------------------------------------------------
class HealthOut(BaseModel):
    status: str
    environment: str
    model_loaded: bool
    database_ok: bool
    listing_count: int
    version: str


class DetailMessage(BaseModel):
    detail: str
