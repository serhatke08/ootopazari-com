import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAdminProfileByUserId } from "@/lib/admin-profile";
import { normalizeDealerState } from "@/lib/bayi-application-status";
import { isAdminSupportShellListing } from "@/lib/listing-eids";
import type { ApplicationStatus, PaymentStatus } from "@/lib/bayi-types";

export const YEARLY_FREE_LISTING_QUOTA = 1;
/** Ödenen galeri hesabı: yılda 5 ücretsiz ilan, sonrası paket. */
export const GALERI_FREE_YEARLY_LISTING_QUOTA = 5;
export const FREE_LISTING_WINDOW_DAYS = 365;
export const LISTING_ACTIVE_DAYS = 30;
/** Paket yayın süresi sunucuda: 3→35, 7/10→40, 15/30 ve acil→45. 1 gün 30 kalır. */
/** Ücretsiz hak bitince yeni ilan pasife düşer; aktifleştirme ücreti (TRY). */
export const PAID_LISTING_ACTIVATION_FEE_TRY = 200;
export const ACTIVATION_STATUS_ACTIVE = "active";
export const ACTIVATION_STATUS_PASSIVE_PAYMENT = "passive_payment_required";
export const ACTIVATION_STATUS_PASSIVE_READY = "passive_ready";
export const ACTIVATION_STATUS_PASSIVE_EXPIRED = "passive_expired";
/** Pasif ilan hesapta bu kadar gün kalır; sonra listings_archived'a taşınır. */
export const LISTING_EXPIRED_GRACE_DAYS = 15;

export function listingActivationStatusOf(listing: {
  activation_status?: unknown;
}): string {
  return String(listing.activation_status ?? ACTIVATION_STATUS_ACTIVE)
    .trim()
    .toLowerCase();
}

/** Vitrinde değil — ödeme / süre / diğer pasif durumlar. */
export function isListingActivationPassive(listing: {
  activation_status?: unknown;
}): boolean {
  const status = listingActivationStatusOf(listing);
  return status !== "" && status !== ACTIVATION_STATUS_ACTIVE;
}

export function isListingPassivePaymentRequired(listing: {
  activation_status?: unknown;
}): boolean {
  return (
    listingActivationStatusOf(listing) === ACTIVATION_STATUS_PASSIVE_PAYMENT
  );
}
export const LISTINGS_ARCHIVED_TABLE = "listings_archived";

export const LISTING_ACTIVATION_USES_TABLE = "listing_activation_uses";
export const LISTING_TABLE_CARS = "listings";

export type ListingActivationKind = "free" | "paid" | "membership";

const MS_DAY = 24 * 60 * 60 * 1000;

export type ListingQuotaSnapshot = {
  year: number;
  limit: number;
  used: number;
  remaining: number;
  unlimited: boolean;
};

export function istanbulCalendarYear(d = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
  }).formatToParts(d);
  return Number(parts.find((p) => p.type === "year")?.value);
}

export function istanbulYearStartIso(year: number): string {
  return new Date(`${year}-01-01T00:00:00+03:00`).toISOString();
}

export function listingFreeUseCutoffIso(now = Date.now()): string {
  return new Date(now - FREE_LISTING_WINDOW_DAYS * MS_DAY).toISOString();
}

export function listingActivatedAt(listing: {
  activated_at?: unknown;
  created_at?: unknown;
}): Date | null {
  const raw = listing.activated_at ?? listing.created_at;
  if (raw == null || raw === "") return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Vitrin / detay — son yayına alma (activated_at; yoksa created_at). */
export function formatListingPublishedAt(
  listing: { activated_at?: unknown; created_at?: unknown },
  locale = "tr-TR"
): string | undefined {
  const at = listingActivatedAt(listing);
  if (!at) return undefined;
  return at.toLocaleDateString(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function listingActiveCutoffIso(now = Date.now()): string {
  return new Date(now - LISTING_ACTIVE_DAYS * MS_DAY).toISOString();
}

export function listingLiveUntil(listing: { live_until?: unknown }): Date | null {
  const raw = listing.live_until;
  if (raw == null || raw === "") return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function listingIsPastActiveWindow(listing: {
  activated_at?: unknown;
  created_at?: unknown;
  live_until?: unknown;
}): boolean {
  const until = listingLiveUntil(listing);
  if (until) return until.getTime() < Date.now();
  const at = listingActivatedAt(listing);
  if (!at) return false;
  return at.getTime() < Date.now() - LISTING_ACTIVE_DAYS * MS_DAY;
}

export function listingExpiredAt(listing: {
  expired_at?: unknown;
  updated_at?: unknown;
  activated_at?: unknown;
  created_at?: unknown;
}): Date | null {
  const raw = listing.expired_at;
  if (raw != null && raw !== "") {
    const d = new Date(String(raw));
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (listing.updated_at != null && listing.updated_at !== "") {
    const d = new Date(String(listing.updated_at));
    if (!Number.isNaN(d.getTime())) return d;
  }
  const liveStart = listingActivatedAt(listing);
  if (liveStart) {
    return new Date(liveStart.getTime() + LISTING_ACTIVE_DAYS * MS_DAY);
  }
  return null;
}

export function listingPurgeAt(listing: {
  expired_at?: unknown;
  updated_at?: unknown;
  activated_at?: unknown;
  created_at?: unknown;
}): Date | null {
  const expiredAt = listingExpiredAt(listing);
  if (!expiredAt) return null;
  return new Date(expiredAt.getTime() + LISTING_EXPIRED_GRACE_DAYS * MS_DAY);
}

export function formatListingPurgeCountdown(listing: {
  expired_at?: unknown;
  updated_at?: unknown;
  activated_at?: unknown;
  created_at?: unknown;
}): string {
  const at = listingPurgeAt(listing);
  if (!at) {
    return `${LISTING_EXPIRED_GRACE_DAYS} gün içinde hesabınızdan kaldırılacak.`;
  }
  const ms = at.getTime() - Date.now();
  if (ms <= 0) return "Bu ilan yakında hesabınızdan kaldırılacak.";
  const hours = Math.floor(ms / 3_600_000);
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  if (days >= 1 && remHours > 0) {
    return `${days} gün ${remHours} saat sonra hesabınızdan kaldırılacak.`;
  }
  if (days >= 1) return `${days} gün sonra hesabınızdan kaldırılacak.`;
  if (hours >= 1) return `${hours} saat sonra hesabınızdan kaldırılacak.`;
  const mins = Math.max(1, Math.floor(ms / 60_000));
  return `${mins} dakika sonra hesabınızdan kaldırılacak.`;
}

export function isListingExpired(listing: { moderation_status?: unknown }): boolean {
  return String(listing.moderation_status ?? "").toLowerCase() === "expired";
}

type GaleriPublishRule = {
  freeLimit: number;
  subscriptionCovers: boolean;
  dealerPaid: boolean;
};

async function fetchGaleriPublishRule(
  supabase: SupabaseClient,
  userId: string
): Promise<GaleriPublishRule | null> {
  try {
    const { data, error } = await supabase.rpc("galeri_listing_publish_rule", {
      p_user_id: userId,
    });
    if (error) return null;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") return null;
    const rec = row as Record<string, unknown>;
    const freeLimit = Number(rec.free_limit);
    return {
      freeLimit:
        Number.isFinite(freeLimit) && freeLimit > 0
          ? freeLimit
          : YEARLY_FREE_LISTING_QUOTA,
      subscriptionCovers: rec.subscription_covers === true,
      dealerPaid: rec.dealer_paid === true,
    };
  } catch {
    return null;
  }
}

export async function userHasUnlimitedListingQuota(
  supabase: SupabaseClient,
  userId: string
): Promise<boolean> {
  const admin = await fetchAdminProfileByUserId(supabase, userId);
  if (admin) return true;

  const galeri = await fetchGaleriPublishRule(supabase, userId);
  if (galeri?.subscriptionCovers) return true;

  let data: Record<string, unknown>[] | null = null;
  const full = await supabase
    .from("bayi_applications")
    .select(
      "dealer_type,status,payment_status,membership_expires_at,listing_subscription_active"
    )
    .eq("user_id", userId);
  if (full.error && /listing_subscription_active/i.test(full.error.message)) {
    const fallback = await supabase
      .from("bayi_applications")
      .select("dealer_type,status,payment_status,membership_expires_at")
      .eq("user_id", userId);
    if (fallback.error) {
      console.warn("listing quota bayi:", fallback.error.message);
      return false;
    }
    data = (fallback.data ?? []) as Record<string, unknown>[];
  } else if (full.error) {
    console.warn("listing quota bayi:", full.error.message);
    return false;
  } else {
    data = (full.data ?? []) as Record<string, unknown>[];
  }
  for (const row of data ?? []) {
    const dealerType = String(
      (row as { dealer_type?: string }).dealer_type ?? ""
    ).toLowerCase();
    const payment = String(
      (row as { payment_status?: string }).payment_status ?? ""
    ).toLowerCase();
    if (payment !== "paid") continue;
    const state = normalizeDealerState(
      String((row as { status?: string }).status ?? "") as ApplicationStatus,
      payment as PaymentStatus,
      (row as { membership_expires_at?: string | null }).membership_expires_at ??
        null
    );
    if (state !== "active") continue;
    // Galeri 500 TL sınırsız ilan vermez; listing_subscription_active gerekir.
    if (dealerType === "galeri") {
      if ((row as { listing_subscription_active?: boolean }).listing_subscription_active)
        return true;
      continue;
    }
    return true;
  }
  return false;
}

export async function countFreeActivationUses(
  supabase: SupabaseClient,
  userId: string
): Promise<number> {
  const cutoff = listingFreeUseCutoffIso();
  const run = (timeCol: "used_at" | "created_at") =>
    supabase
      .from(LISTING_ACTIVATION_USES_TABLE)
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("kind", "free")
      .gte(timeCol, cutoff);

  let { count, error } = await run("used_at");
  if (error && /used_at/i.test(error.message)) {
    ({ count, error } = await run("created_at"));
  }
  if (error) {
    console.warn("listing_activation_uses count:", error.message);
    return 0;
  }
  return count ?? 0;
}

export async function fetchListingQuota(
  supabase: SupabaseClient,
  userId: string
): Promise<ListingQuotaSnapshot> {
  const year = istanbulCalendarYear();
  const unlimited = await userHasUnlimitedListingQuota(supabase, userId);
  if (unlimited) {
    return {
      year,
      limit: YEARLY_FREE_LISTING_QUOTA,
      used: 0,
      remaining: YEARLY_FREE_LISTING_QUOTA,
      unlimited: true,
    };
  }

  const galeri = await fetchGaleriPublishRule(supabase, userId);
  let limit = YEARLY_FREE_LISTING_QUOTA;
  if (galeri?.dealerPaid && !galeri.subscriptionCovers) {
    limit = galeri.freeLimit || GALERI_FREE_YEARLY_LISTING_QUOTA;
  } else if (!galeri || (!galeri.dealerPaid && !galeri.subscriptionCovers)) {
    const { data: galeriApp } = await supabase
      .from("bayi_applications")
      .select("status,payment_status,membership_expires_at")
      .eq("user_id", userId)
      .eq("dealer_type", "galeri")
      .eq("status", "approved")
      .eq("payment_status", "paid")
      .order("approved_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    if (galeriApp) {
      const state = normalizeDealerState(
        String(galeriApp.status ?? "") as ApplicationStatus,
        String(galeriApp.payment_status ?? "") as PaymentStatus,
        (galeriApp.membership_expires_at as string | null) ?? null
      );
      if (state === "active") limit = GALERI_FREE_YEARLY_LISTING_QUOTA;
    }
  }

  const usedUses = await countFreeActivationUses(supabase, userId);
  const usedListings = await countYearlyUserListings(supabase, userId);
  const used = Math.max(usedUses, usedListings);
  return {
    year,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    unlimited: false,
  };
}

/** e-Devlet atlanan pasif ilan da slot tutar; yoksa 2. ilan ücretsiz kalır. */
async function countYearlyUserListings(
  supabase: SupabaseClient,
  userId: string
): Promise<number> {
  const cutoff = listingFreeUseCutoffIso();
  let total = 0;
  const tables = [
    LISTING_TABLE_CARS,
    "galeri_listings",
    "kiralik_listings",
    "expertiz_listings",
    "parcaci_listings",
  ];
  for (const table of tables) {
    try {
      const { data, error } = await supabase
        .from(table)
        .select("title, description, created_at")
        .eq("user_id", userId)
        .gte("created_at", cutoff);
      if (error) continue;
      total += (data ?? []).filter(
        (row) => !isAdminSupportShellListing(row as Record<string, unknown>)
      ).length;
    } catch {
      /* tablo yoksa atla */
    }
  }
  return total;
}

export async function recordActivationUse(
  supabase: SupabaseClient,
  userId: string,
  listingId: string,
  kind: ListingActivationKind,
  listingTable = LISTING_TABLE_CARS
): Promise<{ ok: true } | { ok: false; message: string }> {
  const now = new Date().toISOString();
  const full = {
    user_id: userId,
    listing_id: listingId,
    listing_table: listingTable,
    kind,
    used_at: now,
  };
  let { error } = await supabase.from(LISTING_ACTIVATION_USES_TABLE).insert(full);
  if (error && /listing_table/i.test(error.message)) {
    const { listing_table: _t, ...withoutTable } = full;
    ({ error } = await supabase
      .from(LISTING_ACTIVATION_USES_TABLE)
      .insert(withoutTable));
  }
  if (error && /used_at/i.test(error.message)) {
    const { used_at: _u, listing_table: _t, ...minimal } = full;
    ({ error } = await supabase
      .from(LISTING_ACTIVATION_USES_TABLE)
      .insert({ ...minimal, created_at: now }));
  }
  if (error) {
    return { ok: false, message: error.message };
  }
  return { ok: true };
}

/** Yeni ücretsiz yayın veya yeniden yayın — bayi/admin `membership` yazar, kota düşmez. */
export async function recordListingQuotaUse(
  supabase: SupabaseClient,
  userId: string,
  listingId: string,
  kind: "create" | "reactivate" | ListingActivationKind = "free"
): Promise<{ ok: true } | { ok: false; message: string }> {
  const mapped: ListingActivationKind =
    kind === "paid" || kind === "membership" || kind === "free"
      ? kind
      : "free";
  return recordActivationUse(supabase, userId, listingId, mapped);
}

type ExpireRow = {
  id?: string;
  user_id?: string | null;
  listing_number?: number | string | null;
  activated_at?: unknown;
  created_at?: unknown;
  expired_at?: unknown;
  updated_at?: unknown;
};

async function selectApprovedOlderThanWindow(
  supabase: SupabaseClient,
  options?: { userId?: string; listingId?: string }
): Promise<ExpireRow[]> {
  const cutoff = listingActiveCutoffIso();
  const selectWithActivated =
    "id,user_id,listing_number,activated_at,created_at,live_until";
  const selectPlain = "id,user_id,listing_number,created_at";

  const run = async (cols: string) => {
    let q = supabase
      .from("listings")
      .select(cols)
      .eq("moderation_status", "approved")
      .lt("created_at", cutoff)
      .limit(400);
    if (options?.userId) q = q.eq("user_id", options.userId);
    if (options?.listingId) q = q.eq("id", options.listingId);
    return q;
  };

  const first = await run(selectWithActivated);
  if (!first.error) return (first.data ?? []) as ExpireRow[];
  if (!/activated_at|live_until/i.test(first.error.message)) {
    console.warn("expireDueListings select:", first.error.message);
    return [];
  }
  const fallback = await run(selectPlain);
  if (fallback.error) {
    console.warn("expireDueListings select:", fallback.error.message);
    return [];
  }
  return (fallback.data ?? []) as ExpireRow[];
}

export async function expireStaleActiveListings(
  supabase: SupabaseClient
): Promise<number> {
  try {
    const { data, error } = await supabase.rpc("expire_stale_active_listings");
    if (error) {
      if (!/expire_stale_active_listings/i.test(error.message)) {
        console.warn("expire_stale_active_listings:", error.message);
      }
      return 0;
    }
    if (typeof data === "number" && Number.isFinite(data)) return data;
    if (typeof data === "string") {
      const n = Number(data);
      return Number.isFinite(n) ? n : 0;
    }
    return 0;
  } catch (err) {
    console.warn("expire_stale_active_listings:", err);
    return 0;
  }
}

export async function expireDueListings(
  supabase: SupabaseClient,
  options?: { userId?: string; listingId?: string }
): Promise<number> {
  await expireStaleActiveListings(supabase);

  const rows = await selectApprovedOlderThanWindow(supabase, options);
  const due = rows.filter((row) => listingIsPastActiveWindow(row));
  if (due.length === 0) return 0;

  const ids = due
    .map((r) => r.id)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return 0;

  const now = new Date().toISOString();
  const withExpiredAt = await supabase
    .from("listings")
    .update({
      moderation_status: "expired",
      expired_at: now,
      updated_at: now,
      suspension_reason: "İlan yayın süresi doldu.",
    })
    .in("id", ids)
    .eq("moderation_status", "approved");

  if (withExpiredAt.error) {
    const withoutExpiredAt = await supabase
      .from("listings")
      .update({
        moderation_status: "expired",
        updated_at: now,
        suspension_reason: "İlan yayın süresi doldu.",
      })
      .in("id", ids)
      .eq("moderation_status", "approved");
    if (withoutExpiredAt.error) {
      console.warn("expireDueListings update:", withoutExpiredAt.error.message);
      return 0;
    }
  }

  const notifications = due
    .map((r) => {
      if (!r.user_id || !r.id) return null;
      const num = r.listing_number != null ? String(r.listing_number) : "";
      const grace = `${LISTING_EXPIRED_GRACE_DAYS} gün`;
      return {
        user_id: r.user_id,
        type: "listing_expired",
        title: "İlanınız pasife alındı",
        body:
          num !== ""
            ? `İlan no #${num} yayın süresi dolduğu için pasife alındı. ${grace} içinde tekrar aktif etmezseniz hesabınızdan kaldırılır.`
            : `İlanınızın yayın süresi dolduğu için pasife alındı. ${grace} içinde tekrar aktif etmezseniz hesabınızdan kaldırılır.`,
        listing_id: r.id,
      };
    })
    .filter(Boolean);

  if (notifications.length > 0) {
    const { error: notifErr } = await supabase
      .from("user_notifications")
      .insert(notifications);
    if (notifErr) {
      console.warn("expireDueListings notify:", notifErr.message);
    }
  }

  return ids.length;
}

async function stampMissingExpiredAt(supabase: SupabaseClient): Promise<void> {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("listings")
    .select("id")
    .eq("moderation_status", "expired")
    .is("expired_at", null)
    .limit(400);
  if (error) {
    if (!/expired_at/i.test(error.message)) {
      console.warn("stampMissingExpiredAt:", error.message);
    }
    return;
  }
  const ids = (data ?? [])
    .map((r) => (r as { id?: string }).id)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return;
  const { error: updErr } = await supabase
    .from("listings")
    .update({ expired_at: now, updated_at: now })
    .in("id", ids)
    .eq("moderation_status", "expired");
  if (updErr) {
    console.warn("stampMissingExpiredAt update:", updErr.message);
  }
}

function archiveRowFromListing(
  row: Record<string, unknown>,
  reason = "expired_grace_15d"
): Record<string, unknown> {
  const id = String(row.id ?? "");
  return {
    id,
    archived_at: new Date().toISOString(),
    archive_reason: reason,
    listing_number: row.listing_number ?? null,
    user_id: row.user_id ?? null,
    title: row.title ?? null,
    price: row.price ?? null,
    category_id: row.category_id ?? null,
    city_id: row.city_id ?? null,
    vehicle_brand_id: row.vehicle_brand_id ?? null,
    vehicle_model: row.vehicle_model ?? null,
    vehicle_year: row.vehicle_year ?? null,
    image_url: row.image_url ?? null,
    created_at: row.created_at ?? null,
    activated_at: row.activated_at ?? null,
    expired_at: row.expired_at ?? null,
    moderation_status: row.moderation_status ?? null,
    activation_status: row.activation_status ?? null,
    payload: row,
  };
}

/**
 * 15 gün pasif kalan expired ilanları listings'ten çıkarır,
 * listings_archived tablosuna yazar (silinmez — analiz için saklanır).
 */
export async function purgeExpiredListings(
  supabase: SupabaseClient
): Promise<number> {
  const cutoff = new Date(
    Date.now() - LISTING_EXPIRED_GRACE_DAYS * MS_DAY
  ).toISOString();

  const quoted = `"${cutoff}"`;
  let rows: Record<string, unknown>[] = [];
  const withCol = await supabase
    .from("listings")
    .select("*")
    .eq("moderation_status", "expired")
    .or(`expired_at.lt.${quoted},and(expired_at.is.null,updated_at.lt.${quoted})`)
    .limit(100);

  if (withCol.error) {
    const fallback = await supabase
      .from("listings")
      .select("*")
      .eq("moderation_status", "expired")
      .lt("updated_at", cutoff)
      .limit(100);
    if (fallback.error) {
      console.warn("purgeExpiredListings select:", fallback.error.message);
      return 0;
    }
    rows = (fallback.data ?? []) as Record<string, unknown>[];
  } else {
    rows = (withCol.data ?? []) as Record<string, unknown>[];
  }

  const due = rows.filter((row) => {
    const at = listingPurgeAt(row as ExpireRow);
    return at != null && at.getTime() <= Date.now() && row.id;
  });
  if (due.length === 0) return 0;

  const archives = due.map((row) => archiveRowFromListing(row));
  const { error: archErr } = await supabase
    .from(LISTINGS_ARCHIVED_TABLE)
    .upsert(archives, { onConflict: "id" });
  if (archErr) {
    console.warn("purgeExpiredListings archive:", archErr.message);
    return 0;
  }

  const ids = due
    .map((r) => String(r.id))
    .filter((id) => id.length > 0);
  const { error: delErr } = await supabase
    .from("listings")
    .delete()
    .in("id", ids)
    .eq("moderation_status", "expired");
  if (delErr) {
    console.warn("purgeExpiredListings delete after archive:", delErr.message);
    return 0;
  }
  return ids.length;
}

export async function maintainListingLifecycle(
  supabase: SupabaseClient
): Promise<{ expired: number; purged: number; archived: number }> {
  const expired = await expireDueListings(supabase);
  await stampMissingExpiredAt(supabase);
  const archived = await purgeExpiredListings(supabase);
  return { expired, purged: archived, archived };
}
