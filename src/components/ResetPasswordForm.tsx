"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseEnv } from "@/lib/env";

const MIN_PASSWORD = 8;

type Stage = "verifying" | "ready" | "expired" | "done";

function readUrlParams(search: URLSearchParams) {
  const hash = new URLSearchParams(
    typeof window === "undefined" ? "" : window.location.hash.replace(/^#/, "")
  );
  const pick = (key: string) => search.get(key) ?? hash.get(key);
  return {
    code: search.get("code"),
    tokenHash: pick("token_hash"),
    accessToken: hash.get("access_token"),
    refreshToken: hash.get("refresh_token"),
    error: pick("error") ?? pick("error_code"),
  };
}

/** Linkteki tek kullanımlık bilgiyi adres çubuğundan ve geçmişten siler. */
function scrubUrl() {
  if (typeof window === "undefined") return;
  window.history.replaceState(null, "", window.location.pathname);
}

function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD) {
    return `Şifre en az ${MIN_PASSWORD} karakter olmalı.`;
  }
  if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(password) || !/\d/.test(password)) {
    return "Şifrede en az bir harf ve bir rakam olmalı.";
  }
  return null;
}

function updateErrorMessage(raw: string | undefined): string {
  const msg = (raw ?? "").toLowerCase();
  if (msg.includes("same") || msg.includes("different from the old")) {
    return "Yeni şifre eskisiyle aynı olamaz.";
  }
  if (msg.includes("weak") || msg.includes("pwned") || msg.includes("leaked")) {
    return "Bu şifre çok zayıf veya sızdırılmış listelerde var. Başka bir şifre seç.";
  }
  if (msg.includes("session") || msg.includes("jwt") || msg.includes("expired")) {
    return "Oturumun süresi doldu. Yeni bir sıfırlama bağlantısı iste.";
  }
  return "Şifre güncellenemedi. Biraz sonra tekrar dene.";
}

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const booted = useRef(false);
  const [stage, setStage] = useState<Stage>("verifying");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const supabase = createSupabaseBrowserClient();
    const p = readUrlParams(searchParams);
    scrubUrl();

    // İstemci URL'yi kendisi de işleyebildiği için başarısız denemede mevcut oturuma bakılır.
    async function settle(failed: boolean) {
      if (!failed) {
        setStage("ready");
        return;
      }
      const { data } = await supabase.auth.getUser();
      setStage(data.user ? "ready" : "expired");
    }

    async function boot() {
      if (p.error) {
        setStage("expired");
        return;
      }
      if (p.tokenHash) {
        const { error: otpErr } = await supabase.auth.verifyOtp({
          type: "recovery",
          token_hash: p.tokenHash,
        });
        await settle(Boolean(otpErr));
        return;
      }
      if (p.accessToken && p.refreshToken) {
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: p.accessToken,
          refresh_token: p.refreshToken,
        });
        await settle(Boolean(sessErr));
        return;
      }
      if (p.code) {
        const { error: exchErr } =
          await supabase.auth.exchangeCodeForSession(p.code);
        await settle(Boolean(exchErr));
        return;
      }
      await settle(true);
    }

    void boot();
  }, [searchParams]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = passwordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    if (password !== again) {
      setError("Şifreler eşleşmiyor.");
      return;
    }
    setSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updErr } = await supabase.auth.updateUser({ password });
      if (updErr) {
        setError(updateErrorMessage(updErr.message));
        return;
      }
      // Tüm cihazlardaki oturumlar kapanır; hesabı ele geçiren varsa atılır.
      await supabase.auth.signOut({ scope: "global" });
      setPassword("");
      setAgain("");
      setStage("done");
    } finally {
      setSaving(false);
    }
  }

  if (stage === "verifying") {
    return (
      <div className="flex flex-col items-center gap-3 py-6">
        <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-zinc-200 border-t-zinc-900" />
        <p className="text-sm text-zinc-500">Bağlantı doğrulanıyor…</p>
      </div>
    );
  }

  if (stage === "expired") return <RequestNewLink />;

  if (stage === "done") {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-600">
          ✓
        </div>
        <h1 className="text-xl font-extrabold text-zinc-900">Şifren güncellendi</h1>
        <p className="text-sm leading-relaxed text-zinc-600">
          Güvenliğin için tüm cihazlardaki oturumların kapatıldı. Uygulamaya ya da
          siteye yeni şifrenle giriş yapabilirsin.
        </p>
        <a
          href="/giris?reset=ok"
          className="mt-2 w-full rounded-xl bg-zinc-900 px-4 py-3 text-center text-sm font-bold text-white hover:bg-zinc-800"
        >
          Giriş yap
        </a>
      </div>
    );
  }

  const inputClass =
    "w-full rounded-xl border border-transparent bg-zinc-100 px-4 py-3 text-[15px] text-zinc-900 outline-none transition focus:border-zinc-900 focus:bg-white";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="text-center">
        <h1 className="text-xl font-extrabold text-zinc-900">Yeni şifre belirle</h1>
        <p className="mt-1 text-sm text-zinc-500">
          En az {MIN_PASSWORD} karakter; harf ve rakam içersin.
        </p>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-zinc-800">
        Yeni şifre
        <div className="relative">
          <input
            type={show ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} pr-16`}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            className="absolute inset-y-0 right-3 my-auto h-8 rounded-md px-2 text-xs font-bold text-zinc-500 hover:text-zinc-900"
          >
            {show ? "Gizle" : "Göster"}
          </button>
        </div>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-zinc-800">
        Yeni şifre tekrar
        <input
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD}
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          className={inputClass}
        />
      </label>
      {error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      ) : null}
      <button
        type="submit"
        disabled={saving}
        className="rounded-xl bg-zinc-900 px-4 py-3 text-sm font-bold text-white hover:bg-zinc-800 disabled:opacity-50"
      >
        {saving ? "Kaydediliyor…" : "Şifreyi kaydet"}
      </button>
    </form>
  );
}

/** Süresi dolmuş / kullanılmış linkte yeni bağlantıyı aynı sayfadan iste. */
function RequestNewLink() {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError("Geçerli bir e-posta adresi yaz.");
      return;
    }
    setSending(true);
    try {
      const { url, anonKey } = getSupabaseEnv();
      const redirect = `${window.location.origin}/sifre-sifirla`;
      const res = await fetch(
        `${url}/auth/v1/recover?redirect_to=${encodeURIComponent(redirect)}`,
        {
          method: "POST",
          headers: { apikey: anonKey, "Content-Type": "application/json" },
          body: JSON.stringify({ email: value }),
        }
      );
      if (res.status === 429) {
        setError("Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene.");
        return;
      }
      // Hesap var/yok bilgisini sızdırmamak için sonuç her zaman aynı.
      setSent(true);
    } catch {
      setError("Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.");
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-100 text-2xl">
          ✉️
        </div>
        <h1 className="text-xl font-extrabold text-zinc-900">E-postanı kontrol et</h1>
        <p className="text-sm leading-relaxed text-zinc-600">
          Bu adrese kayıtlı bir hesap varsa yeni bir sıfırlama bağlantısı gönderdik.
          Gelen kutunda yoksa spam klasörüne de bak. Bağlantı tek kullanımlıktır.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-2xl">
          ⏱️
        </div>
        <h1 className="text-xl font-extrabold text-zinc-900">Bağlantının süresi dolmuş</h1>
        <p className="mt-1 text-sm leading-relaxed text-zinc-600">
          Sıfırlama bağlantıları güvenlik için tek kullanımlıktır ve kısa süre
          geçerlidir. Yeni bir bağlantı iste.
        </p>
      </div>
      <input
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder="E-posta adresin"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="w-full rounded-xl border border-transparent bg-zinc-100 px-4 py-3 text-[15px] text-zinc-900 outline-none transition focus:border-zinc-900 focus:bg-white"
      />
      {error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      ) : null}
      <button
        type="submit"
        disabled={sending}
        className="rounded-xl bg-zinc-900 px-4 py-3 text-sm font-bold text-white hover:bg-zinc-800 disabled:opacity-50"
      >
        {sending ? "Gönderiliyor…" : "Yeni bağlantı gönder"}
      </button>
    </form>
  );
}
