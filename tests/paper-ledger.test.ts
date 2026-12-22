import assert from "node:assert/strict";
import test from "node:test";
import { applyPaperLedgerEvent, createPaperLedger, type PaperLedgerEvent } from "../lib/paper-ledger.ts";

const n = (value: number) => BigInt(value);
const buy: PaperLedgerEvent = {
  id: "buy-1", type: "FILL", positionId: "position-1", assetId: "asset-1", side: "BUY",
  shares: n(10000000), notional: n(4000000), fee: n(10000), gas: n(1000),
};

test("replays are idempotent and conflicting event IDs are rejected", () => {
  const ledger = applyPaperLedgerEvent(createPaperLedger(n(10000000)), buy);
  assert.equal(ledger.cash, n(5989000));
  assert.equal(applyPaperLedgerEvent(ledger, buy), ledger);
  assert.throws(() => applyPaperLedgerEvent(ledger, { ...buy, shares: n(1) }));
});

test("partial sales release proportional cost and settlement realizes the remainder", () => {
  const opened = applyPaperLedgerEvent(createPaperLedger(n(10000000)), buy);
  const sold = applyPaperLedgerEvent(opened, {
    id: "sell-1", type: "FILL", positionId: "position-1", assetId: "asset-1", side: "SELL",
    shares: n(5000000), notional: n(3000000), fee: n(10000), gas: n(0),
  });
  assert.equal(sold.positions["position-1"].cost, n(2005500));
  assert.equal(sold.positions["position-1"].realized, n(984500));
  const settled = applyPaperLedgerEvent(sold, {
    id: "settle-1", type: "SETTLEMENT", positionId: "position-1", payoutPerShare: n(500000), voided: true,
  });
  assert.equal(settled.positions["position-1"].status, "SETTLED_VOID");
  assert.equal(settled.positions["position-1"].realized, n(1479000));
  assert.equal(settled.cash, n(11479000));
  assert.throws(() => applyPaperLedgerEvent(settled, {
    id: "settle-2", type: "SETTLEMENT", positionId: "position-1", payoutPerShare: n(1000000), voided: false,
  }));
});

test("reversals restore the latest position and cash without deleting history", () => {
  const opened = applyPaperLedgerEvent(createPaperLedger(n(10000000)), buy);
  const settled = applyPaperLedgerEvent(opened, {
    id: "settle-1", type: "SETTLEMENT", positionId: "position-1", payoutPerShare: n(1000000), voided: false,
  });
  assert.throws(() => applyPaperLedgerEvent(settled, {
    id: "reverse-buy", type: "REVERSE", positionId: "position-1", sourceEventId: "buy-1",
  }));
  const restored = applyPaperLedgerEvent(settled, {
    id: "reverse-settle", type: "REVERSE", positionId: "position-1", sourceEventId: "settle-1",
  });
  assert.deepEqual(restored.positions, opened.positions);
  assert.equal(restored.cash, opened.cash);
  const reversed = applyPaperLedgerEvent(restored, {
    id: "reverse-buy", type: "REVERSE", positionId: "position-1", sourceEventId: "buy-1",
  });
  assert.equal(reversed.cash, n(10000000));
  assert.deepEqual(reversed.positions, {});
  assert.equal(reversed.events.length, 4);
});

test("overspending and overselling are rejected without modifying the ledger", () => {
  const empty = createPaperLedger(n(1));
  assert.throws(() => applyPaperLedgerEvent(empty, buy));
  assert.equal(empty.cash, n(1));
  assert.deepEqual(empty.events, []);
});
