"use client";

import { useEffect, useState } from "react";
import { playStoreUrl } from "@/lib/app-stores";

const STAT_SLIDE_MS = 4000;

type PromoStat = { kind: "text" | "rating"; text: string };

type PromoApp = {
  id: string;
  name: string;
  stats: PromoStat[];
  icon: string;
  href: string;
  action: string;
  ariaLabel: string;
};

const OTO_PAZARI: PromoApp = {
  id: "otopazari",
  name: "Oto Pazarı",
  stats: [
    { kind: "text", text: "1B indirme" },
    { kind: "rating", text: "4.9" },
  ],
  icon: "/menu/pazar.png?v=20260413",
  href: playStoreUrl(),
  action: "İndir",
  ariaLabel: "Oto Pazarı uygulamasını indir",
};

const OTHER_APPS: PromoApp[] = [
  {
    id: "ikel",
    name: "İkel",
    stats: [
      { kind: "text", text: "İkinci el ilanlar" },
      { kind: "rating", text: "5.0" },
    ],
    icon: "/apps/ikel.jpg",
    href: "https://apps.apple.com/tr/app/i-kel-second-hand-items/id6755662726",
    action: "İndir",
    ariaLabel: "İkel uygulamasını indir",
  },
  {
    id: "namaza-dogru",
    name: "Namaza Doğru",
    stats: [
      { kind: "text", text: "Namaz vakitleri" },
      { kind: "rating", text: "5.0" },
    ],
    icon: "/apps/namaza-dogru.jpg",
    href: "https://apps.apple.com/tr/app/approaching-iftar/id6758022635",
    action: "İndir",
    ariaLabel: "Namaza Doğru uygulamasını indir",
  },
  {
    id: "imbis",
    name: "imbis.io",
    stats: [
      { kind: "text", text: "Portfolyo ve ilan" },
      { kind: "text", text: "Web sitesi" },
    ],
    icon: "/apps/imbis.svg",
    href: "https://imbis.io",
    action: "Aç",
    ariaLabel: "imbis.io sitesini aç",
  },
];

function PromoStatRotator({ stats }: { stats: PromoStat[] }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (stats.length < 2) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % stats.length);
    }, STAT_SLIDE_MS);
    return () => window.clearInterval(timer);
  }, [stats.length]);

  const stat = stats[index];

  return (
    <p className="relative mt-0.5 h-4 overflow-hidden text-[11px] leading-4 text-zinc-500">
      <span
        key={index}
        className="absolute inset-x-0 top-0 flex items-center gap-1 truncate [animation:banner-stat-in_380ms_ease-out]"
      >
        {stat.kind === "rating" ? (
          <>
            <span className="text-[12px] leading-none text-[#f5b400]" aria-hidden>
              ★
            </span>
            <span>{stat.text}</span>
          </>
        ) : (
          stat.text
        )}
      </span>
    </p>
  );
}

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
        <PromoStatRotator stats={app.stats} />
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
