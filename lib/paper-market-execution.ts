// Prices, shares and USD amounts use six decimal places. All arithmetic stays
// integral so that a quote cannot create liquidity or spend beyond its budget.
const SCALE = BigInt(1_000_000);
const BPS = BigInt(10_000);
const ZERO = BigInt(0);
const ONE = BigInt(1);

export type PaperBookLevel = { price: bigint; shares: bigint };
export type PaperFill = { price: bigint; shares: bigint; notional: bigint };
export type PaperQuote = {
  status: "FILLED" | "PARTIAL_FILL" | "NO_BIDS_AVAILABLE" | "REJECTED_SLIPPAGE_EXCEEDED" | "REJECTED_INSUFFICIENT_FUNDS" | "SKIPPED_BELOW_MIN_SIZE";
  fills: PaperFill[];
  shares: bigint;
  notional: bigint;
  fee: bigint;
  gas: bigint;
  cashDelta: bigint;
  unfilled: bigint;
};

function ceilDivide(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - ONE) / denominator;
}

function bigintPower(base: bigint, exponent: number): bigint {
  let result = ONE;
  for (let index = 0; index < exponent; index += 1) result *= base;
  return result;
}

/**
 * BUY requests are denominated in USD excluding fees. SELL requests are in
 * shares. Supply a fresh executable book and the applicable fee rate.
 * This function only quotes a proposed fill. It never changes balances.
 */
export function quotePaperBook(input: {
  side: "BUY" | "SELL";
  levels: PaperBookLevel[];
  requested: bigint;
  availableCash: bigint;
  availableShares: bigint;
  referencePrice: bigint;
  slippageBps: bigint;
  feeBps: bigint;
  feeCurve?: { rate: bigint; exponent: number };
  gas: bigint;
  minShares: bigint;
  scaleToFunds: boolean;
}): PaperQuote {
  const { side, requested, availableCash, availableShares, referencePrice, slippageBps, feeBps, gas, minShares } = input;
  if (requested < ZERO || availableCash < ZERO || availableShares < ZERO || referencePrice <= ZERO
    || referencePrice > SCALE || slippageBps < ZERO || slippageBps > BPS
    || feeBps < ZERO || feeBps > BPS || gas < ZERO || minShares < ZERO) {
    throw new RangeError("Invalid quote inputs");
  }
  if (input.feeCurve && (input.feeCurve.rate < ZERO || input.feeCurve.rate > SCALE
    || !Number.isInteger(input.feeCurve.exponent) || input.feeCurve.exponent < 1 || input.feeCurve.exponent > 10))
    throw new RangeError("Invalid fee curve");
  const empty = (status: PaperQuote["status"]): PaperQuote => ({
    status, fills: [], shares: ZERO, notional: ZERO, fee: ZERO, gas: ZERO, cashDelta: ZERO, unfilled: requested,
  });
  if (requested === ZERO) return empty("SKIPPED_BELOW_MIN_SIZE");
  const levels = input.levels.filter((level) => level.price > ZERO && level.price <= SCALE && level.shares > ZERO)
    .slice().sort((a, b) => a.price === b.price ? 0 : (a.price < b.price ? -1 : 1) * (side === "BUY" ? 1 : -1));
  if (!levels.length) return empty(side === "SELL" ? "NO_BIDS_AVAILABLE" : "REJECTED_SLIPPAGE_EXCEEDED");
  if (side === "SELL" && requested > availableShares && !input.scaleToFunds)
    return empty("REJECTED_INSUFFICIENT_FUNDS");
  let feeNumerator = ZERO;
  const curve = input.feeCurve;
  const curveDenominator = curve ? SCALE * bigintPower(SCALE * SCALE, curve.exponent) : ONE;
  const curvePart = (price: bigint, quantity: bigint) => curve
    ? quantity * curve.rate * bigintPower(price * (SCALE - price), curve.exponent) : ZERO;
  const feeFor = (amount: bigint, price = ZERO, quantity = ZERO) => curve
    ? (feeNumerator + curvePart(price, quantity) + curveDenominator * BigInt(5)) / (curveDenominator * BigInt(10)) * BigInt(10)
    : ceilDivide(amount * feeBps, BPS);
  const fills: PaperFill[] = [];
  let shares = ZERO;
  let notional = ZERO;
  let hitSlippage = false;
  let hitFunds = false;
  const sellLimit = requested < availableShares ? requested : availableShares;
  for (const level of levels) {
    const outside = side === "BUY"
      ? level.price * BPS > referencePrice * (BPS + slippageBps)
      : level.price * BPS < referencePrice * (BPS - slippageBps);
    if (outside) { hitSlippage = true; break; }
    const remaining = side === "BUY" ? requested - notional : sellLimit - shares;
    if (remaining <= ZERO) break;
    let quantity: bigint;
    let cost: bigint;
    if (side === "BUY") {
      // Find the largest quantity whose rounded cost, aggregate fee and gas
      // fit both the requested notional and the available cash.
      let low = ZERO;
      let high = level.shares;
      while (low < high) {
        const middle = (low + high + ONE) / BigInt(2);
        const total = notional + ceilDivide(middle * level.price, SCALE);
        if (total <= requested && total + feeFor(total, level.price, middle) + gas <= availableCash) low = middle;
        else high = middle - ONE;
      }
      quantity = low;
      cost = ceilDivide(quantity * level.price, SCALE);
      if (quantity < level.shares && notional + cost < requested
        && notional + cost + feeFor(notional + cost, level.price, quantity) + gas >= availableCash - ONE) hitFunds = true;
    } else {
      quantity = level.shares < remaining ? level.shares : remaining;
      cost = quantity * level.price / SCALE;
    }
    if (quantity === ZERO || cost === ZERO) continue;
    fills.push({ price: level.price, shares: quantity, notional: cost });
    feeNumerator += curvePart(level.price, quantity);
    shares += quantity;
    notional += cost;
  }
  if (hitFunds && !input.scaleToFunds) return empty("REJECTED_INSUFFICIENT_FUNDS");
  if (shares === ZERO && hitFunds) return empty("REJECTED_INSUFFICIENT_FUNDS");
  if (shares < minShares && !(side === "SELL" && shares === availableShares))
    return empty(hitSlippage && shares === ZERO ? "REJECTED_SLIPPAGE_EXCEEDED" : "SKIPPED_BELOW_MIN_SIZE");
  if (shares === ZERO) return empty("REJECTED_SLIPPAGE_EXCEEDED");
  const fee = feeFor(notional);
  const cashDelta = side === "BUY" ? -(notional + fee + gas) : notional - fee - gas;
  if (availableCash + cashDelta < ZERO) return empty("REJECTED_INSUFFICIENT_FUNDS");
  const unfilled = side === "BUY" ? requested - notional : requested - shares;
  return { status: unfilled === ZERO ? "FILLED" : "PARTIAL_FILL", fills, shares, notional, fee, gas, cashDelta, unfilled };
}

/** Resolve using the protocol's actual payout ratio, expressed per share. */
export function paperResolutionPayout(shares: bigint, payoutPerShare: bigint): bigint {
  if (shares < ZERO || payoutPerShare < ZERO || payoutPerShare > SCALE)
    throw new RangeError("Invalid resolution payout");
  return shares * payoutPerShare / SCALE;
}

export type PaperOrderState = "DETECTED" | "DELAYED" | "ROUTING" | "PARTIAL_FILL" | "FILLED"
  | "REJECTED" | "REVERTED_ON_CHAIN" | "RUGGED" | "SETTLED" | "MISSED_TIMEOUT";

const TRANSITIONS: Record<PaperOrderState, readonly PaperOrderState[]> = {
  DETECTED: ["DELAYED", "ROUTING", "REJECTED", "REVERTED_ON_CHAIN", "MISSED_TIMEOUT"],
  DELAYED: ["ROUTING", "REJECTED", "REVERTED_ON_CHAIN", "MISSED_TIMEOUT"],
  ROUTING: ["PARTIAL_FILL", "FILLED", "REJECTED", "REVERTED_ON_CHAIN", "MISSED_TIMEOUT"],
  PARTIAL_FILL: ["FILLED", "SETTLED", "RUGGED", "REVERTED_ON_CHAIN"],
  FILLED: ["SETTLED", "RUGGED", "REVERTED_ON_CHAIN"],
  REJECTED: [],
  REVERTED_ON_CHAIN: [],
  RUGGED: [],
  SETTLED: [],
  MISSED_TIMEOUT: [],
};

export function transitionPaperOrder(current: PaperOrderState, next: PaperOrderState): PaperOrderState {
  if (current === next) return current;
  if (!TRANSITIONS[current].includes(next)) throw new Error(`Invalid execution state transition: ${current} -> ${next}`);
  return next;
}
