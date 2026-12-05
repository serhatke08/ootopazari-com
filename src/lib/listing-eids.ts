export function listingEidsVerified(listing: Record<string, unknown>): boolean {
  const status = String(listing.eids_status ?? "").trim().toLowerCase();
  if (status === "verified") return true;
  const at = listing.eids_verified_at;
  return at != null && String(at).trim() !== "";
}

export function listingEidsPending(listing: Record<string, unknown>): boolean {
  const status = String(listing.eids_status ?? "").trim().toLowerCase();
  return status === "pending" || status === "skipped";
}

/** Sahip, pasif ilanda e-Devlet’i bitirmeli.
 *  Yalnızca pending/skipped — yayındaki ilanda asla ikon yok. */
export function listingNeedsOwnerEids(
  listing: Record<string, unknown>
): boolean {
  if (listingEidsVerified(listing)) return false;
  const live =
    String(listing.activation_status ?? "active").trim().toLowerCase() ===
    "active";
  if (live) return false;
  return listingEidsPending(listing);
}

export function isAdminSupportShellListing(
  listing: Record<string, unknown>
): boolean {
  const title = String(listing.title ?? "").trim().toLowerCase();
  const desc = String(listing.description ?? "").toLowerCase();
  return title === "destek" && desc.includes("sistem ilanı");
}
