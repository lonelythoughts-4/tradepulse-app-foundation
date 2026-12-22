// Monetary amounts and quantities use six decimal places.
export type CopyPolicy = {
  sizing: "PROPORTIONAL" | "FIXED";
  fixedUsd: bigint;
  maxUsd: bigint;
  mode: "AUTO" | "MANUAL";
  delayMs: number;
  manualWindowMs: number;
};

export type SourceTrade = {
  id: string;
  assetId: string;
  side: "BUY" | "SELL";
  usdValue: bigint;
  portfolioUsd: bigint;
  shares: bigint;
  sourceSharesBefore: bigint;
  detectedAt: number;
};

export type CopyPlan =
  | { status: "SKIPPED_BELOW_MIN_SIZE" | "REJECTED_INSUFFICIENT_FUNDS"; sourceId: string }
  | { status: "DELAYED" | "AWAITING_COPY"; sourceId: string; assetId: string; side: "BUY" | "SELL";
      amount: bigint; readyAt: number; expiresAt: number | null };

export function planPaperCopy(input: {
  policy: CopyPolicy;
  source: SourceTrade;
  availableCash: bigint;
  heldShares: bigint;
  minimumUsd: bigint;
  minimumShares: bigint;
}): CopyPlan {
  const { policy, source, availableCash, heldShares, minimumUsd, minimumShares } = input;
  const zero = BigInt(0);
  if (!source.id || !source.assetId || [policy.fixedUsd, policy.maxUsd, source.usdValue,
    source.portfolioUsd, source.shares, source.sourceSharesBefore, availableCash, heldShares,
    minimumUsd, minimumShares].some((value) => value < zero)
    || !Number.isSafeInteger(source.detectedAt) || source.detectedAt < 0
    || !Number.isSafeInteger(policy.delayMs) || policy.delayMs < 0
    || !Number.isSafeInteger(policy.manualWindowMs) || policy.manualWindowMs < 0)
    throw new RangeError("Invalid copy plan");
  let amount: bigint;
  if (source.side === "SELL") {
    if (source.sourceSharesBefore <= zero || source.shares > source.sourceSharesBefore)
      throw new RangeError("Invalid source position");
    amount = heldShares * source.shares / source.sourceSharesBefore;
    if (amount <= zero || amount < minimumShares) return { status: "SKIPPED_BELOW_MIN_SIZE", sourceId: source.id };
  } else {
    if (policy.sizing === "PROPORTIONAL" && source.portfolioUsd <= zero)
      throw new RangeError("Source portfolio is required");
    const desired = policy.sizing === "FIXED" ? policy.fixedUsd : availableCash * source.usdValue / source.portfolioUsd;
    amount = desired < policy.maxUsd ? desired : policy.maxUsd;
    if (amount > availableCash) return { status: "REJECTED_INSUFFICIENT_FUNDS", sourceId: source.id };
    if (amount <= zero || amount < minimumUsd) return { status: "SKIPPED_BELOW_MIN_SIZE", sourceId: source.id };
  }
  const readyAt = source.detectedAt + (policy.mode === "AUTO" ? policy.delayMs : 0);
  const expiresAt = policy.mode === "MANUAL" ? source.detectedAt + policy.manualWindowMs : null;
  if (!Number.isSafeInteger(readyAt) || (expiresAt !== null && !Number.isSafeInteger(expiresAt)))
    throw new RangeError("Invalid copy deadline");
  return {
    status: policy.mode === "AUTO" ? "DELAYED" : "AWAITING_COPY",
    sourceId: source.id, assetId: source.assetId, side: source.side, amount, readyAt, expiresAt,
  };
}

export function paperCopyWindow(plan: CopyPlan, now: number): "WAIT" | "READY" | "MISSED_TIMEOUT" | "SKIPPED" {
  if (!Number.isSafeInteger(now) || now < 0) throw new RangeError("Invalid time");
  if (plan.status !== "DELAYED" && plan.status !== "AWAITING_COPY") return "SKIPPED";
  if (plan.expiresAt !== null && now >= plan.expiresAt) return "MISSED_TIMEOUT";
  return now < plan.readyAt ? "WAIT" : "READY";
}
