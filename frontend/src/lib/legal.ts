// Yasal metinler (KVKK, Gizlilik, Kullanım Koşulları).
//
// Tek kaynak: `LegalModal` bu içerikleri gösterir; kayıt formu ve galeri
// başvurusu aynı belgelere bağlantı verir. Metinler başlık + paragraf
// listesidir; zengin biçim gerekmez.

export type LegalDocKey = 'kvkk' | 'gizlilik' | 'kosullar'

export interface LegalSection {
  heading: string
  paragraphs: string[]
}

export interface LegalDoc {
  title: string
  updated: string
  /** Modalın üstündeki tek satırlık özet. */
  summary: string
  sections: LegalSection[]
}

export const LEGAL_DOCS: Record<LegalDocKey, LegalDoc> = {
  kvkk: {
    title: 'KVKK Aydınlatma Metni',
    updated: 'Son güncelleme: Aralık 2026',
    summary:
      '6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında hangi verilerinizi, hangi amaçla ve hangi hukuki sebeple işlediğimizi açıklar.',
    sections: [
      {
        heading: '1. Veri Sorumlusu',
        paragraphs: [
          'Araç Değer platformu (“Platform”) tarafından işlenen kişisel verileriniz, 6698 sayılı Kişisel Verilerin Korunması Kanunu (“KVKK”) kapsamında veri sorumlusu sıfatıyla aşağıda açıklanan amaç ve hukuki sebeplerle işlenir.',
        ],
      },
      {
        heading: '2. İşlenen Kişisel Veriler',
        paragraphs: [
          'Hesap bilgileri: ad soyad, e-posta adresi, parola (yalnızca hash’lenmiş biçimde saklanır), isteğe bağlı telefon numarası.',
          'İlan ve galeri bilgileri: ilan başlığı, açıklama, araç künyesi (marka, model, yıl, kilometre, yakıt, vites, kasa, şehir), fiyat ve fotoğraflar; galeri başvurusunda ticari unvan, yetki belgesi numarası, vergi dairesi, vergi kimlik numarası ve iş yeri adresi.',
          'İşlem güvenliği verileri: oturum belirteci, doğrulama kodu kaydı (hash’lenmiş) ve değerleme geçmişi (marka, model, yıl, kilometre ve tahmin sonucu; ziyaretçilerde kullanıcı kimliği olmadan).',
        ],
      },
      {
        heading: '3. İşleme Amaçları',
        paragraphs: [
          'Hesabınızı oluşturmak ve güvenliğini sağlamak, e-posta adresinizi doğrulamak, ilanlarınızı yayımlamak ve yönetmek, değerleme hizmeti sunmak, galeri başvurularını değerlendirmek, platform güvenliğini ve kötüye kullanımı önlemek ile yasal yükümlülüklerimizi yerine getirmek.',
        ],
      },
      {
        heading: '4. Hukuki Sebepler',
        paragraphs: [
          'KVKK m.5/2-c uyarınca sözleşmenin kurulması veya ifasıyla doğrudan ilgili olması, m.5/2-ç uyarınca hukuki yükümlülüğün yerine getirilmesi ve m.5/2-f uyarınca meşru menfaat sebepleriyle; telefon numaranızın ilanlarda gösterilmesi gibi işlemeler ise yalnızca açık rızanızla yapılır. KVKK onay kutuları bu metnin okunup anlaşıldığını teyit eder.',
        ],
      },
      {
        heading: '5. Aktarım',
        paragraphs: [
          'Kişisel verileriniz, hizmetin sunulabilmesi için yalnızca e-posta gönderimi gibi teknik hizmet sağlayıcılarına, yasal zorunluluk hâlinde yetkili kamu kurumlarına KVKK’nın 8 ve 9. maddelerine uygun olarak aktarılabilir. İlanlarda satıcının e-posta adresi ve tam soyadı hiçbir koşulda gösterilmez.',
        ],
      },
      {
        heading: '6. Saklama ve Haklarınız',
        paragraphs: [
          'Verileriniz, ilgili mevzuatta öngörülen süreler ve işleme amacının gerektirdiği süre boyunca saklanır; sürenin sonunda silinir, yok edilir veya anonim hâle getirilir.',
          'KVKK m.11 uyarınca; kişisel verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, işleme amacına uygun kullanılıp kullanılmadığını öğrenme, eksik veya yanlış işlenmiş verilerin düzeltilmesini veya silinmesini isteme ve itiraz etme haklarına sahipsiniz. Talepleriniz için hesabınızdaki e-posta adresi üzerinden Platform yönetimine ulaşabilirsiniz.',
        ],
      },
      {
        heading: '7. Galeri Başvurusu Verileri',
        paragraphs: [
          'Onaylı galeri başvurusunda paylaştığınız ticari unvan, yetki belgesi numarası, vergi dairesi, vergi kimlik numarası ve iş yeri adresi, yalnızca başvurunun değerlendirilmesi ve onaylanması hâlinde galeri kimliğinizin doğrulanması amacıyla işlenir; başvuru ret hâlinde kanuni saklama süresinin sonunda silinir.',
        ],
      },
    ],
  },

  gizlilik: {
    title: 'Gizlilik Politikası',
    updated: 'Son güncelleme: Aralık 2026',
    summary:
      'Hangi bilgileri topladığımızı, bunları nasıl koruduğumuzu ve hangi bilgilerin diğer kullanıcılara göründüğünü sade dille açıklar.',
    sections: [
      {
        heading: '1. Toplanan Bilgiler',
        paragraphs: [
          'Hesap oluştururken e-posta adresi ve parola; isteğe bağlı olarak ad soyad ve telefon numarası verirsiniz. İlan yayımladığınızda araç bilgileri, fiyat, açıklama ve fotoğraflar; galeri başvurusunda ise kurumsal künye bilgileri toplanır.',
          'Değerleme talepleriniz, hizmetin geliştirilmesi için kimlik bilgisi içermeyen istatistik olarak saklanabilir.',
        ],
      },
      {
        heading: '2. Bilgilerin Görünürlüğü',
        paragraphs: [
          'İlanlarınızda adınızın yalnızca ilk adı ve soyadınızın ilk harfi görünür (örn. “Mehmet H.”). E-posta adresiniz ve tam soyadınız hiçbir koşulda paylaşılmaz.',
          'Telefon numaranız, “İlanlarımda telefon numaram üzerinden bana ulaşılmasına izin veriyorum” kutusunu işaretlediğiniz sürece ilanlarınızda görünür; izni dilediğiniz an kapatabilirsiniz.',
        ],
      },
      {
        heading: '3. Çerezler ve Yerel Depolama',
        paragraphs: [
          'Platform, oturumunuzu açık tutmak için tarayıcınızın yerel depolamasında (localStorage) bir oturum belirteci saklar. Tema tercihiniz ve açılış ekranı gibi arayüz ayarları da yalnızca tarayıcınızda tutulur. Üçüncü taraf reklam çerezleri kullanılmaz.',
        ],
      },
      {
        heading: '4. Güvenlik',
        paragraphs: [
          'Parolalar PBKDF2-HMAC-SHA256 ile tuzlanıp hash’lenerek saklanır; doğrulama kodları da düz metin olarak tutulmaz. Trafik, gizli anahtar ile imzalanmış oturum belirteçleriyle korunur. Buna rağmen internet üzerinden hiçbir aktarımın %100 güvenli olmadığını hatırlatırız.',
        ],
      },
      {
        heading: '5. Üçüncü Taraflar',
        paragraphs: [
          'Google ile giriş yapmayı seçtiğinizde Google hesabınızın temel kimlik bilgileri (ad, e-posta) Google tarafından doğrulanarak Platform’a iletilir. E-posta doğrulama kodları yalnızca kayıtlı e-posta adresinize gönderilir.',
        ],
      },
      {
        heading: '6. Silme ve Değişiklik',
        paragraphs: [
          'Hesabınızdaki bilgileri “Hesabım” sayfasından güncelleyebilir veya kaldırabilirsiniz. Hesabınızın ve verilerinizin silinmesini talep etmek için Platform yönetimine başvurabilirsiniz. Bu politika güncellendiğinde sayfanın üstündeki tarih değişir.',
        ],
      },
    ],
  },

  kosullar: {
    title: 'Kullanım Koşulları',
    updated: 'Son güncelleme: Aralık 2026',
    summary:
      'Araç Değer’i kullanırken uymanız gereken temel kurallar, hizmetin kapsamı ve sorumluluk sınırları.',
    sections: [
      {
        heading: '1. Hizmetin Kapsamı',
        paragraphs: [
          'Araç Değer; ikinci el araç fiyatına ilişkin istatistiksel bir değerleme, güven aralığı, açıklanabilir etken analizi ve 2026 gider özeti sunar. Değerlemeler yatırım, resmî ekspertiz veya alım-satım tavsiyesi değildir; nihai karar kullanıcıya aittir.',
        ],
      },
      {
        heading: '2. Üyelik ve Hesap Güvenliği',
        paragraphs: [
          'E-posta ile kayıt olan kullanıcılar e-posta adreslerini 6 haneli doğrulama koduyla onaylamalıdır. Parolanızın gizliliğinden siz sorumlusunuz. Gerçeğe aykırı bilgiyle hesap açmak, başkasının hesabını kullanmak veya doğrulama kodlarını paylaşmak yasaktır.',
        ],
      },
      {
        heading: '3. İlan Kuralları',
        paragraphs: [
          'Yayımladığınız ilanların doğruluğundan siz sorumlusunuz. Bireysel hesaplar aynı anda en fazla 3, onaylı galeri hesapları en fazla 30 aktif ilan yayımlayabilir. Yanıltıcı, kopyalanmış, hukuka aykırı veya başkasına ait fotoğraf içeren ilanlar yönetici tarafından kaldırılabilir.',
        ],
      },
      {
        heading: '4. Onaylı Galeri Statüsü',
        paragraphs: [
          'Onaylı galeri hesabı, yöneticinin galeri başvurusunu onaylamasıyla verilir. Galeri unvanı ve yetki belgesi bilgilerinin doğruluğundan başvuru sahibi sorumludur. Gerçeğe aykırı başvuru veya kötüye kullanım hâlinde galeri yetkisi geri alınabilir.',
        ],
      },
      {
        heading: '5. Fikri Mülkiyet ve İçerik',
        paragraphs: [
          'Platform’ın tasarımı, yazılımı ve değerleme modeli araç değerleme projesine aittir. Yüklediğiniz fotoğraf ve metinlerin yayımlanması için Platform’a sınırlı, devredilemez bir kullanım izni vermiş olursunuz; içeriğin sahipliği sizde kalır.',
        ],
      },
      {
        heading: '6. Sorumluluğun Sınırı',
        paragraphs: [
          'Platform, hizmetin kesintisiz veya hatasız çalışacağını garanti etmez. Model tahminleri geçmiş verilere dayanır; piyasa koşulları, aracın gerçek durumu ve ekspertiz sonuçları farklılık gösterebilir. Platform’un bu hizmetten doğan dolaylı zararlar için sorumluluğu, yürürlükteki hukukun izin verdiği ölçüde sınırlıdır.',
        ],
      },
      {
        heading: '7. Değişiklikler',
        paragraphs: [
          'Bu koşullar gerektiğinde güncellenebilir. Güncel metin her zaman bu sayfada yayımlanır; önemli değişikliklerde kayıtlı e-posta adresiniz üzerinden bilgilendirme yapılabilir. Koşulları kabul etmiyorsanız hesabınızı kullanmayı bırakabilirsiniz.',
        ],
      },
    ],
  },
}
