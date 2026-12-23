/**
 * Otopazar vitrin sıralaması — mobil `lib/utils/feature_boost_month.dart` ile aynı mantık.
 * Ana sayfa ve marka sayfası aynı `compareListingFeedSort` fonksiyonunu kullanmalı.
 */

export type FeedSortListingRow = Record<string, unknown>;

const LISTING_ACTIVE_MS = 30 * 24 * 60 * 60 * 1000;

/** Bundan sonra oluşturulan puansız ilanlar, puan gelene kadar katmanda öne alınır (eski puansızlar değil). */
export const LISTING_UNSCORED_BOOST_SINCE_MS = Date.parse(
  "2026-08-28T15:11:00+03:00"
);

function parseDate(raw: unknown): Date | null {
  if (raw == null) return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function listingFeaturedUntilActive(featuredUntilRaw: unknown): boolean {
  const dt = parseDate(featuredUntilRaw);
  return dt != null && dt.getTime() > Date.now();
}

function packDaysFromListing(listing: FeedSortListingRow): number | null {
  const raw = listing.feature_boost_pack_days;
  if (typeof raw === "number" && raw > 0) return raw;
  if (typeof raw === "string") {
    const n = Number(raw);
    if (n > 0) return n;
  }
  return null;
}

function campaignStartFromListing(listing: FeedSortListingRow): Date | null {
  return parseDate(
    listing.feature_boost_campaign_start_at ?? listing.featured_started_at
  );
}

function resolvedPackDays(listing: FeedSortListingRow): number {
  const explicit = packDaysFromListing(listing);
  if (explicit != null) return explicit;

  const start = campaignStartFromListing(listing);
  const until = parseDate(listing.featured_until);
  if (start == null || until == null || until.getTime() <= start.getTime()) return 1;

  const hours = (until.getTime() - start.getTime()) / 3_600_000;
  return Math.min(30, Math.max(1, Math.ceil(hours / 24)));
}

function todayBoostPulseWindow(
  listing: FeedSortListingRow
): { pulseStart: Date; pulseEnd: Date } | null {
  if (!listingFeaturedUntilActive(listing.featured_until)) return null;

  const campaignStart = campaignStartFromListing(listing);
  if (campaignStart == null) return null;

  const packDays = resolvedPackDays(listing);
  const now = Date.now();
  const elapsedHours = (now - campaignStart.getTime()) / 3_600_000;
  if (elapsedHours < 0) return null;

  const dayIndex = Math.floor(elapsedHours / 24);
  if (dayIndex >= packDays) return null;

  const pulseStart = new Date(campaignStart.getTime() + dayIndex * 24 * 3_600_000);
  const pulseEnd = new Date(pulseStart.getTime() + 24 * 3_600_000);
  if (now >= pulseEnd.getTime() || now < pulseStart.getTime()) return null;

  return { pulseStart, pulseEnd };
}

function listingFeatureBoostCampaignActive(listing: FeedSortListingRow): boolean {
  if (!listingFeaturedUntilActive(listing.featured_until)) return false;
  const campaignStart = campaignStartFromListing(listing);
  if (campaignStart == null) return false;
  const packDays = resolvedPackDays(listing);
  const dayIndex = Math.floor((Date.now() - campaignStart.getTime()) / 3_600_000 / 24);
  return dayIndex < packDays;
}

function listingFeatureBoostFullyEnded(listing: FeedSortListingRow): boolean {
  if (todayBoostPulseWindow(listing) != null) return false;

  const campaignStart = campaignStartFromListing(listing);
  const until = parseDate(listing.featured_until);

  if (campaignStart == null && until == null) return false;

  if (until != null && until.getTime() > Date.now()) {
    if (campaignStart == null) return false;
    const packDays = resolvedPackDays(listing);
    const dayIndex = Math.floor(
      (Date.now() - campaignStart.getTime()) / 3_600_000 / 24
    );
    return dayIndex >= packDays;
  }

  return campaignStart != null || until != null;
}

function listingFeatureBoostStickySortAt(listing: FeedSortListingRow): Date | null {
  if (!listingFeatureBoostFullyEnded(listing)) return null;

  const campaignStart = campaignStartFromListing(listing);
  if (campaignStart != null) {
    const packDays = resolvedPackDays(listing);
    return new Date(campaignStart.getTime() + (packDays - 1) * 24 * 3_600_000);
  }

  const until = parseDate(listing.featured_until);
  if (until != null && until.getTime() <= Date.now()) return until;
  return null;
}

/** Etkin “yeni” tarihi — öne çıkarma pulse/sticky dahil. */
export function listingFeedSortNewestAt(listing: FeedSortListingRow): Date {
  const createdAt = parseDate(listing.created_at) ?? new Date(0);

  const pulse = todayBoostPulseWindow(listing);
  if (pulse != null) {
    return createdAt.getTime() > pulse.pulseStart.getTime()
      ? createdAt
      : pulse.pulseStart;
  }

  const stickyAt = listingFeatureBoostStickySortAt(listing);
  if (stickyAt != null) {
    return createdAt.getTime() > stickyAt.getTime() ? createdAt : stickyAt;
  }

  return createdAt;
}

export function listingQualityIsDemoted(listing: FeedSortListingRow): boolean {
  const v = listing.quality_demoted_at;
  return v != null && String(v).trim() !== "";
}

export function listingCoverQualityScore(listing: FeedSortListingRow): number | null {
  const raw = listing.cover_quality_score;
  if (raw == null) return null;
  if (typeof raw === "number") return raw;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function listingActivatedAt(listing: FeedSortListingRow): Date | null {
  const raw = listing.activated_at ?? listing.created_at;
  if (raw == null || raw === "") return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Yayın penceresi doldu mu. Paketli ilanda live_until (45 gün), yoksa 30 gün. */
export function listingIsPastActiveWindow(listing: FeedSortListingRow): boolean {
  const until = parseDate(listing.live_until);
  if (until) return until.getTime() < Date.now();
  const at = listingActivatedAt(listing);
  if (!at) return false;
  return at.getTime() < Date.now() - LISTING_ACTIVE_MS;
}

/** Sıralama anahtarı: kapak puanı; yalnızca yeni puansızlar geçici önde (Infinity). */
function listingCoverQualitySortKey(listing: FeedSortListingRow): number | null {
  const score = listingCoverQualityScore(listing);
  if (score != null) return score;

  const created = parseDate(listing.created_at);
  if (
    created != null &&
    created.getTime() >= LISTING_UNSCORED_BOOST_SINCE_MS
  ) {
    return Number.POSITIVE_INFINITY;
  }
  return null;
}

/** DB feed_sort_tier ile aynı: 0=üst (>8), 1=düşük görünürlük (5–8), 2=pasif (<5). */
export function listingCoverQualitySortTier(listing: FeedSortListingRow): number {
  if (listing.feed_sort_tier != null) {
    const t = Number(listing.feed_sort_tier);
    if (Number.isFinite(t)) return t;
  }

  const score = listingCoverQualityScore(listing);
  if (score == null) return listingQualityIsDemoted(listing) ? 1 : 0;
  if (score < 5) return 2;
  if (score <= 8) return 1;
  return 0;
}

/** Vitrinde gösterilmemeli (kapak < 5 — algoritma genelde suspended yapar). */
export function listingExcludedFromPublicVitrine(
  listing: FeedSortListingRow
): boolean {
  return listingCoverQualitySortTier(listing) >= 2;
}

/** Ana sayfa / marka — mobil ile birebir sıra. */
export function compareListingFeedSort(
  a: FeedSortListingRow,
  b: FeedSortListingRow
): number {
  const tierA = listingCoverQualitySortTier(a);
  const tierB = listingCoverQualitySortTier(b);
  if (tierA !== tierB) return tierA - tierB;

  const ka = listingCoverQualitySortKey(a);
  const kb = listingCoverQualitySortKey(b);
  if (ka != null || kb != null) {
    const na = ka ?? -1;
    const nb = kb ?? -1;
    if (na !== nb) return nb - na;
  }

  const demoteA = listingQualityIsDemoted(a) ? 1 : 0;
  const demoteB = listingQualityIsDemoted(b) ? 1 : 0;
  if (demoteA !== demoteB) return demoteA - demoteB;

  const da = listingFeedSortNewestAt(a).getTime();
  const db = listingFeedSortNewestAt(b).getTime();
  if (db !== da) return db - da;

  return String(a.id ?? "").localeCompare(String(b.id ?? ""));
}

/** Sırala ve 1-based feed_rank ekle (admin tablo / vitrin için). */
export function assignFeedRanks<T extends FeedSortListingRow>(
  listings: T[]
): (T & { feed_rank: number })[] {
  const sorted = [...listings].sort(compareListingFeedSort);
  return sorted.map((row, index) => ({ ...row, feed_rank: index + 1 }));
}

export function feedSortTierLabel(tier: number): string {
  if (tier === 0) return "Üst vitrin";
  if (tier === 1) return "Düşük görünürlük";
  return "Pasif";
}
