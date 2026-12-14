// İl listesi.
//
// Liste, değerleme modelinin eğitildiği veri setindeki illerle (`ml/config.py`
// → `CITIES`) birebir aynıdır. Yalnızca bu iller seçilebilir; böylece ilan
// şehri modele "bilinmeyen" bir kategori olarak gitmez ve tahmin ile ilan
// üzerindeki şehir tutarlı kalır.
//
// Sıra alfabetiktir (Türkçe sıralama: Ç, Ğ, İ, Ö, Ş, Ü harfleri kendi
// yerlerinde). Veri seti büyüdükçe liste genişletilebilir.

export const CITIES: string[] = [
  'Adana',
  'Ankara',
  'Antalya',
  'Bursa',
  'Denizli',
  'Eskişehir',
  'Gaziantep',
  'İstanbul',
  'İzmir',
  'Kayseri',
  'Kocaeli',
  'Konya',
  'Mersin',
  'Samsun',
  'Trabzon',
]
