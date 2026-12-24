import { MissingEnv } from "@/components/MissingEnv";
import { SeoHubContent } from "@/components/SeoHubContent";
import { SpecialListingsPageView } from "@/components/SpecialListingsPageView";
import { tryGetSupabaseEnv } from "@/lib/env";
import { fetchSpecialListingsFeed } from "@/lib/special-listings-feed";
import { getSeoHubBySlug } from "@/lib/seo-hubs";
import { shareMeta } from "@/lib/seo-brand";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const hub = getSeoHubBySlug("sifir-arac")!;

export const metadata = shareMeta({
  title: hub.title,
  description: hub.description,
  path: hub.path,
});

export default async function SifirAraclarPage() {
  const env = tryGetSupabaseEnv();
  if (!env) {
    return (
      <div className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-12 sm:px-6">
        <MissingEnv />
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const { items, loggedIn } = await fetchSpecialListingsFeed(
    supabase,
    env,
    "sifir"
  );

  return (
    <SeoHubContent hub={hub}>
      <SpecialListingsPageView
        kind="sifir"
        items={items}
        env={env}
        loggedIn={loggedIn}
        embed
      />
    </SeoHubContent>
  );
}
