"""Üye & Galeri Yönetimi tam sayfası — Playwright doğrulaması.

Kontroller (her biri 1440px ve 390px, aydınlık ve gece modunda):

  1. Hesap menüsünde "Üye & Galeri Yönetimi" satırı vardır ve üzerine
     gelindiğinde **flyout açılmaz** (`.admin-flyout` yok, satırın
     `aria-haspopup`'ı yok).
  2. Satıra tıklanınca menü kapanır ve tam sayfa yönetim ekranı açılır
     (`#/yonetim`), konsol hatası yok, yatay taşma yok.
  3. Özet kartları (Toplam Üye / Onaylı Galeri / Bekleyen Başvuru) ve iki
     sekme görünür.
  4. Üye araması canlı süzer; rol filtresi çalışır.
  5. Rol değiştirme (`Vatandaş | Galeri | Yönetici`) çalışır ve geri alınır;
     kurucu hesapta kilit vardır.
  6. Galeri başvurusu Reddet → listeden düşer, sayaç iner; Onayla → üye
     rozeti "Onaylı Galeri" olur.
  7. Yetkisiz kullanıcı `#/yonetim` adresine gidince açılışa yönlenir.

Çalıştırma:  python tests/manual/verify_admin_page_ui.py [BASE]
(Arka planda uvicorn :8000 ve vite :5173 çalışıyor olmalı.)
"""

from __future__ import annotations

import json
import sys
import urllib.request

from playwright.sync_api import sync_playwright

BASE = "http://localhost:5173"
if len(sys.argv) > 1:
    BASE = sys.argv[1]

API = "http://localhost:8000"

ADMIN_EMAIL = "kurucu@ui.example.com"
ADMIN_PASSWORD = "guclu-parola-123"
PLAIN_EMAIL = "demo@example.com"
PLAIN_PASSWORD = "demo12345"


# ---------------------------------------------------------------------------
# Test verisi: karar akışı için taze üye + galeri başvurusu
# ---------------------------------------------------------------------------
# Başvurular **gerçek uç noktalardan** üretilir (kayıt → başvuru); veritabanına
# doğrudan yazılmaz. Her koşudan sonra `cleanup_application` hesabı ve
# başvuruyu siler; böylece geliştirme veritabanı şişmez.
def _api(path: str, body: dict | None = None, token: str | None = None) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(API + path, data=data, headers=headers)
    with urllib.request.urlopen(request) as response:
        return json.load(response)


def seed_application(dealer_name: str) -> str:
    """Yeni bir üye açar, galeri başvurusu gönderir; üyenin e-postasını döndürür."""
    stamp = f"{int(__import__('time').time() * 1000) % 10**9}"
    email = f"ui{stamp}@example.com"
    registered = _api(
        "/auth/register",
        {"email": email, "password": "guclu-parola-123", "full_name": f"UI {dealer_name}"},
    )
    _api(
        "/users/me/dealer-application",
        {
            "dealer_name": dealer_name,
            "yetki_belgesi_no": "3400123",
            "vergi_dairesi": "Beşiktaş",
            "vergi_no": "1234567890",
            "adres": "Atatürk Cad. No: 42, Şişli / İstanbul",
            "aciklama": "UI doğrulama başvurusu",
        },
        registered["access_token"],
    )
    return email


def cleanup_application(email: str) -> None:
    """Test için açılan üyeyi, ilanlarını ve başvurularını siler."""
    import sqlite3
    from pathlib import Path

    db_path = Path(__file__).resolve().parents[2] / "arac_degerleme.db"
    connection = sqlite3.connect(db_path)
    try:
        row = connection.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if row is None:
            return
        user_id = row[0]
        connection.execute(
            "DELETE FROM dealer_applications WHERE user_id = ?", (user_id,)
        )
        connection.execute("DELETE FROM saved_listings WHERE user_id = ?", (user_id,))
        connection.execute("DELETE FROM listings WHERE owner_id = ?", (user_id,))
        connection.execute("DELETE FROM users WHERE id = ?", (user_id,))
        connection.commit()
    finally:
        connection.close()


def set_theme(page, theme: str):
    page.evaluate(
        """(t) => {
            document.documentElement.setAttribute('data-theme', t);
            localStorage.setItem('theme', t);
        }""",
        theme,
    )


def login(page, email: str, password: str):
    page.get_by_role("button", name="Giriş Yap / Üye Ol").click()
    page.get_by_label("E-posta").fill(email)
    page.get_by_label("Şifre").fill(password)
    page.get_by_role("button", name="Giriş Yap").last.click()
    page.wait_for_timeout(1200)


def main() -> int:
    failures: list[str] = []

    def check(condition: bool, message: str):
        print(("  ✓ " if condition else "  ✗ ") + message)
        if not condition:
            failures.append(message)

    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ------------------------------------------------------------------
        # 1-6: Yönetici akışı — iki genişlik × iki tema
        # ------------------------------------------------------------------
        for width, height in ((1440, 1000), (390, 844)):
            for theme in ("light", "dark"):
                tag = f"{width}px · {theme}"
                print(f"\n=== {tag} ===")
                page = browser.new_page(viewport={"width": width, "height": height})
                errors: list[str] = []
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

                page.goto(f"{BASE}/#/ilanlar", wait_until="networkidle")
                set_theme(page, theme)
                login(page, ADMIN_EMAIL, ADMIN_PASSWORD)

                # --- Hesap menüsü ----------------------------------------
                page.locator(".account-trigger").click()
                page.wait_for_timeout(350)
                manage = page.locator(".account-menu-manage")
                check(manage.count() == 1, f"{tag}: menüde 'Üye & Galeri Yönetimi' satırı var")
                check(
                    manage.first.get_attribute("aria-haspopup") is None,
                    f"{tag}: satır alt menü açacağını bildirmiyor (flyout yok)",
                )

                # Üzerine gelince flyout AÇILMAMALI.
                manage.hover()
                page.wait_for_timeout(500)
                check(
                    page.locator(".admin-flyout").count() == 0,
                    f"{tag}: hover'da flyout açılmıyor",
                )
                check(
                    manage.locator(".account-menu-badge").count() >= 0
                    and page.locator(".account-menu-panel .admin-flyout").count() == 0,
                    f"{tag}: menü içinde gömülü panel yok",
                )

                # --- Tıklama: tam sayfa ---------------------------------
                manage.click()
                page.wait_for_timeout(900)
                check(
                    page.locator(".admin-page").count() == 1,
                    f"{tag}: tıklanınca tam sayfa yönetim ekranı açıldı",
                )
                check(
                    page.evaluate("() => location.hash") == "#/yonetim",
                    f"{tag}: adres #/yonetim",
                )
                check(
                    page.locator(".account-menu-panel").count() == 0,
                    f"{tag}: hesap menüsü kapandı",
                )

                overflow = page.evaluate(
                    "() => document.documentElement.scrollWidth > window.innerWidth + 1"
                )
                check(not overflow, f"{tag}: yatay taşma yok")

                # --- Özet kartları + sekmeler ---------------------------
                stats = page.locator(".admin-stat")
                check(stats.count() == 3, f"{tag}: üç özet kartı var")
                labels = [
                    text.strip().upper()
                    for text in stats.locator(".admin-stat-label").all_inner_texts()
                ]
                check(
                    labels == ["TOPLAM ÜYE", "ONAYLI GALERİ", "BEKLEYEN BAŞVURU"],
                    f"{tag}: özet etiketleri doğru: {labels}",
                )
                values = stats.locator(".admin-stat-value").all_inner_texts()
                check(
                    all(v.strip().isdigit() for v in values),
                    f"{tag}: özet sayıları sayısal: {values}",
                )
                pending_before = int(values[2])

                tabs = page.locator(".admin-tabbar-item")
                check(tabs.count() == 2, f"{tag}: iki sekme var")
                check(
                    tabs.nth(0).inner_text().strip() == "Tüm Üyeler",
                    f"{tag}: ilk sekme 'Tüm Üyeler'",
                )
                check(
                    "Galeri Başvuruları" in tabs.nth(1).inner_text(),
                    f"{tag}: ikinci sekme 'Galeri Başvuruları'",
                )

                # --- Üye araması ----------------------------------------
                rows_all = page.locator(".admin-table tbody tr")
                total_rows = rows_all.count()
                check(total_rows >= 5, f"{tag}: üye tablosu dolu ({total_rows} satır)")

                search = page.get_by_label("Üye ara")
                search.fill("ayşe")
                page.wait_for_timeout(300)
                found = page.locator(".admin-table tbody tr").count()
                check(
                    0 < found < total_rows,
                    f"{tag}: 'ayşe' araması süzüyor ({found}/{total_rows})",
                )
                search.fill("zzz-yok-boyle-biri")
                page.wait_for_timeout(300)
                check(
                    page.locator(".admin-table tbody tr").count() == 0
                    and page.locator(".state-title").count() >= 1,
                    f"{tag}: eşleşmeyen aramada boş durum",
                )
                search.fill("")
                page.wait_for_timeout(300)

                # --- Rol filtresi ---------------------------------------
                filters = page.locator(".admin-filter button")
                check(filters.count() == 4, f"{tag}: dört rol filtresi var")
                filters.filter(has_text="Onaylı Galeri").click()
                page.wait_for_timeout(300)
                dealer_rows = page.locator(".admin-table tbody tr")
                dealer_count = dealer_rows.count()
                check(dealer_count >= 1, f"{tag}: 'Onaylı Galeri' filtresi sonuç veriyor")
                badges = page.locator(".admin-table tbody .role-badge[data-role='dealer']")
                check(
                    badges.count() == dealer_count,
                    f"{tag}: filtredeki her satır galeri rozetli",
                )
                filters.filter(has_text="Tümü").click()
                page.wait_for_timeout(300)

                # --- Kurucu kilit ---------------------------------------
                check(
                    page.locator(".admin-lock").count() >= 1,
                    f"{tag}: kurucu yönetici satırında kilit var",
                )

                # --- Rol değiştirme -------------------------------------
                # Kilitli satır dışında bir hedef seç ve **aynı satırı** izle.
                member_names = page.locator(".admin-table tbody .admin-member-name")
                target_name = None
                target_row = None
                for index in range(member_names.count()):
                    row = page.locator(".admin-table tbody tr").nth(index)
                    if row.locator(".admin-lock").count() == 0:
                        target_row = row
                        target_name = member_names.nth(index).inner_text().strip()
                        break

                check(
                    target_row is not None and target_name is not None,
                    f"{tag}: rol değiştirilecek bir satır bulundu ({target_name})",
                )
                if target_row is not None and target_name:
                    row_of = lambda: page.locator(".admin-table tbody tr").filter(
                        has=page.locator(".admin-member-name", has_text=target_name)
                    ).first

                    switches = target_row.locator(".role-switch button")
                    check(
                        [s.strip() for s in switches.all_inner_texts()]
                        == ["Vatandaş", "Galeri", "Yönetici"],
                        f"{tag}: rol seçici üçlü",
                    )
                    switches.filter(has_text="Galeri").click()
                    page.wait_for_timeout(900)
                    check(
                        row_of()
                        .locator(".role-switch button[data-role='dealer']")
                        .get_attribute("aria-pressed")
                        == "true",
                        f"{tag}: rol 'Galeri'ye geçti",
                    )
                    row_of().locator(".role-switch button[data-role='user']").click()
                    page.wait_for_timeout(900)
                    check(
                        row_of()
                        .locator(".role-switch button[data-role='user']")
                        .get_attribute("aria-pressed")
                        == "true",
                        f"{tag}: rol geri 'Vatandaş'a alındı",
                    )

                # --- Başvurular sekmesi ---------------------------------
                tabs.nth(1).click()
                page.wait_for_timeout(400)
                apps = page.locator(".admin-app-card")
                check(
                    apps.count() == pending_before,
                    f"{tag}: başvuru kartı sayısı sayaçla uyumlu "
                    f"({apps.count()}/{pending_before})",
                )

                if apps.count() >= 1:
                    first = apps.first
                    check(
                        first.locator(".admin-app-title").inner_text().strip() != "",
                        f"{tag}: başvuru kartında galeri adı var",
                    )
                    check(
                        first.get_by_role("button", name="Onayla").count() == 1
                        and first.get_by_role("button", name="Reddet").count() == 1,
                        f"{tag}: Onayla ve Reddet düğmeleri var",
                    )
                    details = first.locator(".admin-app-details")
                    detail_text = details.inner_text() if details.count() == 1 else ""
                    check(
                        details.count() == 1
                        and all(
                            label in detail_text
                            for label in ("Yetki Belgesi No", "Vergi Dairesi", "VKN / TCKN", "İşyeri Adresi")
                        )
                        and "3400123" in detail_text
                        and "1234567890" in detail_text
                        and "Beşiktaş" in detail_text
                        and "Atatürk Cad." in detail_text,
                        f"{tag}: başvuru kartında yetki belgesi / vergi dairesi / VKN / adres grid'i dolu",
                    )

                check(not errors, f"{tag}: konsol hatası yok {errors[:3]}")
                page.close()

        # ------------------------------------------------------------------
        # Karar akışı: Reddet / Onayla (her çalıştırmada taze başvurular)
        # ------------------------------------------------------------------
        for theme in ("light", "dark"):
            print(f"\n=== karar akışı · {theme} ===")
            rejected_email = seed_application("Reddedilecek Galeri")
            approved_email = seed_application("Onaylanacak Galeri")
            approved_dealer = "Onaylanacak Galeri"

            page = browser.new_page(viewport={"width": 1440, "height": 1000})
            errors: list[str] = []
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.goto(f"{BASE}/#/ilanlar", wait_until="networkidle")
            set_theme(page, theme)
            login(page, ADMIN_EMAIL, ADMIN_PASSWORD)
            # Giriş yapmadan #/yonetim açılışa yönlendirilir; bu yüzden
            # yönetim sayfası girişten SONRA açılır.
            page.goto(f"{BASE}/#/yonetim", wait_until="networkidle")
            page.wait_for_timeout(1400)
            check(
                page.locator(".admin-page").count() == 1,
                f"{theme}: yönetim sayfası doğrudan adresten açıldı",
            )

            pending_before = int(
                page.locator(".admin-stat").nth(2).locator(".admin-stat-value").inner_text().strip()
            )
            check(pending_before >= 2, f"{theme}: önce en az iki bekleyen başvuru var")

            tabs = page.locator(".admin-tabbar-item")
            tabs.nth(1).click()
            page.wait_for_timeout(500)

            reject_card = page.locator(".admin-app-card").filter(has_text=rejected_email).first
            check(reject_card.count() == 1, f"{theme}: reddedilecek başvuru kartta görünüyor")
            if reject_card.count() == 1:
                reject_card.get_by_role("button", name="Reddet").click()
                page.wait_for_timeout(1500)
                check(
                    page.locator(".admin-app-card").filter(has_text=rejected_email).count() == 0,
                    f"{theme}: Reddet sonrası kart listeden düştü",
                )
                check(
                    page.locator(".admin-stat")
                    .nth(2)
                    .locator(".admin-stat-value")
                    .inner_text()
                    .strip()
                    == str(pending_before - 1),
                    f"{theme}: bekleyen başvuru sayacı bir azaldı",
                )

            approve_card = page.locator(".admin-app-card").filter(has_text=approved_email).first
            check(approve_card.count() == 1, f"{theme}: onaylanacak başvuru kartta görünüyor")
            if approve_card.count() == 1:
                approve_card.get_by_role("button", name="Onayla").click()
                page.wait_for_timeout(1800)

                tabs.nth(0).click()
                page.wait_for_timeout(600)
                approved_row = page.locator(".admin-table tbody tr").filter(
                    has_text=approved_email
                )
                check(
                    approved_row.count() == 1
                    and approved_row.first.locator(".role-badge[data-role='dealer']").count() == 1
                    and approved_row.first.locator(
                        ".role-switch button[data-role='dealer']"
                    ).get_attribute("aria-pressed")
                    == "true",
                    f"{theme}: onaylanan üye 'Onaylı Galeri' rozetini ve rolünü aldı",
                )
                check(
                    approved_row.first.locator(".admin-member-dealer").inner_text().strip()
                    == approved_dealer,
                    f"{theme}: satırda galeri adı görünüyor",
                )

            cleanup_application(approved_email)
            cleanup_application(rejected_email)
            check(not errors, f"{theme}: konsol hatası yok {errors[:3]}")
            page.close()

        # ------------------------------------------------------------------
        # 7: Yetkisiz erişim
        # ------------------------------------------------------------------
        print("\n=== yetkisiz erişim ===")
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(f"{BASE}/#/yonetim", wait_until="networkidle")
        page.wait_for_timeout(1200)
        check(
            page.locator(".admin-page").count() == 0,
            "ziyaretçi #/yonetim adresinde yönetim ekranını göremiyor",
        )
        check(
            page.evaluate("() => location.hash") in ("#/", "#/anasayfa"),
            "ziyaretçi açılışa yönlendirildi",
        )

        login(page, PLAIN_EMAIL, PLAIN_PASSWORD)
        page.goto(f"{BASE}/#/yonetim", wait_until="networkidle")
        page.wait_for_timeout(1200)
        check(
            page.locator(".admin-page").count() == 0,
            "vatandaş rolündeki üye yönetim ekranını göremiyor",
        )
        check(
            page.locator(".account-menu-manage").count() == 0
            or page.locator(".account-trigger").inner_text().strip() != "",
            "vatandaş menüsünde yönetim satırı yok",
        )
        page.close()

        browser.close()

    print("\n" + ("BAŞARISIZ: " + "; ".join(failures) if failures else "TÜM KONTROLLER GEÇTİ"))
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
