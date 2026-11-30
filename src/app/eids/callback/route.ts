import { NextResponse } from "next/server";
import {
  buildEidsAppRedirectUrl,
  buildEidsWebRedirectPath,
  eidsDurumIsSuccess,
  getEidsReturnUrl,
  type EidsSessionRow,
} from "@/lib/eids";
import {
  callEidsAracYetki,
  callGetKullaniciKodu,
  firstGsmNo,
  gsmFromAuthMetadata,
  gsmFromCallbackQuery,
  normalizePlakaNo,
} from "@/lib/eids-ministry";
import {
  bindEidsKullaniciToProfile,
  persistProfileGsm,
} from "@/lib/eids-bind";
import { getSiteOrigin } from "@/lib/site-url";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

function firstParam(sp: URLSearchParams, keys: string[]): string {
  for (const k of keys) {
    const v = sp.get(k)?.trim();
    if (v) return v;
  }
  return "";
}

function htmlBridgePage(opts: {
  title: string;
  message: string;
  deepHref: string;
  autoRedirect?: boolean;
}): NextResponse {
  const auto = opts.autoRedirect
    ? `<script>setTimeout(function(){location.href=${JSON.stringify(opts.deepHref)};},400);</script>`
    : "";
  const body = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${opts.title}</title>
  <style>
    body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#18181b;line-height:1.45}
    .brand{display:flex;align-items:center;gap:.55rem;margin-bottom:.75rem}
    .brand img{width:32px;height:32px;object-fit:contain}
    a.btn{display:inline-flex;align-items:center;gap:.5rem;margin-top:1.25rem;background:#c62828;color:#fff;font-weight:800;text-decoration:none;padding:.85rem 1.1rem;border-radius:.65rem}
    a.btn img{width:20px;height:20px;object-fit:contain;background:#fff;border-radius:4px;padding:2px}
    a.secondary{display:inline-block;margin-top:.75rem;color:#065f46;font-size:.9rem}
  </style>
  ${auto}
</head>
<body>
  <div class="brand"><img src="/branding/edevlet_icon.png" alt="e-Devlet"/><strong>e-Devlet</strong></div>
  <h1>${opts.title}</h1>
  <p>${opts.message}</p>
  <p><a class="btn" href="${opts.deepHref}"><img src="/branding/edevlet_icon.png" alt=""/>e-Devlet · Uygulamaya dön</a></p>
  <p><a class="secondary" href="/">Web ana sayfa</a></p>
</body>
</html>`;
  return new NextResponse(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function appErrorDeepLink(params: {
  state?: string;
  yetkiKodu?: string;
  durum?: string;
  listingId?: string | null;
  reason: string;
}): string {
  return buildEidsAppRedirectUrl({
    yetkiKodu: params.yetkiKodu || "missing",
    durum: params.durum || params.reason,
    state: params.state || "none",
    listingId: params.listingId,
    ok: false,
  });
}

function htmlStateRecoveryPage(opts: {
  yetkiKodu: string;
  durum: string;
}): NextResponse {
  const payload = JSON.stringify({
    yetkiKodu: opts.yetkiKodu,
    durum: opts.durum,
  });
  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <meta name="robots" content="noindex,nofollow"/>
  <title>Doğrulama tamamlanıyor</title>
  <style>
    body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#18181b;line-height:1.45}
    .brand{display:flex;align-items:center;gap:.55rem;margin-bottom:.75rem}
    .brand img{width:32px;height:32px;object-fit:contain}
    a.btn{display:inline-flex;align-items:center;gap:.5rem;margin-top:1.25rem;background:#c62828;color:#fff;font-weight:800;text-decoration:none;padding:.85rem 1.1rem;border-radius:.65rem}
    a.btn img{width:20px;height:20px;object-fit:contain;background:#fff;border-radius:4px;padding:2px}
  </style>
  <script>
(function(){
  var p = ${payload};
  var stored = "";
  try { stored = localStorage.getItem("eids_pending_state") || ""; } catch (e) {}
  if (!stored) {
    var m = document.cookie.match(/(?:^|; )eids_pending_state_js=([^;]*)/);
    if (m && m[1]) {
      try { stored = decodeURIComponent(m[1]); } catch (e) { stored = m[1]; }
    }
  }
  var q = new URLSearchParams(location.search);
  if (p.yetkiKodu && !q.get("yetkiKodu")) q.set("yetkiKodu", p.yetkiKodu);
  if (p.durum && !q.get("durum")) q.set("durum", p.durum);
  q.set("recovered", "1");
  if (stored) {
    q.set("state", stored);
    location.replace(location.pathname + "?" + q.toString());
    return;
  }
  q.set("state", "none");
  q.set("ok", "0");
  if (!q.get("durum")) q.set("durum", "session_not_found");
  location.replace("/app/eids?" + q.toString());
})();
  </script>
</head>
<body>
  <div class="brand"><img src="/branding/edevlet_icon.png" alt="e-Devlet"/><strong>e-Devlet</strong></div>
  <h1>Doğrulama tamamlanıyor</h1>
  <p>e-Devlet sonucu uygulamaya aktarılıyor. Bu sayfayı kapatma.</p>
  <p><a class="btn" href="/app/eids?ok=0&amp;state=none&amp;durum=session_not_found"><img src="/branding/edevlet_icon.png" alt=""/>e-Devlet · Uygulamaya dön</a></p>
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

function htmlErrorPage(
  title: string,
  message: string,
  app?: {
    state?: string;
    yetkiKodu?: string;
    durum?: string;
    listingId?: string | null;
    reason: string;
  }
): NextResponse {
  if (app) {
    return htmlBridgePage({
      title,
      message: `${message} Uygulamaya dönüp tekrar deneyin.`,
      deepHref: appErrorDeepLink(app),
      autoRedirect: true,
    });
  }
  const body = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${title}</title>
  <style>
    body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#18181b}
    a{color:#065f46}
  </style>
</head>
<body>
  <h1>${title}</h1>
  <p>${message}</p>
  <p><a href="otopazari://eids/result?ok=0&durum=error">Uygulamaya dön</a></p>
  <p><a href="/">Web ana sayfa</a></p>
</body>
</html>`;
  return new NextResponse(body, {
    status: 400,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

type AdminClient = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;

/**
 * yetkiKodu 2 dk geçerli — callback içinde hemen GetKullaniciKodu + mümkünse Araç API.
 */
async function completeMinistryApis(
  admin: AdminClient,
  session: EidsSessionRow,
  yetkiKodu: string
): Promise<{
  kullaniciOk: boolean;
  aracOk: boolean;
  kullaniciKodu: string | null;
  kullaniciHata: string | null;
}> {
  const { data: profile } = await admin
    .from("profiles")
    .select("id, phone, eids_kullanici_kodu")
    .eq("id", session.user_id)
    .maybeSingle();

  let kullaniciKodu =
    (profile as { eids_kullanici_kodu?: string | null } | null)
      ?.eids_kullanici_kodu ?? null;
  let kullaniciOk = Boolean(kullaniciKodu);
  let kullaniciHata: string | null = null;
  let kullaniciAd: string | null = null;
  let kullaniciSoyad: string | null = null;
  let pendingTransferKodu: string | null = null;

  if (kullaniciKodu) {
    const alreadyGsm = firstGsmNo(
      (profile as { phone?: string | null } | null)?.phone,
      gsmFromCallbackQuery(session.callback_query)
    );
    if (alreadyGsm) {
      await persistProfileGsm(admin, session.user_id, alreadyGsm, {
        stealIfTaken: true,
      });
    }
  }

  if (!kullaniciKodu) {
    let gsmNo = firstGsmNo(
      (profile as { phone?: string | null } | null)?.phone,
      gsmFromCallbackQuery(session.callback_query)
    );
    if (!gsmNo) {
      try {
        const { data: authData } = await admin.auth.admin.getUserById(
          session.user_id
        );
        gsmNo = firstGsmNo(
          authData.user?.phone,
          gsmFromAuthMetadata(authData.user?.user_metadata)
        );
      } catch {
        /* metadata yoksa devam */
      }
    }
    if (gsmNo) {
      await persistProfileGsm(admin, session.user_id, gsmNo);
    }
    try {
      const kk = await callGetKullaniciKodu({
        yetkiKodu,
        gsmNo,
      });
      kullaniciOk = kk.ok;
      kullaniciKodu = kk.kullaniciKodu ?? null;
      kullaniciAd = kk.ad ?? null;
      kullaniciSoyad = kk.soyad ?? null;
      kullaniciHata =
        kk.hataMesaji ||
        kk.hataKodu ||
        (kk.ok ? null : `http_${kk.httpStatus}`);

      if (kk.ok && kk.kullaniciKodu) {
        const bound = await bindEidsKullaniciToProfile(admin, {
          userId: session.user_id,
          kullaniciKodu: kk.kullaniciKodu,
          ad: kk.ad ?? null,
          soyad: kk.soyad ?? null,
        });
        if (bound.ok) {
          kullaniciOk = true;
          kullaniciKodu = kk.kullaniciKodu;
          kullaniciAd = kk.ad ?? null;
          kullaniciSoyad = kk.soyad ?? null;
          kullaniciHata = null;
          if (gsmNo) {
            await persistProfileGsm(admin, session.user_id, gsmNo, {
              stealIfTaken: true,
            });
          }
        } else {
          kullaniciOk = false;
          kullaniciHata = bound.error;
          kullaniciAd = kk.ad ?? null;
          kullaniciSoyad = kk.soyad ?? null;
          if (bound.error === "eids_already_linked") {
            pendingTransferKodu = kk.kullaniciKodu;
          }
          kullaniciKodu = null;
        }
      }
    } catch (e) {
      kullaniciHata =
        e instanceof Error ? e.message : "kullanici_kodu_failed";
    }
  }

  let aracOk = false;
  let aracStatus: number | null = null;
  let aracErrors: string[] | null = null;
  let aracData: Record<string, unknown> | null = null;

  if (kullaniciKodu && session.listing_id) {
    const { data: listing } = await admin
      .from("listings")
      .select("id, vehicle_plate, listing_number")
      .eq("id", session.listing_id)
      .maybeSingle();

    const plakaNo = normalizePlakaNo(
      (listing as { vehicle_plate?: string | null } | null)?.vehicle_plate
    );
    const ilanNo =
      (listing as { listing_number?: number | string | null } | null)
        ?.listing_number != null
        ? String(
            (listing as { listing_number?: number | string | null })
              .listing_number
          )
        : session.listing_id;

    if (plakaNo) {
      try {
        const arac = await callEidsAracYetki({
          kullaniciKodu,
          plakaNo,
          ilanNo,
        });
        aracOk = arac.ok;
        aracStatus = arac.statusCode ?? arac.httpStatus;
        aracErrors = arac.errors ?? null;
        aracData = (arac.data as Record<string, unknown> | null) ?? null;

        if (arac.ok && arac.data) {
          await admin
            .from("listings")
            .update({
              eids_verified_at: new Date().toISOString(),
              eids_marka_adi: arac.data.markaAdi ?? null,
              eids_ticari_adi: arac.data.ticariAdi ?? null,
              eids_model_yili: arac.data.modelYili ?? null,
              eids_ilan_suresi: arac.data.ilanSuresi ?? null,
              eids_status: "verified",
              eids_errors: null,
            })
            .eq("id", session.listing_id);
        } else {
          await admin
            .from("listings")
            .update({
              eids_status: "failed",
              eids_errors: arac.errors ?? ["arac_yetki_failed"],
            })
            .eq("id", session.listing_id);
        }
      } catch (e) {
        aracErrors = [
          e instanceof Error ? e.message : "arac_yetki_failed",
        ];
        await admin
          .from("listings")
          .update({
            eids_status: "failed",
            eids_errors: aracErrors,
          })
          .eq("id", session.listing_id);
      }
    } else {
      aracErrors = ["plaka_missing"];
    }
  }

  await admin
    .from("eids_verification_sessions")
    .update({
      kullanici_kodu: kullaniciKodu || pendingTransferKodu,
      kullanici_ad: kullaniciAd,
      kullanici_soyad: kullaniciSoyad,
      kullanici_hata: kullaniciHata,
      arac_status_code: aracStatus,
      arac_errors: aracErrors,
      arac_data: aracData,
    })
    .eq("id", session.id);

  return {
    kullaniciOk,
    aracOk,
    kullaniciKodu,
    kullaniciHata,
  };
}

/**
 * EİDS Return URL (Bakanlık callback).
 * GET ?yetkiKodu=&durum=&state=
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const sp = url.searchParams;

  const yetkiKodu = firstParam(sp, [
    "yetkiKodu",
    "yetki_kodu",
    "YetkiKodu",
    "yetkikodu",
  ]);
  const durum = firstParam(sp, ["durum", "Durum", "status", "Status"]);
  let state = firstParam(sp, ["state", "State", "sid"]);
  const alreadyRecovered = sp.get("recovered") === "1";

  // Bakanlık ?state= düşürürse cookie’den al (/eids/go yazar).
  if (!state) {
    const cookieHeader = req.headers.get("cookie") ?? "";
    const cookieNames = ["eids_pending_state", "eids_pending_state_js"];
    for (const name of cookieNames) {
      const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(cookieHeader);
      if (m?.[1]) {
        try {
          state = decodeURIComponent(m[1].trim());
        } catch {
          state = m[1].trim();
        }
        if (state) break;
      }
    }
  }

  // Cookie bounce-tracking ile silindiyse localStorage’dan state’i al.
  if (!state && yetkiKodu && !alreadyRecovered) {
    return htmlStateRecoveryPage({ yetkiKodu, durum });
  }

  if (!yetkiKodu) {
    return htmlErrorPage(
      "EİDS doğrulama",
      "yetkiKodu parametresi eksik. Doğrulamayı uygulamadan yeniden başlatın.",
      { state, reason: "yetki_missing" }
    );
  }

  const admin = createSupabaseServiceClient();
  if (!admin) {
    return htmlErrorPage(
      "Sunucu yapılandırması",
      "EİDS oturumu kaydedilemedi. Lütfen daha sonra tekrar deneyin.",
      { state, yetkiKodu, reason: "server_config" }
    );
  }

  let session: EidsSessionRow | null = null;

  if (state) {
    const { data, error } = await admin
      .from("eids_verification_sessions")
      .select(
        "id,state,user_id,listing_id,source,web_return_path,yetki_kodu,durum,status,created_at,expires_at,consumed_at,callback_query"
      )
      .eq("state", state)
      .maybeSingle();
    if (error) {
      console.warn("eids callback state lookup:", error.message);
    }
    session = (data as EidsSessionRow | null) ?? null;
  }

  if (!session) {
    console.warn("eids callback: session not found", {
      hasState: Boolean(state),
      yetkiKoduPrefix: yetkiKodu.slice(0, 8),
    });
    return htmlErrorPage(
      "Oturum bulunamadı",
      "Doğrulama oturumu geçersiz veya eşleşmedi. Uygulamadan doğrulamayı yeniden başlatın.",
      { state, yetkiKodu, reason: "session_not_found" }
    );
  }

  const now = Date.now();
  const expiresAt = new Date(session.expires_at).getTime();
  const expired =
    Number.isNaN(expiresAt) || expiresAt < now - 30_000; /* 30s skew */

  // Aynı callback iki kez gelirse: yalnız gerçekten kullanıcı kodu varsa OK.
  if (session.status === "completed" && session.yetki_kodu) {
    const { data: profileDone } = await admin
      .from("profiles")
      .select("eids_kullanici_kodu")
      .eq("id", session.user_id)
      .maybeSingle();
    const kkDone = (
      profileDone as { eids_kullanici_kodu?: string | null } | null
    )?.eids_kullanici_kodu;
    const okDone = Boolean(kkDone);
    if (session.source === "app") {
      const appUrl = buildEidsAppRedirectUrl({
        yetkiKodu: session.yetki_kodu || yetkiKodu,
        durum: okDone
          ? session.durum || durum || "ok"
          : "eids_user_not_verified",
        state: session.state,
        listingId: session.listing_id,
        ok: okDone,
      });
      return NextResponse.redirect(appUrl, 302);
    }
    // Web: tekrar callback — ilan-ver eids adımına dön
    const path = buildEidsWebRedirectPath({
      web_return_path: session.web_return_path,
      listing_id: session.listing_id,
      yetki_kodu: session.yetki_kodu || yetkiKodu,
      durum: okDone
        ? session.durum || durum || "ok"
        : "eids_user_not_verified",
      state: session.state,
      ok: okDone,
    });
    return NextResponse.redirect(new URL(path, getSiteOrigin()), 302);
  }

  if (session.status !== "pending" || expired) {
    return htmlErrorPage(
      "Oturum süresi doldu",
      "Bu doğrulama artık geçerli değil (süre doldu veya yeni doğrulama başlatıldı). Uygulamadan tekrar deneyin.",
      {
        state: session.state,
        yetkiKodu,
        durum,
        listingId: session.listing_id,
        reason: expired ? "expired" : `status_${session.status}`,
      }
    );
  }

  // Bakanlık bazen yalnız yetkiKodu döner (durum boş). App complete ile aynı kural.
  const edevletOk = eidsDurumIsSuccess(durum) || Boolean(yetkiKodu);
  const callbackAt = new Date().toISOString();
  const queryPayload: Record<string, string> = {};
  for (const [k, v] of sp.entries()) {
    if (v != null && v !== "") queryPayload[k] = v;
  }
  const sessionGsm = gsmFromCallbackQuery(session.callback_query);
  if (sessionGsm && !queryPayload.gsmNo) {
    queryPayload.gsmNo = sessionGsm;
  }

  const { data: updated, error: updateErr } = await admin
    .from("eids_verification_sessions")
    .update({
      yetki_kodu: yetkiKodu,
      durum: durum || null,
      status: edevletOk ? "completed" : "failed",
      consumed_at: callbackAt,
      callback_at: callbackAt,
      callback_query: queryPayload,
    })
    .eq("id", session.id)
    .eq("status", "pending")
    .select(
      "id,state,user_id,listing_id,source,web_return_path,yetki_kodu,durum,status,created_at,expires_at,consumed_at,callback_query"
    )
    .maybeSingle();

  if (updateErr) {
    console.warn("eids callback update:", updateErr.message);
    return htmlErrorPage(
      "Kayıt hatası",
      "Doğrulama sonucu kaydedilemedi. Uygulamadan tekrar deneyin.",
      {
        state: session.state,
        yetkiKodu,
        durum,
        listingId: session.listing_id,
        reason: "update_failed",
      }
    );
  }

  const finalSession = (updated as EidsSessionRow | null) ?? session;

  let ministry = {
    kullaniciOk: false,
    aracOk: false,
    kullaniciKodu: null as string | null,
    kullaniciHata: null as string | null,
  };
  if (edevletOk) {
    try {
      ministry = await completeMinistryApis(admin, finalSession, yetkiKodu);
    } catch (e) {
      console.warn("eids ministry complete failed", e);
      ministry.kullaniciHata =
        e instanceof Error ? e.message : "ministry_failed";
    }
  }

  const overallOk = edevletOk && ministry.kullaniciOk;

  // Bind çakışması: oturumu failed işaretle (completed kalmasın).
  if (!overallOk && ministry.kullaniciHata === "eids_already_linked") {
    try {
      await admin
        .from("eids_verification_sessions")
        .update({
          status: "failed",
          durum: "eids_already_linked",
        })
        .eq("id", finalSession.id);
    } catch {
      /* ignore */
    }
  }

  if (finalSession.source === "app") {
    const failDurum =
      ministry.kullaniciHata === "eids_already_linked"
        ? "eids_already_linked"
        : ministry.kullaniciHata || durum || "fail";
    const appUrl = buildEidsAppRedirectUrl({
      yetkiKodu,
      durum: overallOk ? durum || "ok" : failDurum,
      state: finalSession.state,
      listingId: finalSession.listing_id,
      ok: overallOk,
    });
    try {
      const u = new URL(appUrl);
      if (ministry.aracOk) u.searchParams.set("arac", "1");
      if (ministry.kullaniciHata) {
        u.searchParams.set("apiHata", ministry.kullaniciHata.slice(0, 120));
      }
      const res = NextResponse.redirect(u.toString(), 302);
      res.cookies.set("eids_pending_state", "", {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
      return res;
    } catch {
      const res = NextResponse.redirect(appUrl, 302);
      res.cookies.set("eids_pending_state", "", { path: "/", maxAge: 0 });
      return res;
    }
  }

  const path = buildEidsWebRedirectPath({
    web_return_path: finalSession.web_return_path,
    listing_id: finalSession.listing_id,
    yetki_kodu: yetkiKodu,
    durum: overallOk ? durum : ministry.kullaniciHata || durum,
    state: finalSession.state,
    ok: overallOk,
  });
  const origin = getSiteOrigin();
  return NextResponse.redirect(new URL(path, origin), 302);
}

export async function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      "x-eids-return-url": getEidsReturnUrl(),
    },
  });
}
