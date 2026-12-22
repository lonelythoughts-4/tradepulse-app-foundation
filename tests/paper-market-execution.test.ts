import assert from "node:assert/strict";
import test from "node:test";
import { paperResolutionPayout, quotePaperBook, transitionPaperOrder } from "../lib/paper-market-execution.ts";

const n = (value: number) => BigInt(value);
const base = {
  side: "BUY" as const,
  levels: [{ price: n(400000), shares: n(10000000) }, { price: n(500000), shares: n(10000000) }],
  requested: n(8000000), availableCash: n(20000000), availableShares: n(20000000),
  referencePrice: n(400000), slippageBps: n(2500), feeBps: n(100), gas: n(10000),
  minShares: n(1000000), scaleToFunds: false,
};

test("buys walk asks in price order and include aggregate fees", () => {
  const result = quotePaperBook({ ...base, levels: [...base.levels].reverse() });
  assert.equal(result.status, "FILLED");
  assert.equal(result.shares, n(18000000));
  assert.equal(result.notional, n(8000000));
  assert.equal(result.fee, n(80000));
  assert.equal(result.cashDelta, n(-8090000));
  assert.deepEqual(result.fills.map((fill) => fill.price), [n(400000), n(500000)]);
});

test("slippage limits preserve unfilled budget and never invent liquidity", () => {
  const result = quotePaperBook({ ...base, slippageBps: n(2499) });
  assert.equal(result.status, "PARTIAL_FILL");
  assert.equal(result.notional, n(4000000));
  assert.equal(result.unfilled, n(4000000));
});

test("funds include fees and gas, with optional scaling", () => {
  const input = { ...base, availableCash: n(3000000) };
  assert.equal(quotePaperBook(input).status, "REJECTED_INSUFFICIENT_FUNDS");
  const scaled = quotePaperBook({ ...input, scaleToFunds: true });
  assert.equal(scaled.status, "PARTIAL_FILL");
  assert.ok(-scaled.cashDelta <= input.availableCash);
});

test("sales use highest bids and cannot exceed holdings", () => {
  const input = { ...base, side: "SELL" as const, requested: n(12000000), availableShares: n(10000000),
    referencePrice: n(500000), slippageBps: n(2500) };
  assert.equal(quotePaperBook(input).status, "REJECTED_INSUFFICIENT_FUNDS");
  const result = quotePaperBook({ ...input, scaleToFunds: true });
  assert.equal(result.shares, n(10000000));
  assert.equal(result.notional, n(5000000));
  assert.equal(result.unfilled, n(2000000));
  assert.equal(quotePaperBook({ ...input, levels: [] }).status, "NO_BIDS_AVAILABLE");
});

test("resolution uses the supplied payout ratio and terminal transitions cannot reopen", () => {
  assert.equal(paperResolutionPayout(n(10000000), n(500000)), n(5000000));
  assert.equal(paperResolutionPayout(n(10000000), n(0)), n(0));
  assert.equal(transitionPaperOrder("FILLED", "SETTLED"), "SETTLED");
  assert.equal(transitionPaperOrder("SETTLED", "SETTLED"), "SETTLED");
  assert.throws(() => transitionPaperOrder("SETTLED", "ROUTING"));
  assert.throws(() => paperResolutionPayout(n(1), n(1000001)));
});

test("market fee curves charge by share price and round to five decimals", () => {
  const result = quotePaperBook({
    ...base, levels: [{ price: n(500000), shares: n(100000000) }],
    requested: n(50000000), availableCash: n(60000000), referencePrice: n(500000),
    feeBps: n(0), feeCurve: { rate: n(50000), exponent: 1 }, gas: n(0),
  });
  assert.equal(result.status, "FILLED");
  assert.equal(result.fee, n(1250000));
  assert.equal(result.cashDelta, n(-51250000));
  assert.throws(() => quotePaperBook({ ...base, feeCurve: { rate: n(1), exponent: 0 } }));
});
