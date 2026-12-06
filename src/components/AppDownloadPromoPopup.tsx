"use client";

import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useIsClient } from "@/hooks/use-is-client";
import {
  appStoreUrl,
  detectMobileStore,
  playStoreUrl,
  storeUrlForKind,
  type MobileStoreKind,
} from "@/lib/app-stores";

const STORAGE_KEY = "oto_app_download_promo_dismissed_at";
const BANNER_DISMISS_KEY = "oto_mobile_install_banner_closed";
const DISMISS_MS = 3 * 24 * 60 * 60 * 1000;
const SHOW_DELAY_MS = 700;
const STAT_SLIDE_MS = 4000;

const BANNER_STATS = [
  { id: "1b", kind: "downloads" as const, text: "1B indirme" },
  { id: "5b", kind: "downloads" as const, text: "5B indirme" },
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

function wasRecentlyDismissed(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const at = Number(raw);
    if (!Number.isFinite(at)) return false;
    return Date.now() - at < DISMISS_MS;
  } catch {
    return false;
  }
}

function markDismissed() {
  try {
    localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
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
  const [open, setOpen] = useState(false);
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

  useEffect(() => {
    if (!mounted || blockForEids || narrow) {
      setOpen(false);
      return;
    }
    if (isAdsCrawler(navigator.userAgent)) return;
    if (wasRecentlyDismissed()) return;
    const t = window.setTimeout(() => {
      if (window.matchMedia(MOBILE_BANNER_QUERY).matches) return;
      setOpen(true);
    }, SHOW_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [mounted, blockForEids, narrow]);

  const close = useCallback(() => {
    markDismissed();
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, close]);

  if (!mounted || blockForEids || isAdsCrawler(navigator.userAgent)) return null;

  const href = storeUrlForKind(store);

  if (narrow) {
    if (bannerClosed) return null;
    return (
      <MobileInstallBanner
        href={href}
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

  if (!open) return null;
  const desktop = store === "other";

  return createPortal(
    <div
      className="fixed inset-0 z-[160] flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Oto Pazarı uygulamasını indir"
      onClick={close}
    >
      <div
        className="relative w-full max-w-[min(100%,20.5rem)] origin-center opacity-100 [animation:app-promo-in_220ms_ease-out]"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={close}
          aria-label="Kapat"
          className="absolute -right-1.5 -top-1.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black text-base font-light leading-none text-white shadow-lg ring-2 ring-white/90 transition hover:bg-zinc-800"
        >
          ×
        </button>

        <div className="relative overflow-hidden rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.45)] ring-1 ring-black/15">
          {desktop ? (
            <>
              <Image
                src="/promo/app-download.jpg"
                alt="Oto Pazarı mobil uygulaması"
                width={682}
                height={1024}
                priority
                className="block h-auto w-full"
                sizes="328px"
              />
              <a
                href={playStoreUrl()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={close}
                aria-label="Google Play’den indir"
                className="absolute bottom-[3.5%] left-[8%] h-[9.5%] w-[40%] rounded-md"
              />
              <a
                href={appStoreUrl()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={close}
                aria-label="App Store’dan indir"
                className="absolute bottom-[3.5%] right-[8%] h-[9.5%] w-[40%] rounded-md"
              />
            </>
          ) : (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={close}
              className="block"
              aria-label={
                store === "ios"
                  ? "App Store’dan Oto Pazarı’nı indir"
                  : "Google Play’den Oto Pazarı’nı indir"
              }
            >
              <Image
                src="/promo/app-download.jpg"
                alt="Oto Pazarı mobil uygulaması"
                width={682}
                height={1024}
                priority
                className="block h-auto w-full"
                sizes="328px"
              />
            </a>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
