export const MEMECOIN_CORE_ASSETS = [
  "DOGE", "SHIB", "PEPE", "WIF", "BONK", "BTC", "ETH", "SOL", "XRP", "BNB",
] as const;

export const MEMECOIN_CORE_NAMES: Readonly<Record<string, string>> = {
  DOGE: "Dogecoin",
  SHIB: "Shiba Inu",
  PEPE: "Pepe",
  WIF: "dogwifhat",
  BONK: "Bonk",
  BTC: "Bitcoin",
  ETH: "Ethereum",
  SOL: "Solana",
  XRP: "XRP",
  BNB: "BNB",
};

export function visibleTrenchMarketRows<T extends object>(
  eligible: readonly T[] | null | undefined,
  pending: readonly T[] | null | undefined,
): Array<T & { status: "Eligible" | "Pending" }> {
  return [
    ...(eligible ?? []).slice(0, 12).map((item) => ({ ...item, status: "Eligible" as const })),
    ...(pending ?? []).slice(0, 12).map((item) => ({ ...item, status: "Pending" as const })),
  ];
}
