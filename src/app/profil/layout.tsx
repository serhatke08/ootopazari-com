import { redirect } from "next/navigation";
import { shareMeta } from "@/lib/seo-brand";
import { tryGetSupabaseEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MissingEnv } from "@/components/MissingEnv";
import { ProfilLayoutBody } from "@/app/profil/ProfilLayoutBody";

export const metadata = shareMeta({
  title: "Profilim",
  description: "Oto Pazarı profiliniz.",
  path: "/profil",
  robots: { index: false, follow: false },
});

/** Kota her istekte DB'den — router/layout cache bayat hak göstermesin. */
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ProfilLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const env = tryGetSupabaseEnv();
  if (!env) {
    return (
      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6">
        <MissingEnv />
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/giris?next=${encodeURIComponent("/profil")}`);
  }

  return (
    <ProfilLayoutBody env={env} user={user}>
      {children}
    </ProfilLayoutBody>
  );
}
