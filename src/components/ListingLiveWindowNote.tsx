/** Öne çıkarma paketine göre ilanın yayında kalacağı gün. Acil her zaman 45. */
export function listingLiveWindowDays(packDays: number, acil = false): number {
  if (acil) return 45;
  if (packDays === 3) return 35;
  if (packDays === 7 || packDays === 10) return 40;
  if (packDays === 15 || packDays === 30) return 45;
  return 30;
}

export function ListingLiveWindowNote({
  packDays = 1,
  acil = false,
}: {
  packDays?: number;
  acil?: boolean;
}) {
  const days = listingLiveWindowDays(packDays, acil);
  if (days <= 30) {
    return (
      <span className="mt-1 block text-[11px] font-bold leading-tight text-zinc-700 sm:text-xs">
        30 gün yayında kalır
      </span>
    );
  }
  return (
    <span className="mt-1 block text-[11px] font-bold leading-tight text-zinc-900 sm:text-xs">
      <span className="mr-1 font-semibold text-zinc-400 line-through decoration-zinc-400">
        30 gün
      </span>
      {days} gün yayında kalır
    </span>
  );
}
