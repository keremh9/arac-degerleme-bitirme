"""TÜBİTAK 2209-A ham veri setini proje şemasına dönüştüren uyarlayıcı.

Bu modülün görevi tek bir şeydir: kaynak CSV'nin Türkçe sütun adlarını ve
kategori değerlerini, Faz 1'de kurulan model şemasının karşılıklarına
dönüştürmek. Böylece ön işleme ve eğitim kodu kaynak veri setinden bağımsız
kalır; veri kaynağı değiştiğinde yalnızca bu dosya değişir.

Temizleme sırası (Faz 2.1 ölçümlerine göre kalibre edilmiştir):
    1. Tam tekrar eleme            -> %0,16
    2. İş kuralları (fiyat/yıl/km) -> %1,99
    3. Emsal IQR filtresi          -> opsiyonel, varsayılan KAPALI (%0,97)

Odak: veri adaptasyonu ve iş kuralları. İstatistiksel doldurma (medyan vb.)
burada YAPILMAZ; o adım eğitim katında ``sklearn`` pipeline'ı içinde çalışır
ki test verisinden öğrenilmesin (data leakage yoktur). Tek istisna, iş
kuralıyla yapılabilen ``MotorHacmi`` kurtarmasıdır: değer aracın kendi
``Model`` metninden okunur, başka satırlardan öğrenilmez.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler, TargetEncoder

from ml.config import (
    ENABLE_PEER_IQR_DEFAULT,
    MAX_REAL_KM,
    MAX_REAL_MODEL_YEAR,
    MAX_REAL_PRICE_TL,
    MIN_REAL_MODEL_YEAR,
    MIN_REAL_PRICE_TL,
    REAL_CATEGORICAL_FEATURES,
    REAL_HIGH_CARDINALITY_FEATURES,
    REAL_LOW_CARDINALITY_FEATURES,
    REAL_MODEL_NUMERIC_FEATURES,
    REFERENCE_YEAR,
    TUBITAK_RAW_PATH,
)

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Sabit eşlemeler
# ---------------------------------------------------------------------------
# Kaynak veride "Mercedes - Benz" gibi boşluklu yazımlar var; model kimliği
# olarak sadeleştirilmiş ad kullanılır.
BRAND_CANONICAL = {
    "Mercedes - Benz": "Mercedes-Benz",
    "Mercedes Benz": "Mercedes-Benz",
    "Land Rover": "Land Rover",
    "Alfa Romeo": "Alfa Romeo",
}

# Ağır hasar kaydı üç kategorilidir. "Belirtilmemiş" bilgi yokluğudur, "Yok"
# değildir; bu ayrım ayrı bir gösterge sütununda korunur, çünkü belirtilmemiş
# ilanların fiyat davranışı sistematik olarak farklıdır.
DAMAGE_MAP = {
    "Var": (1, 0),
    "Yok": (0, 0),
    "Belirtilmemiş": (0, 1),
}

# Satıcı tipi: kaynakta üç değer var, proje şemasında "galeri" ve "sahibinden"
# ayrımı kullanılıyor. "Bayiden" kurumsal satıcıdır, galeri sınıfına girer.
SELLER_MAP = {
    "Sahibinden": "Sahibinden",
    "Galeriden": "Galeri",
    "Bayiden": "Galeri",
}

FIT_LABEL = "İkinci El"

# Motor hacmi ifadesi: "1.6", "1,5", "2.0" gibi litre değerleri. Model
# sütunundaki önceki/sonraki karakterlerin rakam olmaması şartı, "2016" gibi
# yıl ifadelerinin yanlışlıkla eşleşmesini engeller.
_DISPLACEMENT_PATTERN = re.compile(r"(?<![\d.,])([0-9](?:[.,][0-9]{1,2})?)(?![\d.,])")


@dataclass
class AdapterReport:
    """Uyarlama ve temizleme sırasında sayılan her adımın kaydı.

    Rapor, Faz 2.2 doğrulamasında "kaç satır hangi kuralda elendi" sorusunu
    yeniden hesaplamaya gerek bırakmadan yanıtlar.
    """

    input_rows: int = 0
    duplicates_removed: int = 0
    rule_violations_removed: int = 0
    peer_iqr_removed: int = 0
    output_rows: int = 0
    engine_cc_from_model: int = 0
    engine_cc_imputed: int = 0
    equipment_missing: int = 0
    rule_breakdown: dict[str, int] = field(default_factory=dict)

    @property
    def total_removed(self) -> int:
        return self.input_rows - self.output_rows

    @property
    def total_removed_pct(self) -> float:
        return 100.0 * self.total_removed / max(self.input_rows, 1)

    def as_dict(self) -> dict[str, object]:
        """Raporu JSON'a yazılabilir düz bir sözlüğe çevirir."""
        return {
            "input_rows": self.input_rows,
            "duplicates_removed": self.duplicates_removed,
            "duplicates_removed_pct": round(
                100.0 * self.duplicates_removed / max(self.input_rows, 1), 4
            ),
            "rule_violations_removed": self.rule_violations_removed,
            "rule_violations_removed_pct": round(
                100.0 * self.rule_violations_removed / max(self.input_rows, 1), 4
            ),
            "peer_iqr_removed": self.peer_iqr_removed,
            "peer_iqr_removed_pct": round(
                100.0 * self.peer_iqr_removed / max(self.input_rows, 1), 4
            ),
            "output_rows": self.output_rows,
            "total_removed": self.total_removed,
            "total_removed_pct": round(self.total_removed_pct, 4),
            "engine_cc_from_model": self.engine_cc_from_model,
            "engine_cc_imputed": self.engine_cc_imputed,
            "equipment_missing": self.equipment_missing,
            "rule_breakdown": dict(self.rule_breakdown),
        }


# ---------------------------------------------------------------------------
# Yardımcı dönüştürücüler
# ---------------------------------------------------------------------------
def extract_displacement_liters(text: object) -> float:
    """Model metninden motor hacmini litre cinsinden çıkarır.

    Örnek: ``"1.6"`` -> 1.6, ``"1.5 DCi"`` -> 1.5, ``"1,4 TSi"`` -> 1.4.

    Yalnızca motor hacmi olarak yorumlanabilecek aralıktaki (0,8–8,0 litre)
    değerler kabul edilir; aksi hâlde NaN döner.
    """
    if not isinstance(text, str):
        return np.nan

    for match in _DISPLACEMENT_PATTERN.finditer(text):
        try:
            liters = float(match.group(1).replace(",", "."))
        except ValueError:
            continue
        # 0,8 L altı ve 8,0 L üstü değerler motor hacmi değildir
        # (kapı sayısı, yıl, güç gibi başka alanların kalıntısıdır).
        if 0.8 <= liters <= 8.0:
            return liters

    return np.nan


def build_equipment_text(frame: pd.DataFrame) -> pd.Series:
    """``Model`` ve ``AltModel`` alanlarını tek donanım metnine birleştirir.

    Kaynak veride bu iki sütun tek başına anlamsızdır: ``Model`` çoğunlukla
    motor hacmi ("1.6"), ``AltModel`` ise donanım paketini ("TDi Comfortline")
    taşır. Birleşim, aracın motor + donanım imzasını verir ve fiyat üzerinde
    güçlü bir sinyaldir.
    """
    model = frame["Model"].astype("string").fillna("").str.strip()
    alt_model = frame["AltModel"].astype("string").fillna("").str.strip()

    combined = (model + " " + alt_model).str.replace(r"\s+", " ", regex=True).str.strip()
    return combined.replace("", np.nan)


def add_real_engineered_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Gerçek veri şeması için türetilmiş özellikleri ekler.

    Faz 1'deki ``add_engineered_features`` fonksiyonundan farkı, boya/değişen
    parça alanları yerine hasar göstergeleri ve kapı sayısı üzerinde çalışması
    ve elektrikli araçlarda motor hacminin **eksik** olmasını doğru ele almasıdır.

    Bu fonksiyon hem eğitimde hem çıkarımda aynen çağrılır; böylece API'nin
    ürettiği özellik vektörü eğitimdekiyle birebir aynı şemaya sahip olur.
    """
    engineered = frame.copy()

    vehicle_age = REFERENCE_YEAR - engineered["model_year"]
    engineered["vehicle_age"] = vehicle_age.clip(lower=0)

    # Yaşı 0 olan araçlarda bölme hatasını önlemek için yaş 1 kabul edilir.
    safe_age = vehicle_age.clip(lower=1)
    engineered["km_per_year"] = engineered["km"] / safe_age

    # Litre başına güç. Elektrikli araçlarda motor hacmi yoktur (NaN); bu
    # durumda oran tanımsızdır ve nötr değer (0) atanır.
    engine_liters = engineered["engine_cc"] / 1000.0
    power_ratio = engineered["engine_power_hp"] / engine_liters.where(engine_liters > 0)
    engineered["power_per_liter"] = power_ratio.fillna(0.0)

    # Kilometrenin yaşla birlikte artması beklenir; yıllık ortalamanın kaba
    # bir kategorisi, doğrusal olmayan yıpranma etkisini ağaç modeline açar.
    engineered["km_per_age_bucket"] = pd.cut(
        engineered["km_per_year"],
        bins=[-0.01, 7_500, 15_000, 25_000, 40_000, np.inf],
        labels=False,
    ).astype(float)

    return engineered


# ---------------------------------------------------------------------------
# Ham veri yükleme ve sütun eşleştirme
# ---------------------------------------------------------------------------
def load_tubitak_raw(path=TUBITAK_RAW_PATH) -> pd.DataFrame:
    """Ham TÜBİTAK CSV'sini okur. Dosya yoksa anlaşılır bir hata verir."""
    if not path.exists():
        raise FileNotFoundError(
            f"Gerçek veri seti bulunamadı: {path}. "
            "Veri dosyasını data/raw/tubitak/ altına yerleştirin."
        )

    frame = pd.read_csv(path)
    logger.info("Ham veri okundu: %d satır × %d sütun", *frame.shape)
    return frame


def map_columns(frame: pd.DataFrame) -> pd.DataFrame:
    """Kaynak sütunları proje şemasındaki adlara dönüştürür.

    Yalnızca modele giren alanlar taşınır. ``Ilce``, ``Tarih``, ``Otv``,
    ``Takas``, ``Garanti``, ``Plaka`` ve ``Durum`` bilinçli olarak dışarıda
    bırakılır:

    * ``Otv`` — fiyatın bir bileşenidir, özellik olarak kullanılması hedef
      sızıntısı (target leakage) yaratır.
    * ``Takas`` / ``Plaka`` — aracın değil ilanın/sahibinin özelliğidir.
    * ``Durum`` — kayıtların %99,94'ü "İkinci El"; "Sıfır" için yeterli
      gözlem yok, tek başına anlamlı bir değişken oluşturmuyor.
    """
    mapped = pd.DataFrame(index=frame.index)

    mapped["price"] = pd.to_numeric(frame["Fiyat"], errors="coerce")
    mapped["model_year"] = pd.to_numeric(frame["Yil"], errors="coerce")
    mapped["km"] = pd.to_numeric(frame["Km"], errors="coerce")
    mapped["engine_cc"] = pd.to_numeric(frame["MotorHacmi"], errors="coerce")
    mapped["engine_power_hp"] = pd.to_numeric(frame["MotorGucu"], errors="coerce")
    mapped["door_count"] = pd.to_numeric(frame["KapiSayisi"], errors="coerce")

    # Kategorik alanlar: metin normalizasyonu (boşluk sadeleştirme) ve marka
    # adlarının kanonik yazıma çevrilmesi ("Mercedes - Benz" -> "Mercedes-Benz").
    brand = frame["Marka"].astype("string").str.strip()
    mapped["brand"] = brand.replace(BRAND_CANONICAL)

    # Model kimliği: UstModel 544 benzersiz değere sahip ve aracın gerçek
    # model adını taşıyor ("Corolla", "Clio	", "X2"). "Model" sütunu ise
    # motor hacmi/donanım metni olduğu için donanım özelliğine gidiyor.
    mapped["model"] = frame["UstModel"].astype("string").str.strip()
    mapped["equipment"] = build_equipment_text(frame)

    mapped["fuel_type"] = frame["YakitTipi"].astype("string").str.strip()
    mapped["transmission"] = frame["Vites"].astype("string").str.strip()
    mapped["body_type"] = frame["Kasa"].astype("string").str.strip()
    mapped["color"] = frame["Renk"].astype("string").str.strip()
    mapped["city"] = frame["Sehir"].astype("string").str.strip()
    mapped["drive_type"] = frame["Cekis"].astype("string").str.strip()

    seller = frame["Satici"].astype("string").str.strip()
    mapped["seller_type"] = seller.map(SELLER_MAP).fillna(seller)

    # Hasar kaydı: (hasar_var, belirtilmemis) ikilisi.
    damage = frame["AgirHasarKaydi"].astype("string").str.strip()
    indicated = damage.map(lambda value: DAMAGE_MAP.get(value, (0, 0)))
    mapped["damage_record"] = indicated.map(lambda pair: pair[0]).astype(int)
    mapped["damage_unspecified"] = indicated.map(lambda pair: pair[1]).astype(int)

    # Sıfır araçlar ikinci el fiyat modelinin dışında kalır: fiyat oluşumu
    # farklı bir mekanizmaya (bayi liste fiyatı) tabidir.
    mapped["is_second_hand"] = (frame["Durum"].astype("string").str.strip() == FIT_LABEL)

    return mapped


def recover_engine_cc(
    frame: pd.DataFrame, report: AdapterReport
) -> pd.DataFrame:
    """Eksik ``MotorHacmi`` değerlerini ``Model`` metninden kurtarır.

    Kaynak veride 6.201 satırda motor hacmi boş. Bunların büyük bölümü
    elektrikli araçlar değil, kazıma sırasında alanı boş kalmış ilanlardır ve
    aracın kendi ``Model`` metni ("1.6", "1.5 DCi") hacmi zaten taşır.

    Kurtarma satır bazındadır: değer aracın kendi metninden okunur, veri
    setinin hiçbir istatistiği kullanılmaz. Kalan eksikler bilinçli olarak
    NaN bırakılır — bunlar eğitim katında pipeline içindeki medyan imputer
    tarafından, yalnızca eğitim verisinden öğrenilerek doldurulur.
    """
    repaired = frame.copy()
    missing = repaired["engine_cc"].isna()

    if not missing.any() or "Model" not in repaired.columns:
        report.engine_cc_imputed = int(missing.sum())
        return repaired

    # Yalnızca motor hacmi eksik olan satırların metni taranır.
    liters = repaired.loc[missing, "Model"].map(extract_displacement_liters)
    fillable = liters.notna()

    repaired.loc[fillable[fillable].index, "engine_cc"] = liters[fillable] * 1000.0
    report.engine_cc_from_model = int(fillable.sum())
    report.engine_cc_imputed = int((~fillable).sum())

    logger.info(
        "MotorHacmi: %d satır Model metninden kurtarıldı, %d satır pipeline imputer'ına bırakıldı",
        report.engine_cc_from_model,
        report.engine_cc_imputed,
    )
    return repaired


# ---------------------------------------------------------------------------
# Temizlik
# ---------------------------------------------------------------------------
def apply_business_rules(
    frame: pd.DataFrame, report: AdapterReport
) -> pd.DataFrame:
    """Fiziksel/ticari olarak imkânsız kayıtları eler.

    Kurallar Faz 2.1'de ölçülen gerçek dağılıma göre kalibre edilmiştir;
    birleşik eleme oranı ~%2,01'dir. Her kural ayrı sayılır ki hangi kuralın
    ne kadar elediği şeffaf olsun.
    """
    price_ok = frame["price"].between(MIN_REAL_PRICE_TL, MAX_REAL_PRICE_TL)
    year_ok = frame["model_year"].between(MIN_REAL_MODEL_YEAR, MAX_REAL_MODEL_YEAR)
    km_ok = frame["km"].between(0, MAX_REAL_KM)
    identity_ok = frame["brand"].notna() & frame["model"].notna()
    second_hand_ok = frame["is_second_hand"]

    report.rule_breakdown = {
        "price_out_of_range": int((~price_ok & frame["price"].notna()).sum()),
        "price_missing": int(frame["price"].isna().sum()),
        "model_year_out_of_range": int((~year_ok & frame["model_year"].notna()).sum()),
        "km_out_of_range": int((~km_ok & frame["km"].notna()).sum()),
        "identity_missing": int((~identity_ok).sum()),
        "not_second_hand": int((~second_hand_ok).sum()),
    }

    keep = price_ok & year_ok & km_ok & identity_ok & second_hand_ok
    cleaned = frame.loc[keep]
    report.rule_violations_removed = int((~keep).sum())

    logger.info(
        "İş kuralları: %d satır çıkarıldı (%.2f%%) | ayrıntı: %s",
        report.rule_violations_removed,
        100.0 * report.rule_violations_removed / max(report.input_rows, 1),
        report.rule_breakdown,
    )
    return cleaned


def _peer_bounds(
    frame: pd.DataFrame, keys: list[str], multiplier: float
) -> tuple[pd.Series, pd.Series, pd.Series]:
    """Gruplama anahtarları için log-fiyat medyan ± k·IQR sınırlarını üretir."""
    log_price = np.log(frame["price"])
    stats = pd.DataFrame(
        {
            "median": log_price.groupby([frame[k] for k in keys]).median(),
            "q1": log_price.groupby([frame[k] for k in keys]).quantile(0.25),
            "q3": log_price.groupby([frame[k] for k in keys]).quantile(0.75),
            "size": log_price.groupby([frame[k] for k in keys]).size(),
        }
    )
    iqr = (stats["q3"] - stats["q1"]).clip(lower=0.05)
    stats["lower"] = stats["median"] - multiplier * iqr
    stats["upper"] = stats["median"] + multiplier * iqr

    row_keys = pd.MultiIndex.from_frame(frame[keys]) if len(keys) > 1 else pd.Index(frame[keys[0]])
    aligned = stats.reindex(row_keys)

    def _column(name: str) -> pd.Series:
        return pd.Series(aligned[name].to_numpy(), index=frame.index, dtype=float)

    return _column("lower"), _column("upper"), _column("size")


def apply_peer_iqr_filter(
    frame: pd.DataFrame,
    report: AdapterReport,
    *,
    multiplier: float = 2.5,
    min_group_size: int = 8,
) -> pd.DataFrame:
    """Emsal grubuna göre uçuk fiyatlı ilanları ayıklar (OPSİYONEL).

    **Varsayılan olarak çalışmaz.** Faz 2.1 ölçümünde bu filtre gerçek veride
    yalnızca %0,97 oranında satır eliyor; yani iş kurallarının (~%2,01) yarısı
    kadar bile etkili değil. Eşikler sentetik veri için tasarlanmıştı; gerçek
    piyasada fiyat dağılımı marka-model-yıl grupları içinde bile çok geniş
    olduğundan filtre neredeyse hiçbir kaydı "uçuk" bulmuyor. Etkisi ölçüm
    gürültüsünün altında kaldığı için maliyeti (ek karmaşıklık, gerçek lüks
    ilanlarını eleme riski) faydasını aşıyor.

    Yine de mekanizma korunur: mevsimsellik analizi veya ileride daha dar bir
    segment için filtre açıkça istenebilir.
    """
    if frame.empty:
        return frame

    log_price = np.log(frame["price"])
    levels = [["brand", "model", "model_year"], ["brand", "model"], ["brand"]]

    keep = pd.Series(False, index=frame.index)
    unresolved = pd.Series(True, index=frame.index)

    for keys in levels:
        if not unresolved.any():
            break

        lower, upper, size = _peer_bounds(frame, keys, multiplier)
        decidable = unresolved & (size >= min_group_size)
        if decidable.any():
            within = log_price.between(lower, upper)
            keep = keep | (decidable & within)
            unresolved = unresolved & ~decidable

    # Hiçbir seviyede yeterli emsal bulunamadıysa kayıt iş kurallarından
    # geçtiği için korunur.
    keep = keep | unresolved

    report.peer_iqr_removed = int((~keep).sum())
    logger.info(
        "Emsal IQR filtresi: %d satır çıkarıldı (%.2f%%)",
        report.peer_iqr_removed,
        100.0 * report.peer_iqr_removed / max(report.input_rows, 1),
    )
    return frame.loc[keep]


# ---------------------------------------------------------------------------
# Ana giriş noktası
# ---------------------------------------------------------------------------
def adapt_tubitak_frame(
    raw: pd.DataFrame,
    *,
    enable_peer_iqr: bool = ENABLE_PEER_IQR_DEFAULT,
) -> tuple[pd.DataFrame, AdapterReport]:
    """Ham TÜBİTAK verisini temizlenmiş proje şemasına dönüştürür.

    Args:
        raw: ``arac_veriseti.csv`` içeriği (Türkçe sütun adlarıyla).
        enable_peer_iqr: Emsal IQR filtresi uygulansın mı? Gerçek veride
            %0,97 eleme oranıyla etkisiz kaldığı için varsayılan **False**.

    Returns:
        (temizlenmiş DataFrame, AdapterReport)

    Sıralama önemlidir: tekrarlar iş kurallarından ÖNCE ayıklanır, böylece
    aynı hatalı kaydın N kopyası N kez sayılmaz ve eleme oranları gerçek
    kayıt sayısını yansıtır.
    """
    report = AdapterReport(input_rows=len(raw))

    # Tekrar eleme HAM satır üzerinde yapılır: iki ilan tüm kaynak sütunlarıyla
    # (ilçe, tarih dahil) birebir aynıysa yeniden yayımlanmış demektir. Yalnızca
    # modele giren sütunlara bakmak, farklı ilanları yanlışlıkla "tekrar" sayar.
    deduplicated = raw.drop_duplicates(keep="first")
    report.duplicates_removed = report.input_rows - len(deduplicated)
    logger.info(
        "Tam tekrar filtresi: %d satır çıkarıldı (%.2f%%)",
        report.duplicates_removed,
        100.0 * report.duplicates_removed / max(report.input_rows, 1),
    )

    mapped = map_columns(deduplicated)
    # Model metni geçici olarak taşınır: MotorHacmi kurtarması bu sütuna
    # ihtiyaç duyar, ancak model girdisi olarak kullanılmaz.
    mapped["Model"] = deduplicated["Model"].astype("string").to_numpy()

    mapped = apply_business_rules(mapped, report)
    mapped = recover_engine_cc(mapped, report)

    if enable_peer_iqr:
        mapped = apply_peer_iqr_filter(mapped, report)
    else:
        logger.info("Emsal IQR filtresi kapalı (varsayılan): devre dışı bırakıldı.")

    report.equipment_missing = int(mapped["equipment"].isna().sum())

    # Kapı sayısı eksikse kasa tipiyle tutarlı bir varsayım yapılabilir, fakat
    # bu bir iş kuralıdır; istatistiksel doldurma değildir. Hesaplanan
    # "kapı yok" bilgisi yerine NaN bırakıp pipeline imputer'ına devretmek
    # daha güvenli olduğundan dönüşüm yapılmaz.
    mapped = mapped.drop(columns=["Model", "is_second_hand"])

    mapped = add_real_engineered_features(mapped)
    mapped = mapped.reset_index(drop=True)

    report.output_rows = len(mapped)
    logger.info(
        "Uyarlama tamamlandı: %d -> %d satır (toplam %.2f%% çıkarıldı)",
        report.input_rows,
        report.output_rows,
        report.total_removed_pct,
    )
    return mapped, report


def load_real_dataset(
    *, enable_peer_iqr: bool = ENABLE_PEER_IQR_DEFAULT
) -> tuple[pd.DataFrame, AdapterReport]:
    """Ham CSV'yi okur ve uyarlanmış veri setini döndürür."""
    return adapt_tubitak_frame(load_tubitak_raw(), enable_peer_iqr=enable_peer_iqr)


# ---------------------------------------------------------------------------
# Ön işleme pipeline'ı
# ---------------------------------------------------------------------------
def build_real_preprocessor(*, scale_numeric: bool = False) -> ColumnTransformer:
    """Gerçek veri şeması için sızıntısız ön işleme dönüştürücüsü.

    Faz 1'deki ``preprocessing.build_preprocessor`` ile aynı ilkeye uyar: tüm
    dönüştürücüler tek bir ``ColumnTransformer`` içinde kurulur ve ``fit``
    yalnızca eğitim katında çağrılır. Böylece medyan imputation, hedef kodlama
    ve ölçekleme istatistikleri test verisini hiçbir şekilde görmez.

    Ağaç tabanlı modeller (LightGBM) için ``scale_numeric=False`` yeterlidir;
    ölçekleme gereksiz hesaplama maliyeti yaratır.

    Args:
        scale_numeric: Sayısal sütunlar standardize edilsin mi? Doğrusal
            modeller için gerekir, ağaç modelleri için değil.

    Returns:
        ``fit`` edilmeye hazır bir ``ColumnTransformer``.
    """
    numeric_steps: list[tuple[str, object]] = [
        ("imputer", SimpleImputer(strategy="median")),
    ]
    if scale_numeric:
        numeric_steps.append(("scaler", StandardScaler()))

    numeric_pipeline = Pipeline(numeric_steps)

    low_cardinality_pipeline = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="constant", fill_value="Bilinmiyor")),
            (
                "onehot",
                # handle_unknown="ignore": çıkarımda eğitimde görülmemiş bir
                # kategori gelirse hata yerine sıfır vektörü üretilir.
                OneHotEncoder(handle_unknown="ignore", sparse_output=False, dtype=np.float64),
            ),
        ]
    )

    # TargetEncoder hedef değişkeni kullanır; bu yüzden yalnızca eğitim
    # katında fit edilmelidir. Pipeline bunu garanti eder.
    high_cardinality_pipeline = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="constant", fill_value="Bilinmiyor")),
            (
                "target_encoder",
                TargetEncoder(
                    target_type="continuous",
                    smooth="auto",
                    cv=5,
                    shuffle=True,
                    random_state=42,
                ),
            ),
        ]
    )

    return ColumnTransformer(
        transformers=[
            ("num", numeric_pipeline, REAL_MODEL_NUMERIC_FEATURES),
            ("cat_low", low_cardinality_pipeline, REAL_LOW_CARDINALITY_FEATURES),
            ("cat_high", high_cardinality_pipeline, REAL_HIGH_CARDINALITY_FEATURES),
        ],
        remainder="drop",
        verbose_feature_names_out=False,
    )


def split_feature_target(frame: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series]:
    """Özellik matrisini hedef değişkenden ayırır.

    Hedef ham fiyattır (log değil): metrikler TL cinsinden raporlanacak, bu
    yüzden model ve değerlendirme aynı ölçekte kalır.
    """
    features = prepare_features(frame)
    target = frame["price"].astype(float)
    return features, target


def prepare_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Model girdisi olacak özellik matrisini hazırlar.

    Girdi, ``add_real_engineered_features`` uygulanmış bir DataFrame ya da
    tek bir aracın ham özelliklerini taşıyan sözlükten kurulmuş bir çerçeve
    olabilir. Dönen matris, sütun sırası ve tipleri bakımından eğitimdekiyle
    birebir aynıdır; API katmanı da bu fonksiyonu çağırır.
    """
    required = REAL_MODEL_NUMERIC_FEATURES + REAL_CATEGORICAL_FEATURES
    missing = [column for column in required if column not in frame.columns]
    if missing:
        raise KeyError(f"Veri setinde eksik sütunlar: {missing}")

    features = frame[required].copy()

    # sklearn dönüştürücüleri pandas'ın nullable "string" tipindeki pd.NA
    # değerini anlayamaz (`boolean value of NA is ambiguous`). Kategorik
    # sütunlar object tipine, eksikler np.nan'a çevrilir; imputer'lar bu
    # gösterimi bekler.
    for column in REAL_CATEGORICAL_FEATURES:
        features[column] = features[column].astype(object).where(features[column].notna(), np.nan)

    return features
