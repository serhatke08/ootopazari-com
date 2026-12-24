import { redirect } from "next/navigation";
import { shareMeta } from "@/lib/seo-brand";
import { tryGetSupabaseEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MissingEnv } from "@/components/MissingEnv";
import { fetchCategories, fetchCities } from "@/lib/listings-data";
import { DealerStockCreateForm } from "@/components/bayi/DealerStockCreateForm";
import { CreateListingFlow } from "@/components/ilan-ver/CreateListingFlow";
import { expireDueListings, fetchListingQuota } from "@/lib/listing-quota";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export const metadata = shareMeta({
  title: "İlan Ver",
  description: "Oto Pazarı'nda ücretsiz araç ilanı verin.",
  path: "/ilan-ver",
  robots: { index: false, follow: false },
});

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams: Promise<{ dealer?: string | string[] }>;
};

export default async function IlanVerPage({ searchParams }: PageProps) {
  const env = tryGetSupabaseEnv();
  if (!env) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <MissingEnv />
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/giris?next=${encodeURIComponent("/ilan-ver")}`);
  }

  await expireDueListings(supabase, { userId: user.id });

  const quotaClient = createSupabaseServiceClient() ?? supabase;
  const [categories, cities, profileRes, quota] = await Promise.all([
    fetchCategories(supabase),
    fetchCities(supabase),
    supabase
      .from("profiles")
      .select("id,full_name,username,phone,country_id")
      .eq("id", user.id)
      .maybeSingle(),
    fetchListingQuota(quotaClient, user.id),
  ]);

  const profile = profileRes.data as {
    id?: string | null;
    full_name?: string | null;
    username?: string | null;
    phone?: string | null;
    country_id?: string | null;
  } | null;
  const profileComplete = Boolean(
    profile?.id &&
      profile.full_name?.trim() &&
      profile.username?.trim() &&
      profile.phone?.trim() &&
      profile.country_id
  );
  if (!profileComplete) {
    redirect(`/hesap-tamamla?next=${encodeURIComponent("/ilan-ver")}`);
  }

  const userCountryId =
    profile?.country_id != null ? String(profile.country_id) : null;

  const listingCategories = categories.filter(
    (c) => String(c.code ?? "").toLowerCase() !== "all"
  );
  const sp = await searchParams;
  const dealerRaw = Array.isArray(sp.dealer) ? sp.dealer[0] : sp.dealer;
  const stockDealer =
    dealerRaw === "kiralama" ||
    dealerRaw === "parcaci" ||
    dealerRaw === "lastik" ||
    dealerRaw === "aksesuar"
      ? dealerRaw
      : null;
  const dealerType = dealerRaw === "galeri" ? "galeri" : null;
  if (stockDealer) {
    return (
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <DealerStockCreateForm
          dealerType={stockDealer}
          cities={cities
            .filter((city) => city.id && city.name)
            .map((city) => ({ id: String(city.id), name: String(city.name) }))}
          quota={quota}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
      <CreateListingFlow
        categories={listingCategories}
        userCountryId={userCountryId}
        listingQuota={quota}
        dealerType={dealerType}
      />
    </div>
  );
}
