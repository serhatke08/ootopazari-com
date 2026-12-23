import { playStoreUrl } from "@/lib/app-stores";

type PromoApp = {
  id: string;
  name: string;
  subtitle: string;
  icon: string;
  href: string;
  action: string;
  ariaLabel: string;
  rating?: string;
};

const OTO_PAZARI: PromoApp = {
  id: "otopazari",
  name: "Oto Pazarı",
  subtitle: "1B indirme",
  rating: "4.9",
  icon: "/menu/pazar.png?v=20260413",
  href: playStoreUrl(),
  action: "İndir",
  ariaLabel: "Oto Pazarı uygulamasını indir",
};

const OTHER_APPS: PromoApp[] = [
  {
    id: "ikel",
    name: "İkel",
    subtitle: "İkinci el ilanlar",
    icon: "/apps/ikel.jpg",
    href: "https://apps.apple.com/tr/app/i-kel-second-hand-items/id6755662726",
    action: "İndir",
    ariaLabel: "İkel uygulamasını indir",
  },
  {
    id: "namaza-dogru",
    name: "Namaza Doğru",
    subtitle: "Namaz vakitleri",
    icon: "/apps/namaza-dogru.jpg",
    href: "https://apps.apple.com/tr/app/approaching-iftar/id6758022635",
    action: "İndir",
    ariaLabel: "Namaza Doğru uygulamasını indir",
  },
  {
    id: "imbis",
    name: "imbis.io",
    subtitle: "Portfolyo ve ilan",
    icon: "/apps/imbis.svg",
    href: "https://imbis.io",
    action: "Aç",
    ariaLabel: "imbis.io sitesini aç",
  },
];

function PromoAppBanner({ app }: { app: PromoApp }) {
  return (
    <a
      href={app.href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={app.ariaLabel}
      className="flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 shadow-sm transition hover:border-zinc-300 hover:shadow"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={app.icon}
        alt=""
        width={44}
        height={44}
        className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-sm ring-1 ring-black/10"
        decoding="async"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold leading-tight text-zinc-950">
          {app.name}
        </p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] leading-4 text-zinc-500">
          {app.subtitle}
          {app.rating ? (
            <>
              <span className="text-zinc-300" aria-hidden>
                ·
              </span>
              <span className="text-[12px] leading-none text-[#f5b400]" aria-hidden>
                ★
              </span>
              {app.rating}
            </>
          ) : null}
        </p>
      </div>
      <span className="shrink-0 rounded-full bg-[#01875f] px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wide text-white">
        {app.action}
      </span>
    </a>
  );
}

/** PC sol sütun: kategorinin altında uygulama banner'ları */
export function HomeAppPromoRail() {
  return (
    <section className="flex w-full flex-col gap-2" aria-label="Uygulamalarımız">
      <PromoAppBanner app={OTO_PAZARI} />
      <p className="mt-3 px-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
        Diğer uygulamalarımız
      </p>
      {OTHER_APPS.map((app) => (
        <PromoAppBanner key={app.id} app={app} />
      ))}
    </section>
  );
}
