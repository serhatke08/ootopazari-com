import { NextResponse } from "next/server";
import { getEidsReturnUrl } from "@/lib/eids";

export const dynamic = "force-dynamic";

const COOKIE = "eids_pending_state";
const COOKIE_JS = "eids_pending_state_js";
const COOKIE_MAX_AGE = 20 * 60; // 20 dk

function applyStateCookies(res: NextResponse, state: string) {
  res.cookies.set(COOKIE, state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
  // JS okusun diye ayrı kopya — callback localStorage yoksa buradan alır.
  res.cookies.set(COOKIE_JS, state, {
    httpOnly: false,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
}

/**
 * App/web → bu sayfa state’i cookie + localStorage’a yazar → Bakanlık oturumu.
 * Anlık 302 Chrome bounce-tracking ile cookie’yi siliyor; HTML ara sayfa şart.
 *
 * GET /eids/go?state=...
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const state = url.searchParams.get("state")?.trim() ?? "";
  if (!state || state.length < 8) {
    return NextResponse.redirect(new URL("/", url.origin), 302);
  }

  const firmaKodu =
    process.env.EIDS_FIRMA_KODU?.trim() ||
    "728bd568-8fd8-4632-9207-83e0d6b0bb0f";
  const returnUrl = getEidsReturnUrl();
  const ministry = new URL("https://eids.ticaret.gov.tr/oturum");
  ministry.searchParams.set("firmaKodu", firmaKodu);
  ministry.searchParams.set("returnUrl", returnUrl);
  const ministryHref = ministry.toString();
  const payload = JSON.stringify({ state, ministryHref });
  const iconSrc = "/branding/edevlet_icon.png";

  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <meta name="robots" content="noindex,nofollow"/>
  <title>e-Devlet doğrulama</title>
  <style>
    body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#18181b;line-height:1.45}
    .brand{display:flex;align-items:center;gap:.65rem;margin-bottom:1rem}
    .brand img{width:40px;height:40px;object-fit:contain}
    .brand h1{font-size:1.25rem;margin:0}
    a.btn{display:inline-flex;align-items:center;justify-content:center;gap:.55rem;margin-top:1.25rem;background:#c62828;color:#fff;font-weight:800;text-decoration:none;padding:.85rem 1.15rem;border-radius:.65rem;box-shadow:0 2px 8px rgba(198,40,40,.35)}
    a.btn img{width:22px;height:22px;object-fit:contain;background:#fff;border-radius:4px;padding:2px}
    p.muted{color:#52525b;font-size:.9rem}
  </style>
  <script>
(function(){
  var p = ${payload};
  try { localStorage.setItem("eids_pending_state", p.state); } catch (e) {}
  try {
    document.cookie = "eids_pending_state_js=" + encodeURIComponent(p.state) +
      "; Max-Age=1200; Path=/; Secure; SameSite=Lax";
  } catch (e) {}
  function go(){ location.replace(p.ministryHref); }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function(){ setTimeout(go, 450); });
  } else {
    setTimeout(go, 450);
  }
})();
  </script>
</head>
<body>
  <div class="brand">
    <img src="${iconSrc}" alt="e-Devlet" width="40" height="40"/>
    <h1>e-Devlet</h1>
  </div>
  <p>Kimliğini doğrulamak için resmi e-Devlet / Ticaret Bakanlığı sayfası açılacak. Girişten sonra bu ekranı kapatma; uygulamaya kendiliğinden döneceksin.</p>
  <p class="muted">Açılmazsa aşağıdaki kırmızı e-Devlet butonuna bas.</p>
  <p>
    <a class="btn" href="${ministryHref.replace(/"/g, "&quot;")}">
      <img src="${iconSrc}" alt="" width="22" height="22"/>
      e-Devlet’i aç
    </a>
  </p>
</body>
</html>`;

  const res = new NextResponse(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
  applyStateCookies(res, state);
  return res;
}
