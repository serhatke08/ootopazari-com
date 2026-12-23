import "server-only";

import { shouldShowInPublicList } from "@/lib/bayi-application-status";
import {
  DEALER_TYPES,
  type ApplicationStatus,
  type DealerType,
  type PaymentStatus,
} from "@/lib/bayi-types";
import { getDealerProfileTable } from "@/lib/dealer-listing-tables";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

type ApplicationVisibility = {
  status: ApplicationStatus;
  payment_status: PaymentStatus;
  membership_expires_at: string | null;
};

function asApplication(row: {
  status?: string | null;
  payment_status?: string | null;
  membership_expires_at?: string | null;
} | null): ApplicationVisibility | null {
  if (!row?.status || !row.payment_status) return null;
  return {
    status: row.status as ApplicationStatus,
    payment_status: row.payment_status as PaymentStatus,
    membership_expires_at: row.membership_expires_at ?? null,
  };
}

/** Yayında olmayan, pasif veya üyeliği bitmiş bayi profili herkese açık değildir. */
export async function isPublicDealerProfile(
  dealerType: DealerType,
  dealerId: string
): Promise<boolean> {
  const visible = await filterPublicDealerIds(dealerType, [dealerId]);
  return visible.has(dealerId);
}

export async function filterPublicDealerIds(
  dealerType: DealerType,
  dealerIds: string[]
): Promise<Set<string>> {
  const ids = [...new Set(dealerIds.map((id) => id.trim()).filter(Boolean))];
  const visible = new Set<string>();
  if (ids.length === 0 || !DEALER_TYPES.includes(dealerType)) return visible;

  const service = createSupabaseServiceClient();
  if (!service) {
    console.error(
      "Dealer visibility check skipped: SUPABASE_SERVICE_ROLE_KEY missing."
    );
    return visible;
  }

  const table = getDealerProfileTable(dealerType);
  const profileById = new Map<
    string,
    { is_active: boolean | null; application_id: string | null }
  >();

  if (table) {
    const { data, error } = await service
      .from(table)
      .select("id, is_active, application_id")
      .in("id", ids);
    if (error) {
      console.error("Dealer visibility profile query failed:", error.message);
      return visible;
    }
    for (const row of data ?? []) {
      const id = String(row.id ?? "").trim();
      if (!id) continue;
      profileById.set(id, {
        is_active: row.is_active === true,
        application_id:
          typeof row.application_id === "string" ? row.application_id : null,
      });
    }
  }

  const applicationIds = new Set<string>();
  for (const id of ids) {
    const profile = profileById.get(id);
    if (profile?.application_id) applicationIds.add(profile.application_id);
    if (!profile) applicationIds.add(id);
  }

  const applicationById = new Map<string, ApplicationVisibility>();
  if (applicationIds.size > 0) {
    const { data, error } = await service
      .from("bayi_applications")
      .select("id, dealer_type, status, payment_status, membership_expires_at")
      .in("id", [...applicationIds]);
    if (error) {
      console.error("Dealer visibility application query failed:", error.message);
      return visible;
    }
    for (const row of data ?? []) {
      if (String(row.dealer_type ?? "") !== dealerType) continue;
      const id = String(row.id ?? "").trim();
      const application = asApplication(row);
      if (id && application) applicationById.set(id, application);
    }
  }

  for (const id of ids) {
    const profile = profileById.get(id);
    if (profile) {
      if (!profile.is_active || !profile.application_id) continue;
      const application = applicationById.get(profile.application_id) ?? null;
      if (shouldShowInPublicList(application)) visible.add(id);
      continue;
    }
    const application = applicationById.get(id) ?? null;
    if (shouldShowInPublicList(application)) visible.add(id);
  }

  return visible;
}
