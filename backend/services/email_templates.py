"""Doğrulama e-postası: CID gömülü logolu HTML + düz metin yedeği.

MIME yapısı::

    multipart/related
      ├── multipart/alternative
      │     ├── text/plain      → düz metin yedeği (istemci HTML göstermezse)
      │     └── text/html       → tasarım (logo <img src="cid:aracdeger_logo">)
      └── image/png             → logo-dark.png, Content-ID: <aracdeger_logo>

Logo **CID (Content-ID) ile gömülür**: e-postanın içine eklenen görseldir,
dış URL değildir. Böylece localhost'ta veya internet dışı bir ortamda da
Gmail/Outlook görseli gösterebilir; hiçbir adres "kırık görsel" olmaz.

Bu modül yalnızca mesajı **kurar**; gönderim işi ``email_sender`` içindedir.
Testler de aynı yapıyı doğrudan inceleyebilir.
"""

from __future__ import annotations

from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formatdate, make_msgid
from pathlib import Path

# Konu ve gönderen adı ürün kararıdır; tek yerde durur.
EMAIL_SUBJECT = "Araç Değer – E-posta Doğrulama Kodunuz"
FROM_NAME = "Araç Değer"
LOGO_CID = "aracdeger_logo"
LOGO_FILENAME = "logo-dark.png"

# Logo, frontend varlıklarındaki gece teması sürümüyle **aynı dosyadır**
# (koyu lacivert bant üzerinde beyaz "Araç" + turuncu "Değer" okunur).
LOGO_PATH = (
    Path(__file__).resolve().parents[2] / "frontend" / "src" / "assets" / "logo-dark.png"
)

# Koyu lacivert üst bant ve kurumsal renkler.
_NAVY = "#0B1220"
_BRAND = "#D97706"
_INK = "#0F172A"
_INK_MUTED = "#475569"
_BORDER = "#E2E8F0"
_GROUND = "#F1F5F9"


def _html_body(code: str, ttl_minutes: int, logo_available: bool) -> str:
    """HTML gövdeyi kurar. Tablo tabanlı düzen: Outlook/Gmail uyumlu."""
    logo_html = (
        f'<img src="cid:{LOGO_CID}" width="220" height="73" alt="Araç Değer" '
        'style="display:block;margin:0 auto;border:0;outline:none;text-decoration:none;'
        'width:220px;height:auto;max-width:100%;">'
        if logo_available
        else '<span style="font-size:24px;font-weight:700;color:#ffffff;letter-spacing:-0.5px;">'
        'Araç Değer</span>'
    )
    return f"""<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{EMAIL_SUBJECT}</title>
</head>
<body style="margin:0;padding:0;background:{_GROUND};
  font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:{_INK};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
         style="background:{_GROUND};padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"
               style="width:100%;max-width:560px;background:#ffffff;border:1px solid {_BORDER};
                      border-radius:8px;overflow:hidden;">
          <!-- Üst bant: koyu lacivert + ortada gömülü (CID) logo -->
          <tr>
            <td align="center" bgcolor="{_NAVY}"
                style="background:{_NAVY};padding:28px 24px;text-align:center;">
              {logo_html}
            </td>
          </tr>
          <!-- Gövde -->
          <tr>
            <td style="padding:32px 32px 8px 32px;">
              <h1 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;font-weight:700;color:{_INK};">
                Merhaba,
              </h1>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:{_INK_MUTED};">
                Araç Değer hesabınızı doğrulamak için aşağıdaki kodu kullanın.
              </p>
              <!-- Kod kutusu: belirgin çerçeve + büyük puntolu 6 hane -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" bgcolor="{_GROUND}"
                      style="background:{_GROUND};border:1px solid {_BORDER};border-radius:8px;
                             padding:22px 12px;">
                    <span style="display:inline-block;font-family:'Consolas','Courier New',monospace;
                                 font-size:36px;line-height:1;font-weight:700;letter-spacing:10px;
                                 color:{_INK};mso-line-height-rule:exactly;">{code}</span>
                  </td>
                </tr>
              </table>
              <p style="margin:20px 0 0 0;font-size:15px;line-height:1.6;color:{_INK_MUTED};">
                Bu kod <strong style="color:{_INK};">{ttl_minutes} dakika</strong> geçerlidir ve
                yalnızca bir kez kullanılabilir.
              </p>
            </td>
          </tr>
          <!-- Güvenlik notu -->
          <tr>
            <td style="padding:20px 32px 32px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="border-top:1px solid {_BORDER};padding-top:16px;
                             font-size:12px;line-height:1.6;color:{_INK_MUTED};">
                    Bu kodu kimseyle paylaşmayın. Araç Değer ekibi sizden hiçbir zaman
                    doğrulama kodu veya şifre istemez. Bu e-postayı siz istemediyseniz
                    dikkate almayın; kod geçersiz sayılacaktır.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0 0;font-size:12px;line-height:1.5;color:{_INK_MUTED};">
          © 2026 Araç Değer · Bu e-posta otomatik gönderilmiştir, yanıtlamayın.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>"""


def _plain_body(code: str, ttl_minutes: int) -> str:
    """Düz metin yedeği: HTML göstermeyen istemciler için."""
    return (
        "Merhaba,\n\n"
        "Araç Değer hesabınızı doğrulamak için aşağıdaki kodu kullanın:\n\n"
        f"    {code}\n\n"
        f"Bu kod {ttl_minutes} dakika geçerlidir ve yalnızca bir kez kullanılabilir.\n\n"
        "Bu kodu kimseyle paylaşmayın. Araç Değer ekibi sizden hiçbir zaman\n"
        "doğrulama kodu veya şifre istemez. Bu e-postayı siz istemediyseniz\n"
        "dikkate almayın; kod geçersiz sayılacaktır.\n\n"
        "— Araç Değer\n"
    )


def build_verification_email(
    *,
    to_email: str,
    code: str,
    sender_address: str,
    ttl_minutes: int = 10,
    logo_path: Path | None = None,
) -> MIMEMultipart:
    """Doğrulama e-postasını (multipart/related + alternative + CID logo) kurar.

    Args:
        to_email: Alıcı adresi.
        code: 6 haneli doğrulama kodu (düz metin; yalnızca gövdeye yazılır).
        sender_address: ``SMTP_USER`` — gönderen adres.
        ttl_minutes: Kodun geçerlilik süresi (gövdede yazılır).
        logo_path: Gömülecek logo dosyası; verilmezse varsayılan ``logo-dark.png``.

    Returns:
        Gönderime hazır ``multipart/related`` mesaj. Logo dosyası yoksa bile
        geçerli bir e-posta döner (bantta metin marka adı görünür).
    """
    path = logo_path if logo_path is not None else LOGO_PATH
    logo_bytes: bytes | None = None
    try:
        logo_bytes = path.read_bytes()
    except OSError:
        logo_bytes = None

    root = MIMEMultipart("related")
    root["Subject"] = EMAIL_SUBJECT
    root["From"] = f"{FROM_NAME} <{sender_address}>"
    root["To"] = to_email
    root["Date"] = formatdate(localtime=True)
    root["Message-ID"] = make_msgid(domain="aracdeger.local")

    alternative = MIMEMultipart("alternative")
    alternative.attach(MIMEText(_plain_body(code, ttl_minutes), "plain", "utf-8"))
    alternative.attach(
        MIMEText(
            _html_body(code, ttl_minutes, logo_available=bool(logo_bytes)),
            "html",
            "utf-8",
        )
    )
    root.attach(alternative)

    if logo_bytes:
        image = MIMEImage(logo_bytes, "png")
        image.add_header("Content-ID", f"<{LOGO_CID}>")
        image.add_header("Content-Disposition", "inline", filename=LOGO_FILENAME)
        root.attach(image)

    return root
