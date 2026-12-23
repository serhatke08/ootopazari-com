"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FallbackImg } from "@/components/FallbackImg";
import { getBrandLogoUrl } from "@/lib/brand-logo";
import { getMotorLogoUrl } from "@/lib/motor-logo";
import {
  fetchApprovedListingCountsByEnginePackages,
  fetchApprovedListingCountsByField,
  fetchApprovedListingCountsByVehicleBrandModelId,
  fetchApprovedListingCountsByVehicleModel,
  formatListingCount,
  normalizeListingModelKey,
  type CategoryRow,
} from "@/lib/listings-data";
import type { HomeListingsFeedFilters } from "@/lib/home-listings-feed-types";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { categoryIdIsMotorcycle } from "@/lib/vehicle-category-slots";
import { showsVehicleCatalogWithoutListings } from "@/lib/vehicle-category-sort";
import {
  fetchBodyStylesForModel,
  fetchBrandsByCategory,
  fetchPackagesForEngine,
  fetchSelectableBrandModels,
  isPlaceholderHierarchyEngineName,
  isPlaceholderHierarchyPackageName,
  type IdNameRow,
} from "@/lib/vehicle-hierarchy";

export type CatalogBrowseStep = "brands" | "models" | "engines" | "packages" | "listings";

/** Marka → model → motor → paket bitmeden ilan ızgarası açılmaz. */
export function catalogBrowseStep(
  filters: HomeListingsFeedFilters
): CatalogBrowseStep {
  if (!filters.categoryId) return "listings";
  if (!filters.vehicleBrandId) return "brands";
  if (!filters.vehicleBrandModelId && !filters.vehicleModel) return "models";
  if (!filters.engineId && !filters.vehicleEngineOther) return "engines";
  if (filters.vehicleEngineOther || filters.vehicleEnginePackageId) {
    return "listings";
  }
  return "packages";
}

type Row = IdNameRow & { count: number; logo?: string | null; logoFallback?: string | null };

function rowLabel(row: IdNameRow): string {
  return row.name?.trim() || row.code?.trim() || row.id;
}

export function HomeCatalogPicker({
  filters,
  categories,
  onEmpty,
}: {
  filters: HomeListingsFeedFilters;
  categories: CategoryRow[];
  /** Motor veya paket yoksa ilanlara düş. */
  onEmpty: () => void;
}) {
  const router = useRouter();
  const step = catalogBrowseStep(filters);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [supabase] = useState(() => createSupabaseBrowserClient());

  const categoryId = filters.categoryId ?? "";
  const brandId = filters.vehicleBrandId ?? "";
  const modelId = filters.vehicleBrandModelId ?? "";
  const engineId = filters.engineId ?? "";
  const category = categories.find((item) => item.id === categoryId);
  const categoryCode = category?.code ?? "";
  const isMoto = categoryIdIsMotorcycle(categoryId, categories);
  const keepEmpty = showsVehicleCatalogWithoutListings(categoryCode);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRows([]);

    void (async () => {
      let next: Row[] = [];
      if (step === "brands") {
        const [brands, counts] = await Promise.all([
          fetchBrandsByCategory(supabase, categoryId),
          fetchApprovedListingCountsByField(supabase, "vehicle_brand_id", {
            categoryId,
          }),
        ]);
        next = brands
          .map((brand) => {
            const hint = [brand.name, brand.code].filter(Boolean).join(" ");
            const car = getBrandLogoUrl(brand.name, brand.code);
            const moto = isMoto
              ? getMotorLogoUrl(brand.name, brand.code, hint)
              : null;
            return {
              ...brand,
              count: counts.get(brand.id) ?? 0,
              logo: isMoto ? moto ?? car : car,
              logoFallback: isMoto && moto ? car : null,
            };
          })
          .filter((brand) => keepEmpty || brand.count > 0);
      } else if (step === "models") {
        const [models, byName, bySeries] = await Promise.all([
          fetchSelectableBrandModels(supabase, brandId),
          fetchApprovedListingCountsByVehicleModel(supabase, {
            categoryId,
            vehicleBrandId: brandId,
          }),
          fetchApprovedListingCountsByVehicleBrandModelId(supabase, {
            categoryId,
            vehicleBrandId: brandId,
          }),
        ]);
        next = models
          .map((model) => ({
            ...model,
            count:
              bySeries.get(model.id) ??
              byName.get(normalizeListingModelKey(rowLabel(model))) ??
              0,
          }))
          .filter((model) => keepEmpty || model.count > 0);
      } else if (step === "engines" && modelId) {
        const bodies = await fetchBodyStylesForModel(supabase, modelId);
        const bodyIds = bodies.map((body) => body.id).filter(Boolean);
        const { data: engineRows } = bodyIds.length
          ? await supabase
              .from("vehicle_body_style_engines")
              .select("id,name,sort_order")
              .in("body_style_id", bodyIds)
              .order("sort_order", { ascending: true, nullsFirst: false })
              .order("name", { ascending: true })
          : { data: [] as { id: string; name: string | null }[] };
        const engines = ((engineRows ?? []) as IdNameRow[]).filter(
          (engine) => !isPlaceholderHierarchyEngineName(engine.name)
        );
        const counts = await fetchApprovedListingCountsByEnginePackages(
          supabase,
          engines.map((engine) => engine.id),
          {
            categoryId,
            vehicleBrandId: brandId,
            vehicleModel: filters.vehicleModel ?? "",
          }
        );
        const grouped = new Map<string, Row>();
        for (const engine of engines) {
          const count = counts.get(engine.id) ?? 0;
          if (count <= 0) continue;
          const key = rowLabel(engine).toLocaleLowerCase("tr-TR");
          const prev = grouped.get(key);
          if (!prev || count > prev.count) {
            grouped.set(key, { ...engine, count: (prev?.count ?? 0) + count });
          } else {
            prev.count += count;
          }
        }
        next = Array.from(grouped.values());
      } else if (step === "packages" && engineId) {
        const [packages, counts] = await Promise.all([
          fetchPackagesForEngine(supabase, engineId),
          fetchApprovedListingCountsByField(
            supabase,
            "vehicle_engine_package_id",
            { categoryId }
          ),
        ]);
        const withCounts = packages
          .map((pkg) => ({ ...pkg, count: counts.get(pkg.id) ?? 0 }))
          .filter((pkg) => pkg.count > 0);
        const onlyFiller =
          withCounts.length > 0 &&
          withCounts.every((pkg) =>
            isPlaceholderHierarchyPackageName(pkg.name)
          );
        next = onlyFiller ? [] : withCounts;
      }

      if (cancelled) return;
      setRows(next);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    brandId,
    categoryId,
    engineId,
    filters.vehicleModel,
    isMoto,
    keepEmpty,
    modelId,
    step,
    supabase,
  ]);

  useEffect(() => {
    if (loading) return;
    if (step !== "engines" && step !== "packages") return;
    if (rows.length === 0) onEmpty();
  }, [loading, onEmpty, rows.length, step]);

  function open(params: Record<string, string>) {
    const search = new URLSearchParams();
    search.set("category_id", categoryId);
    if (brandId) search.set("vehicle_brand_id", brandId);
    if (modelId) search.set("vehicle_brand_model_id", modelId);
    if (filters.vehicleModel) search.set("vehicle_model", filters.vehicleModel);
    if (engineId) search.set("engine_id", engineId);
    for (const [key, value] of Object.entries(params)) {
      if (value) search.set(key, value);
    }
    router.push(`/?${search.toString()}`);
  }

  const title =
    step === "brands"
      ? "Marka seç"
      : step === "models"
        ? "Model seç"
        : step === "engines"
          ? "Motor seç"
          : "Paket seç";

  if (loading) {
    return (
      <p className="py-8 text-sm text-zinc-500">{title.replace(" seç", "")} yükleniyor…</p>
    );
  }

  if (rows.length === 0) {
    return (
      <p className="py-8 text-sm text-zinc-600">
        Bu seçimde yayında ilan yok.
      </p>
    );
  }

  return (
    <div>
      <h2 className="mb-3 text-base font-bold text-zinc-950">{title}</h2>
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              onClick={() => {
                if (step === "brands") {
                  open({ vehicle_brand_id: row.id });
                } else if (step === "models") {
                  open({
                    vehicle_brand_model_id: row.id,
                    vehicle_model: rowLabel(row),
                  });
                } else if (step === "engines") {
                  open({ engine_id: row.id });
                } else {
                  open({ vehicle_engine_package_id: row.id });
                }
              }}
              className="flex w-full items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-left shadow-sm transition hover:border-amber-300 hover:bg-amber-50/40"
            >
              {step === "brands" ? (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white">
                  <FallbackImg
                    primary={row.logo}
                    fallback={row.logoFallback}
                    className="h-9 w-9 object-contain"
                    placeholder={
                      <span className="text-[10px] font-bold text-zinc-400">
                        {rowLabel(row).slice(0, 2).toUpperCase()}
                      </span>
                    }
                  />
                </span>
              ) : null}
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-zinc-900">
                {rowLabel(row)}
              </span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-zinc-500">
                {formatListingCount(row.count)}
              </span>
              <span className="shrink-0 text-zinc-400" aria-hidden>
                ›
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
