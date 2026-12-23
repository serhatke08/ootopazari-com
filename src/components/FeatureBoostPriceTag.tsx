import {
  featureBoostKazancPercent,
  featureBoostListPriceTry,
  formatTryPrice,
} from "@/lib/listing-feature-boost";

function formatListTry(amount: number): string {
  if (Math.abs(amount - Math.round(amount)) < 0.001) {
    return `${Math.round(amount)} TL`;
  }
  return formatTryPrice(amount);
}

/** Üstte çizili normal fiyat, altta ödenen fiyat ve % kazanç. */
export function FeatureBoostPriceTag({
  days,
  saleTry,
  quantity = 1,
  align = "center",
}: {
  days: number;
  saleTry: number;
  quantity?: number;
  align?: "center" | "end";
}) {
  const count = Math.max(1, quantity);
  const kazanc = featureBoostKazancPercent(days, saleTry);
  const list = featureBoostListPriceTry(days) * count;
  const pay = saleTry * count;
  const end = align === "end";

  return (
    <span
      className={`mt-1.5 flex flex-col ${end ? "items-end" : "items-center"}`}
    >
      {kazanc != null ? (
        <span className="text-[11px] font-semibold tabular-nums text-zinc-400 line-through decoration-zinc-400">
          {formatListTry(list)}
        </span>
      ) : null}
      <span
        className={`flex flex-wrap items-baseline gap-x-1 ${end ? "justify-end" : "justify-center"}`}
      >
        <span className="text-base font-black tabular-nums text-zinc-950 sm:text-xl">
          {formatTryPrice(pay)}
        </span>
        {kazanc != null ? (
          <span className="text-[10px] font-black text-emerald-700 sm:text-xs">
            %{kazanc} kazanç
          </span>
        ) : null}
      </span>
    </span>
  );
}
