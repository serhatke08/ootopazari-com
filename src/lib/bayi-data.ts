/**
 * Bayi (Dealer) veri katmanı - Supabase sorguları
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  BayiApplication,
  DealerProfile,
  DealerType,
  DealerAnalytics,
} from "./bayi-types";
import { getDealerProfileTable, getDealerListingTable } from "./dealer-listing-tables";
import { shouldShowInPublicList } from "./bayi-application-status";
import {
  dealerSignboardPath,
  enrichDealersWithCoverUrls,
  firstBayiPhotoPath,
} from "./bayi-photos";
import { createSupabaseServiceClient } from "./supabase/service";
import {
  isListingActivationPassive,
  listingIsPastActiveWindow,
} from "./listing-quota";

function withSignedDealerPhotos(
  supabase: SupabaseClient,
  dealers: DealerProfile[]
) {
  return enrichDealersWithCoverUrls(
    supabase,
    dealers,
    createSupabaseServiceClient() ?? supabase
  );
}

/**
 * Kullanıcının belirli bir dealer type için başvurusunu getirir
 */
export async function fetchUserDealerApplication(
  supabase: SupabaseClient,
  userId: string,
  dealerType: DealerType
): Promise<BayiApplication | null> {
  const { data, error } = await supabase
    .from("bayi_applications")
    .select("*")
    .eq("user_id", userId)
    .eq("dealer_type", dealerType)
    .maybeSingle();

  if (error) {
    console.error("fetchUserDealerApplication error:", error);
    return null;
  }

  return data as BayiApplication | null;
}

/**
 * Public dealer listesini getirir (aktif üyeliği olanlar)
 */
export async function fetchPublicDealers(
  supabase: SupabaseClient,
  dealerType: DealerType,
  options?: {
    cityId?: string;
    searchQuery?: string;
    hasPhone?: boolean;
    sortBy?: "newest" | "name_asc" | "name_desc";
    limit?: number;
    offset?: number;
  }
): Promise<DealerProfile[]> {
  const tableName = getDealerProfileTable(dealerType);
  if (!tableName) {
    return fetchDealersFromApplications(supabase, dealerType, options);
  }

  const selectFull = `
      *,
      cities(name, country_id),
      bayi_applications(
        workplace_photos_json,
        signboard_photo_storage_path,
        status,
        payment_status,
        membership_expires_at,
        authorized_brands,
        working_hours,
        whatsapp_phone,
        first_name,
        last_name,
        company_founded_year
      )
    `;
  const selectCore = `
      *,
      cities(name, country_id),
      bayi_applications(
        workplace_photos_json,
        signboard_photo_storage_path,
        status,
        payment_status,
        membership_expires_at
      )
    `;
  const selectPlain = `*`;

  const run = (select: string) => {
    let query = supabase.from(tableName).select(select).eq("is_active", true);
    if (options?.cityId) query = query.eq("city_id", options.cityId);
    if (options?.hasPhone) query = query.not("contact_phone", "is", null);
    if (options?.searchQuery) {
      query = query.ilike("dealer_name", `%${options.searchQuery}%`);
    }
    if (options?.sortBy === "name_asc") {
      query = query.order("dealer_name", { ascending: true });
    } else if (options?.sortBy === "name_desc") {
      query = query.order("dealer_name", { ascending: false });
    } else {
      query = query.order("approved_at", { ascending: false, nullsFirst: false });
    }
    if (options?.limit) query = query.limit(options.limit);
    if (options?.offset) {
      query = query.range(
        options.offset,
        options.offset + (options.limit ?? 20) - 1
      );
    }
    return query;
  };

  let { data, error } = await run(selectFull);
  if (error) {
    const fallback = await run(selectCore);
    data = fallback.data;
    error = fallback.error;
  }
  if (error) {
    const plain = await run(selectPlain);
    data = plain.data;
    error = plain.error;
  }

  if (error) {
    console.error("fetchPublicDealers error:", error);
    return fetchDealersFromApplications(supabase, dealerType, options);
  }

  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  if (rows.length === 0) {
    return fetchDealersFromApplications(supabase, dealerType, options);
  }

  const filtered = rows
    .map((dealer) => mapDealerRow(dealer))
    .filter((dealer) =>
      dealer.application
        ? shouldShowInPublicList(dealer.application)
        : true
    );

  const withCovers = await withSignedDealerPhotos(supabase, filtered);
  return attachListingCounts(supabase, dealerType, withCovers);
}

async function fetchDealersFromApplications(
  supabase: SupabaseClient,
  dealerType: DealerType,
  options?: {
    cityId?: string;
    searchQuery?: string;
    hasPhone?: boolean;
    sortBy?: "newest" | "name_asc" | "name_desc";
    limit?: number;
    offset?: number;
  }
): Promise<DealerProfile[]> {
  const selectWithCity =
    "id, user_id, dealer_name, contact_phone, description, city_id, created_at, workplace_photos_json, signboard_photo_storage_path, status, payment_status, membership_expires_at, approved_at, working_hours, authorized_brands, whatsapp_phone, first_name, last_name, company_founded_year, cities(name, country_id)";
  const selectPlain =
    "id, user_id, dealer_name, contact_phone, description, city_id, created_at, workplace_photos_json, signboard_photo_storage_path, status, payment_status, membership_expires_at, approved_at, working_hours, authorized_brands, whatsapp_phone, first_name, last_name, company_founded_year";

  const run = (select: string) => {
    let query = supabase
      .from("bayi_applications")
      .select(select)
      .eq("dealer_type", dealerType)
      .eq("status", "approved");
    if (options?.cityId) query = query.eq("city_id", options.cityId);
    if (options?.hasPhone) query = query.not("contact_phone", "is", null);
    if (options?.searchQuery) {
      query = query.ilike("dealer_name", `%${options.searchQuery}%`);
    }
    if (options?.sortBy === "name_asc") {
      query = query.order("dealer_name", { ascending: true });
    } else if (options?.sortBy === "name_desc") {
      query = query.order("dealer_name", { ascending: false });
    } else {
      query = query.order("approved_at", {
        ascending: false,
        nullsFirst: false,
      });
    }
    if (options?.limit) query = query.limit(options.limit);
    if (options?.offset) {
      query = query.range(
        options.offset,
        options.offset + (options.limit ?? 20) - 1
      );
    }
    return query;
  };

  let { data, error } = await run(selectWithCity);
  if (error) {
    const fallback = await run(selectPlain);
    data = fallback.data;
    error = fallback.error;
  }
  if (error) {
    console.error("fetchDealersFromApplications error:", error);
    return [];
  }
  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  const mapped = rows.map((row) =>
    mapDealerRow({
      ...row,
      is_active: true,
      application: row,
      bayi_applications: row,
    })
  );
  const filtered = mapped.filter((dealer) =>
    shouldShowInPublicList(dealer.application ?? null)
  );
  const withCovers = await withSignedDealerPhotos(supabase, filtered);
  return attachListingCounts(supabase, dealerType, withCovers);
}

function mapDealerRow(dealer: Record<string, unknown>): DealerProfile {
  const cities = dealer.cities as
    | { name?: string; country_id?: string }
    | { name?: string; country_id?: string }[]
    | null;
  const city = Array.isArray(cities) ? cities[0] : cities;
  const appRaw = dealer.bayi_applications;
  const app = (Array.isArray(appRaw) ? appRaw[0] : appRaw) as
    | DealerProfile["application"]
    | undefined;
  return {
    ...(dealer as unknown as DealerProfile),
    city_name:
      (dealer.city_name as string | undefined) ??
      city?.name ??
      undefined,
    country_id: city?.country_id,
    authorized_brands:
      (dealer.authorized_brands as string | null | undefined) ??
      app?.authorized_brands ??
      null,
    working_hours:
      (dealer.working_hours as string | null | undefined) ??
      app?.working_hours ??
      null,
    whatsapp_phone:
      (dealer.whatsapp_phone as string | null | undefined) ??
      app?.whatsapp_phone ??
      null,
    first_name:
      (dealer.first_name as string | null | undefined) ??
      app?.first_name ??
      null,
    last_name:
      (dealer.last_name as string | null | undefined) ??
      app?.last_name ??
      null,
    company_founded_year:
      (dealer.company_founded_year as number | null | undefined) ??
      app?.company_founded_year ??
      null,
    application: app,
  };
}

export { turkishPersonName } from "./turkish-person-name";

export function companyAgeLabel(year?: number | null) {
  if (year == null || year < 1900) return "";
  const now = new Date().getFullYear();
  if (year > now) return "";
  return `${Math.max(1, now - year)} yıllık`;
}

async function attachListingCounts(
  supabase: SupabaseClient,
  dealerType: DealerType,
  dealers: DealerProfile[]
): Promise<DealerProfile[]> {
  const tableName = getDealerListingTable(dealerType);
  if (!tableName || dealers.length === 0) return dealers;
  const userIds = [
    ...new Set(
      dealers
        .map((dealer) => dealer.user_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  if (userIds.length === 0) return dealers;
  const { data } = await supabase
    .from(tableName)
    .select("user_id")
    .in("user_id", userIds)
    .eq("activation_status", "active");
  const counts: Record<string, number> = {};
  for (const row of data ?? []) {
    const uid = (row as { user_id?: string }).user_id;
    if (!uid) continue;
    counts[uid] = (counts[uid] ?? 0) + 1;
  }
  return dealers.map((dealer) => ({
    ...dealer,
    listing_count: counts[dealer.user_id ?? ""] ?? 0,
  }));
}

/**
 * Tek bir dealer profilini getirir
 */
export async function fetchDealerProfile(
  supabase: SupabaseClient,
  dealerType: DealerType,
  dealerId: string
): Promise<DealerProfile | null> {
  const tableName = getDealerProfileTable(dealerType);

  if (tableName) {
    const { data, error } = await supabase
      .from(tableName)
      .select(
        `
      *,
      cities(name, country_id),
      bayi_applications(
        workplace_photos_json,
        signboard_photo_storage_path,
        status,
        payment_status,
        membership_expires_at,
        authorized_brands,
        working_hours,
        whatsapp_phone,
        first_name,
        last_name,
        company_founded_year
      )
    `
      )
      .eq("id", dealerId)
      .maybeSingle();

    if (!error && data) {
      const mapped = mapDealerRow(data as unknown as Record<string, unknown>);
      const [enriched] = await withSignedDealerPhotos(supabase, [mapped]);
      const withCounts = await attachListingCounts(supabase, dealerType, [
        enriched ?? mapped,
      ]);
      return withCounts[0] ?? enriched ?? mapped;
    }
  }

  const { data: app, error: appError } = await supabase
    .from("bayi_applications")
    .select(
      "id, user_id, dealer_name, contact_phone, description, city_id, created_at, workplace_photos_json, signboard_photo_storage_path, status, payment_status, membership_expires_at, approved_at, working_hours, authorized_brands, whatsapp_phone, first_name, last_name, company_founded_year, cities(name, country_id)"
    )
    .eq("id", dealerId)
    .eq("dealer_type", dealerType)
    .maybeSingle();
  if (appError || !app) return null;
  const mapped = mapDealerRow({
    ...(app as unknown as Record<string, unknown>),
    is_active: true,
    application: app,
    bayi_applications: app,
  });
  const [enriched] = await withSignedDealerPhotos(supabase, [mapped]);
  const withCounts = await attachListingCounts(supabase, dealerType, [
    enriched ?? mapped,
  ]);
  return withCounts[0] ?? enriched ?? mapped;
}

/** Aktif bayi satırı — kullanıcı id ile (ilan detay galeri profili). */
export async function fetchActiveDealerByUserId(
  supabase: SupabaseClient,
  dealerType: DealerType,
  userId: string
): Promise<DealerProfile | null> {
  const tableName = getDealerProfileTable(dealerType);
  const id = userId.trim();
  if (!tableName || !id) return null;
  const { data, error } = await supabase
    .from(tableName)
    .select(
      `
      *,
      cities(name, country_id),
      bayi_applications(
        workplace_photos_json,
        signboard_photo_storage_path,
        first_name,
        last_name,
        company_founded_year
      )
    `
    )
    .eq("user_id", id)
    .eq("is_active", true)
    .maybeSingle();
  if (error || !data) return null;
  return mapDealerRow(data as unknown as Record<string, unknown>);
}

/**
 * Dealer için ilanları/ürünleri getirir
 */
export async function fetchDealerListings(
  supabase: SupabaseClient,
  dealerType: DealerType,
  dealerId: string,
  options?: {
    limit?: number;
    offset?: number;
    userId?: string;
  }
) {
  const tableName = getDealerListingTable(dealerType);
  const limit = options?.limit ?? 20;
  const offset = options?.offset ?? 0;
  const ownerId = options?.userId?.trim();
  const byId = new Map<string, Record<string, unknown>>();

  const ingest = (rows: Record<string, unknown>[] | null | undefined, table: string) => {
    for (const row of rows ?? []) {
      const id = String(row.id ?? "");
      if (!id || byId.has(id)) continue;
      byId.set(id, {
        ...row,
        _storage_table: table,
        dealer_type_scope:
          row.dealer_type_scope ?? (dealerType === "galeri" ? "galeri" : row.dealer_type_scope),
      });
    }
  };

  const load = async (table: string, filter: { column: string; value: string }) => {
    let query = supabase
      .from(table)
      .select("*")
      .eq(filter.column, filter.value)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    const { data, error } = await query;
    if (error) {
      console.error("fetchDealerListings error:", table, error.message);
      return;
    }
    ingest(data as Record<string, unknown>[] | null, table);
  };

  const loads: Promise<void>[] = [];
  if (tableName && ownerId) {
    loads.push(load(tableName, { column: "user_id", value: ownerId }));
  } else if (tableName) {
    loads.push(load(tableName, { column: "dealer_id", value: dealerId }));
  }
  if (
    ownerId &&
    (dealerType === "galeri" ||
      dealerType === "kiralama" ||
      dealerType === "parcaci" ||
      dealerType === "lastik" ||
      dealerType === "aksesuar")
  ) {
    loads.push(load("listings", { column: "user_id", value: ownerId }));
  }
  await Promise.all(loads);

  const rows = [...byId.values()].filter((row) =>
    keepDealerStorefrontRow(row, dealerType)
  );
  if (dealerType === "galeri") {
    return rows.filter((row) => {
      const table = String(row._storage_table ?? "");
      const scope = String(row.dealer_type_scope ?? "");
      return table === "galeri_listings" || scope === "galeri";
    });
  }
  if (dealerType === "kiralama") {
    return rows.filter((row) => {
      const table = String(row._storage_table ?? "");
      return table === "kiralik_listings" || row.rental_only === true;
    });
  }
  if (
    dealerType === "parcaci" ||
    dealerType === "lastik" ||
    dealerType === "aksesuar"
  ) {
    return rows.filter((row) => {
      const table = String(row._storage_table ?? "");
      const scope = String(row.dealer_type_scope ?? "");
      return (
        table === "parcaci_listings" ||
        scope === "parcaci" ||
        scope === "lastik" ||
        scope === "aksesuar"
      );
    });
  }
  return rows;
}

/** Pasif ilan hiçbir bayi vitrininde yok. Kiralama 30 gün penceresine takılmaz. */
function keepDealerStorefrontRow(
  row: Record<string, unknown>,
  dealerType: DealerType
): boolean {
  const listing = row as {
    activation_status?: unknown;
    activated_at?: unknown;
    created_at?: unknown;
    live_until?: unknown;
  };
  if (isListingActivationPassive(listing)) return false;
  if (dealerType === "kiralama") return true;
  return !listingIsPastActiveWindow(listing);
}

/**
 * Dealer analytics verilerini getirir (owner için)
 */
export async function fetchDealerAnalytics(
  supabase: SupabaseClient,
  dealerType: DealerType,
  userId: string
): Promise<DealerAnalytics | null> {
  // Bu fonksiyon dealer'ın kendi istatistiklerini getirir
  // Şimdilik basit bir implementasyon, daha sonra RPC'ye dönüştürülebilir

  const tableName = getDealerListingTable(dealerType);
  const profileTable = getDealerProfileTable(dealerType);

  // Toplam bayi sayısı
  const { count: totalDealers } = profileTable
    ? await supabase
        .from(profileTable)
        .select("*", { count: "exact", head: true })
        .eq("is_active", true)
    : await supabase
        .from("bayi_applications")
        .select("*", { count: "exact", head: true })
        .eq("dealer_type", dealerType)
        .eq("status", "approved");

  // Bekleyen başvurular
  const { count: pendingApps } = await supabase
    .from("bayi_applications")
    .select("*", { count: "exact", head: true })
    .eq("dealer_type", dealerType)
    .eq("status", "pending");

  const { data: listings } = tableName
    ? await supabase.from(tableName).select("id, price").eq("user_id", userId)
    : { data: [] as { id: string; price: number | null }[] };

  const listingIds = (listings ?? []).map((l) => l.id);

  // View counts
  let totalViews = 0;
  if (listingIds.length > 0) {
    const { count } = await supabase
      .from("listing_views")
      .select("*", { count: "exact", head: true })
      .in("listing_id", listingIds);
    totalViews = count ?? 0;
  }

  // Favorite counts
  let totalFavorites = 0;
  if (listingIds.length > 0) {
    const { count } = await supabase
      .from("user_favorites")
      .select("*", { count: "exact", head: true })
      .in("listing_id", listingIds);
    totalFavorites = count ?? 0;
  }

  const totalListings = listings?.length ?? 0;
  const avgViewsPerListing = totalListings > 0 ? totalViews / totalListings : 0;

  const prices = (listings ?? [])
    .map((l) => l.price)
    .filter((p): p is number => p != null);
  const avgPrice = prices.length > 0 ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;

  return {
    total_dealers: totalDealers ?? 0,
    pending_applications: pendingApps ?? 0,
    total_listings: totalListings,
    total_views: totalViews,
    total_favorites: totalFavorites,
    avg_views_per_listing: Math.round(avgViewsPerListing * 10) / 10,
    avg_listing_price: Math.round(avgPrice),
  };
}

/**
 * Bayi başvurusu oluşturur
 */
export async function createDealerApplication(
  supabase: SupabaseClient,
  userId: string,
  data: {
    dealer_type: DealerType;
    first_name: string;
    last_name: string;
    contact_phone: string;
    dealer_name: string;
    city_id: string;
    monthly_fee_amount: number;
    company_founded_year: number;
  }
) {
  const { data: result, error } = await supabase
    .from("bayi_applications")
    .insert({
      user_id: userId,
      dealer_type: data.dealer_type,
      first_name: data.first_name,
      last_name: data.last_name,
      contact_phone: data.contact_phone,
      dealer_name: data.dealer_name,
      city_id: data.city_id,
      company_founded_year: data.company_founded_year,
      monthly_fee_amount: data.monthly_fee_amount,
      status: "pending",
      payment_status: "unpaid",
    })
    .select()
    .single();

  if (error) {
    console.error("createDealerApplication error:", error);
    throw error;
  }

  return result as BayiApplication;
}

/**
 * Dealer cover image URL'ini çözümler
 */
export function resolveDealerCoverImageUrl(
  dealer: DealerProfile,
  supabaseUrl?: string
): string | null {
  if (dealer.cover_image_url) return dealer.cover_image_url;
  const path = firstBayiPhotoPath(dealer);
  if (!path || !supabaseUrl) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const base = supabaseUrl.replace(/\/$/, "");
  const cleaned = path.replace(/^\/+/, "").replace(/^bayi-application-docs\//, "");
  return `${base}/storage/v1/object/public/bayi-application-docs/${cleaned}`;
}

export function resolveDealerLogoImageUrl(
  dealer: DealerProfile,
  supabaseUrl?: string
): string | null {
  if (dealer.logo_image_url) return dealer.logo_image_url;
  const path = dealerSignboardPath(dealer);
  if (!path || !supabaseUrl) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const base = supabaseUrl.replace(/\/$/, "");
  const cleaned = path.replace(/^\/+/, "").replace(/^bayi-application-docs\//, "");
  return `${base}/storage/v1/object/public/bayi-application-docs/${cleaned}`;
}
