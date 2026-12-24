import type { SupabaseClient } from "@supabase/supabase-js";

export type IdNameRow = {
  id: string;
  name: string | null;
  code?: string | null;
  sort_order?: number | null;
};

export type EngineOptionRow = IdNameRow & {
  engine_capacity_cc?: number | null;
  fuel_type?: string | null;
  horsepower?: number | null;
};

export function sortHierarchyByTurkishName<T extends { name?: string | null }>(
  rows: T[]
): T[] {
  return [...rows].sort((a, b) =>
    (a.name ?? "").localeCompare(b.name ?? "", "tr", { sensitivity: "base" })
  );
}

function hierarchyLabelKey(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, " ");
}

/** Dolgu motor: Standart veya model adından üretilen `200 cc`. */
export function isPlaceholderHierarchyEngineName(
  name: string | null | undefined
): boolean {
  const n = hierarchyLabelKey(name);
  if (n === "genel" || n === "standart" || n === "standard" || n === "-") {
    return true;
  }
  return /^\d{2,4}\s*cc$/.test(n);
}

/** Dolgu paket. ABS / Elite gibi gerçek trim bunun dışında. */
export function isPlaceholderHierarchyPackageName(
  name: string | null | undefined
): boolean {
  const n = hierarchyLabelKey(name);
  return n === "genel" || n === "standart" || n === "standard" || n === "-";
}

/** Motosiklet motor seçiminde cc etiketi (ör. `125 cc`). */
export function engineCapacityCcFromRow(
  engineCapacityCc: number | null | undefined,
  name?: string | null
): number | null {
  if (engineCapacityCc != null && Number.isFinite(Number(engineCapacityCc))) {
    const n = Math.round(Number(engineCapacityCc));
    if (n > 0) return n;
  }
  const trimmed = name?.trim();
  if (!trimmed) return null;
  const ccMatch =
    trimmed.match(/\b(\d{2,4})\s*cc\b/i) ?? trimmed.match(/^(\d{2,4})$/);
  if (ccMatch) {
    const n = parseInt(ccMatch[1], 10);
    if (n > 0 && n < 5000) return n;
  }
  return null;
}

export function formatEngineCcLabel(
  name: string | null | undefined,
  engineCapacityCc: number | null | undefined
): string {
  const cc = engineCapacityCcFromRow(engineCapacityCc, name);
  if (cc != null) return `${cc} cc`;
  const trimmed = name?.trim();
  return trimmed || "—";
}

type EnginePackageLabels = {
  motor: string | null;
  paket: string | null;
  horsepower: number | null;
  engineCapacityCc: number | null;
};

export type ListingVehicleCatalogParts = EnginePackageLabels & {
  model: string | null;
  variantRemainder: string | null;
};

function cleanLabel(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text || null;
}

function normalizeVehicleText(value: string | null | undefined): string {
  return (value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripLeadingLabel(
  text: string | null | undefined,
  label: string | null | undefined
): string | null {
  const raw = text?.trim();
  const part = label?.trim();
  if (!raw || !part) return raw || null;
  if (normalizeVehicleText(raw) === normalizeVehicleText(part)) return null;
  const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const next = raw
    .replace(new RegExp(`^\\s*${escaped}\\b`, "iu"), "")
    .replace(/^[\s\-–—/]+/, "")
    .trim();
  return next || null;
}

function bestContainedLabel<T extends IdNameRow>(
  rows: T[],
  text: string | null | undefined
): T | null {
  const haystack = normalizeVehicleText(text);
  if (!haystack) return null;
  return [...rows]
    .map((row) => {
      const label = cleanLabel(row.name) ?? cleanLabel(row.code);
      const normalized = normalizeVehicleText(label);
      return { row, label, normalized };
    })
    .filter((item) => item.label && item.normalized && haystack.includes(item.normalized))
    .sort((a, b) => b.normalized.length - a.normalized.length)[0]?.row ?? null;
}

function numberOrNull(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Motor adındaki resmi güç: `2.2 TDCi 155`, `95 HP`, `100 kW`. */
export function horsepowerFromCatalogName(raw?: string | null): number | null {
  const name = raw?.trim() ?? "";
  if (!name) return null;
  const hpMatch = name.match(/(\d{2,4})\s*(hp|ps)\b/i);
  if (hpMatch) {
    const n = Number.parseInt(hpMatch[1], 10);
    if (n >= 20 && n <= 2000) return n;
  }
  const kwMatch = name.match(/(\d{2,4}(?:[.,]\d+)?)\s*kW\b/i);
  if (kwMatch) {
    const n = Number.parseFloat(kwMatch[1].replace(",", "."));
    if (Number.isFinite(n) && n >= 10 && n <= 1500) {
      return Math.round(n * 1.35962);
    }
  }
  if (/(cc|kw)\s*$/i.test(name)) return null;
  if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(name)) return null;
  const trail = name.match(/(\d{2,4})\s*$/);
  if (!trail) return null;
  const n = Number.parseInt(trail[1], 10);
  if (!Number.isFinite(n) || n < 50 || n > 1200) return null;
  return n;
}

function labelForRow(row: IdNameRow | null | undefined): string | null {
  if (!row) return null;
  return cleanLabel(row.name) ?? cleanLabel(row.code);
}

export function formatListingSeriesLine(input: {
  engine?: string | null;
  package?: string | null;
  variantRemainder?: string | null;
  rawModel?: string | null;
  resolvedModel?: string | null;
}): string | null {
  const engine = cleanLabel(input.engine);
  const pack = cleanLabel(input.package);
  const variant = cleanLabel(input.variantRemainder);

  if (engine && pack) {
    const engineNorm = normalizeVehicleText(engine);
    const packNorm = normalizeVehicleText(pack);
    return packNorm.includes(engineNorm) ? pack : `${engine} ${pack}`;
  }
  if (pack) return pack;
  if (engine) return engine;
  if (variant) return variant;

  return stripLeadingLabel(input.rawModel, input.resolvedModel);
}

/** Markalar A–Z (Türkçe). Katalog `sort_order` yalnızca yedek sorguda kalır. */
export async function fetchBrandsByCategory(
  supabase: SupabaseClient,
  categoryId: string | null
): Promise<IdNameRow[]> {
  if (!categoryId) {
    return [];
  }

  /**
   * 1) `sort_order` → `id` (created_at yok: eksik kolon 400’ünü önler)
   * 2) Tam sıra: sort_order → created_at
   * 3–4) Yedekler
   */
  const tries = [
    () =>
      supabase
        .from("vehicle_brands")
        .select("id,name,code,sort_order")
        .eq("category_id", categoryId)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("id", { ascending: true }),
    () =>
      supabase
        .from("vehicle_brands")
        .select("id,name,code,sort_order,created_at")
        .eq("category_id", categoryId)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true }),
    () =>
      supabase
        .from("vehicle_brands")
        .select("id,name,code,created_at")
        .eq("category_id", categoryId)
        .order("created_at", { ascending: true }),
    () =>
      supabase
        .from("vehicle_brands")
        .select("id,name,code")
        .eq("category_id", categoryId)
        .order("id", { ascending: true }),
  ];

  let lastErr: { message?: string } | null = null;
  for (const run of tries) {
    const { data, error } = await run();
    if (!error) return sortHierarchyByTurkishName((data ?? []) as IdNameRow[]);
    lastErr = error;
  }
  console.warn("vehicle_brands:", lastErr?.message);
  return [];
}

/** Markaya göre modeller — A–Z (Türkçe). */
export async function fetchBrandModels(
  supabase: SupabaseClient,
  brandId: string
): Promise<IdNameRow[]> {
  const tries = [
    () =>
      supabase
        .from("vehicle_brand_models")
        .select("id,name,code,sort_order,body_type")
        .eq("brand_id", brandId)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("id", { ascending: true })
        .limit(2000),
    () =>
      supabase
        .from("vehicle_brand_models")
        .select("id,name,code,sort_order,created_at")
        .eq("brand_id", brandId)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true }),
    () =>
      supabase
        .from("vehicle_brand_models")
        .select("id,name,code,created_at")
        .eq("brand_id", brandId)
        .order("created_at", { ascending: true }),
    () =>
      supabase
        .from("vehicle_brand_models")
        .select("id,name,code")
        .eq("brand_id", brandId)
        .order("id", { ascending: true }),
  ];

  let lastErr: { message?: string } | null = null;
  for (const run of tries) {
    const { data, error } = await run();
    if (!error) return sortHierarchyByTurkishName((data ?? []) as IdNameRow[]);
    lastErr = error;
  }
  console.warn("vehicle_brand_models:", lastErr?.message);
  return [];
}

export type BrandModelsHierarchyResult = {
  /** `parent_model_id` null üst satırlar varsa iki kademeli menü */
  hierarchical: boolean;
  /** Üst seviye (Modeller) veya düz listede tüm seriler */
  parents: IdNameRow[];
};

/**
 * Marka altında: üst model satırları (`parent_model_id` null).
 * Hiçbiri yoksa tüm `vehicle_brand_models` düz liste olarak döner (`hierarchical: false`).
 */
export async function fetchBrandModelsHierarchy(
  supabase: SupabaseClient,
  brandId: string
): Promise<BrandModelsHierarchyResult> {
  const parentTries = [
    () =>
      supabase
        .from("vehicle_brand_models")
        .select("id,name,code,sort_order,body_type")
        .eq("brand_id", brandId)
        .is("parent_model_id", null)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("id", { ascending: true }),
  ];

  for (const run of parentTries) {
    const { data, error } = await run();
    if (error) continue;
    const rows = sortHierarchyByTurkishName((data ?? []) as IdNameRow[]);
    if (rows.length > 0) {
      let anyChildren = false;
      for (const row of rows.slice(0, 8)) {
        const children = await fetchChildBrandModels(supabase, row.id, brandId);
        if (children.length > 0) {
          anyChildren = true;
          break;
        }
      }
      if (anyChildren) {
        return { hierarchical: true, parents: rows };
      }
    }
  }

  const flat = await fetchBrandModels(supabase, brandId);
  return { hierarchical: false, parents: flat };
}

/** Marka altında kasa/motor seçimine gidebileceğin düz model listesi. */
export async function fetchSelectableBrandModels(
  supabase: SupabaseClient,
  brandId: string
): Promise<IdNameRow[]> {
  const h = await fetchBrandModelsHierarchy(supabase, brandId);
  if (!h.hierarchical) {
    return h.parents;
  }

  const leaves: IdNameRow[] = [];
  for (const parent of h.parents) {
    const children = await fetchChildBrandModels(supabase, parent.id, brandId);
    if (children.length > 0) {
      leaves.push(...children);
    } else {
      leaves.push(parent);
    }
  }
  return leaves;
}

/** Üst model satırına bağlı seriler (`vehicle_brand_models`). */
export async function fetchChildBrandModels(
  supabase: SupabaseClient,
  parentId: string,
  brandId?: string | null
): Promise<IdNameRow[]> {
  const tries = [
    () => {
      let q = supabase
        .from("vehicle_brand_models")
        .select("id,name,code,sort_order")
        .eq("parent_model_id", parentId);
      if (brandId) q = q.eq("brand_id", brandId);
      return q
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("id", { ascending: true });
    },
  ];

  for (const run of tries) {
    const { data, error } = await run();
    if (!error && data) {
      return sortHierarchyByTurkishName((data ?? []) as IdNameRow[]);
    }
  }
  return [];
}

/** İlan detayında Seri satırı: `vehicle_brand_models.code` (boşsa `name`). */
export async function fetchVehicleBrandModelSeriCode(
  supabase: SupabaseClient,
  brandModelId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from("vehicle_brand_models")
    .select("code,name")
    .eq("id", brandModelId)
    .maybeSingle();

  if (error) {
    console.warn("vehicle_brand_models by id:", error.message);
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const r = data as { code?: string | null; name?: string | null };
  const code = r.code?.trim();
  if (code) return code;
  const name = r.name?.trim();
  return name || null;
}

/**
 * `vehicle_brand_models.id` → `vehicle_model_body_styles` (Flutter: model_id + sort_order).
 */
export async function fetchBodyStylesForModel(
  supabase: SupabaseClient,
  modelId: string
): Promise<IdNameRow[]> {
  const { data, error } = await supabase
    .from("vehicle_model_body_styles")
    .select("id,name,sort_order")
    .eq("model_id", modelId)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true });

  if (!error && data) {
    return (data ?? []) as IdNameRow[];
  }

  console.warn(
    "vehicle_model_body_styles:",
    error?.message ?? "sorgu başarısız"
  );
  return [];
}

async function queryBodyStyleEngines(
  supabase: SupabaseClient,
  filter: { bodyStyleId?: string; bodyStyleIds?: string[] }
): Promise<EngineOptionRow[]> {
  let q = supabase
    .from("vehicle_body_style_engines")
    .select("id,name,fuel_type,horsepower,engine_capacity_cc,sort_order");
  if (filter.bodyStyleId) q = q.eq("body_style_id", filter.bodyStyleId);
  if (filter.bodyStyleIds?.length) {
    q = q.in("body_style_id", filter.bodyStyleIds);
  }
  const { data, error } = await q
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true });
  if (error || !data) {
    console.warn(
      "vehicle_body_style_engines:",
      error?.message ?? "sorgu başarısız"
    );
    return [];
  }
  return data as EngineOptionRow[];
}

/**
 * `vehicle_model_body_styles.id` → `vehicle_body_style_engines`
 * (Flutter: `body_style_id` + sort_order; listede `name`).
 */
export async function fetchEnginesForBodyStyle(
  supabase: SupabaseClient,
  modelBodyStyleId: string
): Promise<EngineOptionRow[]> {
  return queryBodyStyleEngines(supabase, { bodyStyleId: modelBodyStyleId });
}

/** Model altındaki tüm kasa kayıtlarından motorları tek listede döner (kasa seçimi yok). */
export async function fetchEnginesForModel(
  supabase: SupabaseClient,
  modelId: string
): Promise<EngineOptionRow[]> {
  const bodies = await fetchBodyStylesForModel(supabase, modelId);
  if (bodies.length === 0) return [];

  const bodyIds = bodies.map((row) => row.id).filter(Boolean);
  const data = await queryBodyStyleEngines(supabase, { bodyStyleIds: bodyIds });

  const seen = new Set<string>();
  const rows: EngineOptionRow[] = [];
  for (const row of data) {
    const key = (row.name ?? "").trim().toLocaleLowerCase("tr-TR");
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    rows.push(row);
  }
  return rows;
}

/**
 * `vehicle_body_style_engines.id` → `vehicle_engine_packages`
 * (Flutter: `engine_id` + sort_order; listede `name`).
 */
export async function fetchPackagesForEngine(
  supabase: SupabaseClient,
  bodyStyleEngineId: string
): Promise<IdNameRow[]> {
  const { data, error } = await supabase
    .from("vehicle_engine_packages")
    .select("id,name,sort_order")
    .eq("engine_id", bodyStyleEngineId)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true });

  if (!error && data) {
    return sortHierarchyByTurkishName((data ?? []) as IdNameRow[]);
  }

  console.warn(
    "vehicle_engine_packages:",
    error?.message ?? "sorgu başarısız"
  );
  return [];
}

/** İlan detayında `vehicle_engine_package_id` → motor + paket adları. */
export async function fetchListingEnginePackageLabels(
  supabase: SupabaseClient,
  packageId: string | null | undefined
): Promise<EnginePackageLabels> {
  const id = packageId?.trim();
  if (!id) {
    return { motor: null, paket: null, horsepower: null, engineCapacityCc: null };
  }

  const { data: pkg, error } = await supabase
    .from("vehicle_engine_packages")
    .select("name,engine_id,horsepower,engine_capacity_cc")
    .eq("id", id)
    .maybeSingle();

  if (error || !pkg || typeof pkg !== "object") {
    if (error) console.warn("vehicle_engine_packages by id:", error.message);
    return { motor: null, paket: null, horsepower: null, engineCapacityCc: null };
  }

  const row = pkg as {
    name?: string | null;
    engine_id?: string | null;
    horsepower?: number | string | null;
    engine_capacity_cc?: number | string | null;
  };

  const paket = cleanLabel(row.name);

  let motor: string | null = null;
  let horsepower: number | null = numberOrNull(row.horsepower);
  let engineCapacityCc: number | null = numberOrNull(row.engine_capacity_cc);
  const engineId = row.engine_id?.trim();
  if (engineId) {
    const { data: eng } = await supabase
      .from("vehicle_body_style_engines")
      .select("name,horsepower")
      .eq("id", engineId)
      .maybeSingle();
    if (eng && typeof eng === "object") {
      const e = eng as {
        name?: string | null;
        horsepower?: number | string | null;
      };
      motor = cleanLabel(e.name);
      horsepower =
        horsepower ??
        numberOrNull(e.horsepower) ??
        horsepowerFromCatalogName(e.name);
    }
  }

  return { motor, paket, horsepower, engineCapacityCc };
}

export type ListingCatalogEquipment = {
  rows: Array<{ title: string; value: string }>;
  note: string | null;
  infoUrl: string | null;
};

/** İlan detay Donanım sekmesi: katalog satırları + kronik + web URL. */
export async function fetchListingCatalogEquipment(
  supabase: SupabaseClient,
  input: {
    packageId?: string | null;
    modelId?: string | null;
  }
): Promise<ListingCatalogEquipment> {
  const empty: ListingCatalogEquipment = {
    rows: [],
    note: null,
    infoUrl: null,
  };
  const packageId = input.packageId?.trim();
  const modelId = input.modelId?.trim();

  try {
    if (packageId) {
      const [{ data: items }, { data: pkg }] = await Promise.all([
        supabase
          .from("vehicle_package_equipment_items")
          .select(
            "sort_order, vehicle_equipment_options(title, value, sort_order)"
          )
          .eq("package_id", packageId)
          .order("sort_order", { ascending: true }),
        supabase
          .from("vehicle_engine_packages")
          .select("catalog_note, info_url")
          .eq("id", packageId)
          .maybeSingle(),
      ]);
      const rows = (items ?? [])
        .map((row) => {
          const opt = (row as { vehicle_equipment_options?: unknown })
            .vehicle_equipment_options;
          const o = Array.isArray(opt) ? opt[0] : opt;
          if (!o || typeof o !== "object") return null;
          const title = String(
            (o as { title?: unknown }).title ?? ""
          ).trim();
          const value = String(
            (o as { value?: unknown }).value ?? ""
          ).trim();
          if (!title || !value) return null;
          return { title, value };
        })
        .filter((r): r is { title: string; value: string } => r != null);
      const note =
        typeof pkg?.catalog_note === "string"
          ? pkg.catalog_note.trim() || null
          : null;
      const infoUrl =
        typeof pkg?.info_url === "string" ? pkg.info_url.trim() || null : null;
      if (rows.length || note || infoUrl) {
        return { rows, note, infoUrl };
      }
    }

    if (modelId) {
      const [{ data: items }, { data: model }] = await Promise.all([
        supabase
          .from("vehicle_model_equipment_items")
          .select(
            "sort_order, vehicle_equipment_options(title, value, sort_order)"
          )
          .eq("model_id", modelId)
          .order("sort_order", { ascending: true }),
        supabase
          .from("vehicle_brand_models")
          .select("catalog_note, info_url")
          .eq("id", modelId)
          .maybeSingle(),
      ]);
      const rows = (items ?? [])
        .map((row) => {
          const opt = (row as { vehicle_equipment_options?: unknown })
            .vehicle_equipment_options;
          const o = Array.isArray(opt) ? opt[0] : opt;
          if (!o || typeof o !== "object") return null;
          const title = String(
            (o as { title?: unknown }).title ?? ""
          ).trim();
          const value = String(
            (o as { value?: unknown }).value ?? ""
          ).trim();
          if (!title || !value) return null;
          return { title, value };
        })
        .filter((r): r is { title: string; value: string } => r != null);
      return {
        rows,
        note:
          typeof model?.catalog_note === "string"
            ? model.catalog_note.trim() || null
            : null,
        infoUrl:
          typeof model?.info_url === "string"
            ? model.info_url.trim() || null
            : null,
      };
    }
  } catch (e) {
    console.warn("fetchListingCatalogEquipment:", e);
  }
  return empty;
}

export async function resolveListingVehicleCatalogParts(
  supabase: SupabaseClient,
  input: {
    brandId?: string | null;
    rawModel?: string | null;
  }
): Promise<ListingVehicleCatalogParts> {
  const brandId = input.brandId?.trim();
  const rawModel = input.rawModel?.trim();
  if (!brandId || !rawModel) {
    return {
      model: null,
      motor: null,
      paket: null,
      horsepower: null,
      engineCapacityCc: null,
      variantRemainder: rawModel || null,
    };
  }

  const models = await fetchBrandModels(supabase, brandId);
  const matchedModel = bestContainedLabel(models, rawModel);
  const model = labelForRow(matchedModel);
  const variantRemainder = stripLeadingLabel(rawModel, model);

  if (!matchedModel?.id) {
    return {
      model: null,
      motor: null,
      paket: null,
      horsepower: null,
      engineCapacityCc: null,
      variantRemainder: rawModel,
    };
  }

  const bodyStyles = await fetchBodyStylesForModel(supabase, matchedModel.id);
  if (bodyStyles.length === 0) {
    return {
      model,
      motor: null,
      paket: null,
      horsepower: null,
      engineCapacityCc: null,
      variantRemainder,
    };
  }

  const bodyStyleIds = bodyStyles.map((row) => row.id).filter(Boolean);
  const { data: engineData, error: engineError } = await supabase
    .from("vehicle_body_style_engines")
    .select("id,name,horsepower,sort_order")
    .in("body_style_id", bodyStyleIds)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true });

  if (engineError || !engineData) {
    if (engineError) {
      console.warn("vehicle_body_style_engines by model:", engineError.message);
    }
    return {
      model,
      motor: null,
      paket: null,
      horsepower: null,
      engineCapacityCc: null,
      variantRemainder,
    };
  }

  const engines = engineData as Array<
    IdNameRow & { horsepower?: number | string | null }
  >;
  const engineIds = engines.map((row) => row.id).filter(Boolean);
  const { data: packageData, error: packageError } = engineIds.length
    ? await supabase
        .from("vehicle_engine_packages")
        .select("id,name,engine_id,horsepower,engine_capacity_cc,sort_order")
        .in("engine_id", engineIds)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("name", { ascending: true })
    : { data: null, error: null };

  const packages = !packageError && packageData
    ? (packageData as Array<
        IdNameRow & {
          engine_id?: string | null;
          horsepower?: number | string | null;
          engine_capacity_cc?: number | string | null;
        }
      >)
    : [];
  if (packageError) {
    console.warn("vehicle_engine_packages by model:", packageError.message);
  }

  const packageMatch =
    bestContainedLabel(packages, variantRemainder) ??
    bestContainedLabel(packages, rawModel);
  const packageEngine = packageMatch?.engine_id
    ? engines.find((row) => row.id === packageMatch.engine_id) ?? null
    : null;
  const engineMatch =
    packageEngine ??
    bestContainedLabel(engines, variantRemainder) ??
    bestContainedLabel(engines, rawModel);

  return {
    model,
    motor: labelForRow(engineMatch),
    paket: labelForRow(packageMatch),
    horsepower:
      numberOrNull(packageMatch?.horsepower) ??
      numberOrNull(engineMatch?.horsepower) ??
      horsepowerFromCatalogName(engineMatch?.name),
    engineCapacityCc: numberOrNull(packageMatch?.engine_capacity_cc),
    variantRemainder,
  };
}

/** Tek satır adı (kasa / motor / paket / model). */
export async function fetchHierarchyRowName(
  supabase: SupabaseClient,
  table:
    | "vehicle_brand_models"
    | "vehicle_model_body_styles"
    | "vehicle_body_style_engines"
    | "vehicle_engine_packages",
  id: string
): Promise<string | null> {
  if (table !== "vehicle_brand_models") {
    const { data, error } = await supabase
      .from(table)
      .select("name")
      .eq("id", id)
      .maybeSingle();
    if (error || !data || typeof data !== "object") return null;
    const r = data as { name?: string | null };
    return r.name?.trim() || null;
  }

  const { data, error } = await supabase
    .from(table)
    .select("name,code")
    .eq("id", id)
    .maybeSingle();
  if (error || !data || typeof data !== "object") return null;
  const r = data as { name?: string | null; code?: string | null };
  return r.name?.trim() || r.code?.trim() || null;
}

/** Motor altındaki paket id’leri (`listings.vehicle_engine_package_id` filtresi). */
export async function fetchPackageIdsForEngine(
  supabase: SupabaseClient,
  engineId: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from("vehicle_engine_packages")
    .select("id")
    .eq("engine_id", engineId);
  if (!error && data?.length) {
    return (data as { id: string }[]).map((r) => r.id).filter(Boolean);
  }
  return [];
}

export async function fetchPackageIdsForBrandModel(
  supabase: SupabaseClient,
  modelId: string
): Promise<string[]> {
  const bodyStyles = await fetchBodyStylesForModel(supabase, modelId);
  const bodyStyleIds = bodyStyles.map((row) => row.id).filter(Boolean);
  if (bodyStyleIds.length === 0) return [];

  const { data: engines, error: engineError } = await supabase
    .from("vehicle_body_style_engines")
    .select("id")
    .in("body_style_id", bodyStyleIds);
  if (engineError || !engines?.length) return [];

  const engineIds = (engines as { id?: string | null }[])
    .map((row) => row.id)
    .filter((id): id is string => Boolean(id));
  if (engineIds.length === 0) return [];

  const { data: packages, error: packageError } = await supabase
    .from("vehicle_engine_packages")
    .select("id")
    .in("engine_id", engineIds);
  if (packageError || !packages?.length) return [];

  return (packages as { id?: string | null }[])
    .map((row) => row.id)
    .filter((id): id is string => Boolean(id));
}

export async function fetchEngineLabelsForBrandModel(
  supabase: SupabaseClient,
  modelId: string
): Promise<string[]> {
  const bodyStyles = await fetchBodyStylesForModel(supabase, modelId);
  const bodyStyleIds = bodyStyles.map((row) => row.id).filter(Boolean);
  if (bodyStyleIds.length === 0) return [];

  const { data, error } = await supabase
    .from("vehicle_body_style_engines")
    .select("name")
    .in("body_style_id", bodyStyleIds);
  if (error || !data?.length) return [];

  return [...new Set(
    (data as { name?: string | null }[])
      .map((row) => row.name?.trim())
      .filter((name): name is string => Boolean(name))
  )];
}

/** İlan formunda motor seçilince yakıt / güç otomatik doldurmak için. */
export async function fetchBodyStyleEngineRow(
  supabase: SupabaseClient,
  engineId: string
): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase
    .from("vehicle_body_style_engines")
    .select("*")
    .eq("id", engineId)
    .maybeSingle();
  if (error || !data || typeof data !== "object") return null;
  return data as Record<string, unknown>;
}
