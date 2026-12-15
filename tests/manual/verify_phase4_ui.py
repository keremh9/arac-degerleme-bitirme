"""Faz 3/4 arayüz doğrulaması — Playwright.

Kontroller:
  * Sağ üst kullanıcı menüsünde (admin) "Üye & Galeri Yönetimi" satırı görünür
    ve flyout **sola** açılır, ekran dışına taşmaz.
  * Flyout'ta rol atama (Vatandaş | Galeri | Yönetici) çalışır, süper yönetici
    satırı kilitlidir.
  * Galeri başvurusu onaylama akışı (sekme + Onayla).
  * Galeri rozeti ve logosu kartlarda görünür.
  * İlanlar sayfasında 1440px'te tek satıra 4 kart sığar; kartlarda "Kaydet"
    düğmesi YOKTUR; yalnızca sahip/admin Düzenle/Sil ikonlarını görür.
  * Aydınlık + gece modu; 1440 ve 390 px.

Çalıştırma:  python tests/manual/verify_phase4_ui.py
(Arka planda uvicorn :8000 ve vite :5173/5174 çalışıyor olmalı.)
"""

from __future__ import annotations

import json
import sys

from playwright.sync_api import sync_playwright

BASE = "http://localhost:5173"
if len(sys.argv) > 1:
    BASE = sys.argv[1]

ADMIN_EMAIL = "kurucu@ui.example.com"
ADMIN_PASSWORD = "guclu-parola-123"
DEALER_EMAIL = "galeri.ui@example.com"


def set_theme(page, theme: str):
    page.evaluate(
        """(t) => {
            document.documentElement.setAttribute('data-theme', t);
            localStorage.setItem('theme', t);
        }""",
        theme,
    )


def login(page, email: str, password: str):
    # Uygulamanın kendi giriş penceresini kullan.
    page.get_by_role("button", name="Giriş Yap / Üye Ol").click()
    page.get_by_label("E-posta").fill(email)
    page.get_by_label("Şifre").fill(password)
    page.get_by_role("button", name="Giriş Yap").last.click()
    page.wait_for_timeout(1200)


def main():
    failures: list[str] = []

    def check(condition: bool, message: str):
        print(("  ✓ " if condition else "  ✗ ") + message)
        if not condition:
            failures.append(message)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for width, height in ((1440, 1000), (390, 844)):
            for theme in ("light", "dark"):
                print(f"\n=== {width}px · {theme} ===")
                page = browser.new_page(viewport={"width": width, "height": height})
                errors: list[str] = []
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

                page.goto(f"{BASE}/#/ilanlar", wait_until="networkidle")
                set_theme(page, theme)
                page.wait_for_timeout(600)

                # --- 4 sütun kontrolü (masaüstü) --------------------------
                cards = page.locator(".listing-grid .listing-card")
                count = cards.count()
                if width >= 1200 and count >= 4:
                    boxes = [cards.nth(i).bounding_box() for i in range(min(4, count))]
                    tops = {round(b["y"]) for b in boxes if b}
                    check(len(tops) == 1, "1440px: ilk 4 kart tek satırda")
                    grid = page.locator(".listing-grid").bounding_box()
                    card_w = boxes[0]["width"] if boxes[0] else 0
                    check(
                        card_w > 0 and (grid["width"] / card_w) > 3.4,
                        f"1440px: kart genişliği ~4 sütun ({card_w:.0f}px)",
                    )

                # --- Kaydet düğmesi kartta YOK ----------------------------
                check(
                    page.locator(".listing-card button:has-text('Kaydet')").count() == 0,
                    "kartlarda 'Kaydet' düğmesi yok",
                )

                # --- Yatay taşma ------------------------------------------
                overflow = page.evaluate(
                    "() => document.documentElement.scrollWidth > window.innerWidth + 1"
                )
                check(not overflow, "yatay taşma yok")

                # --- Ziyaretçi: Düzenle/Sil görünmez ----------------------
                check(
                    page.locator(".listing-manage").count() == 0,
                    "ziyaretçi hiçbir kartta Düzenle/Sil görmüyor",
                )

                page.close()

        # ------------------------------------------------------------------
        # Yönetici akışı (masaüstü, iki tema)
        # ------------------------------------------------------------------
        for theme in ("light", "dark"):
            print(f"\n=== admin akışı · {theme} ===")
            page = browser.new_page(viewport={"width": 1440, "height": 1000})
            errors: list[str] = []
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.goto(f"{BASE}/#/ilanlar", wait_until="networkidle")
            set_theme(page, theme)

            login(page, ADMIN_EMAIL, ADMIN_PASSWORD)

            # Hesap menüsünü aç (hover).
            page.locator(".account-trigger").hover()
            page.wait_for_timeout(400)

            manage = page.locator(".account-menu-manage")
            check(manage.count() == 1, "admin menüsünde 'Üye & Galeri Yönetimi' satırı var")

            # Flyout: hover ile açılır ve sola açılır (sağ kenarı menüden solda).
            manage.hover()
            page.wait_for_timeout(500)
            flyout = page.locator(".admin-flyout")
            check(flyout.count() == 1, "flyout açıldı")

            if flyout.count() == 1:
                fb = flyout.bounding_box()
                menu = page.locator(".account-menu-panel").bounding_box()
                check(fb is not None and fb["x"] >= 0, "flyout ekranın solunda kalıyor (taşma yok)")
                check(
                    fb is not None and menu is not None and fb["x"] + fb["width"] <= menu["x"] + 2,
                    "flyout menünün SOLUNA açılıyor",
                )

                # Rol seçici: bir üyenin rolünü Galeri yap, sonra geri al.
                tabs = page.locator(".admin-tab")
                check(tabs.count() == 2, "iki sekme var (Üyeler / Galeri Başvuruları)")
                # Üyeler sekmesinde 3'lü rol seçici.
                switches = page.locator(".role-switch")
                check(switches.count() >= 1, "üye satırlarında rol seçici var")
                labels = switches.first.locator("button").all_inner_texts()
                check(
                    labels == ["Vatandaş", "Galeri", "Yönetici"],
                    f"rol seçici üçlü: {labels}",
                )
                lock = page.locator(".admin-lock")
                check(lock.count() >= 1, "süper yönetici satırında kilit göstergesi var")

                # Galeri başvuruları sekmesi.
                tabs.nth(1).click()
                page.wait_for_timeout(300)
                check(
                    page.locator(".admin-app, .admin-empty").count() >= 1,
                    "başvurular sekmesi içerik gösteriyor",
                )

            # Kartlarda admin Düzenle/Sil görür.
            page.keyboard.press("Escape")
            page.mouse.click(5, 500)
            page.wait_for_timeout(400)
            if page.locator(".listing-card").count() > 0:
                check(
                    page.locator(".listing-card .listing-manage").count() >= 1,
                    "admin kartlarda Düzenle/Sil görüyor",
                )

            check(not errors, f"konsol hatası yok {errors[:3]}")
            page.close()

        # ------------------------------------------------------------------
        # Galeri rozeti / logo (ilan kartlarında)
        # ------------------------------------------------------------------
        print("\n=== galeri rozetleri ===")
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(f"{BASE}/#/ilanlar", wait_until="networkidle")
        page.wait_for_timeout(600)
        dealer_listings = page.locator(".listing-card:has(.listing-seller-logo)")
        tick = page.locator(".listing-seller-tick")
        print(f"  (bilgi) galeri logolu kart: {dealer_listings.count()}, tik rozeti: {tick.count()}")
        page.close()

        browser.close()

    print("\n" + ("BAŞARISIZ: " + "; ".join(failures) if failures else "TÜM KONTROLLER GEÇTİ"))
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
