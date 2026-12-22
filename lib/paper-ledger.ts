import { paperResolutionPayout } from "./paper-market-execution";

export type PaperPosition = {
  id: string;
  assetId: string;
  shares: bigint;
  cost: bigint;
  realized: bigint;
  status: "OPEN" | "CLOSED" | "SETTLED_WIN" | "SETTLED_LOSS" | "SETTLED_VOID";
  lastEventId: string;
};

export type PaperLedgerEvent =
  | { id: string; type: "FILL"; positionId: string; assetId: string; side: "BUY" | "SELL";
      shares: bigint; notional: bigint; fee: bigint; gas: bigint }
  | { id: string; type: "SETTLEMENT"; positionId: string; payoutPerShare: bigint; voided: boolean }
  | { id: string; type: "REVERSE"; positionId: string; sourceEventId: string };

type JournalEntry = {
  event: PaperLedgerEvent;
  cashDelta: bigint;
  before?: PaperPosition;
};

export type PaperLedger = {
  cash: bigint;
  positions: Record<string, PaperPosition>;
  journal: Record<string, JournalEntry>;
  events: PaperLedgerEvent[];
};

export function createPaperLedger(startingCash: bigint): PaperLedger {
  if (startingCash < BigInt(0)) throw new RangeError("Negative starting cash");
  return { cash: startingCash, positions: {}, journal: {}, events: [] };
}

function fingerprint(event: PaperLedgerEvent): string {
  const fields = event.type === "FILL"
    ? [event.id, event.type, event.positionId, event.assetId, event.side, event.shares, event.notional, event.fee, event.gas]
    : event.type === "SETTLEMENT"
      ? [event.id, event.type, event.positionId, event.payoutPerShare, event.voided]
      : [event.id, event.type, event.positionId, event.sourceEventId];
  return JSON.stringify(fields, (_key, value) => typeof value === "bigint" ? value.toString() : value);
}

/**
 * Pure projection of an ordered, persisted event stream. The caller must
 * serialize writes to the account and enforce unique event IDs in storage.
 * Reversals require later events on the same position to be reversed first.
 */
export function applyPaperLedgerEvent(ledger: PaperLedger, event: PaperLedgerEvent): PaperLedger {
  if (!event.id || !event.positionId || ["__proto__", "constructor", "prototype"].includes(event.id)
    || ["__proto__", "constructor", "prototype"].includes(event.positionId))
    throw new Error("Invalid ledger identifier");
  const existing = Object.hasOwn(ledger.journal, event.id) ? ledger.journal[event.id] : undefined;
  if (existing) {
    if (fingerprint(existing.event) !== fingerprint(event)) throw new Error("Conflicting ledger event");
    return ledger;
  }
  const before = Object.hasOwn(ledger.positions, event.positionId) ? ledger.positions[event.positionId] : undefined;
  const zero = BigInt(0);
  let after: PaperPosition | undefined;
  let cashDelta: bigint;
  if (event.type === "REVERSE") {
    const source = Object.hasOwn(ledger.journal, event.sourceEventId) ? ledger.journal[event.sourceEventId] : undefined;
    if (!source || source.event.type === "REVERSE" || source.event.positionId !== event.positionId
      || before?.lastEventId !== event.sourceEventId) throw new Error("Reverse the latest position event first");
    cashDelta = -source.cashDelta;
    after = source.before;
  } else if (event.type === "FILL") {
    if (!event.assetId || event.shares <= zero || event.notional <= zero || event.fee < zero || event.gas < zero)
      throw new RangeError("Invalid fill");
    if (before && (before.assetId !== event.assetId || before.status !== "OPEN"))
      throw new Error("Position cannot accept this fill");
    const costs = event.fee + event.gas;
    if (event.side === "BUY") {
      cashDelta = -(event.notional + costs);
      after = {
        id: event.positionId, assetId: event.assetId, shares: (before?.shares || zero) + event.shares,
        cost: (before?.cost || zero) + event.notional + costs, realized: before?.realized || zero,
        status: "OPEN", lastEventId: event.id,
      };
    } else {
      if (!before || event.shares > before.shares) throw new Error("Insufficient shares");
      const releasedCost = event.shares === before.shares ? before.cost : before.cost * event.shares / before.shares;
      cashDelta = event.notional - costs;
      const remaining = before.shares - event.shares;
      after = { ...before, shares: remaining, cost: before.cost - releasedCost,
        realized: before.realized + cashDelta - releasedCost,
        status: remaining === zero ? "CLOSED" : "OPEN", lastEventId: event.id };
    }
  } else {
    if (!before || before.status !== "OPEN") throw new Error("Position cannot settle");
    const payout = paperResolutionPayout(before.shares, event.payoutPerShare);
    cashDelta = payout;
    after = { ...before, shares: zero, cost: zero, realized: before.realized + payout - before.cost,
      status: event.voided ? "SETTLED_VOID" : payout > zero ? "SETTLED_WIN" : "SETTLED_LOSS", lastEventId: event.id };
  }
  if (ledger.cash + cashDelta < zero) throw new Error("Insufficient cash");
  const positions = { ...ledger.positions };
  if (after) positions[event.positionId] = after;
  else delete positions[event.positionId];
  return {
    cash: ledger.cash + cashDelta, positions,
    journal: { ...ledger.journal, [event.id]: { event, cashDelta, before } },
    events: [...ledger.events, event],
  };
}
