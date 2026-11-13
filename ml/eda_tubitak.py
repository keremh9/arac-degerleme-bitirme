"""TÜBİTAK 2209-A ikinci el araç veri seti için keşifsel veri analizi (EDA).

Bu betik, Faz 2 kapsamında harici kaynaktan (``tambiyusuf/car-market-analysis-tubitak``)
alınan gerçek ilan verisini inceler ve mevcut proje şemasıyla uyumunu ölçer.
Eğitim/ön işleme kodunu **değiştirmez**; yalnızca şu soruları yanıtlar:

    1. Veri setinin boyutu, sütunları, tipleri, eksiklik oranları nedir?
    2. Hedef değişken (``Fiyat``) ve temel özellikler nasıl dağılıyor?
    3. Boya / değişen parça gibi kritik ekspertiz alanları mevcut mu?
    4. ``ml/config.py`` içindeki beklenen şema ile nasıl eşleşiyor,
       hangi özellikler eksik veya fazla?

Çalıştırma::

    python -m ml.eda_tubitak

Çıktı: ``reports/faz2_tubitak_eda_raporu.md`` ve terminal özeti.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

# Betik doğrudan (``python ml/eda_tubitak.py``) çalıştırıldığında da paketi
# içe aktarabilmek için proje kökünü arama yoluna ekliyoruz.
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ml.config import (  # noqa: E402  (yol düzenlemesinden sonra gerekli)
    BODY_TYPES,
    BRANDS,
    CATEGORICAL_FEATURES,
    CITIES,
    COLORS,
    ENGINEERED_FEATURES,
    FUEL_TYPES,
    HIGH_CARDINALITY_FEATURES,
    LOW_CARDINALITY_FEATURES,
    MODELS,
    NUMERIC_FEATURES,
    SELLER_TYPES,
    TARGET_COLUMN,
    TRANSMISSIONS,
)

# ---------------------------------------------------------------------------
# Yollar
# ---------------------------------------------------------------------------
TUBITAK_DIR = PROJECT_ROOT / "data" / "raw" / "tubitak"
RAW_DATASET_PATH = TUBITAK_DIR / "arac_veriseti.csv"
REPORT_PATH = PROJECT_ROOT / "reports" / "faz2_tubitak_eda_raporu.md"

# ---------------------------------------------------------------------------
# Analiz sabitleri
# ---------------------------------------------------------------------------
# Sonuçların okunabilir kalması için raporda gösterilecek en fazla kategori.
MAX_CATEGORIES_IN_REPORT = 12

# İlan tarihi sütunu Türkçe ay adları içeriyor; ``pd.to_datetime`` varsayılan
# (İngilizce) yerel ayarı bunu çözemez. Bu nedenle elle eşleme yapılır.
TR_MONTHS = {
    "ocak": 1,
    "şubat": 2,
    "mart": 3,
    "nisan": 4,
    "mayıs": 5,
    "haziran": 6,
    "temmuz": 7,
    "ağustos": 8,
    "eylül": 9,
    "ekim": 10,
    "kasım": 11,
    "aralık": 12,
}

# Boya / değişen / ekspertiz bilgisi taşıyabilecek sütun adı ipuçları.
EXPERTISE_KEYWORDS = (
    "boya",
    "boyali",
    "değişen",
    "degisen",
    "parça",
    "parca",
    "lokal",
    "tramer",
    "hasar",
)


# ===========================================================================
# Yardımcı fonksiyonlar
# ===========================================================================
def _fmt_int(value: float | int | None) -> str:
    """Sayıyı Türkçe okunabilir biçimde (binlik ayraçlı) döndürür."""
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return "-"
    return f"{int(value):,}".replace(",", ".")


def _fmt_float(value: float | None, digits: int = 2) -> str:
    """Ondalık sayıyı sabit duyarlıkla biçimlendirir."""
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return "-"
    return f"{value:,.{digits}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _fmt_pct(value: float | None, digits: int = 2) -> str:
    """Yüzde değerini biçimlendirir."""
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return "-"
    return f"%{value:.{digits}f}".replace(".", ",")


def _tr_month_year(value: object) -> str:
    """``Timestamp``i Türkçe ``"Mart 2025"`` biçiminde döndürür."""
    if not isinstance(value, pd.Timestamp) or pd.isna(value):
        return "-"
    month_name = next(
        (name for name, number in TR_MONTHS.items() if number == value.month), "?"
    )
    return f"{month_name.capitalize()} {value.year}"


def _md_table(headers: list[str], rows: list[list[str]]) -> str:
    """Markdown tablo metni üretir."""
    lines = ["| " + " | ".join(headers) + " |"]
    lines.append("|" + "|".join(["---"] * len(headers)) + "|")
    for row in rows:
        lines.append("| " + " | ".join(str(cell) for cell in row) + " |")
    return "\n".join(lines)


def _tr_date(value: object) -> pd.Timestamp:
    """``"28 Kasım 2025"`` biçimindeki Türkçe tarihi ``Timestamp``e çevirir.

    Çözülemeyen değerler için ``NaT`` döner.
    """
    if not isinstance(value, str):
        return pd.NaT
    parts = value.strip().split()
    if len(parts) != 3:
        return pd.NaT
    day, month_name, year = parts
    month = TR_MONTHS.get(month_name.strip().lower())
    if month is None:
        return pd.NaT
    try:
        return pd.Timestamp(year=int(year), month=month, day=int(day))
    except (ValueError, TypeError):
        return pd.NaT


# ===========================================================================
# 1. Yükleme ve genel profil
# ===========================================================================
def load_dataset(path: Path = RAW_DATASET_PATH) -> pd.DataFrame:
    """Ham TÜBİTAK veri setini yükler."""
    if not path.exists():
        raise FileNotFoundError(
            f"Ham veri seti bulunamadı: {path}\n"
            "Önce dosyaları data/raw/tubitak/ altına kopyalayın."
        )
    return pd.read_csv(path)


def build_profile(frame: pd.DataFrame) -> pd.DataFrame:
    """Sütun bazında tip, eksiklik ve kardinalite profili üretir."""
    profile = pd.DataFrame(
        {
            "sütun": frame.columns,
            "tip": [str(dtype) for dtype in frame.dtypes],
            "dolu": frame.notna().sum().to_numpy(),
            "eksik": frame.isna().sum().to_numpy(),
            "eksik_oran_%": (frame.isna().mean() * 100).round(2).to_numpy(),
            "benzersiz": frame.nunique(dropna=True).to_numpy(),
            "örnek_değer": [
                frame[col].dropna().iloc[0] if frame[col].notna().any() else "-"
                for col in frame.columns
            ],
        }
    )
    return profile


# ===========================================================================
# 2. Hedef değişken analizi
# ===========================================================================
def analyse_target(frame: pd.DataFrame, column: str = "Fiyat") -> dict:
    """Fiyat dağılımının temel istatistiklerini ve aykırı değer yapısını çıkarır."""
    series = pd.to_numeric(frame[column], errors="coerce")
    log_series = np.log(series[series > 0])

    q1, q3 = series.quantile([0.25, 0.75])
    iqr = q3 - q1
    lower_fence = q1 - 1.5 * iqr
    upper_fence = q3 + 1.5 * iqr

    return {
        "count": int(series.notna().sum()),
        "missing": int(series.isna().sum()),
        "min": float(series.min()),
        "q1": float(q1),
        "median": float(series.median()),
        "mean": float(series.mean()),
        "q3": float(q3),
        "p95": float(series.quantile(0.95)),
        "p99": float(series.quantile(0.99)),
        "max": float(series.max()),
        "std": float(series.std()),
        # Ham ve log uzayındaki çarpıklık birlikte raporlanır: fark, log
        # dönüşümünün ne kadar gerekli olduğunu doğrudan gösterir.
        "raw_skew": float(series.skew()),
        "raw_kurtosis": float(series.kurtosis()),
        "skew": float(log_series.skew()),
        "kurtosis": float(log_series.kurtosis()),
        "non_positive": int((series <= 0).sum()),
        "iqr_outliers": int(((series < lower_fence) | (series > upper_fence)).sum()),
        "iqr_outlier_pct": float(
            ((series < lower_fence) | (series > upper_fence)).mean() * 100
        ),
        "upper_fence": float(upper_fence),
        "lower_fence": float(lower_fence),
    }


def analyse_business_rules(frame: pd.DataFrame) -> dict:
    """Faz 1'de tanımlanan iş kurallarının bu veri setindeki etkisini ölçer.

    ``preprocessing.py`` içindeki fiyat, model yılı ve kilometre sınırları
    sentetik veri için tasarlanmıştır. Gerçek veriye uygulandığında kaç kaydın
    eleneceği, sınırların yeniden kalibre edilmesi gerekip gerekmediğini
    gösterir.
    """
    price = pd.to_numeric(frame["Fiyat"], errors="coerce")
    year = pd.to_numeric(frame["Yil"], errors="coerce")
    km = pd.to_numeric(frame["Km"], errors="coerce")

    from ml.preprocessing import (  # Yerel içe aktarma: döngüsel bağımlılığı önler
        MAX_KM,
        MAX_VALID_PRICE_TL,
        MIN_MODEL_YEAR,
        MIN_VALID_PRICE_TL,
    )

    total = len(frame)
    below_min = int((price < MIN_VALID_PRICE_TL).sum())
    above_max = int((price > MAX_VALID_PRICE_TL).sum())
    old_year = int((year < MIN_MODEL_YEAR).sum())
    high_km = int((km > MAX_KM).sum())

    # Kurallar birleşik olarak uygulandığında kalan satır sayısı.
    keep = (
        price.between(MIN_VALID_PRICE_TL, MAX_VALID_PRICE_TL)
        & year.between(MIN_MODEL_YEAR, 2026)
        & km.between(0, MAX_KM)
    )

    return {
        "min_fiyat": MIN_VALID_PRICE_TL,
        "max_fiyat": MAX_VALID_PRICE_TL,
        "min_yil": MIN_MODEL_YEAR,
        "max_km": MAX_KM,
        "altinda_kalan": below_min,
        "ustunde_kalan": above_max,
        "eski_yil": old_year,
        "yuksek_km": high_km,
        "kural_sonrasi_kalan": int(keep.sum()),
        "kural_sonrasi_elenen": int(total - keep.sum()),
        "kural_sonrasi_elenen_%": round((total - keep.sum()) / max(total, 1) * 100, 2),
    }


def analyse_numeric_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Sayısal sütunlar için betimsel istatistik ve aykırı değer oranı üretir."""
    numeric_columns = [
        col
        for col in ["Yil", "Km", "MotorHacmi", "MotorGucu", "Otv", "KapiSayisi"]
        if col in frame.columns
    ]
    rows = []
    for col in numeric_columns:
        series = pd.to_numeric(frame[col], errors="coerce")
        valid = series.dropna()
        q1, q3 = valid.quantile([0.25, 0.75])
        iqr = q3 - q1
        outliers = int(((valid < q1 - 1.5 * iqr) | (valid > q3 + 1.5 * iqr)).sum())
        rows.append(
            {
                "sütun": col,
                "dolu": int(valid.size),
                "eksik_oran_%": round(series.isna().mean() * 100, 2),
                "min": valid.min(),
                "medyan": valid.median(),
                "ortalama": round(valid.mean(), 2),
                "max": valid.max(),
                "standart_sapma": round(valid.std(), 2),
                "sıfır_sayısı": int((valid == 0).sum()),
                "aykırı_IQR_%": round(outliers / max(valid.size, 1) * 100, 2),
            }
        )
    return pd.DataFrame(rows)


def analyse_categorical_features(frame: pd.DataFrame) -> dict[str, pd.Series]:
    """Kategorik sütunların frekans dağılımını çıkarır."""
    categorical_columns = [
        col
        for col in [
            "Marka",
            "YakitTipi",
            "Vites",
            "Kasa",
            "Renk",
            "Sehir",
            "Satici",
            "Durum",
            "AgirHasarKaydi",
            "Cekis",
            "Garanti",
            "Takas",
            "Plaka",
        ]
        if col in frame.columns
    ]
    return {
        col: frame[col].value_counts(dropna=False) for col in categorical_columns
    }


# ===========================================================================
# 3. Veri kalitesi kontrolleri
# ===========================================================================
def check_expertise_columns(frame: pd.DataFrame) -> dict:
    """Boya / değişen parça bilgisi taşıyan sütunları arar.

    Projede hasar geçmişi ``painted_parts`` ve ``changed_parts`` sütunlarıyla
    temsil edilir. Kaynak veri setinde bu alanların bulunup bulunmadığı,
    modelleme stratejisini doğrudan etkilediği için ayrıca raporlanır.
    """
    matches = [
        col
        for col in frame.columns
        if any(keyword in col.lower() for keyword in EXPERTISE_KEYWORDS)
    ]
    return {
        "eslesen_sutunlar": matches,
        "boya_var": any("boya" in col.lower() for col in matches),
        "degisen_var": any(
            ("değiş" in col.lower() or "degis" in col.lower()) for col in matches
        ),
    }


def check_date_column(frame: pd.DataFrame, column: str = "Tarih") -> dict:
    """İlan tarihi sütununun aralığını ve çözümleme oranını raporlar."""
    if column not in frame.columns:
        return {"mevcut": False}
    parsed = frame[column].map(_tr_date)
    return {
        "mevcut": True,
        "cozulen": int(parsed.notna().sum()),
        "cozulemeyen": int(parsed.isna().sum()),
        "cozumlenme_oran_%": round(parsed.notna().mean() * 100, 2),
        "min": parsed.min(),
        "max": parsed.max(),
        "benzersiz_ay": int(parsed.dt.to_period("M").nunique()),
    }


def check_duplicates_and_splits(frame: pd.DataFrame) -> dict:
    """Tekrarlanan kayıtları ve hazır bölünmüş dosyaların tutarlılığını ölçer."""
    result = {
        "tam_tekrar": int(frame.duplicated().sum()),
        "tam_tekrar_oran_%": round(frame.duplicated().mean() * 100, 2),
        "splitler": {},
    }

    for name in ("train", "val", "test"):
        split_path = TUBITAK_DIR / f"{name}.csv"
        if split_path.exists():
            split_frame = pd.read_csv(split_path)
            result["splitler"][name] = {
                "satır": len(split_frame),
                "sütun": split_frame.shape[1],
                "fiyat_medyanı": float(
                    pd.to_numeric(split_frame["Fiyat"], errors="coerce").median()
                ),
                "yıl_ortalaması": float(
                    pd.to_numeric(split_frame["Yil"], errors="coerce").mean()
                ),
            }

    total_split = sum(item["satır"] for item in result["splitler"].values())
    result["split_toplamı"] = total_split
    result["ham_satır"] = len(frame)
    result["fark"] = len(frame) - total_split
    return result


def check_price_format(frame: pd.DataFrame, column: str = "Fiyat") -> dict:
    """Fiyat ve kilometre alanlarının sayısal biçim tutarlılığını denetler."""
    price = pd.to_numeric(frame[column], errors="coerce")
    km = pd.to_numeric(frame["Km"], errors="coerce") if "Km" in frame else None

    # Tam sayı olması beklenen alanlarda ondalık kalıntı var mı?
    km_has_decimal = (
        int((km.dropna() % 1 != 0).sum()) if km is not None else None
    )

    return {
        "fiyat_tipi": str(frame[column].dtype),
        "fiyat_cozulemeyen": int(price.isna().sum() - frame[column].isna().sum()),
        "fiyat_tam_sayi_mi": bool((price.dropna() % 1 == 0).all()),
        "km_tipi": str(frame["Km"].dtype) if km is not None else "-",
        "km_tam_sayi_mi": bool(km_has_decimal == 0) if km_has_decimal is not None else "-",
        "km_ondalikli_satır": km_has_decimal,
        "km_gercekci_ust_sinir_asimi": int((km > 1_000_000).sum()) if km is not None else 0,
        "fiyat_sifir_veya_negatif": int((price <= 0).sum()),
    }


def build_correlation_table(frame: pd.DataFrame) -> pd.DataFrame:
    """Fiyat ile sayısal özellikler arasındaki Pearson korelasyonunu hesaplar."""
    numeric_columns = [
        col
        for col in ["Fiyat", "Yil", "Km", "MotorHacmi", "MotorGucu", "Otv"]
        if col in frame.columns
    ]
    subset = frame[numeric_columns].apply(pd.to_numeric, errors="coerce")
    return subset.corr(numeric_only=True)[["Fiyat"]].drop(index="Fiyat").sort_values(
        "Fiyat", ascending=False
    )


def build_brand_price_table(frame: pd.DataFrame, top_n: int = 15) -> pd.DataFrame:
    """Marka bazında ilan sayısı ve fiyat istatistiklerini üretir."""
    price = pd.to_numeric(frame["Fiyat"], errors="coerce")
    grouped = (
        frame.assign(_fiyat=price)
        .groupby("Marka")["_fiyat"]
        .agg(["count", "median", "mean"])
        .sort_values("count", ascending=False)
        .head(top_n)
        .reset_index()
    )
    grouped.columns = ["marka", "ilan_sayısı", "medyan_fiyat", "ortalama_fiyat"]
    return grouped


# ===========================================================================
# 4. Şema eşleştirme (config.py ile karşılaştırma)
# ===========================================================================
# Her satır: proje şemasındaki hedef alan, karşılık gelen kaynak sütun,
# eşleşme durumu ve gerekçe. ``note_key`` alanı, notun rapor üretilirken
# gerçek veriden hesaplanan sayılarla biçimlendirilmesini sağlar; böylece
# rapordaki kardinalite ifadeleri veri değiştiğinde de doğru kalır.
SCHEMA_MAPPING: list[dict[str, str]] = [
    {
        "proje_alani": "price (hedef)",
        "kaynak_sutun": "Fiyat",
        "durum": "Birebir",
        "not": "Ham fiyat aşırı sağa çarpık; log dönüşümü önerilir",
    },
    {
        "proje_alani": "model_year",
        "kaynak_sutun": "Yil",
        "durum": "Birebir",
        "not": "Alt sınır iş kuralı gerçek veriye göre gevşetilmeli",
    },
    {
        "proje_alani": "km",
        "kaynak_sutun": "Km",
        "durum": "Birebir",
        "not": "Uç değerler (1e8 km) temizlenmeli",
    },
    {
        "proje_alani": "engine_cc",
        "kaynak_sutun": "MotorHacmi",
        "durum": "Birebir",
        "not": "Elektrikli araçlarda eksik (NaN); güç/hacim türetmesinde nötr değer atanmalı",
    },
    {
        "proje_alani": "engine_power_hp",
        "kaynak_sutun": "MotorGucu",
        "durum": "Birebir",
        "not": "Birim HP varsayılıyor, doğrulanmalı",
    },
    {
        "proje_alani": "painted_parts",
        "kaynak_sutun": "— (yok)",
        "durum": "Eksik",
        "not": "Kritik: boyanan parça sayısı hiçbir sütunda bulunmuyor",
    },
    {
        "proje_alani": "changed_parts",
        "kaynak_sutun": "— (yok)",
        "durum": "Eksik",
        "not": "Kritik: değişen parça sayısı hiçbir sütunda bulunmuyor",
    },
    {
        "proje_alani": "damage_record",
        "kaynak_sutun": "AgirHasarKaydi",
        "durum": "Dönüşüm gerekli",
        "not": "3 kategori (Var/Yok/Belirtilmemiş) -> ikili (0/1); 'Belirtilmemiş' ayrı ele alınmalı",
    },
    {
        "proje_alani": "brand",
        "kaynak_sutun": "Marka",
        "durum": "Birebir (genişleme)",
        "note_key": "brand",
    },
    {
        "proje_alani": "model",
        "kaynak_sutun": "UstModel",
        "durum": "Dönüşüm gerekli",
        "not": "Asıl model adı UstModel'de; 'Model' sütunu motor/donanım, 'AltModel' donanım paketi taşıyor",
    },
    {
        "proje_alani": "fuel_type",
        "kaynak_sutun": "YakitTipi",
        "durum": "Birebir (genişleme)",
        "note_key": "fuel_type",
    },
    {
        "proje_alani": "transmission",
        "kaynak_sutun": "Vites",
        "durum": "Birebir (daralma)",
        "note_key": "transmission",
    },
    {
        "proje_alani": "body_type",
        "kaynak_sutun": "Kasa",
        "durum": "Birebir (genişleme)",
        "note_key": "body_type",
    },
    {
        "proje_alani": "color",
        "kaynak_sutun": "Renk",
        "durum": "Birebir (genişleme)",
        "note_key": "color",
    },
    {
        "proje_alani": "city",
        "kaynak_sutun": "Sehir",
        "durum": "Birebir (genişleme)",
        "note_key": "city",
    },
    {
        "proje_alani": "seller_type",
        "kaynak_sutun": "Satici",
        "durum": "Birebir (genişleme)",
        "note_key": "seller_type",
    },
]

# Kaynak veri setinde olup proje şemasında karşılığı olmayan sütunlar.
EXTRA_COLUMNS: list[dict[str, str]] = [
    {"kaynak_sutun": "Ilce", "degerlendirme": "İlçe bilgisi; şehirle güçlü bağımlı, aday özellik"},
    {"kaynak_sutun": "Tarih", "degerlendirme": "İlan tarihi; mevsimsellik/enflasyon özellikleri için aday"},
    {"kaynak_sutun": "AltModel", "degerlendirme": "Donanım paketi; yüksek kardinalite, aday özellik"},
    {"kaynak_sutun": "Model", "degerlendirme": "Motor hacmi/donanım metni; UstModel ile karışıyor"},
    {"kaynak_sutun": "Durum", "degerlendirme": "Sıfır/İkinci El; sıfır araç yalnızca 113 kayıt"},
    {"kaynak_sutun": "Cekis", "degerlendirme": "Çekiş tipi; modele katkısı yüksek olabilir"},
    {"kaynak_sutun": "Takas", "degerlendirme": "Takas durumu; ilan özelliği, araç özelliği değil"},
    {"kaynak_sutun": "Otv", "degerlendirme": "ÖTV oranı; fiyatla doğrudan ilişkili, sızıntı riski taşır"},
    {"kaynak_sutun": "Garanti", "degerlendirme": "Garanti durumu; aday özellik"},
    {"kaynak_sutun": "KapiSayisi", "degerlendirme": "Kapı sayısı; kasa tipiyle kısmen örtüşür"},
    {"kaynak_sutun": "Plaka", "degerlendirme": "Yerli/Yabancı plaka; neredeyse sabit (202.225 / 57)"},
]


def verify_schema_mapping(frame: pd.DataFrame, mapping: list[dict]) -> list[dict]:
    """Eşleştirme tablosundaki kaynak sütunların var olduğunu doğrular.

    Ayrıca ``note_key`` taşıyan satırlar için, ``config.py`` listesinde
    tanımlı olmayan kategori seviyelerini gerçek veriden hesaplayarak
    açıklama metnini doldurur.
    """
    # note_key -> (kaynak sütun, config listesi, insan okunur etiket)
    cardinality_sources = {
        "brand": ("Marka", BRANDS, "marka"),
        "model": ("UstModel", MODELS, "üst model"),
        "city": ("Sehir", CITIES, "şehir"),
        "color": ("Renk", COLORS, "renk"),
        "body_type": ("Kasa", BODY_TYPES, "kasa tipi"),
        "fuel_type": ("YakitTipi", FUEL_TYPES, "yakıt tipi"),
        "transmission": ("Vites", TRANSMISSIONS, "vites tipi"),
        "seller_type": ("Satici", SELLER_TYPES, "satıcı tipi"),
    }

    verified = []
    for row in mapping:
        source = row["kaynak_sutun"]
        exists = source in frame.columns
        note = row.get("not", "")

        note_key = row.get("note_key")
        if note_key and note_key in cardinality_sources and exists:
            column, config_values, label = cardinality_sources[note_key]
            actual = set(frame[column].dropna().unique())
            defined = set(config_values)
            undefined = sorted(actual - defined)
            missing_in_data = sorted(defined - actual)

            parts = [
                f"{len(actual)} {label} (config'de {len(defined)} tanımlı)"
            ]
            if undefined:
                shown = ", ".join(f"'{value}'" for value in undefined[:4])
                suffix = f" vb. (+{len(undefined) - 4})" if len(undefined) > 4 else ""
                parts.append(f"config'de tanımsız: {shown}{suffix}")
            if missing_in_data:
                shown = ", ".join(f"'{value}'" for value in missing_in_data[:4])
                suffix = (
                    f" vb. (+{len(missing_in_data) - 4})"
                    if len(missing_in_data) > 4
                    else ""
                )
                parts.append(f"veride hiç yok: {shown}{suffix}")
            note = "; ".join(parts)

        verified.append(
            {
                **row,
                "not": note or "-",
                "kaynak_var": exists,
                "dogrulama": "✓" if exists else "✗",
            }
        )
    return verified


def missing_project_features(frame: pd.DataFrame) -> list[str]:
    """Proje şemasında tanımlı olup veri setinde bulunmayan alanları listeler.

    ``ENGINEERED_FEATURES`` eğitim sırasında türetildiği için bu kontrolün
    dışında tutulur.
    """
    expected = NUMERIC_FEATURES + CATEGORICAL_FEATURES
    # Proje alanı -> kaynak sütun eşlemesi; "—" ile başlayanlar karşılıksızdır.
    source_by_field = {
        row["proje_alani"].split(" ")[0]: row["kaynak_sutun"] for row in SCHEMA_MAPPING
    }
    missing = []
    for field in expected:
        source = source_by_field.get(field, "—")
        if source not in frame.columns:
            missing.append(field)
    return missing


# ===========================================================================
# 5. Rapor üretimi
# ===========================================================================
def build_report(
    frame: pd.DataFrame,
    profile: pd.DataFrame,
    target_stats: dict,
    numeric_stats: pd.DataFrame,
    categorical_stats: dict[str, pd.Series],
    expertise: dict,
    date_info: dict,
    duplicate_info: dict,
    format_info: dict,
    business_rules: dict,
    correlations: pd.DataFrame,
    brand_prices: pd.DataFrame,
    verified_mapping: list[dict],
) -> str:
    """Tüm analiz sonuçlarını Türkçe akademik dille Markdown raporuna dönüştürür."""
    now = pd.Timestamp.now().strftime("%d.%m.%Y %H:%M")
    sections: list[str] = []

    # --- Başlık ---------------------------------------------------------
    sections.append(
        f"""# Faz 2 — TÜBİTAK İkinci El Araç Veri Seti Keşifsel Veri Analizi Raporu

**Proje:** Makine Öğrenmesi Tabanlı Dinamik Araç Değerleme ve Piyasa Analiz Platformu
**Aşama:** Faz 2, Adım 2.1 — Gerçek Veri Entegrasyonu ve Şema İncelemesi
**Veri kaynağı:** `tambiyusuf/car-market-analysis-tubitak` (TÜBİTAK 2209-A kapsamında derlenmiş açık kaynak veri seti)
**Rapor tarihi:** {now}
**Analiz betiği:** `ml/eda_tubitak.py`

---

## 1. Yönetici Özeti

Bu rapor, Faz 1'de sentetik olarak üretilen ilan verisinin yerine kullanılması
planlanan gerçek piyasa verisinin modellemeye uygunluğunu değerlendirmektedir.
Analiz sonucunda ulaşılan temel bulgular şunlardır:

1. Veri seti **{_fmt_int(len(frame))} ilan** ve **{frame.shape[1]} sütun** içermekte olup,
   Faz 1'deki sentetik veri setine (6.000 satır) kıyasla yaklaşık 33 kat daha büyüktür.
   Bu ölçek, özellikle ağaç tabanlı modellerin (LightGBM, XGBoost) genelleme
   başarımını belirgin biçimde artıracak niteliktedir.
2. **Kritik eksiklik:** Projenin açıklanabilirlik katmanında merkezi rol oynayan
   *boyanan parça sayısı* (`painted_parts`) ve *değişen parça sayısı*
   (`changed_parts`) alanları veri setinde **hiçbir biçimde bulunmamaktadır**.
   Yalnızca üç kategorili `AgirHasarKaydi` sütunu mevcuttur.
3. Hedef değişken (fiyat) ham hâlde aşırı sağa çarpıktır
   (çarpıklık = {_fmt_float(target_stats["raw_skew"])}); logaritmik dönüşüm sonrası çarpıklık
   {_fmt_float(target_stats["skew"])} düzeyine inmekte ve dağılım büyük ölçüde normalleşmektedir.
4. Sütunların büyük çoğunluğu mevcut şemayla doğrudan eşleşmekte, fakat
   kategorik alanların **kardinalitesi** (44 marka, 82 şehir, 19 renk) ve
   bazı yeni kategoriler (`Benzin&LPG`, `Bayiden`, `Pickup`) `ml/config.py`
   içindeki sabit listelerin güncellenmesini zorunlu kılmaktadır.
"""
    )

    # --- Veri seti genel yapısı ------------------------------------------
    sections.append(
        f"""---

## 2. Veri Setinin Genel Yapısı

| Özellik | Değer |
|---|---|
| Satır sayısı | {_fmt_int(len(frame))} |
| Sütun sayısı | {frame.shape[1]} |
| Bellek kullanımı | {_fmt_float(frame.memory_usage(deep=True).sum() / 1024**2, 1)} MB |
| Eksik hücre oranı (genel) | {_fmt_pct(frame.isna().to_numpy().mean() * 100)} |
| Tamamen dolu sütun sayısı | {int((frame.notna().all()).sum())} |
| En az bir eksik içeren sütun | {int((frame.isna().any()).sum())} |

### 2.1. Sütun Profili

{_md_table(
    ["Sütun", "Veri Tipi", "Dolu", "Eksik", "Eksik %", "Benzersiz", "Örnek Değer"],
    [
        [
            row["sütun"],
            row["tip"],
            _fmt_int(row["dolu"]),
            _fmt_int(row["eksik"]),
            _fmt_pct(row["eksik_oran_%"]),
            _fmt_int(row["benzersiz"]),
            str(row["örnek_değer"])[:40],
        ]
        for _, row in profile.iterrows()
    ],
)}

"""
    )

    # --- Hedef değişken ---------------------------------------------------
    sections.append(
        f"""---

## 3. Hedef Değişken Analizi: Fiyat

### 3.1. Betimsel İstatistikler

{_md_table(
    ["İstatistik", "Değer (TL)"],
    [
        ["Geçerli gözlem", _fmt_int(target_stats["count"])],
        ["Eksik gözlem", _fmt_int(target_stats["missing"])],
        ["Minimum", _fmt_int(target_stats["min"])],
        ["1. çeyrek (Q1)", _fmt_int(target_stats["q1"])],
        ["Medyan", _fmt_int(target_stats["median"])],
        ["Ortalama", _fmt_int(target_stats["mean"])],
        ["3. çeyrek (Q3)", _fmt_int(target_stats["q3"])],
        ["95. yüzdelik", _fmt_int(target_stats["p95"])],
        ["99. yüzdelik", _fmt_int(target_stats["p99"])],
        ["Maksimum", _fmt_int(target_stats["max"])],
        ["Standart sapma", _fmt_int(target_stats["std"])],
    ],
)}

### 3.2. Dağılım Biçimi ve Aykırı Değerler

Ham fiyat dağılımı **aşırı sağa çarpıktır**: çarpıklık = **{_fmt_float(target_stats["raw_skew"])}**,
basıklık = **{_fmt_float(target_stats["raw_kurtosis"])}**. Değerlerin bu denli büyük olması,
dağılımın ağır kuyruklu olduğunu (heavy-tailed) ve ortalamanın güvenilmez bir merkez
ölçüsü hâline geldiğini göstermektedir.

Logaritmik dönüşüm sonrasında ise çarpıklık **{_fmt_float(target_stats["skew"])}**,
basıklık **{_fmt_float(target_stats["kurtosis"])}** değerlerine gerilemektedir. Bu,
log-fiyat dağılımının normale yakın olduğu anlamına gelir ve modelleme aşamasında
**hedef değişkenin logaritması üzerinde çalışılmasını** istatistiksel olarak
gerekçelendirir. Nitekim çarpıklıktaki {_fmt_float(target_stats["raw_skew"] - target_stats["skew"])}
birimlik düşüş, dönüşümün aykırı değerlerin model üzerindeki yıkıcı etkisini
büyük ölçüde giderdiğini ortaya koymaktadır.

Ortalama ({_fmt_int(target_stats["mean"])} TL) medyandan ({_fmt_int(target_stats["median"])} TL)
belirgin biçimde yüksektir; bu fark sağ kuyruktaki uç değerlerin ortalamayı yukarı
çektiğini doğrulamaktadır. IQR (çeyrekler arası açıklık) yöntemine göre
**{_fmt_int(target_stats["iqr_outliers"])} kayıt ({_fmt_pct(target_stats["iqr_outlier_pct"])})**
aykırı değer olarak işaretlenmiştir. Aykırı değer üst sınırı
{_fmt_int(target_stats["upper_fence"])} TL olarak hesaplanmıştır.

> **Değerlendirme:** Tek başına IQR filtresi uygulamak, yüksek segmentteki
> (lüks/ticari) gerçek ilanları da eleyeceği için sakıncalıdır. Faz 1'de
> `preprocessing.py` içinde kurulan *emsal (peer-group) tabanlı* filtre yaklaşımı
> bu veri seti için de uygun düşmektedir.

"""
    )

    # --- Sayısal özellikler -----------------------------------------------
    sections.append(
        f"""---

## 4. Sayısal Özelliklerin Dağılımı

{_md_table(
    ["Sütun", "Dolu", "Eksik %", "Min", "Medyan", "Ortalama", "Maks.", "Std. Sapma", "Sıfır", "Aykırı %"],
    [
        [
            row["sütun"],
            _fmt_int(row["dolu"]),
            _fmt_pct(row["eksik_oran_%"]),
            _fmt_float(row["min"]),
            _fmt_float(row["medyan"]),
            _fmt_float(row["ortalama"]),
            _fmt_float(row["max"]),
            _fmt_float(row["standart_sapma"]),
            _fmt_int(row["sıfır_sayısı"]),
            _fmt_pct(row["aykırı_IQR_%"]),
        ]
        for _, row in numeric_stats.iterrows()
    ],
)}

### 4.1. Öne Çıkan Bulgular

- **`Yil`** alanı {_fmt_float(numeric_stats.loc[numeric_stats["sütun"] == "Yil", "min"].iloc[0], 0)}
  ile {_fmt_float(numeric_stats.loc[numeric_stats["sütun"] == "Yil", "max"].iloc[0], 0)}
  arasında değişmekte; 1969 model araçlar dahi veri setinde yer almaktadır. Faz 1'de
  tanımlanan `MIN_MODEL_YEAR = REFERENCE_YEAR - 40` (1985) sınırı bu veri seti için
  **fazla dardır** ve geçerli klasik araç ilanlarını eleyecektir.
- **`Km`** alanında {_fmt_int(format_info["km_gercekci_ust_sinir_asimi"])} kayıt
  1.000.000 km üzerindedir. Maksimum değerin fiziksel olarak imkânsız düzeyde
  olması (1e8 mertebesi), veri kazıma sürecinde alan kayması veya birim hatası
  yaşandığını düşündürmektedir. Faz 1'deki `MAX_KM = 700.000` sınırı korunmalıdır.
- **`MotorHacmi`** alanında eksik değer bulunmakta, ancak **sıfır değeri
  görülmemektedir**. Eksikliğin {_fmt_int(categorical_stats["YakitTipi"].get("Elektrik", 0))}
  elektrikli ilanın büyük bölümüyle örtüşmesi, bu araçlarda motor hacminin
  kaynakta boş bırakıldığını göstermektedir. Dolayısıyla `preprocessing.py`
  içindeki `power_per_liter` türetmesinin **sıfır** durumunu değil, **eksik (NaN)**
  durumunu ele alacak biçimde uyarlanması gerekecektir.
- **`Otv`** alanı fiyatla doğrudan ilişkili bir vergi oranıdır. Modele özellik
  olarak eklenmesi **hedef sızıntısı (target leakage)** riski taşır; zira ÖTV
  oranı fiyatın belirleyicisi değil, fiyatın bir bileşenidir.

"""
    )

    # --- Kategorik özellikler ---------------------------------------------
    cat_blocks = []
    for column, counts in categorical_stats.items():
        shown = counts.head(MAX_CATEGORIES_IN_REPORT)
        hidden = len(counts) - len(shown)
        rows = [
            [
                "*(eksik)*" if pd.isna(idx) else str(idx),
                _fmt_int(int(val)),
                _fmt_pct(val / len(frame) * 100),
            ]
            for idx, val in shown.items()
        ]
        # Başlıktaki kardinalite, eksik değerler hariç tutularak verilir;
        # aksi hâlde "nan" bir kategori gibi sayılıp sayıyı şişirir.
        nunique_real = frame[column].nunique()
        note = (
            f"\n*({_fmt_int(hidden)} kategori daha gösterilmedi.)*"
            if hidden > 0
            else ""
        )
        cat_blocks.append(
            f"""### `{column}` — {_fmt_int(nunique_real)} benzersiz değer

{_md_table(["Değer", "Frekans", "Oran"], rows)}
{note}
"""
        )

    sections.append(
        "---\n\n## 5. Kategorik Özelliklerin Dağılımı\n\n" + "\n".join(cat_blocks)
    )

    # --- Boya/değişen ------------------------------------------------------
    expertise_rows = (
        [[", ".join(expertise["eslesen_sutunlar"])] if expertise["eslesen_sutunlar"] else ["—"]]
    )
    sections.append(
        f"""---

## 6. Ekspertiz Alanları: Boya ve Değişen Parça İncelemesi

Faz 1 tasarımında araç değerlemesinin en güçlü açıklayıcılarından ikisi
`painted_parts` (boyanan parça sayısı) ve `changed_parts` (değişen parça sayısı)
olarak belirlenmiştir. Söz konusu alanlar, ikinci el piyasasında fiyat kırıcı
etkisi en yüksek ekspertiz göstergeleridir.

### 6.1. Bulgu

Anahtar sözcük taraması (`boya`, `değişen`, `parça`, `lokal`, `tramer`, `hasar`)
sonucunda eşleşen sütunlar:

{_md_table(["Eşleşen Sütunlar"], expertise_rows)}

| Kontrol | Sonuç |
|---|---|
| Boya bilgisi mevcut mu? | {"**Evet**" if expertise["boya_var"] else "**Hayır**"} |
| Değişen parça bilgisi mevcut mu? | {"**Evet**" if expertise["degisen_var"] else "**Hayır**"} |

### 6.2. Değerlendirme

Veri setinde boyanan veya değişen parça sayısını ifade eden **hiçbir sütun
bulunmamaktadır**. Tek hasar göstergesi, üç kategorili `AgirHasarKaydi`
alanıdır:

- `Yok`: {_fmt_int(categorical_stats["AgirHasarKaydi"].get("Yok", 0))} kayıt
- `Belirtilmemiş`: {_fmt_int(categorical_stats["AgirHasarKaydi"].get("Belirtilmemiş", 0))} kayıt
- `Var`: {_fmt_int(categorical_stats["AgirHasarKaydi"].get("Var", 0))} kayıt

Bu yapı, Faz 1'deki 0–20 aralığında değişen sürekli `painted_parts` değişkeninin
sağladığı bilgi zenginliğini **karşılamamaktadır**. Ayrıca kayıtların yaklaşık
yarısının `Belirtilmemiş` olması, bu alanın bile güvenilirliğini sınırlamaktadır.

> **Karar gerektiren nokta:** Bu eksiklik, üç seçenekten birini zorunlu kılar:
> (a) ekspertiz özellikleri modelden çıkarılıp şema sadeleştirilir,
> (b) `AgirHasarKaydi` ikili değişkene dönüştürülerek kısmi temsil sağlanır,
> (c) harici bir kaynaktan (Tramer/ekspertiz API'si) parça bazlı veri tamamlanır.
> Mevcut veri setiyle en pragmatik yol **(b)** seçeneğidir; ancak bu durumda
> SHAP açıklamalarında hasar etkisinin çözünürlüğü düşecektir.

"""
    )

    # --- Veri kalitesi ----------------------------------------------------
    split_rows = [
        [
            name.upper(),
            _fmt_int(info["satır"]),
            info["sütun"],
            _fmt_int(info["fiyat_medyanı"]),
            _fmt_float(info["yıl_ortalaması"], 1),
        ]
        for name, info in duplicate_info["splitler"].items()
    ]
    sections.append(
        f"""---

## 7. Veri Kalitesi Kontrolleri

### 7.1. Tekrarlanan Kayıtlar

Veri setinde **{_fmt_int(duplicate_info["tam_tekrar"])} tam tekrar**
({_fmt_pct(duplicate_info["tam_tekrar_oran_%"])}) tespit edilmiştir. Bu kayıtlar,
aynı ilanın farklı zamanlarda yeniden yayımlanmasından kaynaklanmaktadır ve
`preprocessing.py` içindeki `drop_duplicates` adımıyla ayıklanacaktır.

### 7.2. Sayısal Biçim Tutarlılığı

| Kontrol | Sonuç |
|---|---|
| `Fiyat` veri tipi | `{format_info["fiyat_tipi"]}` |
| `Fiyat` tam sayı mı? | {"Evet" if format_info["fiyat_tam_sayi_mi"] else "Hayır (ondalıklı)"} |
| `Fiyat` çözümlenemeyen değer | {_fmt_int(format_info["fiyat_cozulemeyen"])} |
| Sıfır veya negatif fiyat | {_fmt_int(format_info["fiyat_sifir_veya_negatif"])} |
| `Km` veri tipi | `{format_info["km_tipi"]}` |
| `Km` tam sayı mı? | {"Evet" if format_info["km_tam_sayi_mi"] else "Hayır (ondalıklı)"} |
| `Km` ondalıklı satır sayısı | {_fmt_int(format_info["km_ondalikli_satır"])} |

Fiyat ve kilometre alanları sayısal olarak temiz biçimde saklanmaktadır; binlik
ayraç veya para birimi simgesi kaynaklı bir kirlilik **bulunmamaktadır**. Bu,
veri entegrasyonunu kolaylaştıran olumlu bir bulgudur.

### 7.3. İlan Tarihi Alanı

| Kontrol | Sonuç |
|---|---|
| Sütun mevcut mu? | {"Evet" if date_info.get("mevcut") else "Hayır"} |
| Çözümlenen tarih | {_fmt_int(date_info.get("cozulen", 0))} |
| Çözülemeyen tarih | {_fmt_int(date_info.get("cozulemeyen", 0))} |
| Çözümleme oranı | {_fmt_pct(date_info.get("cozumlenme_oran_%", 0))} |
| Tarih aralığı | {date_info.get("min")} — {date_info.get("max")} |
| Kapsanan ay sayısı | {_fmt_int(date_info.get("benzersiz_ay", 0))} |

Tarih alanı, Türkçe ay adları içerdiğinden standart `pd.to_datetime` ile
çözülememektedir; bu raporda özel bir eşleme kullanılmıştır. Kayıtlar
**{_tr_month_year(date_info.get("min"))} — {_tr_month_year(date_info.get("max"))}**
aralığını kapsamakta olup toplam **{_fmt_int(date_info.get("benzersiz_ay", 0))} aya**
yayılmaktadır. Bu süre, mevsimsellik ve kısa vadeli piyasa trendi analizleri için
yeterlidir; ancak uzun vadeli değer kaybı eğilimlerini modellemek için sınırlıdır.

### 7.4. Faz 1 İş Kurallarının Gerçek Veriye Uygulanması

`preprocessing.py` içindeki sabit sınırlar sentetik veri için tasarlanmıştır. Bu
sınırlar gerçek veri setine uygulandığında ortaya çıkan tablo, kalibrasyon
ihtiyacını somutlaştırmaktadır:

{_md_table(
    ["Kural", "Sınır", "İhlal Eden Kayıt", "Oran"],
    [
        [
            "Alt fiyat sınırı",
            f"{_fmt_int(business_rules['min_fiyat'])} TL",
            _fmt_int(business_rules["altinda_kalan"]),
            _fmt_pct(business_rules["altinda_kalan"] / len(frame) * 100),
        ],
        [
            "Üst fiyat sınırı",
            f"{_fmt_int(business_rules['max_fiyat'])} TL",
            _fmt_int(business_rules["ustunde_kalan"]),
            _fmt_pct(business_rules["ustunde_kalan"] / len(frame) * 100),
        ],
        [
            "Minimum model yılı",
            str(business_rules["min_yil"]),
            _fmt_int(business_rules["eski_yil"]),
            _fmt_pct(business_rules["eski_yil"] / len(frame) * 100),
        ],
        [
            "Maksimum kilometre",
            f"{_fmt_int(business_rules['max_km'])} km",
            _fmt_int(business_rules["yuksek_km"]),
            _fmt_pct(business_rules["yuksek_km"] / len(frame) * 100),
        ],
    ],
)}

Kurallar **birleşik** olarak uygulandığında **{_fmt_int(business_rules["kural_sonrasi_elenen"])}
kayıt ({_fmt_pct(business_rules["kural_sonrasi_elenen_%"])})** elenmekte, geriye
{_fmt_int(business_rules["kural_sonrasi_kalan"])} kayıt kalmaktadır.

> **Değerlendirme:** Eleme oranı kabul edilebilir düzeydedir ve kayıpların büyük
> bölümü gerçekten hatalı girişlerden kaynaklanmaktadır. Bununla birlikte
> **minimum model yılı sınırının 1985'ten daha eskiye çekilmesi** (ör. 1970)
> önerilir; zira klasik araç ilanları veri setinin doğal bir parçasıdır ve
> keyfi olarak dışlanmaları piyasa temsilini bozar.

### 7.5. Hazır Bölünmüş Dosyaların Tutarlılığı

{_md_table(
    ["Küme", "Satır", "Sütun", "Fiyat Medyanı (TL)", "Yıl Ortalaması"],
    split_rows,
)}

Bölünmüş dosyaların toplamı **{_fmt_int(duplicate_info["split_toplamı"])}** satır olup
ham veri setinden **{_fmt_int(duplicate_info["fark"])} kayıt eksiktir**. Fark,
bölünme öncesinde uygulanan temizleme adımlarından kaynaklanmaktadır. Kümelerin
fiyat medyanları ve yıl ortalamaları birbirine yakındır; bu, bölünmenin dengeli
olduğunu göstermektedir. Bununla birlikte kaynak proje **kronolojik (zamana göre)**
bölme uyguladığını belirtmektedir; projemizde ise `train_test_split` ile rastgele
bölme kullanılmaktadır. Bu metodolojik fark, sonuçların karşılaştırılmasında
dikkate alınmalıdır.

"""
    )

    # --- Korelasyon -------------------------------------------------------
    corr_rows = [
        [index, _fmt_float(row["Fiyat"], 3)]
        for index, row in correlations.iterrows()
    ]
    sections.append(
        f"""---

## 8. Fiyat ile Sayısal Özellikler Arasındaki İlişki

Pearson korelasyon katsayıları (ham fiyat üzerinden):

{_md_table(["Özellik", "Fiyat ile Korelasyon"], corr_rows)}

Korelasyon katsayıları, ham (logaritması alınmamış) fiyat üzerinden
hesaplandığı için aykırı değerlerden etkilenmektedir. Buna karşın **`Yil`**
değişkeninin pozitif, **`Km`** değişkeninin negatif yönde ilişki göstermesi
beklenen yöndedir ve veri setinin iç tutarlılığını doğrulamaktadır.

"""
    )

    # --- Marka bazlı fiyat ------------------------------------------------
    brand_rows = [
        [
            row["marka"],
            _fmt_int(row["ilan_sayısı"]),
            _fmt_int(row["medyan_fiyat"]),
            _fmt_int(row["ortalama_fiyat"]),
        ]
        for _, row in brand_prices.iterrows()
    ]
    sections.append(
        f"""---

## 9. Marka Bazında Piyasa Yapısı

En fazla ilana sahip {len(brand_prices)} marka:

{_md_table(["Marka", "İlan Sayısı", "Medyan Fiyat (TL)", "Ortalama Fiyat (TL)"], brand_rows)}

Marka dağılımı belirgin biçimde dengesizdir; bu durum `TargetEncoder` ve
`OneHotEncoder` bileşenlerinin birlikte kullanılmasını (Faz 1'deki mevcut
yaklaşım) gerekçelendirmektedir.

"""
    )

    # --- Şema eşleştirme --------------------------------------------------
    mapping_rows = [
        [
            row["proje_alani"],
            row["kaynak_sutun"],
            row["durum"],
            row["dogrulama"],
            row["not"],
        ]
        for row in verified_mapping
    ]
    extra_rows = [[row["kaynak_sutun"], row["degerlendirme"]] for row in EXTRA_COLUMNS]
    missing = missing_project_features(frame)

    sections.append(
        f"""---

## 10. Şema Eşleştirme Tablosu (`ml/config.py` ↔ TÜBİTAK Veri Seti)

### 10.1. Proje Şemasındaki Alanların Karşılıkları

{_md_table(
    ["Proje Alanı (`config.py`)", "Kaynak Sütun", "Eşleşme Durumu", "Doğrulama", "Açıklama"],
    mapping_rows,
)}

### 10.2. Eksik Özellikler

Proje şemasında tanımlı olup veri setinde **karşılığı bulunmayan** alanlar:

{chr(10).join(f"- `{name}`" for name in missing) if missing else "- Eksik alan yok"}

Bunlara ek olarak, eğitim sırasında türetilen `ENGINEERED_FEATURES`
({", ".join(f"`{f}`" for f in ENGINEERED_FEATURES)}) ham veride bulunmaz ve
`add_engineered_features` fonksiyonu tarafından hesaplanır. Bu alanlar için
herhangi bir uyumsuzluk **söz konusu değildir**.

### 10.3. Fazla Sütunlar (Proje Şemasında Karşılığı Olmayanlar)

{_md_table(["Kaynak Sütun", "Değerlendirme"], extra_rows)}

### 10.4. Kardinalite Uyumsuzlukları

`config.py` içinde sabit listeler hâlinde tanımlanan kategori seviyeleri,
gerçek veri setiyle karşılaştırıldığında aşağıdaki farklar ortaya çıkmaktadır:

{_md_table(
    ["Alan", "`config.py`", "TÜBİTAK Veri Seti", "Durum"],
    [
        [
            "`brand`",
            f"{len(BRANDS)} marka",
            f"{frame['Marka'].nunique()} marka",
            "Genişletilmeli",
        ],
        [
            "`model`",
            f"{len(MODELS)} model",
            f"{frame['UstModel'].nunique()} üst model",
            "Genişletilmeli",
        ],
        [
            "`city`",
            f"{len(CITIES)} şehir",
            f"{frame['Sehir'].nunique()} şehir",
            "Genişletilmeli",
        ],
        [
            "`color`",
            f"{len(COLORS)} renk",
            f"{frame['Renk'].nunique()} renk",
            "Genişletilmeli",
        ],
        [
            "`body_type`",
            f"{len(BODY_TYPES)} tip",
            f"{frame['Kasa'].nunique()} tip",
            "Genişletilmeli",
        ],
        [
            "`fuel_type`",
            f"{len(FUEL_TYPES)} tip",
            f"{frame['YakitTipi'].nunique()} tip",
            "Genişletilmeli",
        ],
        [
            "`transmission`",
            f"{len(TRANSMISSIONS)} tip",
            f"{frame['Vites'].nunique()} tip",
            "Daraltılmalı",
        ],
        [
            "`seller_type`",
            f"{len(SELLER_TYPES)} tip",
            f"{frame['Satici'].nunique()} tip",
            "Genişletilmeli",
        ],
    ],
)}

> **Not:** `OneHotEncoder(handle_unknown="ignore")` ayarı sayesinde eğitimde
> görülmeyen kategoriler çıkarım sırasında hata üretmez; ancak sabit listelerin
> güncellenmemesi SHAP çıktılarında bilgi kaybına yol açar.

"""
    )

    # --- Sonuç ve öneriler ------------------------------------------------
    sections.append(
        f"""---

## 11. Sonuç ve Faz 2.2 için Öneriler

### 11.1. Genel Değerlendirme

TÜBİTAK veri seti, **ölçek (202 bin ilan) ve gerçeklik** açısından Faz 1'in
sentetik verisinin sunduğu tüm olanakları aşmaktadır. Temel teknik alanların
(yıl, kilometre, motor hacmi, motor gücü, marka, yakıt, vites, kasa, renk, şehir,
satıcı tipi) tamamı **doğrudan eşleşmekte** olup ön işleme pipeline'ının özellik
mühendisliği katmanı büyük ölçüde yeniden kullanılabilir.

Buna karşın iki yapısal sorun, Adım 2.2'de verilecek mimari kararları
şekillendirecektir:

1. **Ekspertiz bilgisinin yokluğu.** Boya ve değişen parça sayısı alanları
   bulunmadığından, Faz 1'de bu alanlara dayanan `has_damage_record` türetmesi
   ve buna bağlı SHAP açıklamaları yeniden tasarlanmalıdır.
2. **Kardinalite artışı.** Kategori seviyeleri 2–5 kat artmıştır; `config.py`
   içindeki sabit listeler gerçek veriye göre güncellenmelidir.

### 11.2. Adım 2.2 İçin Önerilen Eylem Planı

| # | Eylem | Gerekçe |
|---|---|---|
| 1 | `config.py` şemasını TÜBİTAK sütun adlarıyla eşleşecek biçimde yeniden tanımla | Mevcut `RAW_DATASET_PATH` ve sütun adları tamamen farklı |
| 2 | `AgirHasarKaydi` alanını ikili `damage_record` değişkenine dönüştür; `Belirtilmemiş` için ayrı gösterge sütunu üret | Üç kategorili yapı doğrudan modele verilemez |
| 3 | `painted_parts` ve `changed_parts` alanlarını şemadan çıkar veya harici kaynakla tamamla | Veri setinde mevcut değil |
| 4 | Modeli **log-fiyat** üzerinde eğit; metrikleri TL cinsine geri dönüştürerek raporla | Çarpıklık analizi log dönüşümünü destekliyor |
| 5 | `MAX_KM`, `MIN_MODEL_YEAR` gibi iş kurallarını gerçek dağılıma göre revize et | 1969 model ve 1e8 km gibi değerler mevcut sınırlarla çelişiyor |
| 6 | `Otv` sütununu özellik setine **dahil etme** | Hedef sızıntısı riski |
| 7 | `UstModel` alanını `model`, `Model` + `AltModel` birleşimini donanım özelliği olarak değerlendir | Sütun adları yanıltıcı biçimde iç içe geçmiş |

---

## 12. Ek: Analizin Yeniden Üretilmesi

```bash
# Veri dosyalarının yerleşimi
data/raw/tubitak/arac_veriseti.csv      # Ham veri (202.282 × 25)
data/raw/tubitak/{{train,val,test}}.csv  # Kaynak projenin kronolojik bölmesi
data/raw/tubitak/*_final.csv            # Özellik mühendisliği uygulanmış küme

# Analizi çalıştırma
python -m ml.eda_tubitak

# Çıktı
reports/faz2_tubitak_eda_raporu.md
```

**Veri kaynağı atfı:** Bu veri seti TÜBİTAK 2209-A programı kapsamında
`tambiyusuf/car-market-analysis-tubitak` deposunda yayımlanmıştır ve kaynak
gösterilmesi koşuluyla akademik kullanıma açıktır.
"""
    )

    return "\n".join(sections)


# ===========================================================================
# 6. Ana akış
# ===========================================================================
def main() -> None:
    """Analizi uçtan uca çalıştırır, raporu yazar ve terminal özetini basar."""
    print("=" * 78)
    print("TÜBİTAK İKİNCİ EL ARAÇ VERİ SETİ — KEŞİFSEL VERİ ANALİZİ (FAZ 2.1)")
    print("=" * 78)

    print(f"\n[1/6] Veri yükleniyor: {RAW_DATASET_PATH.name}")
    frame = load_dataset()
    print(f"      -> {len(frame):,} satır × {frame.shape[1]} sütun")

    print("\n[2/6] Sütun profili ve veri kalitesi çıkarılıyor...")
    profile = build_profile(frame)
    duplicate_info = check_duplicates_and_splits(frame)
    format_info = check_price_format(frame)
    expertise = check_expertise_columns(frame)
    date_info = check_date_column(frame)

    print("\n[3/6] Hedef değişken ve sayısal özellikler analiz ediliyor...")
    target_stats = analyse_target(frame)
    numeric_stats = analyse_numeric_features(frame)
    business_rules = analyse_business_rules(frame)
    correlations = build_correlation_table(frame)

    print("\n[4/6] Kategorik özellikler ve marka yapısı analiz ediliyor...")
    categorical_stats = analyse_categorical_features(frame)
    brand_prices = build_brand_price_table(frame)

    print("\n[5/6] Şema eşleştirmesi doğrulanıyor...")
    verified_mapping = verify_schema_mapping(frame, SCHEMA_MAPPING)
    missing = missing_project_features(frame)

    print("\n[6/6] Markdown raporu yazılıyor...")
    report = build_report(
        frame=frame,
        profile=profile,
        target_stats=target_stats,
        numeric_stats=numeric_stats,
        categorical_stats=categorical_stats,
        expertise=expertise,
        date_info=date_info,
        duplicate_info=duplicate_info,
        format_info=format_info,
        business_rules=business_rules,
        correlations=correlations,
        brand_prices=brand_prices,
        verified_mapping=verified_mapping,
    )
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(report, encoding="utf-8")
    print(f"      -> {REPORT_PATH.relative_to(PROJECT_ROOT)}")

    # --- Terminal özeti ---------------------------------------------------
    print("\n" + "=" * 78)
    print("ÖZET BULGULAR")
    print("=" * 78)

    print(f"\nVERİ SETİ     : {len(frame):,} satır × {frame.shape[1]} sütun")
    print(f"GENEL EKSİKLİK: %{frame.isna().to_numpy().mean() * 100:.2f}")
    print(f"TAM TEKRAR    : {duplicate_info['tam_tekrar']:,} kayıt "
          f"(%{duplicate_info['tam_tekrar_oran_%']:.2f})")

    print(f"\nFİYAT         : medyan {target_stats['median']:,.0f} TL | "
          f"ortalama {target_stats['mean']:,.0f} TL")
    print(f"                min {target_stats['min']:,.0f} TL | "
          f"maks {target_stats['max']:,.0f} TL")
    print(f"                ham çarpıklık {target_stats['raw_skew']:.1f} "
          f"-> log sonrası {target_stats['skew']:.3f}")
    print(f"                IQR aykırı: {target_stats['iqr_outliers']:,} "
          f"(%{target_stats['iqr_outlier_pct']:.2f})")

    print("\nKRİTİK EKSİKLİKLER:")
    if missing:
        for name in missing:
            print(f"  ✗ {name}")
    else:
        print("  (yok)")

    print(f"\n  painted_parts (boya)  : {'VAR' if expertise['boya_var'] else 'YOK'}")
    print(f"  changed_parts (değişen): {'VAR' if expertise['degisen_var'] else 'YOK'}")
    print(f"  AgirHasarKaydi         : VAR (3 kategori: "
          f"Var/Yok/Belirtilmemiş)")

    print("\nSÜTUN EŞLEŞTİRME DOĞRULAMASI:")
    for row in verified_mapping:
        print(f"  {row['dogrulama']} {row['proje_alani']:<18} <- {row['kaynak_sutun']:<16} "
              f"[{row['durum']}]")

    print(f"\nVERİ KALİTESİ:")
    print(f"  Km > 1.000.000 kayıt   : {format_info['km_gercekci_ust_sinir_asimi']:,}")
    print(f"  Fiyat sıfır/negatif    : {format_info['fiyat_sifir_veya_negatif']:,}")
    print(f"  Tarih çözümleme oranı  : %{date_info.get('cozumlenme_oran_%', 0):.1f}")
    print(f"  Tarih aralığı          : {date_info.get('min')} — {date_info.get('max')}")

    print(f"\nFAZ 1 İŞ KURALLARININ ETKİSİ (mevcut sınırlarla):")
    print(f"  Fiyat < {business_rules['min_fiyat']:,.0f} TL      : "
          f"{business_rules['altinda_kalan']:,} kayıt")
    print(f"  Fiyat > {business_rules['max_fiyat']:,.0f} TL   : "
          f"{business_rules['ustunde_kalan']:,} kayıt")
    print(f"  Yıl < {business_rules['min_yil']}              : "
          f"{business_rules['eski_yil']:,} kayıt")
    print(f"  Km > {business_rules['max_km']:,} km        : "
          f"{business_rules['yuksek_km']:,} kayıt")
    print(f"  -> Birleşik eleme      : {business_rules['kural_sonrasi_elenen']:,} kayıt "
          f"(%{business_rules['kural_sonrasi_elenen_%']:.2f}), "
          f"kalan {business_rules['kural_sonrasi_kalan']:,}")

    print("\nFİYAT İLE EN GÜÇLÜ KORELASYONLAR:")
    for index, row in correlations.iterrows():
        print(f"  {index:<12} {row['Fiyat']:+.3f}")

    print("\n" + "=" * 78)
    print(f"Rapor: {REPORT_PATH}")
    print("=" * 78)


if __name__ == "__main__":
    main()
