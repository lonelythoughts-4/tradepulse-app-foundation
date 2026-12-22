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
    if (!response.ok) return NextResponse.json({}, { status: 502 });
    const book = await response.json();
    if (String(book.asset_id) !== asset || !Array.isArray(book.bids) || !Array.isArray(book.asks))
      return NextResponse.json({}, { status: 502 });
    const levels = (rows: Array<{ price?: unknown; size?: unknown }>) => rows.flatMap((row) =>
      typeof row?.price === "string" && typeof row?.size === "string"
        && /^\d{1,12}(\.\d{1,6})?$/.test(row.price) && /^\d{1,12}(\.\d{1,6})?$/.test(row.size)
        ? [{ price: row.price, size: row.size }] : []);
    return NextResponse.json({
      asset,
      timestamp: String(book.timestamp || ""),
      minimum: String(book.min_order_size || ""),
      bids: levels(book.bids),
      asks: levels(book.asks),
    });
  } catch {
    return NextResponse.json({}, { status: 502 });
  }
}
