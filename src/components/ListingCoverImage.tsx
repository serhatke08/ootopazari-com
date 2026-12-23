"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SupabasePublicEnv } from "@/lib/env";
import { listingCoverCandidateUrls, publicListingImageUrl } from "@/lib/storage";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Props = {
  env: SupabasePublicEnv;
  imageUrl: string | null | undefined;
  listingId?: string | null;
  alt: string;
  className?: string;
  sizes: string;
  objectFit?: "cover" | "contain";
  scale?: boolean;
  priority?: boolean;
  /** true iken yalnızca ilk aday URL (hızlı ilk sıra). */
  fastPath?: boolean;
  /** true iken görsel isteği başlamaz (sıralı yükleme). */
  deferLoad?: boolean;
  fetchPriority?: "high" | "low" | "auto";
  onLoaded?: () => void;
};

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i;

function listingImageSortIndex(name: string): number {
  const base = name.trim().split(".")[0] ?? "";
  const stamped = base.match(/_(\d+)$/);
  if (stamped) {
    const n = Number(stamped[1]);
    return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
  }
  const n = Number(base);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

export function ListingCoverImage({
  env,
  imageUrl,
  listingId,
  alt,
  className,
  sizes,
  objectFit = "cover",
  scale = false,
  priority = false,
  fastPath = false,
  deferLoad = false,
  fetchPriority = "auto",
  onLoaded,
}: Props) {
  const candidates = useMemo(() => {
    const all = listingCoverCandidateUrls(env, imageUrl, listingId);
    if (fastPath && all.length > 0) return [all[0]!];
    return all;
  }, [env, imageUrl, listingId, fastPath]);
  const [index, setIndex] = useState(0);
  const [useNative, setUseNative] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [folderSrc, setFolderSrc] = useState<string | null>(null);
  const notifiedRef = useRef(false);
  const folderTriedRef = useRef(false);

  useEffect(() => {
    setIndex(0);
    setUseNative(false);
    setLoaded(false);
    setFolderSrc(null);
    notifiedRef.current = false;
    folderTriedRef.current = false;
  }, [imageUrl, listingId]);

  const src = folderSrc ?? candidates[index] ?? null;
  const imgClass = [
    objectFit === "cover" ? "object-cover" : "object-contain",
    "object-center transition duration-150 group-hover:opacity-[0.97]",
    scale ? "scale-[1.14]" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const markLoaded = () => {
    setLoaded(true);
    if (!notifiedRef.current) {
      notifiedRef.current = true;
      onLoaded?.();
    }
  };

  const tryFolder = () => {
    const id = listingId?.trim();
    if (!id || folderTriedRef.current) {
      markLoaded();
      return;
    }
    folderTriedRef.current = true;
    const supabase = createSupabaseBrowserClient();
    void supabase.storage
      .from("listings-images")
      .list(id, { limit: 100 })
      .then(({ data, error }) => {
        if (error || !data?.length) {
          markLoaded();
          return;
        }
        const names = data
          .map((o) => o.name)
          .filter((n) => n && !n.startsWith(".") && IMAGE_EXT.test(n))
          .sort((a, b) => {
            const ia = listingImageSortIndex(a);
            const ib = listingImageSortIndex(b);
            if (ia !== ib) return ia - ib;
            return a.localeCompare(b);
          });
        const url = names
          .map((name) => publicListingImageUrl(env, `${id}/${name}`))
          .find((candidate) => candidate && !candidates.includes(candidate));
        if (!url || url === folderSrc) {
          markLoaded();
          return;
        }
        setLoaded(false);
        setUseNative(true);
        setFolderSrc(url);
      })
      .catch(() => markLoaded());
  };

  const tryNext = () => {
    setLoaded(false);
    if (!folderSrc && index + 1 < candidates.length) {
      setIndex((i) => i + 1);
      return;
    }
    if (!folderSrc && !useNative && candidates.length > 0) {
      setUseNative(true);
      setIndex(0);
      return;
    }
    if (!folderSrc) {
      tryFolder();
      return;
    }
    markLoaded();
  };

  useEffect(() => {
    if (deferLoad) return;
    if (candidates.length === 0) {
      if (listingId?.trim()) tryFolder();
      else markLoaded();
    }
    // markLoaded / tryFolder intentionally omitted — empty-candidate path
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates.length, deferLoad, listingId]);

  if (deferLoad) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-200">
        <div className="absolute inset-0 animate-pulse bg-zinc-200" aria-hidden />
      </div>
    );
  }

  if (!src) {
    return <div className="h-full w-full bg-zinc-100" aria-hidden />;
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-zinc-200">
      {!loaded ? (
        <div
          className="absolute inset-0 animate-pulse bg-zinc-200"
          aria-hidden
        />
      ) : null}
      {useNative ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          className={`absolute inset-0 h-full w-full ${imgClass}`}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={fetchPriority}
          onLoad={markLoaded}
          onError={tryNext}
        />
      ) : (
        <Image
          src={src}
          alt={alt}
          fill
          unoptimized
          priority={priority}
          fetchPriority={fetchPriority}
          className={imgClass}
          sizes={sizes}
          onLoad={markLoaded}
          onError={tryNext}
        />
      )}
    </div>
  );
}
