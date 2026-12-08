export const SYNTHETIC_MARKETS = ["SYN-10", "SYN-25", "SYN-50", "SYN-75", "SYN-100"] as const;
export type SyntheticMarket = (typeof SYNTHETIC_MARKETS)[number];

export function syntheticMarketFromSearch(search: string): SyntheticMarket | null {
  const requestedMarket = new URLSearchParams(search).get("tm_market");
  return SYNTHETIC_MARKETS.find((market) => market === requestedMarket) ?? null;
}
