import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const asset = request.nextUrl.searchParams.get("asset") || "";
  if (!/^\d{1,80}$/.test(asset)) return NextResponse.json({}, { status: 400 });
  try {
    const response = await fetch(`https://clob.polymarket.com/book?token_id=${asset}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 404) return NextResponse.json({ asset, available: false });
    if (!response.ok) return NextResponse.json({}, { status: 502 });
    const book = await response.json();
    if (String(book.asset_id) !== asset || !Array.isArray(book.bids) || !Array.isArray(book.asks))
      return NextResponse.json({}, { status: 502 });
    const metadata = await fetch(
      `https://gamma-api.polymarket.com/markets?condition_ids=${encodeURIComponent(String(book.market || ""))}`,
      { cache: "no-store", signal: AbortSignal.timeout(12000) },
    );
    if (!metadata.ok) return NextResponse.json({}, { status: 502 });
    const markets = await metadata.json();
    const market = Array.isArray(markets) ? markets.find((row) => row?.conditionId === book.market) : null;
    const feeRate = market?.feesEnabled === false ? "0" : market?.feesEnabled === true ? String(market?.feeSchedule?.rate ?? "") : "";
    const feeExponent = market?.feesEnabled === false ? 1 : Number(market?.feeSchedule?.exponent);
    const levels = (rows: Array<{ price?: unknown; size?: unknown }>) => rows.flatMap((row) =>
      typeof row?.price === "string" && typeof row?.size === "string"
        && /^\d{1,12}(\.\d{1,6})?$/.test(row.price) && /^\d{1,12}(\.\d{1,6})?$/.test(row.size)
        ? [{ price: row.price, size: row.size }] : []);
    return NextResponse.json({
      asset,
      available: true,
      acceptingOrders: market?.active === true && market?.closed === false && market?.acceptingOrders === true,
      feeRate,
      feeExponent: Number.isFinite(feeExponent) ? feeExponent : null,
      timestamp: String(book.timestamp || ""),
      minimum: String(book.min_order_size || ""),
      bids: levels(book.bids),
      asks: levels(book.asks),
    });
  } catch {
    return NextResponse.json({}, { status: 502 });
  }
}
