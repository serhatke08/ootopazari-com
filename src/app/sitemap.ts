import type { MetadataRoute } from "next";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSiteOrigin } from "@/lib/site-url";
import { tryGetSupabaseEnv } from "@/lib/env";
import { buildListingSeoPath } from "@/lib/listing-seo";
import { resolveListingSeoVehicleLabel } from "@/lib/listing-seo-label";
import { SEO_HUB_PAGES } from "@/lib/seo-hubs";
import { getAllSeoGuideSlugs } from "@/lib/seo-guides";
import { listingActiveCutoffIso } from "@/lib/listing-quota";
import { DEALER_TYPES, type DealerType } from "@/lib/bayi-types";
import { getDealerProfileTable } from "@/lib/dealer-listing-tables";
import { shouldShowInPublicList } from "@/lib/bayi-application-status";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export const revalidate = 3600;

const PAGE_SIZE = 1000;
const LABEL_CONCURRENCY = 6;

type SitemapEntry = MetadataRoute.Sitemap[number];

type ListingSitemapRow = Record<string, unknown> & {
  listing_number?: string | number | null;
  title?: string | null;
  description?: string | null;
  vehicle_model?: string | null;
  vehicle_brand_id?: string | null;
  vehicle_brand_model_id?: string | null;
  vehicle_engine_package_id?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  dealer_type_scope?: string | null;
};

type DealerSitemapRow = {
  id?: string | null;
  is_active?: boolean | null;
  approved_at?: string | null;
  created_at?: string | null;
  application_id?: string | null;
  bayi_applications?:
    | {
        status?: string | null;
        payment_status?: string | null;
        membership_expires_at?: string | null;
      }
    | {
        status?: string | null;
        payment_status?: string | null;
        membership_expires_at?: string | null;
      }[]
    | null;
};

type ApplicationSitemapRow = {
  id?: string | null;
  dealer_type?: string | null;
  status?: string | null;
  payment_status?: string | null;
  membership_expires_at?: string | null;
  approved_at?: string | null;
  created_at?: string | null;
};

function realDate(
  ...candidates: Array<string | null | undefined>
): Date | undefined {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const date = new Date(candidate);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return undefined;
}

function entry(
  url: string,
  lastModified: Date | undefined,
  changeFrequency: SitemapEntry["changeFrequency"],
  priority: number
): SitemapEntry {
  return lastModified
    ? { url, lastModified, changeFrequency, priority }
    : { url, changeFrequency, priority };
}

function liveListingFilter(nowIso: string, cutoffIso: string): string {
  return `live_until.gt."${nowIso}",and(live_until.is.null,activated_at.gte."${cutoffIso}"),and(live_until.is.null,activated_at.is.null,created_at.gte."${cutoffIso}")`;
}

async function fetchAllRows<T>(
  load: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  label: string
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await load(from, from + PAGE_SIZE - 1);
    if (error) {
      console.error(`Sitemap ${label} query failed:`, error.message);
      return rows;
    }
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await worker(items[index]);
    }
  }
  const runners = Array.from(
    { length: Math.min(concurrency, Math.max(items.length, 1)) },
    () => run()
  );
  await Promise.all(runners);
  return out;
}

function applicationOf(row: DealerSitemapRow) {
  const raw = row.bayi_applications;
  const app = Array.isArray(raw) ? raw[0] : raw;
  if (!app) return null;
  return {
    status: app.status as Parameters<typeof shouldShowInPublicList>[0] extends infer T
      ? T extends { status: infer S }
        ? S
        : never
      : never,
    payment_status: app.payment_status as Parameters<
      typeof shouldShowInPublicList
    >[0] extends infer T
      ? T extends { payment_status: infer S }
        ? S
        : never
      : never,
    membership_expires_at: app.membership_expires_at ?? null,
  };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getSiteOrigin();
  const nowIso = new Date().toISOString();
  const cutoffIso = listingActiveCutoffIso();
  const liveFilter = liveListingFilter(nowIso, cutoffIso);

  const staticPages: MetadataRoute.Sitemap = [
    entry(origin, undefined, "hourly", 1),
    ...SEO_HUB_PAGES.map((hub) =>
      entry(`${origin}${hub.path}`, undefined, "daily", 0.95)
    ),
    entry(`${origin}/acil`, undefined, "hourly", 0.85),
    entry(`${origin}/harita`, undefined, "daily", 0.8),
    entry(`${origin}/kategoriler`, undefined, "weekly", 0.8),
    entry(`${origin}/hakkimizda`, undefined, "monthly", 0.5),
    entry(`${origin}/iletisim`, undefined, "monthly", 0.5),
    ...DEALER_TYPES.map((dealerType) =>
      entry(`${origin}/bayi/${dealerType}`, undefined, "daily", 0.85)
    ),
    entry(`${origin}/rehber`, undefined, "weekly", 0.8),
    ...getAllSeoGuideSlugs().map((slug) =>
      entry(`${origin}/rehber/${slug}`, undefined, "monthly", 0.7)
    ),
    entry(`${origin}/ilan-one-cikar`, undefined, "monthly", 0.5),
  ];

  const env = tryGetSupabaseEnv();
  if (!env) return dedupe(staticPages);

  const supabase = createClient(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const listingSelect =
    "listing_number, title, description, vehicle_model, vehicle_brand_id, vehicle_brand_model_id, vehicle_engine_package_id, updated_at, created_at, dealer_type_scope";
  const galeriSelect =
    "listing_number, title, description, vehicle_model, vehicle_brand_id, updated_at, created_at";

  const [vehicleRows, galeriRows, partRows, dealerPages] = await Promise.all([
    fetchAllRows<ListingSitemapRow>(
      (from, to) =>
        supabase
          .from("listings")
          .select(listingSelect)
          .eq("moderation_status", "approved")
          .eq("activation_status", "active")
          .or(liveFilter)
          .order("updated_at", { ascending: false })
          .range(from, to),
      "listings"
    ),
    fetchAllRows<ListingSitemapRow>(
      (from, to) =>
        supabase
          .from("galeri_listings")
          .select(galeriSelect)
          .eq("moderation_status", "approved")
          .eq("activation_status", "active")
          .or(liveFilter)
          .order("updated_at", { ascending: false })
          .range(from, to),
      "galeri_listings"
    ),
    fetchAllRows<{
      id?: string | null;
      updated_at?: string | null;
      created_at?: string | null;
      activation_status?: string | null;
    }>(
      (from, to) =>
        supabase
          .from("parcaci_listings")
          .select("id, updated_at, created_at, activation_status")
          .eq("moderation_status", "approved")
          .or(liveFilter)
          .order("updated_at", { ascending: false })
          .range(from, to),
      "parcaci_listings"
    ),
    fetchDealerProfilePages(origin),
  ]);

  const galeriScoped = vehicleRows.filter(
    (row) => String(row.dealer_type_scope ?? "").trim() === "galeri"
  );
  const plainVehicles = vehicleRows.filter(
    (row) => String(row.dealer_type_scope ?? "").trim() !== "galeri"
  );

  const [vehiclePages, galeriPages] = await Promise.all([
    listingPages(supabase, origin, plainVehicles, "weekly", 0.9),
    listingPages(
      supabase,
      origin,
      [...galeriRows, ...galeriScoped],
      "weekly",
      0.85
    ),
  ]);

  const partPages: MetadataRoute.Sitemap = [];
  for (const row of partRows) {
    const id = String(row.id ?? "").trim();
    if (!id) continue;
    const activation = String(row.activation_status ?? "")
      .trim()
      .toLowerCase();
    if (activation && activation !== "active") continue;
    partPages.push(
      entry(
        `${origin}/parca/${encodeURIComponent(id)}`,
        realDate(row.updated_at, row.created_at),
        "weekly",
        0.7
      )
    );
  }

  return dedupe([
    ...staticPages,
    ...dealerPages,
    ...partPages,
    ...galeriPages,
    ...vehiclePages,
  ]);
}

async function listingPages(
  supabase: SupabaseClient,
  origin: string,
  rows: ListingSitemapRow[],
  changeFrequency: SitemapEntry["changeFrequency"],
  priority: number
): Promise<MetadataRoute.Sitemap> {
  const pages = await mapPool(rows, LABEL_CONCURRENCY, async (listing) => {
    try {
      const label = await resolveListingSeoVehicleLabel(supabase, listing);
      const path = buildListingSeoPath(listing.listing_number, label);
      if (!path) return null;
      return entry(
        `${origin}${path}`,
        realDate(listing.updated_at, listing.created_at),
        changeFrequency,
        priority
      );
    } catch (error) {
      console.error(
        "Sitemap listing canonical failed:",
        listing.listing_number,
        error
      );
      return null;
    }
  });
  return pages.filter((page): page is SitemapEntry => page != null);
}

async function fetchDealerProfilePages(
  origin: string
): Promise<MetadataRoute.Sitemap> {
  const service = createSupabaseServiceClient();
  if (!service) {
    console.error(
      "Sitemap dealer profiles skipped: SUPABASE_SERVICE_ROLE_KEY missing, membership expiry cannot be checked."
    );
    return [];
  }

  const pages: MetadataRoute.Sitemap = [];
  const profiledApplicationIds = new Set<string>();

  for (const dealerType of DEALER_TYPES) {
    const table = getDealerProfileTable(dealerType);
    if (!table) continue;
    const rows = await fetchAllRows<DealerSitemapRow>(
      (from, to) =>
        service
          .from(table)
          .select(
            "id, is_active, approved_at, created_at, application_id, bayi_applications(status, payment_status, membership_expires_at)"
          )
          .eq("is_active", true)
          .range(from, to),
      table
    );

    for (const row of rows) {
      const applicationId = String(row.application_id ?? "").trim();
      if (applicationId) profiledApplicationIds.add(applicationId);
      if (row.is_active !== true) continue;
      const application = applicationOf(row);
      if (!application || !shouldShowInPublicList(application)) continue;
      const id = String(row.id ?? "").trim();
      if (!id) continue;
      pages.push(
        entry(
          `${origin}/bayi/${dealerType}/${encodeURIComponent(id)}`,
          realDate(row.approved_at, row.created_at),
          "weekly",
          0.75
        )
      );
    }
  }

  const applications = await fetchAllRows<ApplicationSitemapRow>(
    (from, to) =>
      service
        .from("bayi_applications")
        .select(
          "id, dealer_type, status, payment_status, membership_expires_at, approved_at, created_at"
        )
        .range(from, to),
    "bayi_applications"
  );

  for (const app of applications) {
    const id = String(app.id ?? "").trim();
    const dealerType = String(app.dealer_type ?? "").trim() as DealerType;
    if (!id || !DEALER_TYPES.includes(dealerType)) continue;
    if (profiledApplicationIds.has(id)) continue;
    if (
      !shouldShowInPublicList({
        status: app.status as never,
        payment_status: app.payment_status as never,
        membership_expires_at: app.membership_expires_at ?? null,
      })
    ) {
      continue;
    }
    pages.push(
      entry(
        `${origin}/bayi/${dealerType}/${encodeURIComponent(id)}`,
        realDate(app.approved_at, app.created_at),
        "weekly",
        0.75
      )
    );
  }

  return pages;
}

function dedupe(pages: MetadataRoute.Sitemap): MetadataRoute.Sitemap {
  const seen = new Set<string>();
  const out: MetadataRoute.Sitemap = [];
  for (const page of pages) {
    if (!page.url || seen.has(page.url)) continue;
    seen.add(page.url);
    out.push(page);
  }
  return out;
}
