"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { GalleryThumbnailStrip } from "@/components/GalleryThumbnailStrip";
import { ListingWatermark } from "@/components/ListingWatermark";

type GalleryProps = {
  images: string[];
  alt: string;
  overlay?: ReactNode;
  compact?: boolean;
  edgeToEdge?: boolean;
};

const SWIPE_THRESHOLD_PX = 40;

function galleryShellClass(edgeToEdge: boolean) {
  return edgeToEdge ? "space-y-2" : "space-y-2 p-2 sm:p-3";
}

function mainFrameClass(compact: boolean) {
  return `relative w-full touch-pan-y overflow-hidden rounded-lg bg-zinc-100 ${
    compact
      ? "aspect-[4/3] min-[80rem]:aspect-square min-[80rem]:min-h-[32rem]"
      : "aspect-[4/3] sm:aspect-[3/2]"
  }`;
}

function mainImageClass() {
  return "pointer-events-none object-contain object-center select-none";
}

function GalleryChevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      className="h-5 w-5"
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d={
          dir === "left"
            ? "M15.75 19.5 8.25 12l7.5-7.5"
            : "M8.25 4.5 15.75 12l-7.5 7.5"
        }
      />
    </svg>
  );
}

export function ListingImageGallery({
  images,
  alt,
  overlay,
  compact = false,
  edgeToEdge = false,
}: GalleryProps) {
  const [active, setActive] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const [focusSrc, setFocusSrc] = useState<string | null>(null);
  const [hiddenSrcs, setHiddenSrcs] = useState<Set<string>>(() => new Set());
  const swipeRef = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
    moved: false,
  });
  const list = images.filter((u) => Boolean(u) && !hiddenSrcs.has(u));
  const main = list[active] ?? list[0];
  const hasMultiple = list.length > 1;
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const mainLoaded = loadedSrc === main;

  useEffect(() => {
    setHiddenSrcs(new Set());
    setActive(0);
    setLoadedSrc(null);
  }, [images]);

  useEffect(() => {
    if (active >= list.length && list.length > 0) {
      setActive(list.length - 1);
    }
  }, [active, list.length]);

  const dropBroken = useCallback((src: string | undefined) => {
    if (!src) return;
    setHiddenSrcs((prev) => {
      if (prev.has(src)) return prev;
      const next = new Set(prev);
      next.add(src);
      return next;
    });
  }, []);

  const goPrev = useCallback(() => {
    setActive((a) => (a > 0 ? a - 1 : list.length - 1));
  }, [list.length]);

  const goNext = useCallback(() => {
    setActive((a) => (a < list.length - 1 ? a + 1 : 0));
  }, [list.length]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFocusSrc((current) => {
          if (current) return null;
          setLightbox(false);
          return null;
        });
        return;
      }
      if (!hasMultiple) return;
      if (e.key === "ArrowLeft") goPrev();
      if (e.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.getElementById("listing-photo-active")?.scrollIntoView({ block: "start" });
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [lightbox, hasMultiple, goPrev, goNext]);

  const onMainPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    swipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const onMainPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (swipeRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - swipeRef.current.startX;
    const dy = e.clientY - swipeRef.current.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) swipeRef.current.moved = true;
  }, []);

  const onMainPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (swipeRef.current.pointerId !== e.pointerId) return;
      const dx = e.clientX - swipeRef.current.startX;
      const dy = e.clientY - swipeRef.current.startY;
      const { moved } = swipeRef.current;
      swipeRef.current.pointerId = -1;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }

      if (
        hasMultiple &&
        moved &&
        Math.abs(dx) >= SWIPE_THRESHOLD_PX &&
        Math.abs(dx) > Math.abs(dy)
      ) {
        if (dx < 0) goNext();
        else goPrev();
        return;
      }
      if (!moved) setLightbox(true);
    },
    [hasMultiple, goNext, goPrev]
  );

  const onMainPointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    swipeRef.current.pointerId = -1;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }, []);

  if (!main) {
    return (
      <div className={`relative ${edgeToEdge ? "" : "p-2 sm:p-3"}`}>
        <div className="flex aspect-[4/3] w-full items-center justify-center rounded-lg bg-zinc-100 text-sm text-zinc-500 min-[80rem]:aspect-square min-[80rem]:min-h-[32rem]">
          Görsel yok
        </div>
        {overlay ? (
          <div
            className="absolute inset-x-0 top-0 z-20 p-2"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {overlay}
          </div>
        ) : null}
      </div>
    );
  }

  const navBtnClass =
    "absolute top-1/2 z-[3] flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white shadow-sm transition hover:bg-black/65 sm:h-10 sm:w-10";

  return (
    <div className={galleryShellClass(edgeToEdge)}>
      <div
        className={`${mainFrameClass(compact)} ${
          edgeToEdge ? "rounded-lg" : ""
        } cursor-pointer`}
        onPointerDown={onMainPointerDown}
        onPointerMove={onMainPointerMove}
        onPointerUp={onMainPointerUp}
        onPointerCancel={onMainPointerCancel}
        role={hasMultiple ? "group" : undefined}
        aria-label={hasMultiple ? "Görseller arasında kaydırın veya okları kullanın" : undefined}
      >
        {!mainLoaded ? (
          <div className="absolute inset-0 animate-pulse bg-zinc-200" aria-hidden />
        ) : null}
        <div className="absolute inset-2 sm:inset-3">
          <Image
            key={main}
            src={main}
            alt={alt}
            fill
            unoptimized
            draggable={false}
            className={mainImageClass()}
            style={{ objectFit: "contain" }}
            priority={active === 0}
            loading={active === 0 ? "eager" : "lazy"}
            sizes="(max-width: 1024px) 100vw, 800px"
            onLoad={() => setLoadedSrc(main)}
            onError={() => dropBroken(main)}
          />
        </div>
        {overlay ? (
          <div
            className="pointer-events-auto absolute inset-x-0 top-0 z-20 p-2"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {overlay}
          </div>
        ) : null}
        {hasMultiple ? (
          <>
            <button
              type="button"
              className={`${navBtnClass} left-2`}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="Önceki görsel"
            >
              <GalleryChevron dir="left" />
            </button>
            <button
              type="button"
              className={`${navBtnClass} right-2`}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="Sonraki görsel"
            >
              <GalleryChevron dir="right" />
            </button>
            <p className="pointer-events-none absolute bottom-2 left-0 right-0 z-[2] text-center text-[11px] font-medium text-white drop-shadow">
              {active + 1} / {list.length}
            </p>
          </>
        ) : null}
        <ListingWatermark />
      </div>

      <div className={edgeToEdge ? "px-2 pb-2 md:px-0 md:pb-0" : ""}>
        <GalleryThumbnailStrip
          images={list}
          activeIndex={active}
          onSelect={setActive}
        />
      </div>

      {lightbox ? (
        <div
          className="fixed inset-0 z-[200] flex flex-col bg-white"
          role="dialog"
          aria-modal="true"
          aria-label="İlan fotoğrafları"
        >
          <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-2">
            <p className="text-sm font-extrabold text-zinc-900">
              {list.length} fotoğraf
            </p>
            <button
              type="button"
              className="rounded-full px-3 py-1.5 text-sm font-bold text-zinc-800 hover:bg-zinc-100"
              onClick={() => {
                setFocusSrc(null);
                setLightbox(false);
              }}
            >
              Kapat
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto bg-zinc-100">
            {list.map((src, index) => (
              <button
                key={`${src}-${index}`}
                type="button"
                id={index === active ? "listing-photo-active" : undefined}
                className="relative mb-1.5 block aspect-[4/3] w-full border-0 bg-white p-0 text-left"
                onClick={() => setFocusSrc(src)}
              >
                <Image
                  src={src}
                  alt={alt}
                  fill
                  unoptimized
                  draggable={false}
                  className="object-cover object-center"
                  sizes="100vw"
                />
                <ListingWatermark />
              </button>
            ))}
          </div>
          {focusSrc ? (
            <div className="absolute inset-0 z-10 flex flex-col bg-black">
              <div className="flex items-center px-2 py-2">
                <button
                  type="button"
                  className="rounded-full px-3 py-1.5 text-sm font-bold text-white hover:bg-white/10"
                  onClick={() => setFocusSrc(null)}
                >
                  Geri
                </button>
              </div>
              <div className="relative min-h-0 flex-1">
                <Image
                  src={focusSrc}
                  alt={alt}
                  fill
                  unoptimized
                  draggable={false}
                  className="object-contain object-center"
                  sizes="100vw"
                />
                <ListingWatermark />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
