import assert from "node:assert/strict";
import test from "node:test";

import { scopeCopySelectionToDomain } from "../components/workspaces/copytrading-domain-scope.ts";

const mixedSelection = () => ({
  id: "strategy",
  cash: "10000000",
  positions: [
    { id: "sol-position", targetChain: "SOLANA" },
    { id: "poly-position", targetChain: "POLYMARKET" },
  ],
  openPositions: [
    { id: "sol-position", targetChain: "SOLANA" },
    { id: "poly-position", targetChain: "POLYMARKET" },
  ],
  events: [
    { id: "sol-fill", kind: "FILL", positionId: "sol-position", targetChain: "SOLANA", receipt: {} },
    { id: "poly-fill", kind: "FILL", positionId: "poly-position", targetChain: "POLYMARKET", receipt: {} },
    { id: "linked-poly-fill", kind: "FILL", positionId: "poly-position", receipt: {} },
  ],
  targetEvents: [{ chain: "SOLANA" }, { chain: "POLYMARKET" }],
  subscriptions: [{ chain: "SOLANA" }, { chain: "POLYMARKET" }],
  traders: [{ chain: "BASE" }, { chain: "POLYMARKET" }],
});

test("Crypto Copy Trading excludes Polymarket positions, fills, targets, and traders", () => {
  const scoped = scopeCopySelectionToDomain(mixedSelection(), "crypto");

  assert.deepEqual(scoped.positions.map((row) => row.id), ["sol-position"]);
  assert.deepEqual(scoped.openPositions?.map((row) => row.id), ["sol-position"]);
  assert.deepEqual(scoped.events.map((row) => row.id), ["sol-fill"]);
  assert.deepEqual(scoped.targetEvents.map((row) => row.chain), ["SOLANA"]);
  assert.deepEqual(scoped.subscriptions.map((row) => row.chain), ["SOLANA"]);
  assert.deepEqual(scoped.traders.map((row) => row.chain), ["BASE"]);
  assert.equal(scoped.allocationTargetCount, 1);
});

test("Polymarket Copy Trading excludes Crypto positions, fills, targets, and traders", () => {
  const scoped = scopeCopySelectionToDomain(mixedSelection(), "polymarket");

  assert.deepEqual(scoped.positions.map((row) => row.id), ["poly-position"]);
  assert.deepEqual(scoped.openPositions?.map((row) => row.id), ["poly-position"]);
  assert.deepEqual(scoped.events.map((row) => row.id), ["poly-fill", "linked-poly-fill"]);
  assert.deepEqual(scoped.targetEvents.map((row) => row.chain), ["POLYMARKET"]);
  assert.deepEqual(scoped.subscriptions.map((row) => row.chain), ["POLYMARKET"]);
  assert.deepEqual(scoped.traders.map((row) => row.chain), ["POLYMARKET"]);
  assert.equal(scoped.allocationTargetCount, 1);
});
