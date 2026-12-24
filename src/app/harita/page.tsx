import { HaritaMap } from "./HaritaMap";
import { shareMeta } from "@/lib/seo-brand";

export const metadata = shareMeta({
  title: "Harita",
  description: "Oto Pazarı bayi haritası. Galeri, ekspertiz, servis ve diğer bayileri haritada bulun.",
  path: "/harita",
});

export default function HaritaPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HaritaMap />
    </div>
  );
}
