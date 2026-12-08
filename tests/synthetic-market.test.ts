import assert from "node:assert/strict";
import test from "node:test";

import { syntheticMarketFromSearch } from "../lib/synthetic-market.ts";

test("resolves only supported Synthetic markets from a deep link", () => {
  assert.equal(syntheticMarketFromSearch("?tm_market=SYN-75"), "SYN-75");
  assert.equal(syntheticMarketFromSearch("?tm_market=SYN-999"), null);
  assert.equal(syntheticMarketFromSearch("?tm_market=BTC"), null);
  assert.equal(syntheticMarketFromSearch(""), null);
});
