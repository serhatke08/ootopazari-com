/**
 * Dealer type'a göre listing table mapping
 */

import type { DealerType } from "./bayi-types";

export const DEALER_LISTING_TABLES: Partial<Record<DealerType, string>> = {
  kiralama: "kiralik_listings",
  galeri: "galeri_listings",
  expertiz: "expertiz_listings",
  parcaci: "parcaci_listings",
};

export const DEALER_PROFILE_TABLES: Partial<Record<DealerType, string>> = {
  kiralama: "kiralama_dealers",
  galeri: "galeri_dealers",
  expertiz: "expertiz_dealers",
  parcaci: "parcaci_dealers",
};

/**
 * Dealer type için listing table ismini döner
 */
export function getDealerListingTable(dealerType: DealerType): string | null {
  return DEALER_LISTING_TABLES[dealerType] ?? null;
}

export function listingIsGaleriDealer(
  listing: Record<string, unknown> | null | undefined
): boolean {
  if (!listing) return false;
  const table = String(listing._storage_table ?? "").trim();
  if (table === "galeri_listings") return true;
  return String(listing.dealer_type_scope ?? "").trim() === "galeri";
}

/**
 * Dealer type için profile table ismini döner
 */
export function getDealerProfileTable(dealerType: DealerType): string | null {
  return DEALER_PROFILE_TABLES[dealerType] ?? null;
}

/**
 * Listing table'ın fallback olarak `listings` tablosuna düşüp düşmeyeceğini kontrol eder
 */
export function shouldFallbackToListings(dealerType: DealerType): boolean {
  // Şu an için tüm dealer tiplerinin kendi tablosu var
  // Ancak gelecekte bazı tipler için fallback gerekebilir
  return false;
}

/**
 * Dealer type'a göre public görünüm sekme yapısı
 */
export function getDealerPublicTabs(
  dealerType: DealerType
): { key: string; label: string }[] {
  if (dealerType === "kiralama") {
    return [
      { key: "vehicles", label: "Araçlar" },
      { key: "dealers", label: "Bayiler" },
    ];
  }

  // galeri, parcaci, expertiz
  return [
    { key: "dealers", label: "Bayiler" },
    { key: "listings", label: "İlanlar" },
  ];
}

/**
 * Dealer type için default açılış sekmesi
 */
export function getDealerDefaultTab(dealerType: DealerType): string {
  if (dealerType === "parcaci" || dealerType === "galeri") {
    return "listings";
  }
  return "dealers";
}

/**
 * Owner panel için ürün ekleme butonu metni
 */
export type DealerStockKind = "vehicle" | "rental" | "part" | "prices" | "store";

/** Uygulamadaki bayi işi: galeri araç, kiralama filo, parça ürün, expertiz fiyat, servis dükkan. */
export function dealerStockKind(dealerType: DealerType): DealerStockKind {
  switch (dealerType) {
    case "galeri":
      return "vehicle";
    case "kiralama":
      return "rental";
    case "parcaci":
    case "lastik":
    case "aksesuar":
      return "part";
    case "expertiz":
      return "prices";
    default:
      return "store";
  }
}

/** Stok ekleme adresi. Fiyat ve dükkan kartı panelin kendi sekmesinde kalır. */
export function dealerCreateHref(dealerType: DealerType): string | null {
  switch (dealerStockKind(dealerType)) {
    case "vehicle":
      return "/ilan-ver?dealer=galeri";
    case "rental":
      return "/ilan-ver?dealer=kiralama";
    case "part":
      return `/ilan-ver?dealer=${dealerType}`;
    default:
      return null;
  }
}

export function getAddProductButtonText(dealerType: DealerType): string {
  switch (dealerType) {
    case "kiralama":
      return "Araç Ekle";
    case "galeri":
      return "İlan Ekle";
    case "parcaci":
      return "Ürün Ekle";
    case "expertiz":
      return "Fiyatlarım";
    default:
      return "İlan Ekle";
  }
}
