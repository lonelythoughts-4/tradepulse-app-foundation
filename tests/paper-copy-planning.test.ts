import assert from "node:assert/strict";
import test from "node:test";
import { paperCopyWindow, planPaperCopy } from "../lib/paper-copy-planning.ts";

const n = (value: number) => BigInt(value);
const input = {
  policy: { sizing: "PROPORTIONAL" as const, fixedUsd: n(50000000), maxUsd: n(100000000),
    mode: "AUTO" as const, delayMs: 1200, manualWindowMs: 5000 },
  source: { id: "source-1", assetId: "asset-1", side: "BUY" as const, usdValue: n(500000000),
    portfolioUsd: n(10000000000), shares: n(5000000), sourceSharesBefore: n(10000000), detectedAt: 10000 },
  availableCash: n(1000000000), heldShares: n(2000000), minimumUsd: n(1000000), minimumShares: n(1000000),
};

test("proportional copies respect the cap and delay", () => {
  const plan = planPaperCopy(input);
  assert.equal(plan.status, "DELAYED");
  if (plan.status !== "DELAYED") throw new Error("Expected delayed plan");
  assert.equal(plan.amount, n(50000000));
  assert.equal(paperCopyWindow(plan, 11199), "WAIT");
  assert.equal(paperCopyWindow(plan, 11200), "READY");
  const capped = planPaperCopy({ ...input, policy: { ...input.policy, maxUsd: n(10000000) } });
  assert.equal(capped.status === "DELAYED" && capped.amount, n(10000000));
});

test("manual copies expire at the deadline", () => {
  const plan = planPaperCopy({ ...input, policy: { ...input.policy, mode: "MANUAL" } });
  assert.equal(paperCopyWindow(plan, 10000), "READY");
  assert.equal(paperCopyWindow(plan, 15000), "MISSED_TIMEOUT");
});

test("sales copy the source fraction and enforce minimum shares", () => {
  const source = { ...input.source, side: "SELL" as const };
  const plan = planPaperCopy({ ...input, source });
  assert.equal(plan.status === "DELAYED" && plan.amount, n(1000000));
  assert.equal(planPaperCopy({ ...input, source, heldShares: n(1000000) }).status, "SKIPPED_BELOW_MIN_SIZE");
  assert.throws(() => planPaperCopy({ ...input, source: { ...source, sourceSharesBefore: n(0) } }));
});

test("fixed orders reject insufficient cash and small orders are skipped", () => {
  const policy = { ...input.policy, sizing: "FIXED" as const };
  assert.equal(planPaperCopy({ ...input, policy, availableCash: n(1) }).status, "REJECTED_INSUFFICIENT_FUNDS");
  assert.equal(planPaperCopy({ ...input, policy: { ...policy, fixedUsd: n(1) } }).status, "SKIPPED_BELOW_MIN_SIZE");
});
