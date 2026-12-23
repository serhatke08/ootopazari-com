"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getDealerListingTable } from "@/lib/dealer-listing-tables";
import { listingCreatedClientField } from "@/lib/client-analytics";
import {
  ACTIVATION_STATUS_ACTIVE,
  ACTIVATION_STATUS_PASSIVE_PAYMENT,
  PAID_LISTING_ACTIVATION_FEE_TRY,
  type ListingQuotaSnapshot,
} from "@/lib/listing-quota";
import { TURKEY_COUNTRY_ID } from "@/lib/listing-create";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const PART_CATEGORIES = [
  ["motor_sanziman", "Motor & Şanzıman"],
  ["kaporta_dis", "Kaporta & Dış Aksam"],
  ["aydinlatma", "Far & Aydınlatma"],
  ["elektrik_elektronik", "Elektrik & Elektronik"],
  ["suspansiyon_fren", "Süspansiyon & Fren"],
  ["sogutma_klima", "Soğutma & Klima"],
  ["ic_doseme", "İç Döşeme & Aksesuar"],
  ["jant_lastik", "Jant & Lastik"],
  ["diger", "Diğer"],
] as const;

const PART_CONDITIONS = [
  ["sifir", "Sıfır (Orijinal)"],
  ["cikma", "Çıkma (Orjinal)"],
  ["muadil", "Muadil"],
  ["hasarli", "Hasarlı / Teşhir"],
] as const;

type City = { id: string; name: string };

type Props = {
  dealerType: "kiralama" | "parcaci" | "lastik" | "aksesuar";
  cities: City[];
  quota: ListingQuotaSnapshot | null;
};

function money(raw: string): number | null {
  const n = Number(raw.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function DealerStockCreateForm({ dealerType, cities, quota }: Props) {
  const router = useRouter();
  const rental = dealerType === "kiralama";
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [weekly, setWeekly] = useState("");
  const [monthly, setMonthly] = useState("");
  const [deposit, setDeposit] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [km, setKm] = useState("");
  const [cityId, setCityId] = useState("");
  const [phone, setPhone] = useState("");
  const [partCategory, setPartCategory] = useState(
    dealerType === "lastik"
      ? "jant_lastik"
      : dealerType === "aksesuar"
        ? "ic_doseme"
        : "diger"
  );
  const [condition, setCondition] = useState("cikma");
  const [negotiable, setNegotiable] = useState(false);

  const field =
    "w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm outline-none focus:border-zinc-400 focus:bg-white";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const priceNum = money(price);
      if (!title.trim()) throw new Error("Başlık gerekli");
      if (priceNum == null || priceNum <= 0) {
        throw new Error(rental ? "Günlük fiyat gerekli" : "Fiyat gerekli");
      }
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Giriş gerekli");

      const active = Boolean(quota?.unlimited || (quota?.remaining ?? 0) > 0);
      const categoryLabel =
        PART_CATEGORIES.find((item) => item[0] === partCategory)?.[1] ?? "Diğer";
      const conditionLabel =
        PART_CONDITIONS.find((item) => item[0] === condition)?.[1] ?? condition;
      const partDescription = rental
        ? description.trim()
        : [
            `[Kategori: ${categoryLabel}]`,
            `[Durum: ${conditionLabel}]`,
            description.trim() ? `\n${description.trim()}` : "",
          ].join("\n");

      const payload: Record<string, unknown> = {
        user_id: user.id,
        title: title.trim(),
        description: partDescription || null,
        price: priceNum,
        is_fixed_price: rental ? true : !negotiable,
        is_negotiable: rental ? false : negotiable,
        city_id: cityId || null,
        contact_phone: phone.trim() || null,
        country_id: TURKEY_COUNTRY_ID,
        moderation_status: rental ? "approved" : "pending",
        moderation_reason: null,
        activation_status: active
          ? ACTIVATION_STATUS_ACTIVE
          : ACTIVATION_STATUS_PASSIVE_PAYMENT,
        activation_fee_amount: PAID_LISTING_ACTIVATION_FEE_TRY,
        ...listingCreatedClientField(),
      };
      if (active) payload.activated_at = new Date().toISOString();
      if (model.trim()) payload.vehicle_model = model.trim();
      const yearNum = Number(year);
      if (Number.isFinite(yearNum) && yearNum > 1900) {
        payload.vehicle_year = yearNum;
      }
      if (rental) {
        const kmNum = Number(km.replace(/\D/g, ""));
        if (Number.isFinite(kmNum)) payload.vehicle_mileage = kmNum;
        const weeklyNum = money(weekly);
        const monthlyNum = money(monthly);
        const depositNum = money(deposit);
        if (weeklyNum != null) payload.rental_weekly_price = weeklyNum;
        if (monthlyNum != null) payload.rental_monthly_price = monthlyNum;
        if (depositNum != null) payload.rental_deposit = depositNum;
        payload.rental_min_days = 1;
        payload.rental_available = true;
      } else {
        payload.body_type = categoryLabel;
      }

      const dedicated =
        dealerType === "kiralama"
          ? getDealerListingTable("kiralama")
          : getDealerListingTable("parcaci");
      const first = dedicated
        ? await supabase.from(dedicated).insert(payload).select("id").single()
        : { error: { message: "Tablo yok" }, data: null };
      if (first.error || !first.data?.id) {
        const fallbackPayload: Record<string, unknown> = {
          ...payload,
          dealer_type_scope: dealerType,
          rental_only: rental,
        };
        const fallback = await supabase
          .from("listings")
          .insert(fallbackPayload)
          .select("id")
          .single();
        if (fallback.error || !fallback.data?.id) {
          throw new Error(first.error?.message ?? fallback.error?.message ?? "Kayıt başarısız");
        }
      }
      router.push(`/bayi/panel/${dealerType}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt başarısız");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
      <div>
        <h1 className="text-2xl font-black tracking-tight text-zinc-900">
          {rental ? "Kiralık araç ekle" : "Ürün ekle"}
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          {rental
            ? "Araç kiralama filosuna yazılır. Normal satış ilanı açılmaz."
            : "Parça, lastik veya aksesuar vitrinine yazılır."}
        </p>
      </div>
      <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Başlık" required />
      {rental ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <input className={field} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model" />
          <input className={field} value={year} onChange={(e) => setYear(e.target.value)} placeholder="Yıl" inputMode="numeric" />
          <input className={field} value={km} onChange={(e) => setKm(e.target.value)} placeholder="KM" inputMode="numeric" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <select className={field} value={partCategory} onChange={(e) => setPartCategory(e.target.value)}>
            {PART_CATEGORIES.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
          <select className={field} value={condition} onChange={(e) => setCondition(e.target.value)}>
            {PART_CONDITIONS.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
          <input className={field} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Uyumlu model" />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={field} value={price} onChange={(e) => setPrice(e.target.value)} placeholder={rental ? "Günlük fiyat (TL)" : "Fiyat (TL)"} inputMode="decimal" required />
        {rental ? (
          <>
            <input className={field} value={weekly} onChange={(e) => setWeekly(e.target.value)} placeholder="Haftalık (TL)" inputMode="decimal" />
            <input className={field} value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="Aylık (TL)" inputMode="decimal" />
            <input className={field} value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="Depozito (TL)" inputMode="decimal" />
          </>
        ) : (
          <label className="flex items-center gap-2 text-sm text-zinc-700">
            <input type="checkbox" checked={negotiable} onChange={(e) => setNegotiable(e.target.checked)} />
            Pazarlık var
          </label>
        )}
      </div>
      <select className={field} value={cityId} onChange={(e) => setCityId(e.target.value)}>
        <option value="">Şehir</option>
        {cities.map((city) => (
          <option key={city.id} value={city.id}>{city.name}</option>
        ))}
      </select>
      <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Telefon" />
      <textarea className={field} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Açıklama" />
      {error ? <p className="text-sm font-semibold text-red-700">{error}</p> : null}
      <button
        type="submit"
        disabled={saving}
        className="rounded-xl bg-zinc-900 px-5 py-3 text-sm font-black text-white disabled:opacity-60"
      >
        {saving ? "Kaydediliyor…" : "Yayınla"}
      </button>
    </form>
  );
}
