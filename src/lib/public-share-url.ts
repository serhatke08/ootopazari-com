/** Paylaşım ve kopyalanan linkler canlı alan adını kullanır. */
export const PUBLIC_SHARE_ORIGIN = "https://otopazarı.com";

export function publicShareUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return new URL(normalized, window.location.origin).href;
    }
  }
  return new URL(normalized, PUBLIC_SHARE_ORIGIN).href;
}
