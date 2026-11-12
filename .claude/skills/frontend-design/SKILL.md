---
name: frontend-design
description: Yapay zeka şablonu (AI slop) görünümünden uzak, kurumsal otomotiv ve finans veri analizi standartlarında arayüz geliştirme kuralları.
---

# Kurumsal ve Doğal Arayüz Tasarım Kuralları

Bu projede (Dinamik Araç Değerleme ve Piyasa Analiz Platformu) arayüz üretirken standart LLM şablonlarından kesinlikle kaçınılır.

## 1. Kesin Yasaklar (AI Slop Kara Listesi)
- **Renk Yasakları:** Mor, eflatun, indigo gradyanlar (g-gradient-to-r from-indigo-500 to-purple-600), neon parlamalar ve karanlık modda parlayan cam efektleri (glassmorphism) KULLANILMAZ.
- **Tipografi Yasakları:** Varsayılan Inter veya Roboto fontları kullanılmaz. Başlık ve arayüz için Plus Jakarta Sans veya Geist, fiyat, kilometre, RMSE ve SHAP değerleri gibi tüm sayısal veriler için mutlaka JetBrains Mono (tabular-nums) kullanılır.
- **Yerleşim Yasakları:** Her sayfayı birbirinin kopyası 3 sütunlu kartlara (Bento Grid) bölmek, gereksiz hero banner'lar koymak ve arayüz metinlerinde emoji kullanmak YASAKTIR.
- **İkonografi:** Yalnızca ince çizgili lucide-react ikonları kullanılır; renkli 3D illüstrasyonlar eklenmez.

## 2. Hedef Estetik: Yüksek Yoğunluklu Veri Platformu (AutoTrader / Bloomberg / Linear Tarzı)
- **Zemin ve Yüzeyler:** Göz yormayan sıcak kırık beyaz/taş grisi zemin (#F8F9FA), keskin 1px çerçeveli (#E2E8F0) mat beyaz paneller (#FFFFFF) ve derin koyu arduvaz (#0F172A) ana tipografi.
- **Vurgu Rengi:** Tek bir otoriter ana vurgu rengi (örneğin Derin Kobalt #1D4ED8 veya Yarış Yeşili #065F46). Pozitif fiyat etkisi (SHAP artışı) için zümrüt yeşili (#059669), negatif değer kaybı için kiremit kırmızısı (#DC2626) kullanılır.
- **Bileşen Yapısı:** Araç değerleme ekranı sol tarafta kompakt teknik spesifikasyon formu, sağ tarafta ise anlık piyasa değerleme bandı (Alt Sınır - Tahmin - Üst Sınır), emsal ilan tablosu ve yatay SHAP şelale (waterfall) grafiği olacak şekilde bölünmüş çalışma alanı (split workspace) düzeninde kurulur.
