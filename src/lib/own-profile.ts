import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Oturumdaki kullanıcının kendi `profiles` satırı (telefon, e-posta, e-Devlet dahil).
 * Bu sütunlar tablodan oturum ile okunamaz; yalnızca `get_my_profile` RPC'si
 * kişinin kendi satırını döndürür.
 */
export async function fetchOwnProfile<T = Record<string, unknown>>(
  supabase: SupabaseClient
): Promise<{ data: T | null; error: unknown }> {
  const { data, error } = await supabase.rpc("get_my_profile");
  return { data: (data as T | null) ?? null, error };
}

/**
 * Kendi profil satırını yazar (yoksa ekler). `upsert` kullanılmaz: ON CONFLICT
 * DO UPDATE, güncellenen sütunlarda SELECT yetkisi ister; telefon / e-posta
 * sütunları oturuma okunamaz durumdadır.
 */
export async function saveOwnProfile(
  supabase: SupabaseClient,
  userId: string,
  values: Record<string, unknown>
): Promise<{ error: { message: string; code?: string } | null }> {
  const row = { ...values };
  delete row.id;
  const update = () =>
    supabase.from("profiles").update(row).eq("id", userId).select("id").maybeSingle();

  const first = await update();
  if (first.error) return { error: first.error };
  if (first.data) return { error: null };

  const ins = await supabase.from("profiles").insert({ id: userId, ...row });
  if (!ins.error) return { error: null };
  // Kayıt tetikleyicisi satırı arada oluşturduysa.
  if (ins.error.code !== "23505") return { error: ins.error };
  const again = await update();
  return { error: again.error };
}
