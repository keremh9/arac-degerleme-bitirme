# Faz 2 — TÜBİTAK İkinci El Araç Veri Seti Keşifsel Veri Analizi Raporu

**Proje:** Makine Öğrenmesi Tabanlı Dinamik Araç Değerleme ve Piyasa Analiz Platformu
**Aşama:** Faz 2, Adım 2.1 — Gerçek Veri Entegrasyonu ve Şema İncelemesi
**Veri kaynağı:** `tambiyusuf/car-market-analysis-tubitak` (TÜBİTAK 2209-A kapsamında derlenmiş açık kaynak veri seti)
**Rapor tarihi:** 13.11.2026 13:03
**Analiz betiği:** `ml/eda_tubitak.py`

---

## 1. Yönetici Özeti

Bu rapor, Faz 1'de sentetik olarak üretilen ilan verisinin yerine kullanılması
planlanan gerçek piyasa verisinin modellemeye uygunluğunu değerlendirmektedir.
Analiz sonucunda ulaşılan temel bulgular şunlardır:

1. Veri seti **202.282 ilan** ve **25 sütun** içermekte olup,
   Faz 1'deki sentetik veri setine (6.000 satır) kıyasla yaklaşık 33 kat daha büyüktür.
   Bu ölçek, özellikle ağaç tabanlı modellerin (LightGBM, XGBoost) genelleme
   başarımını belirgin biçimde artıracak niteliktedir.
2. **Kritik eksiklik:** Projenin açıklanabilirlik katmanında merkezi rol oynayan
   *boyanan parça sayısı* (`painted_parts`) ve *değişen parça sayısı*
   (`changed_parts`) alanları veri setinde **hiçbir biçimde bulunmamaktadır**.
   Yalnızca üç kategorili `AgirHasarKaydi` sütunu mevcuttur.
3. Hedef değişken (fiyat) ham hâlde aşırı sağa çarpıktır
   (çarpıklık = 134,65); logaritmik dönüşüm sonrası çarpıklık
   0,20 düzeyine inmekte ve dağılım büyük ölçüde normalleşmektedir.
4. Sütunların büyük çoğunluğu mevcut şemayla doğrudan eşleşmekte, fakat
   kategorik alanların **kardinalitesi** (44 marka, 82 şehir, 19 renk) ve
   bazı yeni kategoriler (`Benzin&LPG`, `Bayiden`, `Pickup`) `ml/config.py`
   içindeki sabit listelerin güncellenmesini zorunlu kılmaktadır.

---

## 2. Veri Setinin Genel Yapısı

| Özellik | Değer |
|---|---|
| Satır sayısı | 202.282 |
| Sütun sayısı | 25 |
| Bellek kullanımı | 236,4 MB |
| Eksik hücre oranı (genel) | %0,80 |
| Tamamen dolu sütun sayısı | 3 |
| En az bir eksik içeren sütun | 22 |

### 2.1. Sütun Profili

| Sütun | Veri Tipi | Dolu | Eksik | Eksik % | Benzersiz | Örnek Değer |
|---|---|---|---|---|---|---|
| Fiyat | float64 | 202.281 | 1 | %0,00 | 8.240 | 1550000.0 |
| Sehir | object | 202.276 | 6 | %0,00 | 82 | İzmir |
| Ilce | object | 202.276 | 6 | %0,00 | 872 | Karabağlar |
| Tarih | object | 202.281 | 1 | %0,00 | 288 | 28 Kasım 2025 |
| Marka | object | 202.280 | 2 | %0,00 | 44 | Toyota |
| UstModel | object | 202.280 | 2 | %0,00 | 544 | Prius |
| Model | object | 202.030 | 252 | %0,12 | 675 | 1.8 |
| AltModel | object | 188.974 | 13.308 | %6,58 | 2.584 | XLi |
| Yil | float64 | 202.281 | 1 | %0,00 | 58 | 2021.0 |
| YakitTipi | object | 202.278 | 4 | %0,00 | 5 | Hibrit |
| Km | float64 | 202.276 | 6 | %0,00 | 14.695 | 112000.0 |
| Renk | object | 202.276 | 6 | %0,00 | 19 | Gri |
| Durum | object | 202.272 | 10 | %0,00 | 2 | İkinci El |
| Kasa | object | 201.876 | 406 | %0,20 | 9 | Hatchback |
| AgirHasarKaydi | object | 202.282 | 0 | %0,00 | 3 | Yok |
| Satici | object | 202.281 | 1 | %0,00 | 3 | Sahibinden |
| Vites | object | 202.250 | 32 | %0,02 | 2 | Otomatik |
| MotorHacmi | float64 | 196.081 | 6.201 | %3,07 | 406 | 1798.0 |
| MotorGucu | float64 | 197.485 | 4.797 | %2,37 | 298 | 50.0 |
| Cekis | object | 197.578 | 4.704 | %2,33 | 3 | Önden Çekişli |
| Takas | object | 202.282 | 0 | %0,00 | 3 | Hayır |
| Otv | float64 | 195.166 | 7.116 | %3,52 | 15 | 150.0 |
| Garanti | object | 202.281 | 1 | %0,00 | 2 | Hayır |
| KapiSayisi | float64 | 198.872 | 3.410 | %1,69 | 4 | 5.0 |
| Plaka | object | 202.282 | 0 | %0,00 | 2 | Yerli |


---

## 3. Hedef Değişken Analizi: Fiyat

### 3.1. Betimsel İstatistikler

| İstatistik | Değer (TL) |
|---|---|
| Geçerli gözlem | 202.281 |
| Eksik gözlem | 1 |
| Minimum | 1.500 |
| 1. çeyrek (Q1) | 420.000 |
| Medyan | 755.000 |
| Ortalama | 1.052.648 |
| 3. çeyrek (Q3) | 1.245.000 |
| 95. yüzdelik | 2.620.000 |
| 99. yüzdelik | 5.475.000 |
| Maksimum | 665.000.000 |
| Standart sapma | 3.393.006 |

### 3.2. Dağılım Biçimi ve Aykırı Değerler

Ham fiyat dağılımı **aşırı sağa çarpıktır**: çarpıklık = **134,65**,
basıklık = **22.707,60**. Değerlerin bu denli büyük olması,
dağılımın ağır kuyruklu olduğunu (heavy-tailed) ve ortalamanın güvenilmez bir merkez
ölçüsü hâline geldiğini göstermektedir.

Logaritmik dönüşüm sonrasında ise çarpıklık **0,20**,
basıklık **0,67** değerlerine gerilemektedir. Bu,
log-fiyat dağılımının normale yakın olduğu anlamına gelir ve modelleme aşamasında
**hedef değişkenin logaritması üzerinde çalışılmasını** istatistiksel olarak
gerekçelendirir. Nitekim çarpıklıktaki 134,45
birimlik düşüş, dönüşümün aykırı değerlerin model üzerindeki yıkıcı etkisini
büyük ölçüde giderdiğini ortaya koymaktadır.

Ortalama (1.052.648 TL) medyandan (755.000 TL)
belirgin biçimde yüksektir; bu fark sağ kuyruktaki uç değerlerin ortalamayı yukarı
çektiğini doğrulamaktadır. IQR (çeyrekler arası açıklık) yöntemine göre
**11.209 kayıt (%5,54)**
aykırı değer olarak işaretlenmiştir. Aykırı değer üst sınırı
2.482.500 TL olarak hesaplanmıştır.

> **Değerlendirme:** Tek başına IQR filtresi uygulamak, yüksek segmentteki
> (lüks/ticari) gerçek ilanları da eleyeceği için sakıncalıdır. Faz 1'de
> `preprocessing.py` içinde kurulan *emsal (peer-group) tabanlı* filtre yaklaşımı
> bu veri seti için de uygun düşmektedir.


---

## 4. Sayısal Özelliklerin Dağılımı

| Sütun | Dolu | Eksik % | Min | Medyan | Ortalama | Maks. | Std. Sapma | Sıfır | Aykırı % |
|---|---|---|---|---|---|---|---|---|---|
| Yil | 202.281 | %0,00 | 1.969,00 | 2.013,00 | 2.011,44 | 2.026,00 | 8,45 | 0 | %0,69 |
| Km | 202.276 | %0,00 | 0,00 | 194.500,00 | 202.899,75 | 99.999.999,00 | 588.298,54 | 95 | %0,75 |
| MotorHacmi | 196.081 | %3,07 | 658,00 | 1.499,00 | 1.556,34 | 6.417,00 | 400,53 | 0 | %15,29 |
| MotorGucu | 197.485 | %2,37 | 39,00 | 110,00 | 118,39 | 1.500,00 | 48,58 | 0 | %6,31 |
| Otv | 195.166 | %3,52 | 25,00 | 75,00 | 92,90 | 220,00 | 40,21 | 0 | %19,64 |
| KapiSayisi | 198.872 | %1,69 | 2,00 | 4,00 | 4,41 | 5,00 | 0,62 | 0 | %1,67 |

### 4.1. Öne Çıkan Bulgular

- **`Yil`** alanı 1.969
  ile 2.026
  arasında değişmekte; 1969 model araçlar dahi veri setinde yer almaktadır. Faz 1'de
  tanımlanan `MIN_MODEL_YEAR = REFERENCE_YEAR - 40` (1985) sınırı bu veri seti için
  **fazla dardır** ve geçerli klasik araç ilanlarını eleyecektir.
- **`Km`** alanında 117 kayıt
  1.000.000 km üzerindedir. Maksimum değerin fiziksel olarak imkânsız düzeyde
  olması (1e8 mertebesi), veri kazıma sürecinde alan kayması veya birim hatası
  yaşandığını düşündürmektedir. Faz 1'deki `MAX_KM = 700.000` sınırı korunmalıdır.
- **`MotorHacmi`** alanında eksik değer bulunmakta, ancak **sıfır değeri
  görülmemektedir**. Eksikliğin 2.021
  elektrikli ilanın büyük bölümüyle örtüşmesi, bu araçlarda motor hacminin
  kaynakta boş bırakıldığını göstermektedir. Dolayısıyla `preprocessing.py`
  içindeki `power_per_liter` türetmesinin **sıfır** durumunu değil, **eksik (NaN)**
  durumunu ele alacak biçimde uyarlanması gerekecektir.
- **`Otv`** alanı fiyatla doğrudan ilişkili bir vergi oranıdır. Modele özellik
  olarak eklenmesi **hedef sızıntısı (target leakage)** riski taşır; zira ÖTV
  oranı fiyatın belirleyicisi değil, fiyatın bir bileşenidir.


---

## 5. Kategorik Özelliklerin Dağılımı

### `Marka` — 44 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Renault | 30.233 | %14,95 |
| Volkswagen | 21.102 | %10,43 |
| Ford | 16.856 | %8,33 |
| Fiat | 16.286 | %8,05 |
| Opel | 15.971 | %7,90 |
| BMW | 12.226 | %6,04 |
| Hyundai | 10.114 | %5,00 |
| Toyota | 9.149 | %4,52 |
| Peugeot | 7.457 | %3,69 |
| Audi | 7.404 | %3,66 |
| Dacia | 7.197 | %3,56 |
| Mercedes - Benz | 7.064 | %3,49 |

*(33 kategori daha gösterilmedi.)*

### `YakitTipi` — 5 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Dizel | 82.981 | %41,02 |
| Benzin | 56.927 | %28,14 |
| Benzin&LPG | 56.230 | %27,80 |
| Hibrit | 4.119 | %2,04 |
| Elektrik | 2.021 | %1,00 |
| *(eksik)* | 4 | %0,00 |


### `Vites` — 2 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Manuel | 107.550 | %53,17 |
| Otomatik | 94.700 | %46,82 |
| *(eksik)* | 32 | %0,02 |


### `Kasa` — 9 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Sedan | 95.186 | %47,06 |
| Hatchback | 72.398 | %35,79 |
| SUV | 20.581 | %10,17 |
| Station Wagon | 5.219 | %2,58 |
| Coupe | 3.075 | %1,52 |
| MPV | 3.048 | %1,51 |
| Pickup | 2.162 | %1,07 |
| *(eksik)* | 406 | %0,20 |
| Cabrio | 135 | %0,07 |
| Roadster | 72 | %0,04 |


### `Renk` — 19 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Beyaz | 72.735 | %35,96 |
| Gri | 49.058 | %24,25 |
| Siyah | 25.942 | %12,82 |
| Mavi | 12.409 | %6,13 |
| Kırmızı | 10.506 | %5,19 |
| Füme | 9.246 | %4,57 |
| Lacivert | 5.344 | %2,64 |
| Yeşil | 4.085 | %2,02 |
| Bordo | 3.573 | %1,77 |
| Kahverengi | 2.422 | %1,20 |
| Bej | 2.127 | %1,05 |
| Turuncu | 1.198 | %0,59 |

*(8 kategori daha gösterilmedi.)*

### `Sehir` — 82 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| İstanbul | 39.441 | %19,50 |
| Ankara | 20.812 | %10,29 |
| İzmir | 10.979 | %5,43 |
| Bursa | 8.411 | %4,16 |
| Antalya | 7.893 | %3,90 |
| Konya | 7.344 | %3,63 |
| Kocaeli | 6.063 | %3,00 |
| Gaziantep | 5.875 | %2,90 |
| Adana | 5.227 | %2,58 |
| Kayseri | 5.215 | %2,58 |
| Mersin | 4.113 | %2,03 |
| Samsun | 3.632 | %1,80 |

*(71 kategori daha gösterilmedi.)*

### `Satici` — 3 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Sahibinden | 121.908 | %60,27 |
| Galeriden | 79.103 | %39,11 |
| Bayiden | 1.270 | %0,63 |
| *(eksik)* | 1 | %0,00 |


### `Durum` — 2 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| İkinci El | 202.159 | %99,94 |
| Sıfır | 113 | %0,06 |
| *(eksik)* | 10 | %0,00 |


### `AgirHasarKaydi` — 3 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Yok | 98.472 | %48,68 |
| Belirtilmemiş | 96.985 | %47,95 |
| Var | 6.825 | %3,37 |


### `Cekis` — 3 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Önden Çekişli | 165.701 | %81,92 |
| Arkadan İtişli | 17.490 | %8,65 |
| 4x4 | 14.387 | %7,11 |
| *(eksik)* | 4.704 | %2,33 |


### `Garanti` — 2 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Hayır | 193.002 | %95,41 |
| Evet | 9.279 | %4,59 |
| *(eksik)* | 1 | %0,00 |


### `Takas` — 3 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Evet | 87.352 | %43,18 |
| Belirtilmemiş | 73.530 | %36,35 |
| Hayır | 41.400 | %20,47 |


### `Plaka` — 2 benzersiz değer

| Değer | Frekans | Oran |
|---|---|---|
| Yerli | 202.225 | %99,97 |
| Yabancı | 57 | %0,03 |


---

## 6. Ekspertiz Alanları: Boya ve Değişen Parça İncelemesi

Faz 1 tasarımında araç değerlemesinin en güçlü açıklayıcılarından ikisi
`painted_parts` (boyanan parça sayısı) ve `changed_parts` (değişen parça sayısı)
olarak belirlenmiştir. Söz konusu alanlar, ikinci el piyasasında fiyat kırıcı
etkisi en yüksek ekspertiz göstergeleridir.

### 6.1. Bulgu

Anahtar sözcük taraması (`boya`, `değişen`, `parça`, `lokal`, `tramer`, `hasar`)
sonucunda eşleşen sütunlar:

| Eşleşen Sütunlar |
|---|
| AgirHasarKaydi |

| Kontrol | Sonuç |
|---|---|
| Boya bilgisi mevcut mu? | **Hayır** |
| Değişen parça bilgisi mevcut mu? | **Hayır** |

### 6.2. Değerlendirme

Veri setinde boyanan veya değişen parça sayısını ifade eden **hiçbir sütun
bulunmamaktadır**. Tek hasar göstergesi, üç kategorili `AgirHasarKaydi`
alanıdır:

- `Yok`: 98.472 kayıt
- `Belirtilmemiş`: 96.985 kayıt
- `Var`: 6.825 kayıt

Bu yapı, Faz 1'deki 0–20 aralığında değişen sürekli `painted_parts` değişkeninin
sağladığı bilgi zenginliğini **karşılamamaktadır**. Ayrıca kayıtların yaklaşık
yarısının `Belirtilmemiş` olması, bu alanın bile güvenilirliğini sınırlamaktadır.

> **Karar gerektiren nokta:** Bu eksiklik, üç seçenekten birini zorunlu kılar:
> (a) ekspertiz özellikleri modelden çıkarılıp şema sadeleştirilir,
> (b) `AgirHasarKaydi` ikili değişkene dönüştürülerek kısmi temsil sağlanır,
> (c) harici bir kaynaktan (Tramer/ekspertiz API'si) parça bazlı veri tamamlanır.
> Mevcut veri setiyle en pragmatik yol **(b)** seçeneğidir; ancak bu durumda
> SHAP açıklamalarında hasar etkisinin çözünürlüğü düşecektir.


---

## 7. Veri Kalitesi Kontrolleri

### 7.1. Tekrarlanan Kayıtlar

Veri setinde **329 tam tekrar**
(%0,16) tespit edilmiştir. Bu kayıtlar,
aynı ilanın farklı zamanlarda yeniden yayımlanmasından kaynaklanmaktadır ve
`preprocessing.py` içindeki `drop_duplicates` adımıyla ayıklanacaktır.

### 7.2. Sayısal Biçim Tutarlılığı

| Kontrol | Sonuç |
|---|---|
| `Fiyat` veri tipi | `float64` |
| `Fiyat` tam sayı mı? | Evet |
| `Fiyat` çözümlenemeyen değer | 0 |
| Sıfır veya negatif fiyat | 0 |
| `Km` veri tipi | `float64` |
| `Km` tam sayı mı? | Evet |
| `Km` ondalıklı satır sayısı | 0 |

Fiyat ve kilometre alanları sayısal olarak temiz biçimde saklanmaktadır; binlik
ayraç veya para birimi simgesi kaynaklı bir kirlilik **bulunmamaktadır**. Bu,
veri entegrasyonunu kolaylaştıran olumlu bir bulgudur.

### 7.3. İlan Tarihi Alanı

| Kontrol | Sonuç |
|---|---|
| Sütun mevcut mu? | Evet |
| Çözümlenen tarih | 202.281 |
| Çözülemeyen tarih | 1 |
| Çözümleme oranı | %100,00 |
| Tarih aralığı | 2025-03-01 00:00:00 — 2026-03-26 00:00:00 |
| Kapsanan ay sayısı | 13 |

Tarih alanı, Türkçe ay adları içerdiğinden standart `pd.to_datetime` ile
çözülememektedir; bu raporda özel bir eşleme kullanılmıştır. Kayıtlar
**Mart 2025 — Mart 2026**
aralığını kapsamakta olup toplam **13 aya**
yayılmaktadır. Bu süre, mevsimsellik ve kısa vadeli piyasa trendi analizleri için
yeterlidir; ancak uzun vadeli değer kaybı eğilimlerini modellemek için sınırlıdır.

### 7.4. Faz 1 İş Kurallarının Gerçek Veriye Uygulanması

`preprocessing.py` içindeki sabit sınırlar sentetik veri için tasarlanmıştır. Bu
sınırlar gerçek veri setine uygulandığında ortaya çıkan tablo, kalibrasyon
ihtiyacını somutlaştırmaktadır:

| Kural | Sınır | İhlal Eden Kayıt | Oran |
|---|---|---|---|
| Alt fiyat sınırı | 150.000 TL | 3.361 | %1,66 |
| Üst fiyat sınırı | 12.000.000 TL | 385 | %0,19 |
| Minimum model yılı | 1985 | 365 | %0,18 |
| Maksimum kilometre | 700.000 km | 354 | %0,18 |

Kurallar **birleşik** olarak uygulandığında **4.285
kayıt (%2,12)** elenmekte, geriye
197.997 kayıt kalmaktadır.

> **Değerlendirme:** Eleme oranı kabul edilebilir düzeydedir ve kayıpların büyük
> bölümü gerçekten hatalı girişlerden kaynaklanmaktadır. Bununla birlikte
> **minimum model yılı sınırının 1985'ten daha eskiye çekilmesi** (ör. 1970)
> önerilir; zira klasik araç ilanları veri setinin doğal bir parçasıdır ve
> keyfi olarak dışlanmaları piyasa temsilini bozar.

### 7.5. Hazır Bölünmüş Dosyaların Tutarlılığı

| Küme | Satır | Sütun | Fiyat Medyanı (TL) | Yıl Ortalaması |
|---|---|---|---|---|
| TRAIN | 134.409 | 43 | 755.000 | 2.011,5 |
| VAL | 28.802 | 43 | 755.000 | 2.011,6 |
| TEST | 28.803 | 43 | 755.000 | 2.011,5 |

Bölünmüş dosyaların toplamı **192.014** satır olup
ham veri setinden **10.268 kayıt eksiktir**. Fark,
bölünme öncesinde uygulanan temizleme adımlarından kaynaklanmaktadır. Kümelerin
fiyat medyanları ve yıl ortalamaları birbirine yakındır; bu, bölünmenin dengeli
olduğunu göstermektedir. Bununla birlikte kaynak proje **kronolojik (zamana göre)**
bölme uyguladığını belirtmektedir; projemizde ise `train_test_split` ile rastgele
bölme kullanılmaktadır. Bu metodolojik fark, sonuçların karşılaştırılmasında
dikkate alınmalıdır.


---

## 8. Fiyat ile Sayısal Özellikler Arasındaki İlişki

Pearson korelasyon katsayıları (ham fiyat üzerinden):

| Özellik | Fiyat ile Korelasyon |
|---|---|
| MotorGucu | 0,270 |
| Yil | 0,175 |
| MotorHacmi | 0,140 |
| Otv | 0,126 |
| Km | -0,029 |

Korelasyon katsayıları, ham (logaritması alınmamış) fiyat üzerinden
hesaplandığı için aykırı değerlerden etkilenmektedir. Buna karşın **`Yil`**
değişkeninin pozitif, **`Km`** değişkeninin negatif yönde ilişki göstermesi
beklenen yöndedir ve veri setinin iç tutarlılığını doğrulamaktadır.


---

## 9. Marka Bazında Piyasa Yapısı

En fazla ilana sahip 15 marka:

| Marka | İlan Sayısı | Medyan Fiyat (TL) | Ortalama Fiyat (TL) |
|---|---|---|---|
| Renault | 30.233 | 610.000 | 743.026 |
| Volkswagen | 21.102 | 915.375 | 1.016.764 |
| Ford | 16.856 | 735.000 | 941.735 |
| Fiat | 16.286 | 430.000 | 539.467 |
| Opel | 15.971 | 550.000 | 619.563 |
| BMW | 12.226 | 1.659.000 | 2.091.938 |
| Hyundai | 10.114 | 575.000 | 661.712 |
| Toyota | 9.149 | 860.000 | 908.470 |
| Peugeot | 7.457 | 475.000 | 647.592 |
| Audi | 7.404 | 1.650.000 | 2.271.345 |
| Dacia | 7.197 | 990.000 | 966.360 |
| Mercedes - Benz | 7.064 | 1.725.000 | 2.343.241 |
| Honda | 6.041 | 922.000 | 1.019.184 |
| Skoda | 5.242 | 1.130.000 | 1.143.991 |
| Citroen | 5.112 | 645.000 | 733.750 |

Marka dağılımı belirgin biçimde dengesizdir; bu durum `TargetEncoder` ve
`OneHotEncoder` bileşenlerinin birlikte kullanılmasını (Faz 1'deki mevcut
yaklaşım) gerekçelendirmektedir.


---

## 10. Şema Eşleştirme Tablosu (`ml/config.py` ↔ TÜBİTAK Veri Seti)

### 10.1. Proje Şemasındaki Alanların Karşılıkları

| Proje Alanı (`config.py`) | Kaynak Sütun | Eşleşme Durumu | Doğrulama | Açıklama |
|---|---|---|---|---|
| price (hedef) | Fiyat | Birebir | ✓ | Ham fiyat aşırı sağa çarpık; log dönüşümü önerilir |
| model_year | Yil | Birebir | ✓ | Alt sınır iş kuralı gerçek veriye göre gevşetilmeli |
| km | Km | Birebir | ✓ | Uç değerler (1e8 km) temizlenmeli |
| engine_cc | MotorHacmi | Birebir | ✓ | Elektrikli araçlarda eksik (NaN); güç/hacim türetmesinde nötr değer atanmalı |
| engine_power_hp | MotorGucu | Birebir | ✓ | Birim HP varsayılıyor, doğrulanmalı |
| painted_parts | — (yok) | Eksik | ✗ | Kritik: boyanan parça sayısı hiçbir sütunda bulunmuyor |
| changed_parts | — (yok) | Eksik | ✗ | Kritik: değişen parça sayısı hiçbir sütunda bulunmuyor |
| damage_record | AgirHasarKaydi | Dönüşüm gerekli | ✓ | 3 kategori (Var/Yok/Belirtilmemiş) -> ikili (0/1); 'Belirtilmemiş' ayrı ele alınmalı |
| brand | Marka | Birebir (genişleme) | ✓ | 44 marka (config'de 18 tanımlı); config'de tanımsız: 'Alfa Romeo', 'BYD', 'Chery', 'Chevrolet' vb. (+23); veride hiç yok: 'Mercedes' |
| model | UstModel | Dönüşüm gerekli | ✓ | Asıl model adı UstModel'de; 'Model' sütunu motor/donanım, 'AltModel' donanım paketi taşıyor |
| fuel_type | YakitTipi | Birebir (genişleme) | ✓ | 5 yakıt tipi (config'de 4 tanımlı); config'de tanımsız: 'Benzin&LPG' |
| transmission | Vites | Birebir (daralma) | ✓ | 2 vites tipi (config'de 3 tanımlı); veride hiç yok: 'Yarı Otomatik' |
| body_type | Kasa | Birebir (genişleme) | ✓ | 9 kasa tipi (config'de 6 tanımlı); config'de tanımsız: 'Cabrio', 'Pickup', 'Roadster' |
| color | Renk | Birebir (genişleme) | ✓ | 19 renk (config'de 8 tanımlı); config'de tanımsız: 'Altın', 'Bej', 'Bordo', 'Diğer' vb. (+8); veride hiç yok: 'Gümüş' |
| city | Sehir | Birebir (genişleme) | ✓ | 82 şehir (config'de 15 tanımlı); config'de tanımsız: 'Adıyaman', 'Afyonkarahisar', 'Aksaray', 'Amasya' vb. (+63) |
| seller_type | Satici | Birebir (genişleme) | ✓ | 3 satıcı tipi (config'de 2 tanımlı); config'de tanımsız: 'Bayiden', 'Galeriden'; veride hiç yok: 'Galeri' |

### 10.2. Eksik Özellikler

Proje şemasında tanımlı olup veri setinde **karşılığı bulunmayan** alanlar:

- `painted_parts`
- `changed_parts`

Bunlara ek olarak, eğitim sırasında türetilen `ENGINEERED_FEATURES`
(`vehicle_age`, `km_per_year`, `has_damage_record`, `power_per_liter`) ham veride bulunmaz ve
`add_engineered_features` fonksiyonu tarafından hesaplanır. Bu alanlar için
herhangi bir uyumsuzluk **söz konusu değildir**.

### 10.3. Fazla Sütunlar (Proje Şemasında Karşılığı Olmayanlar)

| Kaynak Sütun | Değerlendirme |
|---|---|
| Ilce | İlçe bilgisi; şehirle güçlü bağımlı, aday özellik |
| Tarih | İlan tarihi; mevsimsellik/enflasyon özellikleri için aday |
| AltModel | Donanım paketi; yüksek kardinalite, aday özellik |
| Model | Motor hacmi/donanım metni; UstModel ile karışıyor |
| Durum | Sıfır/İkinci El; sıfır araç yalnızca 113 kayıt |
| Cekis | Çekiş tipi; modele katkısı yüksek olabilir |
| Takas | Takas durumu; ilan özelliği, araç özelliği değil |
| Otv | ÖTV oranı; fiyatla doğrudan ilişkili, sızıntı riski taşır |
| Garanti | Garanti durumu; aday özellik |
| KapiSayisi | Kapı sayısı; kasa tipiyle kısmen örtüşür |
| Plaka | Yerli/Yabancı plaka; neredeyse sabit (202.225 / 57) |

### 10.4. Kardinalite Uyumsuzlukları

`config.py` içinde sabit listeler hâlinde tanımlanan kategori seviyeleri,
gerçek veri setiyle karşılaştırıldığında aşağıdaki farklar ortaya çıkmaktadır:

| Alan | `config.py` | TÜBİTAK Veri Seti | Durum |
|---|---|---|---|
| `brand` | 18 marka | 44 marka | Genişletilmeli |
| `model` | 20 model | 544 üst model | Genişletilmeli |
| `city` | 15 şehir | 82 şehir | Genişletilmeli |
| `color` | 8 renk | 19 renk | Genişletilmeli |
| `body_type` | 6 tip | 9 tip | Genişletilmeli |
| `fuel_type` | 4 tip | 5 tip | Genişletilmeli |
| `transmission` | 3 tip | 2 tip | Daraltılmalı |
| `seller_type` | 2 tip | 3 tip | Genişletilmeli |

> **Not:** `OneHotEncoder(handle_unknown="ignore")` ayarı sayesinde eğitimde
> görülmeyen kategoriler çıkarım sırasında hata üretmez; ancak sabit listelerin
> güncellenmemesi SHAP çıktılarında bilgi kaybına yol açar.


---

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
data/raw/tubitak/{train,val,test}.csv  # Kaynak projenin kronolojik bölmesi
data/raw/tubitak/*_final.csv            # Özellik mühendisliği uygulanmış küme

# Analizi çalıştırma
python -m ml.eda_tubitak

# Çıktı
reports/faz2_tubitak_eda_raporu.md
```

**Veri kaynağı atfı:** Bu veri seti TÜBİTAK 2209-A programı kapsamında
`tambiyusuf/car-market-analysis-tubitak` deposunda yayımlanmıştır ve kaynak
gösterilmesi koşuluyla akademik kullanıma açıktır.
