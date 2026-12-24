/** App + web ortak ilan taslağı (aynı JSON şema). */

export type ListingDraftPayload = {
  categoryId?: string | null;
  categoryCode?: string | null;
  categoryName?: string | null;
  electricBodyScope?: string | null;
  truckBodyScope?: string | null;
  catalogSection?: string | null;
  vehicleYear?: number | null;
  brandId?: string | null;
  brandName?: string | null;
  brandCode?: string | null;
  modelId?: string | null;
  modelName?: string | null;
  bodyStyleId?: string | null;
  bodyStyleName?: string | null;
  engineId?: string | null;
  engineName?: string | null;
  packageId?: string | null;
  packageName?: string | null;
  transmission?: string | null;
  mileage?: string | null;
  fuelType?: string | null;
  color?: string | null;
  bodyType?: string | null;
  driveType?: string | null;
  vehicleCondition?: string | null;
  hasExpertise?: boolean;
  isDamaged?: boolean;
  isTradeable?: boolean;
  cashOnly?: boolean;
  creditCardAccepted?: boolean;
  noBargaining?: boolean;
  warranty?: boolean;
  heavyDamageRecord?: boolean;
  plateNationality?: string | null;
  horsepower?: string | null;
  engineCapacity?: string | null;
  expertizPanels?: Record<string, string>;
  plate?: string | null;
  eidsAccountOk?: boolean;
  eidsVehicleOk?: boolean;
  eidsMarkaAdi?: string | null;
  eidsTicariAdi?: string | null;
  eidsModelYili?: string | null;
  title?: string | null;
  description?: string | null;
  price?: string | null;
  countryId?: string | null;
  cityId?: string | null;
  district?: string | null;
  phone?: string | null;
  /** İlanda telefon görünsün. false = yalnızca mesaj. */
  contactViaPhone?: boolean;
  /** Storage path veya imzalı/public URL listesi */
  imagePaths?: string[];
  coverPhotoIndex?: number;
  packageIntent?: string;
  /** Öne çıkarma ürün id (`feature_boost_…`) */
  boostProductId?: string | null;
  /** Acil ürün id (`acil_5d` / `acil_15d`) */
  acilProductId?: string | null;
  pageIndex?: number;
  /** web wizard step 1..n */
  webStep?: number;
  source?: string;
  updatedAt?: string;
};

export function draftHasProgress(d: ListingDraftPayload | null | undefined): boolean {
  if (!d) return false;
  if ((d.pageIndex ?? 0) > 0 || (d.webStep ?? 0) > 1) return true;
  if (d.categoryId) return true;
  if (d.brandId || d.modelId || d.vehicleYear) return true;
  if ((d.plate ?? "").trim()) return true;
  if ((d.title ?? "").trim()) return true;
  if ((d.imagePaths?.length ?? 0) > 0) return true;
  return false;
}

export function draftSummaryLine(d: ListingDraftPayload): string {
  const parts: string[] = [];
  if (d.categoryName?.trim()) parts.push(d.categoryName.trim());
  if (d.vehicleYear) parts.push(String(d.vehicleYear));
  if (d.brandName?.trim()) parts.push(d.brandName.trim());
  if (d.modelName?.trim()) parts.push(d.modelName.trim());
  if (parts.length === 0 && d.title?.trim()) parts.push(d.title.trim());
  if ((d.imagePaths?.length ?? 0) > 0) {
    parts.push(`${d.imagePaths!.length} foto`);
  }
  return parts.length ? parts.join(" · ") : "Taslak ilan";
}

export async function fetchListingDraft(): Promise<ListingDraftPayload | null> {
  const res = await fetch("/api/listing-draft", {
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { draft?: ListingDraftPayload | null };
  return body.draft ?? null;
}

export async function saveListingDraft(
  draft: ListingDraftPayload
): Promise<boolean> {
  const res = await fetch("/api/listing-draft", {
    method: "PUT",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ draft: { ...draft, source: "web" } }),
  });
  return res.ok;
}

export async function deleteListingDraft(): Promise<boolean> {
  const res = await fetch("/api/listing-draft", {
    method: "DELETE",
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  return res.ok;
}

/** Taslak görsellerini storage’a yükler; imzalı URL listesi döner. */
export async function uploadListingDraftImages(
  files: File[]
): Promise<{ urls: string[]; paths: string[] }> {
  const fd = new FormData();
  for (const f of files) fd.append("files", f);
  const res = await fetch("/api/listing-draft/images", {
    method: "POST",
    credentials: "include",
    body: fd,
  });
  if (!res.ok) return { urls: [], paths: [] };
  const body = (await res.json()) as {
    urls?: string[];
    paths?: string[];
  };
  return {
    urls: Array.isArray(body.urls) ? body.urls : [],
    paths: Array.isArray(body.paths) ? body.paths : [],
  };
}

/** GET’ten gelen imzalı URL’leri File[] olarak forma geri yükler. */
export async function filesFromDraftImageUrls(
  urls: string[]
): Promise<File[]> {
  const out: File[] = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if (!url) continue;
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const blob = await res.blob();
      const type = blob.type || "image/jpeg";
      const ext = type.includes("png")
        ? "png"
        : type.includes("webp")
          ? "webp"
          : "jpg";
      out.push(
        new File([blob], `draft-${i}.${ext}`, {
          type,
          lastModified: Date.now(),
        })
      );
    } catch {
      /* skip broken url */
    }
  }
  return out;
}
