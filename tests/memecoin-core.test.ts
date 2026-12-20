import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { MEMECOIN_CORE_ASSETS, MEMECOIN_CORE_LOGOS, MEMECOIN_CORE_NAMES, visibleTrenchMarketRows } from "../lib/memecoin-markets.ts";

test("Core exposes the five existing markets and the five requested additions", () => {
  assert.deepEqual(MEMECOIN_CORE_ASSETS, [
    "DOGE", "SHIB", "PEPE", "WIF", "BONK", "BTC", "ETH", "SOL", "XRP", "BNB",
  ]);
  assert.equal(MEMECOIN_CORE_NAMES.BTC, "Bitcoin");
  assert.equal(MEMECOIN_CORE_NAMES.ETH, "Ethereum");
  assert.equal(MEMECOIN_CORE_NAMES.SOL, "Solana");
  assert.equal(MEMECOIN_CORE_NAMES.XRP, "XRP");
  assert.equal(MEMECOIN_CORE_NAMES.BNB, "BNB");
});

test("every Core market has a resolvable local logo", () => {
  assert.deepEqual(
    Object.keys(MEMECOIN_CORE_LOGOS).sort(),
    [...MEMECOIN_CORE_ASSETS].sort(),
  );
  for (const symbol of MEMECOIN_CORE_ASSETS) {
    const logo = MEMECOIN_CORE_LOGOS[symbol];
    assert.ok(logo, `${symbol} has no logo mapping`);
    assert.ok(existsSync(resolve(process.cwd(), "public", logo.slice(1))), `${symbol} logo is missing: ${logo}`);
  }
});

test("Trench watchlist shows at most twelve eligible and twelve pending rows", () => {
  const eligible = Array.from({ length: 15 }, (_, index) => ({ symbol: `E${index}` }));
  const pending = Array.from({ length: 15 }, (_, index) => ({ symbol: `P${index}` }));

  const rows = visibleTrenchMarketRows(eligible, pending);

  assert.equal(rows.length, 24);
  assert.equal(rows.filter((row) => row.status === "Eligible").length, 12);
  assert.equal(rows.filter((row) => row.status === "Pending").length, 12);
  assert.deepEqual(rows.map((row) => row.symbol), [
    ...Array.from({ length: 12 }, (_, index) => `E${index}`),
    ...Array.from({ length: 12 }, (_, index) => `P${index}`),
  ]);
});
