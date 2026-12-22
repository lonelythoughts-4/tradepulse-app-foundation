import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const response = await fetch(
      "https://gamma-api.polymarket.com/markets?active=true&closed=false&order=volume24hr&ascending=false&limit=30",
      { cache: "no-store", signal: AbortSignal.timeout(12000) },
    );
    if (!response.ok) return NextResponse.json({}, { status: 502 });
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return NextResponse.json({}, { status: 502 });
    const markets = rows.flatMap((row) => {
      if (!row || typeof row.question !== "string" || !row.id) return [];
      let outcomes: unknown = row.outcomes;
      let prices: unknown = row.outcomePrices;
      let assets: unknown = row.version === "v2" ? row.positionIds : row.version === "v1" ? row.clobTokenIds : null;
      try {
        if (typeof outcomes === "string") outcomes = JSON.parse(outcomes);
        if (typeof prices === "string") prices = JSON.parse(prices);
        if (typeof assets === "string") assets = JSON.parse(assets);
      } catch {
        return [];
      }
      if (!Array.isArray(outcomes) || !Array.isArray(prices)) return [];
      return [{
        id: String(row.id),
        question: row.question,
        outcomes: outcomes.flatMap((name, index) => {
          const raw = (prices as unknown[])[index];
          if (raw === null || raw === undefined || raw === "") return [];
          const price = Number(raw);
          const asset = Array.isArray(assets) ? String(assets[index] || "") : "";
          return typeof name === "string" && Number.isFinite(price) && price >= 0 && price <= 1
            ? [{ name, price, assetId: /^\d{1,80}$/.test(asset) ? asset : null }]
            : [];
        }),
      }];
    });
    return NextResponse.json({ markets });
  } catch {
    return NextResponse.json({}, { status: 502 });
  }
}
