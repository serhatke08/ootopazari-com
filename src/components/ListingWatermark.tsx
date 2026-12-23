export function ListingWatermark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="pointer-events-none absolute inset-0 z-[3] flex items-center justify-center overflow-hidden">
      <span
        className={
          compact
            ? "rotate-[-28deg] select-none whitespace-nowrap text-xs font-bold tracking-widest text-white/35 [text-shadow:0_0_1px_rgba(0,0,0,0.22)]"
            : "rotate-[-28deg] select-none whitespace-nowrap text-[clamp(20px,4.6vw,38px)] font-bold tracking-[0.14em] text-white/25 [text-shadow:0_0_2px_rgba(0,0,0,0.2)]"
        }
      >
        otopazarı.com
      </span>
    </span>
  );
}
