import "server-only";

const DEFAULT_PROXY = "http://138.199.227.195";
const FIRMA_KODU_DEFAULT = "728bd568-8fd8-4632-9207-83e0d6b0bb0f";

export function getEidsFirmaKodu(): string {
  return (
    process.env.EIDS_FIRMA_KODU?.trim() ||
    process.env.NEXT_PUBLIC_EIDS_FIRMA_KODU?.trim() ||
    FIRMA_KODU_DEFAULT
  );
}

function proxyBase(): string {
  return (
    process.env.EIDS_PROXY_URL?.trim() ||
    process.env.EIDS_PROXY_BASE_URL?.trim() ||
    DEFAULT_PROXY
  ).replace(/\/$/, "");
}

function proxySecret(): string {
  return process.env.EIDS_PROXY_SECRET?.trim() || "";
}

/** TR gsm → kanonik 10 hane (5xxxxxxxxx). */
export function normalizeGsmNo(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10 && digits.startsWith("5")) return digits;
  if (digits.length === 11 && digits.startsWith("05")) return digits.slice(1);
  if (digits.length === 12 && digits.startsWith("905")) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith("905")) return digits.slice(3);
  if (digits.length >= 10) {
    const last10 = digits.slice(-10);
    if (last10.startsWith("5")) return last10;
  }
  return null;
}

/**
 * Bakanlık / e-Devlet bazen 5…, 05… veya 90… ister.
 * GetKullaniciKodu için tüm makul adayları dene.
 */
export function gsmNoCandidates(raw: string | null | undefined): string[] {
  const base = normalizeGsmNo(raw);
  if (!base) return [];
  const out = [base, `0${base}`, `90${base}`];
  return Array.from(new Set(out));
}

/** Bakanlık kota / rate-limit metni. */
export function isEidsMinistryRateLimit(
  ...parts: Array<string | null | undefined>
): boolean {
  const blob = parts.filter(Boolean).join(" ").toLocaleLowerCase("tr");
  if (!blob) return false;
  return (
    /izin verilen istek sınırı/i.test(blob) ||
    /istek sınırı aşıldı/i.test(blob) ||
    /rate.?limit/i.test(blob) ||
    /too many requests/i.test(blob) ||
    /\b429\b/.test(blob)
  );
}

/** Plaka: boşluksuz büyük harf. */
export function normalizePlakaNo(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const t = String(raw)
    .trim()
    .toLocaleUpperCase("tr")
    .replace(/\s+/g, "")
    .replace(/[^0-9A-ZÇĞİÖŞÜ]/g, "");
  return t.length >= 5 ? t : null;
}

export type GetKullaniciKoduResult = {
  ok: boolean;
  httpStatus: number;
  ad?: string | null;
  soyad?: string | null;
  kullaniciKodu?: string | null;
  hataMesaji?: string | null;
  hataKodu?: string | null;
  raw?: unknown;
};

export type AracYetkiResult = {
  ok: boolean;
  httpStatus: number;
  statusCode?: number | null;
  data?: {
    markaAdi?: string | null;
    ticariAdi?: string | null;
    modelYili?: string | null;
    ilanSuresi?: string | null;
  } | null;
  errors?: string[] | null;
  raw?: unknown;
};

/** Bakanlık/proxy asılı kalmasın — aksi halde 3 GSM formatı × 60sn = “timeout”. */
const PROXY_TIMEOUT_MS = 18_000;

function isMinistryTimeoutText(
  ...parts: Array<string | null | undefined>
): boolean {
  const blob = parts.filter(Boolean).join(" ").toLocaleLowerCase("tr");
  if (!blob) return false;
  return (
    /05_servisten timeout/i.test(blob) ||
    /timeout alindi/i.test(blob) ||
    /timeout alındı/i.test(blob) ||
    /\btimeout\b/i.test(blob) ||
    /aborted|aborterror|timed?\s*out/i.test(blob)
  );
}

async function proxyPost(
  path: string,
  body: Record<string, unknown>
): Promise<{ status: number; json: unknown }> {
  const secret = proxySecret();
  if (!secret) {
    throw new Error("eids_proxy_secret_missing");
  }
  let res: Response;
  try {
    res = await fetch(`${proxyBase()}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-eids-proxy-secret": secret,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "proxy_timeout";
    return {
      status: 504,
      json: {
        hataKodu: "05_Servisten timeout",
        hataMesaji: isMinistryTimeoutText(msg)
          ? "05_Servisten timeout"
          : msg,
      },
    };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

/** Auth / profil / metadata içinden ilk geçerli TR GSM. */
export function firstGsmNo(
  ...raws: Array<string | null | undefined>
): string | null {
  for (const raw of raws) {
    const n = normalizeGsmNo(raw);
    if (n) return n;
  }
  return null;
}

/** eids_verification_sessions.callback_query içinden GSM. */
export function gsmFromCallbackQuery(query: unknown): string | null {
  if (!query || typeof query !== "object") return null;
  const rec = query as Record<string, unknown>;
  return firstGsmNo(
    typeof rec.gsmNo === "string" ? rec.gsmNo : null,
    typeof rec.gsm === "string" ? rec.gsm : null,
    typeof rec.phone === "string" ? rec.phone : null
  );
}

export function gsmFromAuthMetadata(meta: unknown): string | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  return firstGsmNo(
    typeof m.phone === "string" ? m.phone : null,
    typeof m.phone_number === "string" ? m.phone_number : null,
    typeof m.gsm === "string" ? m.gsm : null,
    typeof m.gsmNo === "string" ? m.gsmNo : null
  );
}

/**
 * Faz 1 sonrası — yetkiKodu 2 dk geçerli.
 * gsmNo şart: telefonsuz çağrı bakanlıkta 05_ timeout.
 */
export async function callGetKullaniciKodu(params: {
  yetkiKodu: string;
  gsmNo?: string | null;
  vergiNo?: string | null;
}): Promise<GetKullaniciKoduResult> {
  const gsmCandidates = gsmNoCandidates(params.gsmNo);
  if (gsmCandidates.length === 0) {
    return {
      ok: false,
      httpStatus: 400,
      hataKodu: "gsm_missing",
      hataMesaji: "gsm_missing",
    };
  }

  let last: GetKullaniciKoduResult | null = null;
  for (const gsmNo of gsmCandidates) {
    const body: Record<string, unknown> = {
      yetkiKodu: params.yetkiKodu,
      gsmNo,
    };
    if (params.vergiNo?.trim()) body.vergiNo = params.vergiNo.trim();

    const { status, json } = await proxyPost("/eids/kullanici-kodu", body);
    const map =
      json && typeof json === "object"
        ? (json as Record<string, unknown>)
        : {};

    const kullaniciKodu =
      (map.kullaniciKodu ?? map.kullanici_kodu)?.toString()?.trim() || null;
    const hataMesaji =
      (map.hataMesaji ?? map.Message ?? map.message)?.toString() || null;
    const hataKodu = (map.hataKodu ?? map.hata_kodu)?.toString() || null;
    const ad = map.ad?.toString() || null;
    const soyad = map.soyad?.toString() || null;

    const ok =
      status >= 200 &&
      status < 300 &&
      Boolean(kullaniciKodu) &&
      !hataKodu;

    last = {
      ok,
      httpStatus: status,
      ad,
      soyad,
      kullaniciKodu,
      hataMesaji,
      hataKodu,
      raw: json,
    };
    if (ok) return last;
    // Kota yediyse diğer gsm formatlarını deneme — limiti daha da eritir.
    if (
      status === 429 ||
      isEidsMinistryRateLimit(hataMesaji, hataKodu, String(status))
    ) {
      return last;
    }
    // 05_ timeout / ağ timeout: diğer 05…/90… denemeleri aynı yetkiyi yakar,
    // kullanıcıyı dakikalarca loading’de bırakır.
    if (
      status === 504 ||
      isMinistryTimeoutText(hataMesaji, hataKodu, String(status))
    ) {
      return last;
    }
  }
  return (
    last ?? {
      ok: false,
      httpStatus: 502,
      hataMesaji: "kullanici_kodu_failed",
    }
  );
}

/** Faz 2 — plaka yetkisi. */
export async function callEidsAracYetki(params: {
  kullaniciKodu: string;
  plakaNo: string;
  ilanNo?: string | null;
  vergiNo?: string | null;
  yetkiBelgeNo?: string | null;
}): Promise<AracYetkiResult> {
  const body: Record<string, unknown> = {
    // Bakanlık alan adı dokümana göre değişebiliyor — ikisini de gönder.
    firmaKod: getEidsFirmaKodu(),
    firmaKodu: getEidsFirmaKodu(),
    kullaniciKodu: params.kullaniciKodu,
    plakaNo: params.plakaNo,
    // Canlı teyit (2 Eki 2026): doğru uç /EidsAracApi — /EidsApi/Arac/Yetki timeout/05_
    _path: "/EidsAracApi",
  };
  if (params.ilanNo?.trim()) body.ilanNo = params.ilanNo.trim();
  if (params.vergiNo?.trim()) body.vergiNo = params.vergiNo.trim();
  if (params.yetkiBelgeNo?.trim()) {
    body.yetkiBelgeNo = params.yetkiBelgeNo.trim();
  }

  const { status, json } = await proxyPost("/eids/arac-yetki", body);
  const map =
    json && typeof json === "object"
      ? (json as Record<string, unknown>)
      : {};

  // Proxy bazen bozuk gövdeyi { raw: "l{...}" } diye sarar
  let parsedFromRaw: Record<string, unknown> | null = null;
  if (typeof map.raw === "string") {
    const s = map.raw.trim().replace(/^[^{[]+/, "");
    try {
      const p = JSON.parse(s);
      if (p && typeof p === "object") parsedFromRaw = p as Record<string, unknown>;
    } catch {
      /* ignore */
    }
  }
  const src = parsedFromRaw ?? map;

  const statusCode =
    typeof src.statusCode === "number"
      ? src.statusCode
      : typeof map.statusCode === "number"
        ? map.statusCode
        : status >= 200 && status < 300
          ? 200
          : status;
  const errors = Array.isArray(src.errors)
    ? (src.errors as unknown[]).map((e) => String(e))
    : Array.isArray(map.errors)
      ? (map.errors as unknown[]).map((e) => String(e))
      : src.Message
        ? [String(src.Message)]
        : map.Message
          ? [String(map.Message)]
          : typeof map.raw === "string" && map.raw.trim()
            ? [map.raw.trim().slice(0, 200)]
            : null;
  const dataRaw =
    src.data && typeof src.data === "object"
      ? (src.data as Record<string, unknown>)
      : map.data && typeof map.data === "object"
        ? (map.data as Record<string, unknown>)
        : null;
  const data = dataRaw
    ? {
        markaAdi: dataRaw.markaAdi?.toString() ?? null,
        ticariAdi: dataRaw.ticariAdi?.toString() ?? null,
        modelYili: dataRaw.modelYili?.toString() ?? null,
        ilanSuresi: dataRaw.ilanSuresi?.toString() ?? null,
      }
    : null;

  const ok =
    status >= 200 &&
    status < 300 &&
    statusCode === 200 &&
    (errors == null || errors.length === 0) &&
    data != null;

  return {
    ok,
    httpStatus: status,
    statusCode,
    data,
    errors,
    raw: json,
  };
}
