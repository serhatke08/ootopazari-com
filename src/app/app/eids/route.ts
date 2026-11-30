import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Universal-link hedefi.
 * iOS Safari: custom scheme ile uygulamaya dön.
 * Uygulama içi WebView (OtoPazariWebView): intent:// ATMA — Android
 * “Web sayfası mevcut değil” gösterir; Flutter zaten /app/eids’i yakalar.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const sp = url.searchParams;
  const ok =
    sp.get("ok") === "1" ||
    sp.get("eids") === "ok" ||
    sp.get("eids") === "1";
  const yetkiKodu = (sp.get("yetkiKodu") || "").trim();
  const durum = (sp.get("durum") || "").trim();
  const listingId = (sp.get("listingId") || "").trim();
  const state = (sp.get("state") || "").trim();
  const kullaniciKodu = (sp.get("kullaniciKodu") || "").trim();
  const apiHata = (sp.get("apiHata") || "").trim();

  const deepScheme =
    process.env.EIDS_APP_DEEP_LINK_SCHEME?.trim() || "otopazari://eids/result";
  const q = new URLSearchParams();
  if (yetkiKodu) q.set("yetkiKodu", yetkiKodu);
  if (durum) q.set("durum", durum);
  if (state) q.set("state", state);
  q.set("ok", ok ? "1" : "0");
  if (listingId) q.set("listingId", listingId);
  if (kullaniciKodu) q.set("kullaniciKodu", kullaniciKodu);
  if (apiHata) q.set("apiHata", apiHata);
  const qs = q.toString();
  const sep = deepScheme.includes("?") ? "&" : "?";
  const deepHref = `${deepScheme}${sep}${qs}`;

  const intentHref = `intent://eids/result?${qs}#Intent;scheme=otopazari;package=com.partridge.otomobile;end`;

  const ua = (req.headers.get("user-agent") || "").toLowerCase();
  const inAppWebView = ua.includes("otopazariwebview");

  const alreadyLinked =
    durum === "eids_already_linked" || apiHata === "eids_already_linked";
  const title = ok
    ? "Doğrulama tamamlandı"
    : alreadyLinked
      ? "e-Devlet başka hesapta"
      : "Doğrulama sonucu";
  const message = ok
    ? inAppWebView
      ? "E-Devlet doğrulaması alındı. Uygulamaya aktarılıyor…"
      : "E-Devlet doğrulaması alındı. Uygulamaya dönülüyor…"
    : alreadyLinked
      ? "Bu e-Devlet başka bir Oto Pazarı hesabına tanımlı. Uygulamayı açıp bu hesaba taşıyabilir veya eski hesaba girebilirsin."
      : "Doğrulama tamamlanamadı veya iptal edildi. Uygulamadan tekrar deneyebilirsiniz.";

  const iconSrc = "/branding/edevlet_icon.png";

  // WebView: otomatik intent/custom-scheme YOK (ERR_UNKNOWN_URL_SCHEME).
  const bootScript = inAppWebView
    ? ""
    : `<script>
(function(){
  var ua = navigator.userAgent || "";
  var isAndroid = /Android/i.test(ua);
  var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var deep = ${JSON.stringify(deepHref)};
  var intent = ${JSON.stringify(intentHref)};
  var tries = 0;
  function openApp() {
    if (isAndroid) {
      location.replace(intent);
      return;
    }
    tries += 1;
    try { location.href = deep; } catch (e) {}
  }
  function boot() {
    openApp();
    if (isIOS || !isAndroid) {
      setTimeout(openApp, 400);
      setTimeout(function(){ if (tries < 3) openApp(); }, 1200);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  document.addEventListener("click", function(ev){
    var n = ev.target;
    if (n && n.nodeType === 3) n = n.parentElement;
    var el = n && n.closest ? n.closest("#openApp") : null;
    if (el) {
      ev.preventDefault();
      tries = 0;
      openApp();
    }
  }, true);
})();
</script>`;

  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <meta name="robots" content="noindex,nofollow"/>
  <title>${title}</title>
  <style>
    body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#18181b;line-height:1.45}
    .brand{display:flex;align-items:center;gap:.65rem;margin-bottom:.75rem}
    .brand img{width:36px;height:36px;object-fit:contain}
    h1{font-size:1.25rem;margin:0 0 .75rem}
    a.btn{display:inline-flex;align-items:center;justify-content:center;gap:.55rem;margin-top:1.25rem;background:#c62828;color:#fff;font-weight:800;text-decoration:none;padding:.85rem 1.15rem;border-radius:.65rem;box-shadow:0 2px 8px rgba(198,40,40,.35)}
    a.btn img{width:22px;height:22px;object-fit:contain;background:#fff;border-radius:4px;padding:2px}
    a.secondary{display:inline-block;margin-top:.75rem;color:#52525b;font-size:.9rem}
  </style>
  ${bootScript}
</head>
<body>
  <div class="brand">
    <img src="${iconSrc}" alt="e-Devlet" width="36" height="36"/>
    <strong>e-Devlet</strong>
  </div>
  <h1>${title}</h1>
  <p>${message}</p>
  ${
    inAppWebView
      ? `<p>Bu ekran kendiliğinden kapanacak. Kapanmazsa sol üstten geri dön.</p>`
      : `<p>Safari “Oto Pazarı’nda açılsın mı?” derse <strong>Aç</strong>’a bas. Açılmazsa aşağıdaki kırmızı butona bas.</p>
  <p>
    <a class="btn" id="openApp" href="${deepHref.replace(/"/g, "&quot;")}">
      <img src="${iconSrc}" alt="" width="22" height="22"/>
      e-Devlet · Uygulamaya dön
    </a>
  </p>
  <p><a class="secondary" href="/">Web ana sayfa</a></p>`
  }
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
