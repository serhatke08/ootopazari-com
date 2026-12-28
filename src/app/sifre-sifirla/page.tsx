import { Suspense } from "react";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";
import { shareMeta } from "@/lib/seo-brand";

export const metadata = {
  ...shareMeta({
    title: "Yeni şifre belirle",
    description: "Oto Pazarı hesabınız için yeni şifre belirleyin.",
    path: "/sifre-sifirla",
    robots: { index: false, follow: false },
  }),
  referrer: "no-referrer" as const,
};

export default function SifreSifirlaPage() {
  return (
    <div className="flex flex-1 items-start justify-center bg-zinc-50 px-4 py-10 sm:px-6 sm:py-16">
      <div className="w-full max-w-md">
        <div className="rounded-3xl border border-zinc-200/80 bg-white px-6 py-8 shadow-[0_8px_30px_rgba(0,0,0,0.06)] sm:px-8">
          <Suspense
            fallback={
              <p className="text-center text-sm text-zinc-500">Yükleniyor…</p>
            }
          >
            <ResetPasswordForm />
          </Suspense>
        </div>
        <p className="mt-6 text-center text-sm text-zinc-500">
          <Link href="/giris" className="font-semibold text-zinc-700 hover:underline">
            Girişe dön
          </Link>
        </p>
      </div>
    </div>
  );
}
