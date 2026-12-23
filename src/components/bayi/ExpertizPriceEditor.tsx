"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type PriceRow = { name: string; price: string };

export function ExpertizPriceEditor() {
  const [rows, setRows] = useState<PriceRow[]>([{ name: "", price: "" }]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        if (!cancelled) setLoading(false);
        return;
      }
      const { data, error } = await supabase
        .from("expertiz_dealers")
        .select("price_list")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        setMessage(
          /price_list/i.test(error.message)
            ? "Fiyat listesi şu an kaydedilemiyor."
            : error.message
        );
        setLoading(false);
        return;
      }
      const list = Array.isArray(data?.price_list) ? data.price_list : [];
      const next = list
        .map((item) => {
          const row = item as { name?: unknown; price?: unknown };
          return {
            name: String(row.name ?? ""),
            price: row.price == null ? "" : String(row.price),
          };
        })
        .filter((row) => row.name || row.price);
      setRows(next.length > 0 ? next : [{ name: "", price: "" }]);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Giriş gerekli");
      const priceList = rows
        .map((row) => ({
          name: row.name.trim(),
          price: Number(row.price.replace(",", ".")),
        }))
        .filter((row) => row.name && Number.isFinite(row.price) && row.price >= 0);
      const { error } = await supabase
        .from("expertiz_dealers")
        .update({ price_list: priceList })
        .eq("user_id", user.id);
      if (error) {
        throw new Error(
          /price_list/i.test(error.message)
            ? "Fiyat listesi şu an kaydedilemiyor."
            : error.message
        );
      }
      setMessage("Fiyatlar kaydedildi.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Kaydedilemedi");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="mt-6 text-sm text-zinc-500">Fiyat listesi yükleniyor…</p>;
  }

  return (
    <div className="mt-6 space-y-3">
      <p className="text-sm text-zinc-600">
        Expertiz ilan açmaz. Müşteri kartında görünen hizmet fiyatlarını buraya yaz.
      </p>
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_140px] gap-2">
          <input
            value={row.name}
            onChange={(e) =>
              setRows((prev) =>
                prev.map((item, i) =>
                  i === index ? { ...item, name: e.target.value } : item
                )
              )
            }
            placeholder="Hizmet adı"
            className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
          />
          <input
            value={row.price}
            inputMode="decimal"
            onChange={(e) =>
              setRows((prev) =>
                prev.map((item, i) =>
                  i === index ? { ...item, price: e.target.value } : item
                )
              )
            }
            placeholder="TL"
            className="rounded-xl border border-zinc-200 px-3 py-2 text-sm"
          />
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setRows((prev) => [...prev, { name: "", price: "" }])}
          className="rounded-xl border border-zinc-300 px-3 py-2 text-sm font-semibold"
        >
          Satır ekle
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-black text-white disabled:opacity-60"
        >
          {saving ? "Kaydediliyor…" : "Fiyatları kaydet"}
        </button>
      </div>
      {message ? <p className="text-sm text-zinc-700">{message}</p> : null}
    </div>
  );
}
