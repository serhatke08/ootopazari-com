"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useIsClient } from "@/hooks/use-is-client";
import {
  detectMobileStore,
  storeUrlForKind,
  type MobileStoreKind,
} from "@/lib/app-stores";

const BANNER_DISMISS_KEY = "oto_mobile_install_banner_closed";
const STAT_SLIDE_MS = 4000;

const BANNER_STATS = [
  { id: "1b", kind: "downloads" as const, text: "1B indirme" },
  { id: "star", kind: "rating" as const, text: "4.9" },
];

/** e-Devlet / EİDS dönüşünde promo modal doğrulamayı bozar — hiç gösterme. */
function isEidsFlowPath(pathname: string, search: string): boolean {
  const p = (pathname || "").toLowerCase();
  if (
    p.startsWith("/eids") ||
    p.startsWith("/app/eids") ||
    p.startsWith("/profil/eids")
  ) {
    return true;
  }
  if (!search) return false;
  try {
    const q = new URLSearchParams(
      search.startsWith("?") ? search.slice(1) : search
    );
    if (q.has("eids") || q.has("yetkiKodu") || q.has("yetki_kodu")) return true;
  } catch {
    /* ignore */
  }
  return false;
}

const MOBILE_BANNER_QUERY = "(max-width: 47.999rem)";

function isAdsCrawler(ua: string): boolean {
  return /Googlebot|AdsBot|Mediapartners-Google|Google-AdSense/i.test(ua);
}

function bannerWasClosed(): boolean {
  try {
    return localStorage.getItem(BANNER_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

function closeBanner() {
  try {
    localStorage.setItem(BANNER_DISMISS_KEY, "1");
  } catch {
    /* ignore */
  }
}

function BannerStatRotator() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % BANNER_STATS.length);
    }, STAT_SLIDE_MS);
    return () => window.clearInterval(timer);
  }, []);

  const stat = BANNER_STATS[index];

  return (
    <p className="relative mt-0.5 h-4 overflow-hidden text-[11px] leading-4 text-zinc-500">
      <span
        key={stat.id}
        className="absolute inset-x-0 top-0 flex items-center gap-1 [animation:banner-stat-in_380ms_ease-out]"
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

function MobileInstallBanner({
  href,
  storeLabel,
  onClose,
}: {
  href: string;
  storeLabel: string;
  onClose: () => void;
}) {
  return (
    <aside
      className="relative flex shrink-0 items-center gap-2.5 border-t border-zinc-200 bg-white px-3 py-2 pr-8 md:hidden"
      aria-label="Oto Pazarı uygulamasını indir"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Bannerı kapat"
        className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-base leading-none text-zinc-400"
      >
        ×
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/menu/pazar.png?v=20260413"
        alt=""
        width={44}
        height={44}
        className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-sm ring-1 ring-black/10"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold leading-tight text-zinc-950">
          Oto Pazarı
        </p>
        <BannerStatRotator />
      </div>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={storeLabel}
        className="shrink-0 rounded-full bg-[#01875f] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white"
      >
        İndir
      </a>
    </aside>
  );
}

export function AppDownloadPromoPopup() {
  const mounted = useIsClient();
  const pathname = usePathname() || "";
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ? `?${searchParams.toString()}` : "";
  const [narrow, setNarrow] = useState(false);
  const [bannerClosed, setBannerClosed] = useState(false);
  const [store, setStore] = useState<MobileStoreKind>("other");
  const blockForEids = isEidsFlowPath(pathname, search);

  useEffect(() => {
    if (!mounted) return;
    setStore(detectMobileStore(navigator.userAgent));
    setBannerClosed(bannerWasClosed());
  }, [mounted]);

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_BANNER_QUERY);
    const apply = () => setNarrow(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  if (!mounted || blockForEids || isAdsCrawler(navigator.userAgent)) return null;
  if (!narrow || bannerClosed) return null;

  return (
    <MobileInstallBanner
      href={storeUrlForKind(store)}
      storeLabel={
        store === "ios" ? "App Store’dan indir" : "Google Play’den indir"
      }
      onClose={() => {
        closeBanner();
        setBannerClosed(true);
      }}
    />
  );
}
