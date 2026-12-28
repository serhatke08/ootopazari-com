import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseListingDate } from "@/lib/listing-feature-boost";
import {
  listingActiveCutoffIso,
  listingActivationStatusOf,
  listingIsPastActiveWindow,
  ACTIVATION_STATUS_ACTIVE,
} from "@/lib/listing-quota";
import {
  compareListingFeedSort,
  listingExcludedFromPublicVitrine,
} from "@/lib/listing-feed-sort";
import { fetchBrandModels } from "@/lib/vehicle-hierarchy";
import type { HomeListingsSort } from "@/lib/home-listings-feed-types";

/** listings satırı + olası join — şema geniş; fazladan alanları yok sayarız */
export type ListingRow = Record<string, unknown> & {
  id?: string;
  listing_number?: number | string;
  title?: string | null;
  description?: string | null;
  price?: number | null;
  image_url?: string | null;
  city_name?: string | null;
  city_id?: string | null;
  country_name?: string | null;
  category_id?: string | null;
  vehicle_brand_id?: string | null;
  vehicle_brand_model_id?: string | null;
  vehicle_model?: string | null;
  body_type?: string | null;
  vehicle_engine_package_id?: string | null;
  vehicle_year?: number | null;
  vehicle_mileage?: number | string | null;
  fuel_type?: string | null;
  transmission_type?: string | null;
  moderation_status?: string | null;
  created_at?: string | null;
  user_id?: string | null;
  suspension_reason?: string | null;
  suspended_at?: string | null;
  featured_until?: string | null;
  featured_started_at?: string | null;
  feature_boost_campaign_start_at?: string | null;
  feature_boost_pack_days?: number | null;
  activation_status?: string | null;
  quality_demoted_at?: string | null;
  quality_passive_source?: string | null;
  quality_resubmit_at?: string | null;
  cover_quality_score?: number | null;
  cover_quality_source?: string | null;
  feed_sort_tier?: number | null;
  /** Acil vitrin — öne çıkarma (featured_*) ile karıştırma. */
  acil_until?: string | null;
  acil_started_at?: string | null;
  acil_pack_days?: number | null;
  dealer_type_scope?: string | null;
  rental_only?: boolean | null;
  _storage_table?: string | null;
  /** Sıfır araçlar vitrini — acil / featured ile karıştırma. */
  sifir_until?: string | null;
  sifir_started_at?: string | null;
  sifir_pack_days?: number | null;
  activated_at?: string | null;
  live_until?: string | null;
  expired_at?: string | null;
  eids_status?: string | null;
  eids_verified_at?: string | null;
  vehicle_plate?: string | null;
};

export type CategoryRow = {
  id: string;
  name: string | null;
  code: string | null;
  sort_order?: number | null;
};

export type CityRow = {
  id: string;
  name: string | null;
  country_id?: string | null;
};

export type VehicleBrandRow = {
  id: string;
  name: string | null;
  code?: string | null;
  category_id?: string | null;
  sort_order?: number | null;
};

const LISTING_SELECT = [
  "id",
  "listing_number",
  "title",
  "description",
  "price",
  "image_url",
  "city_name",
  "city_id",
  "country_name",
  "category_id",
  "vehicle_brand_id",
  "vehicle_model",
  "body_type",
  "vehicle_engine_package_id",
  "vehicle_year",
  "fuel_type",
  "transmission_type",
  "vehicle_mileage",
  "created_at",
  "updated_at",
  "user_id",
  "moderation_status",
  "suspension_reason",
  "suspended_at",
  "featured_until",
  "featured_started_at",
  "feature_boost_campaign_start_at",
  "feature_boost_pack_days",
  "activation_status",
  "quality_demoted_at",
  "quality_passive_source",
  "quality_resubmit_at",
  "cover_quality_score",
  "cover_quality_source",
  "feed_sort_tier",
  "acil_until",
  "acil_started_at",
  "acil_pack_days",
  "dealer_type_scope",
  "rental_only",
  "sifir_until",
  "sifir_started_at",
  "sifir_pack_days",
  "activated_at",
  "live_until",
  "eids_status",
  "eids_verified_at",
  "vehicle_plate",
].join(", ");

/** Vitrin sıralaması — tam satır çekmeden id sırası. */
const FEED_SORT_SELECT = [
  "id",
  "created_at",
  "activated_at",
  "live_until",
  "featured_until",
  "featured_started_at",
  "feature_boost_campaign_start_at",
  "feature_boost_pack_days",
  "cover_quality_score",
  "quality_demoted_at",
  "feed_sort_tier",
  "vehicle_engine_package_id",
  "vehicle_model",
].join(", ");

const LISTING_EDIT_EXTRA = [
  "contact_phone",
  "contact_via_phone",
  "contact_via_message",
  "is_fixed_price",
  "is_negotiable",
  "district",
  "engine_capacity",
  "engine_power",
  "color",
  "body_type",
  "drive_type",
  "cash_only",
  "credit_card_accepted",
  "no_bargaining",
  "is_damaged",
  "is_tradeable",
  "has_expertise",
  "expertiz_panels",
  "vehicle_brand_model_id",
] as const;

const LISTING_OWNER_EDIT_SELECT = [
  ...LISTING_SELECT.split(", "),
  ...LISTING_EDIT_EXTRA,
].join(", ");

export const fetchCategories = cache(async function fetchCategories(
  supabase: SupabaseClient
): Promise<CategoryRow[]> {
  const { data, error } = await supabase
    .from("categories")
    .select("id,name,code,sort_order")
    .order("sort_order", { ascending: true, nullsFirst: false });

  if (error) {
    console.warn("categories:", error.message);
    return [];
  }
  return (data ?? []) as CategoryRow[];
});

/** Türkiye satırını `countries` tablosundan bulur (iso/code alan adları projeden projeye değişebilir). */
async function resolveTurkeyCountryId(
  supabase: SupabaseClient
): Promise<string | null> {
  const envId = process.env.NEXT_PUBLIC_TURKEY_COUNTRY_ID?.trim();
  if (envId) return envId;

  const { data, error } = await supabase
    .from("countries")
    .select("id")
    .eq("code", "TR")
    .limit(1);

  if (!error && data?.[0]?.id != null) return String(data[0].id);

  // Eski şemalar: iso alanları varsa dene (yoksa PostgREST 400 verir — sessizce geç)
  for (const field of ["iso_code", "iso2", "alpha_2", "alpha2"] as const) {
    const probe = await supabase
      .from("countries")
      .select(`id,${field}`)
      .eq(field, "TR")
      .limit(1);
    if (!probe.error && probe.data?.[0]?.id != null) {
      return String(probe.data[0].id);
    }
  }

  const { data: byName, error: nameErr } = await supabase
    .from("countries")
    .select("id")
    .or("name.ilike.%türkiye%,name.ilike.%turkiye%")
    .limit(1)
    .maybeSingle();

  if (!nameErr && byName?.id != null) return String(byName.id);

  return null;
}

/** `cities` ↔ `countries` ilişkisi üzerinden TR kodu ile filtre (country id çözülemezse). */
async function fetchCitiesTurkeyViaJoin(
  supabase: SupabaseClient
): Promise<CityRow[] | null> {
  const isoFields = ["iso_code", "code", "iso2", "alpha_2", "alpha2"] as const;
  for (const field of isoFields) {
    const { data, error } = await supabase
      .from("cities")
      .select(`id,name,country_id,countries!inner(${field})`)
      .eq(`countries.${field}`, "TR")
      .order("name", { ascending: true });
    if (!error && data) {
      return (data as CityRow[]).map((c) => ({
        id: String(c.id),
        name: c.name ?? null,
        country_id: c.country_id != null ? String(c.country_id) : null,
      }));
    }
  }
  return null;
}

export const fetchCities = cache(async function fetchCities(
  supabase: SupabaseClient
): Promise<CityRow[]> {
  const turkeyId = await resolveTurkeyCountryId(supabase);

  if (turkeyId) {
    const { data, error } = await supabase
      .from("cities")
      .select("id,name,country_id")
      .eq("country_id", turkeyId)
      .order("name", { ascending: true });

    if (!error) return (data ?? []) as CityRow[];
    console.warn("cities (TR country_id):", error.message);
  }

  const viaJoin = await fetchCitiesTurkeyViaJoin(supabase);
  if (viaJoin) return viaJoin;

  if (!turkeyId) {
    console.warn(
      "fetchCities: Türkiye `countries` kaydı bulunamadı; şehirler filtrelenemedi. Gerekirse NEXT_PUBLIC_TURKEY_COUNTRY_ID ayarlayın."
    );
  }

  const { data, error } = await supabase
    .from("cities")
    .select("id,name,country_id")
    .order("name", { ascending: true });

  if (error) {
    console.warn("cities:", error.message);
    return [];
  }
  return (data ?? []) as CityRow[];
});

export async function fetchVehicleBrands(
  supabase: SupabaseClient,
  categoryId?: string | null
): Promise<VehicleBrandRow[]> {
  const cat = categoryId ?? null;

  const tries = [
    () => {
      let q = supabase
        .from("vehicle_brands")
        .select("id,name,code,category_id,sort_order");
      if (cat) q = q.eq("category_id", cat);
      return q
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("id", { ascending: true });
    },
    () => {
      let q = supabase.from("vehicle_brands").select("id,name,code,category_id");
      if (cat) q = q.eq("category_id", cat);
      return q.order("id", { ascending: true });
    },
  ];

  let lastErr: { message?: string } | null = null;
  for (const run of tries) {
    const { data, error } = await run();
    if (!error) return (data ?? []) as VehicleBrandRow[];
    lastErr = error;
  }
  console.warn("vehicle_brands:", lastErr?.message);
  return [];
}

export async function fetchVehicleBrandName(
  supabase: SupabaseClient,
  brandId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from("vehicle_brands")
    .select("name,code")
    .eq("id", brandId)
    .maybeSingle();
  if (error || !data) return null;
  const name = data.name != null ? String(data.name).trim() : "";
  const code = data.code != null ? String(data.code).trim() : "";
  return name || code || null;
}

export type ListingListParams = {
  page: number;
  pageSize: number;
  categoryId?: string;
  cityId?: string;
  cityIds?: string[];
  sort?: HomeListingsSort;
  vehicleBrandId?: string;
  vehicleBrandIds?: string[];
  /** `listings.vehicle_model` üzerinde kısmi eşleşme (seri adı / kodu) */
  vehicleModel?: string;
  vehicleModels?: string[];
  fuelType?: string;
  transmissionType?: string;
  hasPhoto?: boolean;
  vehiclesOnly?: boolean;
  /** `listings.body_type` — kasa adı */
  bodyType?: string;
  /** Tek paket filtresi */
  vehicleEnginePackageId?: string;
  /** Motor altındaki tüm paketler (engine seçili, paket seçili değil) */
  vehicleEnginePackageIds?: string[];
  /** Model altındaki paket/motor hiyerarşisine bağlanmamış ilanlar */
  vehicleEngineOther?: boolean;
  vehicleEngineOtherExcludedPackageIds?: string[];
  vehicleEngineOtherExcludedModelTerms?: string[];
  minPrice?: number;
  maxPrice?: number;
  minYear?: number;
  maxYear?: number;
  minKm?: number;
  maxKm?: number;
  q?: string;
  /** Yazılan kelime birebir markaysa yalnız o marka. Açıklama aranmaz. */
  brandOnly?: boolean;
  /** Ana sayfa genel akış: aktif acil ilanları hariç tut (Acil satırında gösterilir). */
  excludeActiveAcil?: boolean;
  /** Öne çıkarılanlar ilk sayfaya ayrıca sabitlendiğinde sayfalı sorgudan çıkarılır. */
  excludeActiveBoost?: boolean;
};

function applyFuelTypeFilter(q: any, fuel: string): any {
  const key = fuel.trim().toLocaleLowerCase("tr");
  if (key.includes("lpg")) {
    return q.or(
      "fuel_type.ilike.%LPG%,fuel_type.ilike.%lpg%"
    );
  }
  return q.ilike("fuel_type", fuel.trim());
}

function escapeIlikePattern(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
}

/** Türkçe klavye (ı/i vb.) ile DB’deki Latin yazımı eşleştirmek için arama varyantları. */
function turkishSearchTermVariants(term: string): string[] {
  const base = term.trim();
  if (!base) return [];
  const folded = base
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .replace(/ğ/g, "g")
    .replace(/Ğ/g, "G")
    .replace(/ü/g, "u")
    .replace(/Ü/g, "U")
    .replace(/ş/g, "s")
    .replace(/Ş/g, "S")
    .replace(/ö/g, "o")
    .replace(/Ö/g, "O")
    .replace(/ç/g, "c")
    .replace(/Ç/g, "C");
  if (folded === base) return [base];
  return [base, folded];
}

function buildTextSearchOrClause(term: string): string | null {
  const variants = turkishSearchTermVariants(term);
  if (variants.length === 0) return null;
  const fields = ["title", "vehicle_model", "city_name"] as const;
  const parts: string[] = [];
  for (const v of variants) {
    const t = `%${escapeIlikePattern(v)}%`;
    for (const field of fields) {
      parts.push(`${field}.ilike.${t}`);
    }
    if (/^\d+$/.test(v)) {
      const n = Number(v);
      if (Number.isFinite(n)) {
        parts.push(`listing_number.eq.${n}`);
      }
    }
  }
  return parts.join(",");
}

/** Kategori / marka / model filtreliyken acil ilanlar öne alınır; genel akışta alınmaz. */
function listingListPrefersAcilFirst(
  params: Omit<ListingListParams, "page" | "pageSize">
): boolean {
  return Boolean(
    params.categoryId ||
      params.vehicleBrandId ||
      (params.vehicleBrandIds?.length ?? 0) > 0 ||
      params.vehicleModel?.trim() ||
      (params.vehicleModels?.length ?? 0) > 0
  );
}

function listingIsAcilActiveRow(listing: ListingRow, now: Date): boolean {
  const until = parseListingDate(listing.acil_until);
  return until != null && until > now;
}

/**
 * Kategori / marka / model / arama listelerinde öne çıkarma süresi devam eden
 * ilanlar en üste sabitlenir (mobil ile aynı). Ana sayfa genel akışında değil.
 */
function listingListPinsActiveBoosts(
  params: Omit<ListingListParams, "page" | "pageSize">
): boolean {
  return listingListPrefersAcilFirst(params) || Boolean(params.q?.trim());
}

function listingIsBoostActiveRow(listing: ListingRow, now: Date): boolean {
  const until = parseListingDate(listing.featured_until);
  return until != null && until > now;
}

function sortRowsByFeedAlgorithm(rows: ListingRow[]): ListingRow[] {
  return [...rows]
    .filter((row) => !listingExcludedFromPublicVitrine(row))
    .sort(compareListingFeedSort);
}

function sortListingFeedRows(
  rows: ListingRow[],
  params: Omit<ListingListParams, "page" | "pageSize">,
  now = new Date()
): ListingRow[] {
  const secondary = (list: ListingRow[]) => sortRowsByFeedAlgorithm(list);
  const acilFirst = listingListPrefersAcilFirst(params);
  const pinBoosts = listingListPinsActiveBoosts(params);
  if (!acilFirst && !pinBoosts) {
    return secondary(rows);
  }
  const boosted: ListingRow[] = [];
  const acil: ListingRow[] = [];
  const rest: ListingRow[] = [];
  for (const row of rows) {
    if (pinBoosts && listingIsBoostActiveRow(row, now)) boosted.push(row);
    else if (acilFirst && listingIsAcilActiveRow(row, now)) acil.push(row);
    else rest.push(row);
  }
  return [...secondary(boosted), ...secondary(acil), ...secondary(rest)];
}

/** Pulse sıralaması için tüm onaylı ilanları belleğe almak gerekir mi? */
function listingListNeedsFullFeedSort(
  params: Omit<ListingListParams, "page" | "pageSize">
): boolean {
  if (params.sort && params.sort !== "newest") return false;
  if (params.vehicleEngineOther) return true;
  return !(
    params.categoryId ||
    params.cityId ||
    (params.cityIds?.length ?? 0) > 0 ||
    params.vehicleBrandId ||
    (params.vehicleBrandIds?.length ?? 0) > 0 ||
    params.q?.trim() ||
    (params.vehicleModels?.length ?? 0) > 0 ||
    params.fuelType ||
    params.transmissionType ||
    params.hasPhoto ||
    params.vehiclesOnly ||
    params.vehicleModel?.trim() ||
    params.bodyType?.trim() ||
    params.vehicleEnginePackageId?.trim() ||
    (params.vehicleEnginePackageIds?.length ?? 0) > 0 ||
    params.minPrice != null ||
    params.maxPrice != null ||
    params.minYear != null ||
    params.maxYear != null ||
    params.minKm != null ||
    params.maxKm != null
  );
}

function applyListingListFilters(
  q: any,
  params: Omit<ListingListParams, "page" | "pageSize">
): any {
  let query = q;
  if (params.categoryId) query = query.eq("category_id", params.categoryId);
  const cityIds =
    params.cityIds?.length
      ? params.cityIds
      : params.cityId
        ? [params.cityId]
        : [];
  if (cityIds.length === 1) query = query.eq("city_id", cityIds[0]);
  else if (cityIds.length > 1) query = query.in("city_id", cityIds);
  const brandIds = [
    ...new Set(
      [
        ...(params.vehicleBrandIds ?? []),
        params.vehicleBrandId ? params.vehicleBrandId : "",
      ].filter(Boolean)
    ),
  ];
  if (brandIds.length === 1) query = query.eq("vehicle_brand_id", brandIds[0]);
  else if (brandIds.length > 1) query = query.in("vehicle_brand_id", brandIds);

  const modelTerms = [
    ...new Set(
      [
        ...(params.vehicleModels ?? []),
        params.vehicleModel?.trim() ?? "",
      ]
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ];
  if (modelTerms.length === 1) {
    query = query.ilike(
      "vehicle_model",
      `%${escapeIlikePattern(modelTerms[0])}%`
    );
  } else if (modelTerms.length > 1) {
    query = query.or(
      modelTerms
        .map((m) => `vehicle_model.ilike.%${escapeIlikePattern(m)}%`)
        .join(",")
    );
  }
  if (params.bodyType?.trim()) {
    query = query.eq("body_type", params.bodyType.trim());
  }
  if (params.vehicleEngineOther) {
    const excluded = params.vehicleEngineOtherExcludedPackageIds ?? [];
    if (excluded.length > 0) {
      query = query.or(
        `vehicle_engine_package_id.is.null,vehicle_engine_package_id.not.in.(${excluded.join(",")})`
      );
    } else {
      query = query.is("vehicle_engine_package_id", null);
    }
  } else if (params.vehicleEnginePackageId?.trim()) {
    query = query.eq(
      "vehicle_engine_package_id",
      params.vehicleEnginePackageId.trim()
    );
  } else if (params.vehicleEnginePackageIds?.length) {
    query = query.in(
      "vehicle_engine_package_id",
      params.vehicleEnginePackageIds
    );
  }
  if (params.minPrice != null) query = query.gte("price", params.minPrice);
  if (params.maxPrice != null) query = query.lte("price", params.maxPrice);
  if (params.minYear != null) query = query.gte("vehicle_year", params.minYear);
  if (params.maxYear != null) query = query.lte("vehicle_year", params.maxYear);
  if (params.minKm != null) query = query.gte("vehicle_mileage", params.minKm);
  if (params.maxKm != null) query = query.lte("vehicle_mileage", params.maxKm);
  if (params.fuelType?.trim()) {
    query = applyFuelTypeFilter(query, params.fuelType.trim());
  }
  if (params.transmissionType?.trim()) {
    query = query.eq("transmission_type", params.transmissionType.trim());
  }
  if (params.hasPhoto) {
    query = query.not("image_url", "is", null).neq("image_url", "");
  }
  if (params.vehiclesOnly) {
    query = query.not("vehicle_year", "is", null);
  }
  if (!params.brandOnly && params.q?.trim()) {
    const clause = buildTextSearchOrClause(params.q);
    if (clause) query = query.or(clause);
  }
  if (params.excludeActiveAcil) {
    const nowIso = new Date().toISOString();
    const quoted = `"${nowIso}"`;
    query = query.or(`acil_until.is.null,acil_until.lte.${quoted}`);
  }
  if (params.excludeActiveBoost) {
    const quoted = `"${new Date().toISOString()}"`;
    query = query.or(`featured_until.is.null,featured_until.lte.${quoted}`);
  }
  return query;
}

let publicLiveFilterMode: "activated" | "created" = "activated";
let activationStatusFilterEnabled = true;
let liveUntilFilterEnabled = true;

function applyApprovedLiveFilter(q: any): any {
  const cutoff = listingActiveCutoffIso();
  const quoted = `"${cutoff}"`;
  const nowQuoted = `"${new Date().toISOString()}"`;
  let query = q.eq("moderation_status", "approved");
  if (activationStatusFilterEnabled) {
    query = query.eq("activation_status", "active");
  }
  if (liveUntilFilterEnabled) {
    return query.or(
      `live_until.gt.${nowQuoted},and(live_until.is.null,activated_at.gte.${quoted}),and(live_until.is.null,activated_at.is.null,created_at.gte.${quoted})`
    );
  }
  if (publicLiveFilterMode === "created") {
    return query.gte("created_at", cutoff);
  }
  return query.or(
    `activated_at.gte.${quoted},and(activated_at.is.null,created_at.gte.${quoted})`
  );
}

function noteApprovedLiveFilterError(message: string): boolean {
  if (liveUntilFilterEnabled && /live_until/i.test(message)) {
    liveUntilFilterEnabled = false;
    return true;
  }
  if (
    activationStatusFilterEnabled &&
    /activation_status/i.test(message)
  ) {
    activationStatusFilterEnabled = false;
    return true;
  }
  if (
    publicLiveFilterMode === "activated" &&
    /activated_at/i.test(message)
  ) {
    publicLiveFilterMode = "created";
    return true;
  }
  return false;
}

function applyListingOrder(q: any, sort: HomeListingsSort | undefined): any {
  const nulls = { nullsFirst: false } as const;
  switch (sort) {
    case "oldest":
      return q.order("created_at", { ascending: true, ...nulls });
    case "price_asc":
      return q.order("price", { ascending: true, ...nulls });
    case "price_desc":
      return q.order("price", { ascending: false, ...nulls });
    case "km_asc":
      return q.order("vehicle_mileage", { ascending: true, ...nulls });
    case "km_desc":
      return q.order("vehicle_mileage", { ascending: false, ...nulls });
    case "year_asc":
      return q.order("vehicle_year", { ascending: true, ...nulls });
    case "year_desc":
      return q.order("vehicle_year", { ascending: false, ...nulls });
    default:
      return q.order("created_at", { ascending: false, ...nulls });
  }
}

function mergeListingRowsById(
  primary: ListingRow[],
  extra: ListingRow[]
): ListingRow[] {
  const seen = new Set(
    primary.map((r) => String(r.id ?? r.listing_number ?? "")).filter(Boolean)
  );
  const out = [...primary];
  for (const row of extra) {
    const id = String(row.id ?? row.listing_number ?? "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(row);
  }
  return out;
}

async function fetchGaleriListingsForHome(
  supabase: SupabaseClient,
  filterParams: Omit<ListingListParams, "page" | "pageSize">,
  range: { start: number; end: number }
): Promise<ListingRow[]> {
  try {
    let q = applyApprovedLiveFilter(
      supabase.from("galeri_listings").select("*")
    );
    q = applyListingListFilters(q, filterParams);
    q = applyListingOrder(q, filterParams.sort);
    const { data, error } = await q.range(range.start, range.end);
    if (error) {
      const retry = await applyListingOrder(
        applyListingListFilters(
          applyApprovedLiveFilter(supabase.from("galeri_listings").select("*")),
          filterParams
        ),
        filterParams.sort
      ).range(range.start, range.end);
      if (retry.error) return [];
      return ((retry.data ?? []) as ListingRow[]).map((row) => ({
        ...row,
        dealer_type_scope: row.dealer_type_scope ?? "galeri",
        _storage_table: "galeri_listings",
      }));
    }
    return ((data ?? []) as ListingRow[]).map((row) => ({
      ...row,
      dealer_type_scope: row.dealer_type_scope ?? "galeri",
      _storage_table: "galeri_listings",
    }));
  } catch {
    return [];
  }
}

/** Uygulama galeri vitrini: onaylı/null + aktif. 30 günlük ana vitrin kesimi yok. */
function applyGaleriMarketVisibility(
  q: any,
  table: "galeri_listings" | "listings",
  opts: {
    activation: boolean;
    marketplace: boolean;
    dealerUserIds?: string[];
  }
): any {
  let query = q.or("moderation_status.is.null,moderation_status.eq.approved");
  if (opts.activation) {
    query = query.eq("activation_status", "active");
  }
  if (table === "listings") {
    const dealerIds = (opts.dealerUserIds ?? []).filter(Boolean);
    if (dealerIds.length > 0) {
      const ids = dealerIds.join(",");
      query = query.or(`dealer_type_scope.eq.galeri,user_id.in.(${ids})`);
    } else {
      query = query.eq("dealer_type_scope", "galeri");
    }
    if (opts.marketplace) {
      query = query.eq("exclude_from_marketplace", false);
    }
  }
  return query;
}

const GALERI_TABLE_SELECT = [
  "id",
  "listing_number",
  "title",
  "description",
  "price",
  "image_url",
  "city_name",
  "city_id",
  "country_name",
  "category_id",
  "vehicle_brand_id",
  "vehicle_model",
  "body_type",
  "vehicle_year",
  "fuel_type",
  "transmission_type",
  "vehicle_mileage",
  "created_at",
  "updated_at",
  "user_id",
  "moderation_status",
  "suspension_reason",
  "suspended_at",
  "featured_until",
  "featured_started_at",
  "feature_boost_campaign_start_at",
  "feature_boost_pack_days",
  "activation_status",
  "activated_at",
  "live_until",
].join(", ");

async function fetchGaleriMarketTableRows(
  supabase: SupabaseClient,
  table: "galeri_listings" | "listings",
  filterParams: Omit<ListingListParams, "page" | "pageSize">,
  range: { start: number; end: number },
  extra?: { dealerUserIds?: string[] }
): Promise<ListingRow[]> {
  const attempts: Array<{
    select: string;
    activation: boolean;
    marketplace: boolean;
  }> = [
    {
      select: table === "galeri_listings" ? GALERI_TABLE_SELECT : LISTING_SELECT,
      activation: true,
      marketplace: true,
    },
    { select: "*", activation: true, marketplace: true },
    { select: "*", activation: true, marketplace: false },
    { select: "*", activation: false, marketplace: false },
  ];

  for (const attempt of attempts) {
    try {
      let q = applyGaleriMarketVisibility(
        supabase.from(table).select(attempt.select),
        table,
        { ...attempt, dealerUserIds: extra?.dealerUserIds }
      );
      q = applyListingListFilters(q, filterParams);
      q = applyListingOrder(q, filterParams.sort);
      const { data, error } = await q.range(range.start, range.end);
      if (error) {
        console.warn(
          "fetchGaleriMarketTableRows",
          table,
          attempt.select === "*" ? "*" : "cols",
          error.message
        );
        continue;
      }
      return ((data ?? []) as ListingRow[]).map((row) => ({
        ...row,
        dealer_type_scope: row.dealer_type_scope ?? "galeri",
        _storage_table: table,
      }));
    } catch (err) {
      console.warn("fetchGaleriMarketTableRows", table, err);
    }
  }
  return [];
}

/** Galeri Araçlar vitrini — `galeri_listings` + `listings.dealer_type_scope=galeri`. */
export async function fetchGaleriMarketListings(
  supabase: SupabaseClient,
  params: Omit<ListingListParams, "page" | "pageSize"> & {
    page?: number;
    pageSize?: number;
    dealerUserIds?: string[];
  }
): Promise<{ rows: ListingRow[]; total: number }> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 48;
  const start = (page - 1) * pageSize;
  const end = start + pageSize - 1;
  const { dealerUserIds, ...filterParams } = params;
  const range = { start, end };
  const extra = { dealerUserIds };

  const [galeriRows, listingRows] = await Promise.all([
    fetchGaleriMarketTableRows(
      supabase,
      "galeri_listings",
      filterParams,
      range
    ),
    fetchGaleriMarketTableRows(
      supabase,
      "listings",
      filterParams,
      range,
      extra
    ),
  ]);
  const merged = mergeListingRowsById(galeriRows, listingRows);
  const customSort = Boolean(
    filterParams.sort && filterParams.sort !== "newest"
  );
  const rows = customSort
    ? merged
    : [...merged].sort((a, b) => {
        const da = Date.parse(String(a.created_at ?? "")) || 0;
        const db = Date.parse(String(b.created_at ?? "")) || 0;
        return db - da;
      });
  return { rows, total: merged.length };
}

/** Filtreli arama — SQL sayfalama (tüm tabloyu belleğe almaz). */
async function fetchListingsPageFast(
  supabase: SupabaseClient,
  params: ListingListParams
): Promise<{ rows: ListingRow[]; total: number }> {
  const { page, pageSize, ...filterParams } = params;
  const start = (page - 1) * pageSize;
  const end = start + pageSize - 1;
  const customSort = Boolean(
    filterParams.sort && filterParams.sort !== "newest"
  );
  const pinBoosts = !customSort && listingListPinsActiveBoosts(filterParams);

  const runPage = async () => {
    // Toplam: acil hariç tutma uygulanmaz (aktif ilan sayısı doğru kalsın).
    const countFilters = {
      ...filterParams,
      excludeActiveAcil: false,
    };
    let countQ = applyApprovedLiveFilter(
      supabase.from("listings").select("id", { count: "exact", head: true })
    );
    countQ = applyListingListFilters(countQ, countFilters);

    let dataQ = applyApprovedLiveFilter(
      supabase.from("listings").select(LISTING_SELECT)
    );
    dataQ = applyListingListFilters(dataQ, {
      ...filterParams,
      excludeActiveBoost: pinBoosts,
    });
    dataQ = applyListingOrder(dataQ, filterParams.sort);

    const pinnedQ =
      pinBoosts && page === 1
        ? applyListingListFilters(
            applyApprovedLiveFilter(
              supabase.from("listings").select(LISTING_SELECT)
            ),
            filterParams
          )
            .gt("featured_until", new Date().toISOString())
            .order("featured_until", { ascending: false, nullsFirst: false })
            .limit(50)
        : Promise.resolve({ data: [], error: null });

    return Promise.all([countQ, dataQ.range(start, end), pinnedQ]);
  };

  let [
    { count, error: countErr },
    { data, error: dataErr },
    { data: pinnedData, error: pinnedErr },
  ] = await runPage();
  if (
    (countErr && noteApprovedLiveFilterError(countErr.message)) ||
    (dataErr && noteApprovedLiveFilterError(dataErr.message)) ||
    (pinnedErr && noteApprovedLiveFilterError(pinnedErr.message))
  ) {
    [
      { count, error: countErr },
      { data, error: dataErr },
      { data: pinnedData, error: pinnedErr },
    ] = await runPage();
  }
  if (pinnedErr) {
    console.warn("fetchListingsPageFast pinned:", pinnedErr.message);
  }

  if (countErr) {
    console.warn("fetchListingsPageFast count:", countErr.message);
  }
  if (dataErr) {
    console.warn("fetchListingsPageFast:", dataErr.message);
  }

  const raw = (dataErr ? [] : (data ?? [])) as unknown as ListingRow[];
  const galeriRows = await fetchGaleriListingsForHome(supabase, filterParams, {
    start,
    end,
  });
  const pinned = (pinnedErr ? [] : (pinnedData ?? [])) as unknown as ListingRow[];
  const merged = mergeListingRowsById(raw, galeriRows);
  const rows = customSort
    ? merged
    : sortListingFeedRows(mergeListingRowsById(pinned, merged), params);
  return {
    rows,
    total: Math.max(count ?? 0, merged.length),
  };
}

/** Onaylı ilanlar — pulse + created_at birleşik sıralama için (ince kolon). */
async function fetchAllApprovedListingsForFeedSort(
  supabase: SupabaseClient,
  params: Omit<ListingListParams, "page" | "pageSize">
): Promise<ListingRow[]> {
  const batchSize = 1000;
  let from = 0;
  const out: ListingRow[] = [];
  let selectCols = FEED_SORT_SELECT;

  for (;;) {
    let q = applyApprovedLiveFilter(
      supabase.from("listings").select(selectCols)
    ).order("created_at", { ascending: false, nullsFirst: false });

    q = applyListingListFilters(q, params);
    let { data, error } = await q.range(from, from + batchSize - 1);
    if (error && /feed_sort_tier|cover_quality_score|activated_at|feature_boost/i.test(error.message)) {
      selectCols = "id, created_at, featured_until, featured_started_at, cover_quality_score, quality_demoted_at, vehicle_model";
      q = applyApprovedLiveFilter(
        supabase.from("listings").select(selectCols)
      ).order("created_at", { ascending: false, nullsFirst: false });
      q = applyListingListFilters(q, params);
      ({ data, error } = await q.range(from, from + batchSize - 1));
    }
    if (error && noteApprovedLiveFilterError(error.message)) {
      q = applyApprovedLiveFilter(
        supabase.from("listings").select(selectCols)
      ).order("created_at", { ascending: false, nullsFirst: false });
      q = applyListingListFilters(q, params);
      ({ data, error } = await q.range(from, from + batchSize - 1));
    }

    if (error) {
      console.warn("fetchAllApprovedListingsForFeedSort:", error.message);
      break;
    }

    const rows = (data ?? []) as unknown as ListingRow[];
    out.push(...rows);
    if (rows.length < batchSize) break;
    from += batchSize;
  }

  const filtered = params.vehicleEngineOther
    ? out.filter((row) => {
        const pkg = row.vehicle_engine_package_id
          ? String(row.vehicle_engine_package_id)
          : "";
        if (
          pkg &&
          (params.vehicleEngineOtherExcludedPackageIds ?? []).includes(pkg)
        ) {
          return false;
        }
        const modelKey = normalizeListingModelKey(row.vehicle_model);
        const hasKnownEngine = (
          params.vehicleEngineOtherExcludedModelTerms ?? []
        ).some((term) => {
          const key = normalizeListingModelKey(term);
          return key && modelKey.includes(key);
        });
        return !hasKnownEngine;
      })
    : out;

  return sortListingFeedRows(filtered, params);
}

async function fetchListingsByIdsPreserveOrder(
  supabase: SupabaseClient,
  ids: string[]
): Promise<ListingRow[]> {
  if (ids.length === 0) return [];
  let q = applyApprovedLiveFilter(
    supabase.from("listings").select(LISTING_SELECT).in("id", ids)
  );
  let { data, error } = await q;
  if (error && noteApprovedLiveFilterError(error.message)) {
    ({ data, error } = await applyApprovedLiveFilter(
      supabase.from("listings").select(LISTING_SELECT).in("id", ids)
    ));
  }
  if (error) {
    console.warn("fetchListingsByIdsPreserveOrder:", error.message);
    return [];
  }
  const map = new Map(
    ((data ?? []) as unknown as ListingRow[])
      .filter((row) => row.id)
      .map((row) => [String(row.id), row])
  );
  return ids
    .map((id) => map.get(id))
    .filter((row): row is ListingRow => row != null);
}

export async function fetchListingsPage(
  supabase: SupabaseClient,
  params: ListingListParams
): Promise<{ rows: ListingRow[]; total: number }> {
  const { page, pageSize, ...filterParams } = params;

  if (!listingListNeedsFullFeedSort(filterParams)) {
    return fetchListingsPageFast(supabase, { page, pageSize, ...filterParams });
  }

  const sorted = await fetchAllApprovedListingsForFeedSort(
    supabase,
    filterParams
  );
  const start = (page - 1) * pageSize;
  const slice = sorted.slice(start, start + pageSize);
  const ids = slice
    .map((row) => (row.id != null ? String(row.id) : ""))
    .filter(Boolean);
  const rows = await fetchListingsByIdsPreserveOrder(supabase, ids);

  // Acil satırına alınanlar listeden çıkarılır ama toplam aktif sayıya dahil.
  let total = sorted.length;
  if (filterParams.excludeActiveAcil) {
    let countQ = applyApprovedLiveFilter(
      supabase.from("listings").select("id", { count: "exact", head: true })
    );
    countQ = applyListingListFilters(countQ, {
      ...filterParams,
      excludeActiveAcil: false,
    });
    let { count, error } = await countQ;
    if (error && noteApprovedLiveFilterError(error.message)) {
      countQ = applyApprovedLiveFilter(
        supabase.from("listings").select("id", { count: "exact", head: true })
      );
      countQ = applyListingListFilters(countQ, {
        ...filterParams,
        excludeActiveAcil: false,
      });
      ({ count, error } = await countQ);
    }
    if (!error && count != null) total = count;
  }

  return {
    rows,
    total,
  };
}

export async function fetchRecentListings(
  supabase: SupabaseClient,
  limit: number
): Promise<ListingRow[]> {
  let q = applyApprovedLiveFilter(
    supabase.from("listings").select(LISTING_SELECT)
  )
    .order("created_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  let { data, error } = await q;
  if (error && noteApprovedLiveFilterError(error.message)) {
    ({ data, error } = await applyApprovedLiveFilter(
      supabase.from("listings").select(LISTING_SELECT)
    )
      .order("created_at", { ascending: false, nullsFirst: false })
      .limit(limit));
  }

  if (error) {
    console.warn("recent listings:", error.message);
    return [];
  }
  return (data ?? []) as unknown as ListingRow[];
}

/** Vitrin: kampanya süresi dolmamış öne çıkarma ilanları. */
export async function fetchFeaturedLiveListings(
  supabase: SupabaseClient,
  limit: number
): Promise<ListingRow[]> {
  const nowIso = new Date().toISOString();
  let q = applyApprovedLiveFilter(
    supabase.from("listings").select(LISTING_SELECT)
  )
    .gt("featured_until", nowIso)
    .order("featured_until", { ascending: false, nullsFirst: false })
    .limit(limit);
  let { data, error } = await q;
  if (error && noteApprovedLiveFilterError(error.message)) {
    ({ data, error } = await applyApprovedLiveFilter(
      supabase.from("listings").select(LISTING_SELECT)
    )
      .gt("featured_until", nowIso)
      .order("featured_until", { ascending: false, nullsFirst: false })
      .limit(limit));
  }
  if (error) {
    console.warn("fetchFeaturedLiveListings:", error.message);
    return [];
  }
  return (data ?? []) as unknown as ListingRow[];
}

/** Acil vitrin — acil_until; öne çıkarma (featured_*) ile karıştırılmaz. */
export async function fetchAcilLiveListings(
  supabase: SupabaseClient,
  limit: number
): Promise<ListingRow[]> {
  const nowIso = new Date().toISOString();
  let q = applyApprovedLiveFilter(
    supabase.from("listings").select(LISTING_SELECT)
  )
    .gt("acil_until", nowIso)
    .order("acil_until", { ascending: false, nullsFirst: false })
    .limit(limit);
  let { data, error } = await q;
  if (error) {
    if (/acil_until/i.test(error.message)) {
      console.warn(
        "fetchAcilLiveListings: acil_until kolonu yok — migration uygula."
      );
      return [];
    }
    if (noteApprovedLiveFilterError(error.message)) {
      ({ data, error } = await applyApprovedLiveFilter(
        supabase.from("listings").select(LISTING_SELECT)
      )
        .gt("acil_until", nowIso)
        .order("acil_until", { ascending: false, nullsFirst: false })
        .limit(limit));
    }
  }
  if (error) {
    console.warn("fetchAcilLiveListings:", error.message);
    return [];
  }
  return (data ?? []) as unknown as ListingRow[];
}

/** Sıfır araçlar vitrini — sifir_until; acil / featured ile karıştırılmaz. */
export async function fetchSifirLiveListings(
  supabase: SupabaseClient,
  limit: number
): Promise<ListingRow[]> {
  const nowIso = new Date().toISOString();
  let q = applyApprovedLiveFilter(
    supabase.from("listings").select(LISTING_SELECT)
  )
    .gt("sifir_until", nowIso)
    .order("sifir_until", { ascending: false, nullsFirst: false })
    .limit(limit);
  let { data, error } = await q;
  if (error) {
    if (/sifir_until/i.test(error.message)) {
      console.warn(
        "fetchSifirLiveListings: sifir_until kolonu yok — migration uygula."
      );
      return [];
    }
    if (noteApprovedLiveFilterError(error.message)) {
      ({ data, error } = await applyApprovedLiveFilter(
        supabase.from("listings").select(LISTING_SELECT)
      )
        .gt("sifir_until", nowIso)
        .order("sifir_until", { ascending: false, nullsFirst: false })
        .limit(limit));
    }
  }
  if (error) {
    console.warn("fetchSifirLiveListings:", error.message);
    return [];
  }
  return (data ?? []) as unknown as ListingRow[];
}

/** SEO URL: `listing_number` benzersiz (8 hane). */
export async function fetchListingByNumber(
  supabase: SupabaseClient,
  listingNumber: string
): Promise<ListingRow | null> {
  const n = Number(listingNumber);
  if (!Number.isFinite(n)) return null;

  let q = applyApprovedLiveFilter(supabase.from("listings").select("*"))
    .eq("listing_number", n)
    .maybeSingle();
  let { data, error } = await q;
  if (error && noteApprovedLiveFilterError(error.message)) {
    ({ data, error } = await applyApprovedLiveFilter(
      supabase.from("listings").select("*")
    )
      .eq("listing_number", n)
      .maybeSingle());
  }

  if (error) {
    console.warn("listing by number:", error.message);
    return null;
  }
  if (!data || typeof data !== "object") return null;
  return data as ListingRow;
}

export type ListingDetailAccessMode =
  | "public"
  | "suspended_owner"
  | "suspended_admin"
  | "expired_owner"
  | "expired_admin";

/**
 * İlan detay: onaylı herkese açık; askıya alınmışsa sahibi veya admin görebilir (RLS izin veriyorsa).
 */
export async function fetchListingForDetailPage(
  supabase: SupabaseClient,
  listingNumber: string,
  viewerUserId: string | null,
  options?: { viewerIsAdmin?: boolean }
): Promise<{ listing: ListingRow; access: ListingDetailAccessMode } | null> {
  const n = Number(listingNumber);
  if (!Number.isFinite(n)) return null;

  const fromListings = await supabase
    .from("listings")
    .select("*")
    .eq("listing_number", n)
    .maybeSingle();

  let data = fromListings.data;
  let storageTable = "listings";
  if (fromListings.error) {
    console.warn("fetchListingForDetailPage:", fromListings.error.message);
  }
  if (!data || typeof data !== "object") {
    const fromGaleri = await supabase
      .from("galeri_listings")
      .select("*")
      .eq("listing_number", n)
      .maybeSingle();
    if (fromGaleri.data && typeof fromGaleri.data === "object") {
      data = fromGaleri.data;
      storageTable = "galeri_listings";
    }
  }
  if (!data || typeof data !== "object") return null;

  const row = {
    ...(data as ListingRow),
    _storage_table: storageTable,
    dealer_type_scope:
      (data as ListingRow).dealer_type_scope ??
      (storageTable === "galeri_listings" ? "galeri" : null),
  } as ListingRow;
  const status = String(row.moderation_status ?? "").toLowerCase();
  const ownerId = row.user_id != null ? String(row.user_id) : "";
  const viewer = viewerUserId?.trim() ?? "";
  const viewerIsAdmin = options?.viewerIsAdmin === true;

  if (status === "approved") {
    const activation = listingActivationStatusOf(row);
    const activationPassive =
      activation !== "" && activation !== ACTIVATION_STATUS_ACTIVE;
    if (activationPassive || listingIsPastActiveWindow(row)) {
      if (viewer && ownerId && viewer === ownerId) {
        return { listing: row, access: "expired_owner" };
      }
      if (viewerIsAdmin) {
        return { listing: row, access: "expired_admin" };
      }
      return null;
    }
    return { listing: row, access: "public" };
  }

  if (status === "suspended") {
    if (viewer && ownerId && viewer === ownerId) {
      return { listing: row, access: "suspended_owner" };
    }
    if (viewerIsAdmin) {
      return { listing: row, access: "suspended_admin" };
    }
    return null;
  }

  if (status === "expired") {
    if (viewer && ownerId && viewer === ownerId) {
      return { listing: row, access: "expired_owner" };
    }
    if (viewerIsAdmin) {
      return { listing: row, access: "expired_admin" };
    }
    return null;
  }

  return null;
}

export function isListingSuspended(listing: ListingRow): boolean {
  return String(listing.moderation_status ?? "").toLowerCase() === "suspended";
}

export function isListingExpiredStatus(listing: ListingRow): boolean {
  return String(listing.moderation_status ?? "").toLowerCase() === "expired";
}

/** Ücretsiz hak bitince kaydedilen / ödeme bekleyen pasif ilan. */
export function isListingPassivePaymentStatus(listing: ListingRow): boolean {
  return (
    listingActivationStatusOf(listing) === "passive_payment_required"
  );
}

/** activation_status aktif değil (pasif ödeme / süre doldu vb.). */
export function isListingActivationInactive(listing: ListingRow): boolean {
  const status = listingActivationStatusOf(listing);
  return status !== "" && status !== ACTIVATION_STATUS_ACTIVE;
}

export async function fetchListingsByIds(
  supabase: SupabaseClient,
  ids: string[]
): Promise<ListingRow[]> {
  if (ids.length === 0) return [];
  let q = applyApprovedLiveFilter(
    supabase.from("listings").select(LISTING_SELECT)
  ).in("id", ids);
  let { data, error } = await q;
  if (error && noteApprovedLiveFilterError(error.message)) {
    ({ data, error } = await applyApprovedLiveFilter(
      supabase.from("listings").select(LISTING_SELECT)
    ).in("id", ids));
  }

  if (error) {
    console.warn("fetchListingsByIds:", error.message);
    return [];
  }
  return (data ?? []) as unknown as ListingRow[];
}

/** Favoriler: yayından düşmüş ilanlar da gelsin (RLS izin verirse). */
export async function fetchListingsByIdsAny(
  supabase: SupabaseClient,
  ids: string[]
): Promise<ListingRow[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from("listings")
    .select(LISTING_SELECT)
    .in("id", ids);
  if (error) {
    console.warn("fetchListingsByIdsAny:", error.message);
    return fetchListingsByIds(supabase, ids);
  }
  return (data ?? []) as unknown as ListingRow[];
}

const LISTING_OWNER_MINIMAL_SELECT = [
  "id",
  "listing_number",
  "title",
  "price",
  "image_url",
  "city_name",
  "city_id",
  "category_id",
  "vehicle_brand_id",
  "vehicle_model",
  "vehicle_year",
  "fuel_type",
  "transmission_type",
  "vehicle_mileage",
  "created_at",
  "user_id",
  "moderation_status",
  "featured_until",
  "featured_started_at",
  "activation_status",
  "activated_at",
  "live_until",
  "acil_until",
  "acil_started_at",
  "dealer_type_scope",
  "rental_only",
  "eids_status",
  "eids_verified_at",
].join(", ");

/** Oturum açmış kullanıcının kendi ilanları (moderasyon filtresi yok; RLS ile sınırlanır). */
export async function fetchListingsForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<ListingRow[]> {
  // 1) RPC — select/embed kırılmalarından bağımsız.
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc(
      "owner_account_listings",
      { p_user_id: userId }
    );
    if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
      return rpcData as unknown as ListingRow[];
    }
    if (rpcErr) {
      console.warn("fetchListingsForUser rpc:", rpcErr.message);
    }
  } catch (e) {
    console.warn("fetchListingsForUser rpc:", e);
  }

  const run = async (select: string) =>
    supabase
      .from("listings")
      .select(select)
      .eq("user_id", userId)
      .order("created_at", { ascending: false, nullsFirst: false });

  let { data, error } = await run(LISTING_SELECT);
  if (error) {
    console.warn("fetchListingsForUser:", error.message);
    ({ data, error } = await run(LISTING_OWNER_MINIMAL_SELECT));
    if (error) {
      console.warn("fetchListingsForUser fallback:", error.message);
      return [];
    }
  }

  const rows = (data ?? []) as unknown as ListingRow[];

  // Galeri stoğu da Hesabım’da görünsün (ayrı tabloda olabilir).
  // galeri_listings’te rental_only / eids / acil kolonları yok.
  const GALERI_OWNER_SELECT = [
    "id",
    "listing_number",
    "title",
    "price",
    "image_url",
    "city_name",
    "city_id",
    "category_id",
    "vehicle_brand_id",
    "vehicle_model",
    "vehicle_year",
    "fuel_type",
    "transmission_type",
    "vehicle_mileage",
    "created_at",
    "user_id",
    "moderation_status",
    "featured_until",
    "featured_started_at",
    "activation_status",
    "activated_at",
    "live_until",
  ].join(", ");
  try {
    const galeri = await supabase
      .from("galeri_listings")
      .select(GALERI_OWNER_SELECT)
      .eq("user_id", userId)
      .order("created_at", { ascending: false, nullsFirst: false });
    if (!galeri.error && galeri.data?.length) {
      const seen = new Set(rows.map((r) => String(r.id ?? "")));
      for (const g of galeri.data as unknown as ListingRow[]) {
        const id = String(g.id ?? "");
        if (id && !seen.has(id)) rows.push(g);
      }
      rows.sort((a, b) => {
        const da = Date.parse(String(a.created_at ?? "")) || 0;
        const db = Date.parse(String(b.created_at ?? "")) || 0;
        return db - da;
      });
    } else if (galeri.error) {
      console.warn("fetchListingsForUser galeri:", galeri.error.message);
    }
  } catch (e) {
    console.warn("fetchListingsForUser galeri:", e);
  }

  return rows;
}

/** Herkesin görebileceği profil ziyaret sayfası için: yalnızca onaylı ilanlar. */
export async function fetchApprovedListingsForUserPublic(
  supabase: SupabaseClient,
  userId: string,
  limit = 60
): Promise<ListingRow[]> {
  let q = applyApprovedLiveFilter(
    supabase.from("listings").select(LISTING_SELECT)
  )
    .eq("user_id", userId)
    .order("created_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  let { data, error } = await q;
  if (error && noteApprovedLiveFilterError(error.message)) {
    ({ data, error } = await applyApprovedLiveFilter(
      supabase.from("listings").select(LISTING_SELECT)
    )
      .eq("user_id", userId)
      .order("created_at", { ascending: false, nullsFirst: false })
      .limit(limit));
  }

  if (error) {
    console.warn("fetchApprovedListingsForUserPublic:", error.message);
    return [];
  }
  return (data ?? []) as unknown as ListingRow[];
}

/** İlan sahibinin düzenleme formu için (geniş kolon seti). */
export async function fetchListingForOwnerByNumber(
  supabase: SupabaseClient,
  listingNumber: string,
  userId: string
): Promise<ListingRow | null> {
  const raw = String(listingNumber ?? "").trim();
  if (!raw) return null;

  const byUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      raw
    );

  const run = async (select: string) => {
    let q = supabase.from("listings").select(select).eq("user_id", userId);
    if (byUuid) {
      q = q.eq("id", raw);
    } else {
      const n = Number(raw);
      if (!Number.isFinite(n)) return { data: null, error: { message: "bad number" } };
      q = q.eq("listing_number", n);
    }
    return q.maybeSingle();
  };

  let { data, error } = await run(LISTING_OWNER_EDIT_SELECT);

  // Eksik kolon (ör. images) select’i patlatırsa dar sete düş.
  if (error) {
    console.warn("fetchListingForOwnerByNumber:", error.message);
    const fallback = await run(LISTING_SELECT);
    data = fallback.data;
    error = fallback.error;
    if (error) {
      console.warn("fetchListingForOwnerByNumber fallback:", error.message);
      return null;
    }
  }

  if (!data || typeof data !== "object") return null;
  return data as unknown as ListingRow;
}

export async function fetchProfilePublic(
  supabase: SupabaseClient,
  userId: string
): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,username,full_name,avatar_url,created_at")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.warn("profiles:", error.message);
    return null;
  }
  return data as Record<string, unknown> | null;
}

export function buildCategoryMap(cats: CategoryRow[]): Map<string, CategoryRow> {
  return new Map(cats.map((c) => [c.id, c]));
}

export function buildCityMap(cities: CityRow[]): Map<string, CityRow> {
  return new Map(cities.map((c) => [c.id, c]));
}

/** `city_name` boşsa `city_id` + şehir listesinden ad üretir (kartlarda gösterim). */
export function resolveListingCityDisplay(
  listing: ListingRow,
  cityMap: Map<string, CityRow>
): string | null {
  const direct =
    listing.city_name != null ? String(listing.city_name).trim() : "";
  if (direct) return direct;
  const id = listing.city_id;
  if (!id) return null;
  const n = cityMap.get(String(id))?.name;
  const t = n != null ? String(n).trim() : "";
  return t || null;
}

export function buildBrandMap(brands: VehicleBrandRow[]): Map<string, VehicleBrandRow> {
  return new Map(brands.map((b) => [b.id, b]));
}

/** İlan sayısı gösterimi (örn. filtre etiketleri) */
export function formatListingCount(n: number): string {
  return n.toLocaleString("tr-TR");
}

/** Onaylı ilan toplamı (sayfalama dışı) */
export async function fetchApprovedListingsTotal(
  supabase: SupabaseClient
): Promise<number> {
  let q = applyApprovedLiveFilter(
    supabase.from("listings").select("*", { count: "exact", head: true })
  );
  let { count, error } = await q;
  if (error && noteApprovedLiveFilterError(error.message)) {
    ({ count, error } = await applyApprovedLiveFilter(
      supabase.from("listings").select("*", { count: "exact", head: true })
    ));
  }

  if (error) {
    console.warn("approved listings total:", error.message);
    return 0;
  }
  return count ?? 0;
}

export type ListingCountGroupField =
  | "category_id"
  | "city_id"
  | "vehicle_brand_id"
  | "vehicle_engine_package_id";

/**
 * Vitrindeki canlı ilanları (onaylı + aktif + 30 gün) tek alana göre sayar.
 * `vehicle_brand_id` + `categoryId`: yalnız o kategorideki marka dağılımı.
 */
export async function fetchApprovedListingCountsByField(
  supabase: SupabaseClient,
  field: ListingCountGroupField,
  options?: { categoryId?: string | null }
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const pageSize = 1000;
  let from = 0;

  for (;;) {
    const run = () => {
      let q = applyApprovedLiveFilter(
        supabase.from("listings").select(field)
      );
      if (options?.categoryId) {
        q = q.eq("category_id", options.categoryId);
      }
      return q.range(from, from + pageSize - 1);
    };
    let { data, error } = await run();
    if (error && noteApprovedLiveFilterError(error.message)) {
      ({ data, error } = await run());
    }
    if (error) {
      console.warn("listing counts by field:", field, error.message);
      return map;
    }
    const rows = (data ?? []) as Record<string, string | null>[];
    for (const row of rows) {
      const key = row[field];
      if (key == null || key === "") continue;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    if (rows.length < pageSize) break;
    from += pageSize;
  }
  return map;
}

/** `vehicle_model` metnini sayaç eşlemesi için normalize eder (trim + tr küçük harf). */
export function normalizeListingModelKey(s: string | null | undefined): string {
  return (s ?? "").trim().toLocaleLowerCase("tr");
}

/**
 * Kategori + marka için model satırı id → ilan sayısı.
 * `listings` tablosunda FK yok; `vehicle_model` metni model adıyla eşleştirilir.
 */
export async function fetchApprovedListingCountsByVehicleBrandModelId(
  supabase: SupabaseClient,
  options: { categoryId: string; vehicleBrandId: string }
): Promise<Map<string, number>> {
  const models = await fetchBrandModels(supabase, options.vehicleBrandId);
  if (models.length === 0) return new Map();

  const map = new Map<string, number>();
  const byModelText = await fetchApprovedListingCountsByVehicleModel(
    supabase,
    options
  );

  for (const model of models) {
    const needle = normalizeListingModelKey(model.name ?? model.code);
    if (!needle) continue;
    let count = 0;
    for (const [listingKey, c] of byModelText) {
      if (
        listingKey === needle ||
        listingKey.startsWith(`${needle} `) ||
        listingKey.includes(` ${needle} `) ||
        listingKey.endsWith(` ${needle}`)
      ) {
        count += c;
      }
    }
    if (count > 0) map.set(model.id, count);
  }

  const modelIds = models.map((model) => model.id).filter(Boolean);
  const { data: bodyRows, error: bodyErr } = await supabase
    .from("vehicle_model_body_styles")
    .select("id,model_id")
    .in("model_id", modelIds);

  if (bodyErr || !bodyRows?.length) {
    if (bodyErr) {
      console.warn("model count body styles:", bodyErr.message);
    }
    return map;
  }

  const bodyToModel = new Map<string, string>();
  const bodyIds: string[] = [];
  for (const row of bodyRows as { id?: string | null; model_id?: string | null }[]) {
    if (!row.id || !row.model_id) continue;
    bodyToModel.set(row.id, row.model_id);
    bodyIds.push(row.id);
  }
  if (bodyIds.length === 0) return map;

  const { data: engineRows, error: engineErr } = await supabase
    .from("vehicle_body_style_engines")
    .select("id,body_style_id")
    .in("body_style_id", bodyIds);

  if (engineErr || !engineRows?.length) {
    if (engineErr) {
      console.warn("model count engines:", engineErr.message);
    }
    return map;
  }

  const engineToModel = new Map<string, string>();
  const engineIds: string[] = [];
  for (const row of engineRows as {
    id?: string | null;
    body_style_id?: string | null;
  }[]) {
    if (!row.id || !row.body_style_id) continue;
    const modelId = bodyToModel.get(row.body_style_id);
    if (!modelId) continue;
    engineToModel.set(row.id, modelId);
    engineIds.push(row.id);
  }
  if (engineIds.length === 0) return map;

  const { data: packageRows, error: packageErr } = await supabase
    .from("vehicle_engine_packages")
    .select("id,engine_id")
    .in("engine_id", engineIds);

  if (packageErr || !packageRows?.length) {
    if (packageErr) {
      console.warn("model count packages:", packageErr.message);
    }
    return map;
  }

  const packageCounts = await fetchApprovedListingCountsByField(
    supabase,
    "vehicle_engine_package_id",
    { categoryId: options.categoryId }
  );

  const hierarchyCounts = new Map<string, number>();
  for (const row of packageRows as {
    id?: string | null;
    engine_id?: string | null;
  }[]) {
    if (!row.id || !row.engine_id) continue;
    const modelId = engineToModel.get(row.engine_id);
    if (!modelId) continue;
    hierarchyCounts.set(
      modelId,
      (hierarchyCounts.get(modelId) ?? 0) + (packageCounts.get(row.id) ?? 0)
    );
  }

  for (const [modelId, hierarchyCount] of hierarchyCounts) {
    map.set(modelId, Math.max(map.get(modelId) ?? 0, hierarchyCount));
  }
  return map;
}

export async function fetchApprovedListingCountsByVehicleModel(
  supabase: SupabaseClient,
  options: { categoryId: string; vehicleBrandId: string }
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const pageSize = 1000;
  let from = 0;

  for (;;) {
    const run = () =>
      applyApprovedLiveFilter(
        supabase.from("listings").select("vehicle_model")
      )
        .eq("category_id", options.categoryId)
        .eq("vehicle_brand_id", options.vehicleBrandId)
        .range(from, from + pageSize - 1);
    let { data, error } = await run();
    if (error && noteApprovedLiveFilterError(error.message)) {
      ({ data, error } = await run());
    }

    if (error) {
      console.warn("listing counts by vehicle_model:", error.message);
      return map;
    }
    const rows = (data ?? []) as {
      vehicle_model?: string | null;
    }[];
    for (const row of rows) {
      const key = normalizeListingModelKey(row.vehicle_model);
      if (!key) continue;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    if (rows.length < pageSize) break;
    from += pageSize;
  }
  return map;
}

export async function fetchApprovedListingCountsByEnginePackages(
  supabase: SupabaseClient,
  engineIds: string[],
  options?: {
    categoryId: string;
    vehicleBrandId: string;
    vehicleModel: string;
  }
): Promise<Map<string, number>> {
  if (engineIds.length === 0) return new Map();

  const engineToPackages = new Map<string, string[]>();
  const packageToEngine = new Map<string, string>();
  for (const engineId of engineIds) {
    const { data } = await supabase
      .from("vehicle_engine_packages")
      .select("id")
      .eq("engine_id", engineId);

    if (data && data.length > 0) {
      const ids = data.map((p) => p.id).filter(Boolean);
      engineToPackages.set(engineId, ids);
      for (const id of ids) packageToEngine.set(id, engineId);
    }
  }

  const allPackageIds = Array.from(engineToPackages.values()).flat();

  const engineCounts = new Map<string, number>();
  if (allPackageIds.length > 0) {
    const runPackages = () =>
      applyApprovedLiveFilter(
        supabase.from("listings").select("vehicle_engine_package_id")
      ).in("vehicle_engine_package_id", allPackageIds);
    let { data, error } = await runPackages();
    if (error && noteApprovedLiveFilterError(error.message)) {
      ({ data, error } = await runPackages());
    }

    if (!error && data) {
      for (const row of data as {
        vehicle_engine_package_id?: string | null;
      }[]) {
        const pkgId = row.vehicle_engine_package_id;
        const engineId = pkgId ? packageToEngine.get(pkgId) : undefined;
        if (!engineId) continue;
        engineCounts.set(engineId, (engineCounts.get(engineId) ?? 0) + 1);
      }
    }
  }

  if (!options) return engineCounts;

  const { data: engineRows } = await supabase
    .from("vehicle_body_style_engines")
    .select("id,name")
    .in("id", engineIds);
  const engines = ((engineRows ?? []) as { id?: string | null; name?: string | null }[])
    .map((row) => ({
      id: row.id ?? "",
      label: row.name?.trim() ?? "",
      key: normalizeListingModelKey(row.name),
    }))
    .filter((row) => row.id && row.key)
    .sort((a, b) => b.key.length - a.key.length);
  if (engines.length === 0) return engineCounts;

  const escModel = options.vehicleModel
    .trim()
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
  const runLegacy = () =>
    applyApprovedLiveFilter(
      supabase
        .from("listings")
        .select("vehicle_model,vehicle_engine_package_id")
    )
      .eq("category_id", options.categoryId)
      .eq("vehicle_brand_id", options.vehicleBrandId)
      .ilike("vehicle_model", `%${escModel}%`);
  let { data: legacyRows, error: legacyError } = await runLegacy();
  if (legacyError && noteApprovedLiveFilterError(legacyError.message)) {
    const fallback = await runLegacy();
    legacyRows = fallback.data as typeof legacyRows;
    legacyError = fallback.error;
  }

  if (legacyError || !legacyRows) return engineCounts;

  for (const row of legacyRows as {
    vehicle_model?: string | null;
    vehicle_engine_package_id?: string | null;
  }[]) {
    if (row.vehicle_engine_package_id) continue;
    const listingKey = normalizeListingModelKey(row.vehicle_model);
    if (!listingKey) continue;
    const match = engines.find((engine) => listingKey.includes(engine.key));
    if (!match) continue;
    engineCounts.set(match.id, (engineCounts.get(match.id) ?? 0) + 1);
  }

  return engineCounts;
}

export type SitemapListingRow = {
  listingNumber: string;
  title: string;
  lastModified: Date | undefined;
};

/** Onaylı ilanlar — SEO site haritası (sayfalı, slug URL için başlık dahil). */
export async function fetchApprovedListingsForSitemap(
  supabase: SupabaseClient
): Promise<SitemapListingRow[]> {
  const pageSize = 1000;
  let from = 0;
  const out: SitemapListingRow[] = [];

  for (;;) {
    let q = applyApprovedLiveFilter(
      supabase.from("listings").select("listing_number,title,updated_at")
    )
      .order("listing_number", { ascending: true })
      .range(from, from + pageSize - 1);
    let { data, error } = await q;
    if (error && noteApprovedLiveFilterError(error.message)) {
      ({ data, error } = await applyApprovedLiveFilter(
        supabase.from("listings").select("listing_number,title,updated_at")
      )
        .order("listing_number", { ascending: true })
        .range(from, from + pageSize - 1));
    }

    if (error) {
      console.warn("sitemap listings:", error.message);
      break;
    }

    const rows = (data ?? []) as {
      listing_number?: number | string;
      title?: string | null;
      updated_at?: string | null;
    }[];

    for (const row of rows) {
      if (row.listing_number == null) continue;
      const listingNumber = String(row.listing_number).trim();
      if (!listingNumber) continue;
      let lastModified: Date | undefined;
      if (row.updated_at) {
        const d = new Date(row.updated_at);
        if (!Number.isNaN(d.getTime())) lastModified = d;
      }
      out.push({
        listingNumber,
        title: String(row.title ?? "ilan").trim() || "ilan",
        lastModified,
      });
    }

    if (rows.length < pageSize) break;
    from += pageSize;
  }

  return out;
}
