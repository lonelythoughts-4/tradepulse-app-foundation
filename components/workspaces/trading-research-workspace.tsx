"use client";

import { useState } from "react";
import { ChevronRight, GradientPanel, StateIcon, money } from "./shared-ui";
import { useResourcePoller } from "./use-resource-poller";
import styles from "./trading-research.module.css";
import { quotePaperBook } from "../../lib/paper-market-execution";
import { planPaperCopy } from "../../lib/paper-copy-planning";
import { PaperAdminPanel, paperUnits, usePaperAdmin, type PaperAdmin, type PaperRequest } from "./paper-admin-panel";

type Feature = "copy" | "prediction";
type Market = { id: string; question: string; outcomes: Array<{ name: string; price: number; assetId: string | null }> };
type SelectedOutcome = { assetId: string; name: string; question: string; initialSide?: "BUY" | "SELL" };
type Book = { asset: string; available: boolean; acceptingOrders?: boolean; feeRate?: string; feeExponent?: number | null;
  timestamp?: string; minimum?: string; bids?: Array<{ price: string; size: string }>; asks?: Array<{ price: string; size: string }> };

function decimalUnits(value: string): bigint | null {
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * BigInt(1_000_000) + BigInt(fraction.padEnd(6, "0"));
}

function PaperBookPreview({ selection, onBack, paper }: { selection: SelectedOutcome; onBack: () => void; paper: PaperAdmin }) {
  const [side, setSide] = useState<"BUY" | "SELL">(selection.initialSide || "BUY");
  const [amount, setAmount] = useState("25");
  const [cash, setCash] = useState("100");
  const [shares, setShares] = useState("0");
  const [slippage, setSlippage] = useState(String(paper.game?.slippageBps ?? 100));
  const book = useResourcePoller<Book>(
    async (_token, signal) => {
      const response = await fetch(`/api/market-research/book?asset=${selection.assetId}`, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("Book request failed");
      const result = await response.json() as Book;
      if (result.asset !== selection.assetId || (result.available && (!Array.isArray(result.bids) || !Array.isArray(result.asks))))
        throw new Error("Invalid book");
      return result;
    },
    () => {}, 5_000, true, `trading-research:book:${selection.assetId}`, () => {}, "Bots",
  );
  const levels = (side === "BUY" ? book.data?.asks : book.data?.bids)?.flatMap((level) => {
    const price = decimalUnits(level.price);
    const quantity = decimalUnits(level.size);
    return price !== null && quantity !== null && price > BigInt(0) && price <= BigInt(1_000_000)
      ? [{ price, shares: quantity }] : [];
  }).sort((a, b) => a.price === b.price ? 0 : (a.price < b.price ? -1 : 1) * (side === "BUY" ? 1 : -1)) || [];
  const requested = decimalUnits(amount);
  const cashUnits = paper.game ? BigInt(paper.game.cash) : decimalUnits(cash);
  const selectedSession = paper.snapshot.data?.selected?.id === paper.gameId ? paper.snapshot.data.selected : null;
  const held = selectedSession?.positions.find((position) => position.assetId === selection.assetId && position.status === "OPEN");
  const shareUnits = paper.game ? BigInt(held?.shares || "0") : decimalUnits(shares);
  const minimum = decimalUnits(book.data?.minimum || "");
  const effectiveSlippage = paper.game ? String(paper.game.slippageBps) : slippage;
  const validBps = (value: string) => /^\d{1,5}$/.test(value) && Number(value) <= 10000;
  const timestamp = Number(book.data?.timestamp);
  const fresh = Number.isFinite(timestamp) && timestamp > 0 && Date.now() - timestamp >= 0 && Date.now() - timestamp < 30_000;
  const feeRate = decimalUnits(book.data?.feeRate || "");
  const exponent = book.data?.feeExponent;
  const feeKnown = feeRate !== null && feeRate <= BigInt(1_000_000) && typeof exponent === "number"
    && Number.isInteger(exponent) && exponent >= 1 && exponent <= 10;
  const quote = fresh && book.data?.acceptingOrders && levels[0] && requested !== null && cashUnits !== null && shareUnits !== null
    && minimum !== null && validBps(effectiveSlippage) && feeKnown
    ? quotePaperBook({
        side, levels, requested, availableCash: cashUnits, availableShares: shareUnits,
        referencePrice: levels[0].price, slippageBps: BigInt(effectiveSlippage), feeBps: BigInt(0),
        feeCurve: { rate: feeRate, exponent },
        gas: BigInt(0), minShares: minimum, scaleToFunds: true,
      }) : null;
  const display = (value: bigint) => Number(value) / 1_000_000;
  return (
    <GradientPanel className={`bot-card ${styles.panel}`}>
      <button type="button" className="back-action" onClick={onBack}><StateIcon name="arrow-left" /> Markets</button>
      <h2>{selection.name} order preview</h2>
      <p>{selection.question}</p>
      <div className="initial-compound-options">
        {(["BUY", "SELL"] as const).map((value) => (
          <button type="button" key={value} aria-pressed={side === value} className={side === value ? "active" : ""} onClick={() => setSide(value)}>{value}</button>
        ))}
      </div>
      {[
        { label: side === "BUY" ? "Order budget (USD, before fees)" : "Shares to sell", value: amount, change: setAmount },
        ...(!paper.game ? [
          { label: "Available cash (USD)", value: cash, change: setCash },
          { label: "Shares held", value: shares, change: setShares },
        ] : []),
        { label: "Maximum slippage (basis points)", value: effectiveSlippage, change: setSlippage },
      ].map(({ label, value, change }) => (
        <label key={label}><span>{label}</span><div className="amount-input">
          <input inputMode="decimal" value={value} disabled={Boolean(paper.game && label.startsWith("Maximum slippage"))}
            onChange={(event) => change(event.target.value.replace(/[^0-9.]/g, ""))} />
        </div></label>
      ))}
      {book.hasResolved && book.data?.available === false ? <p>No order book exists for this outcome.</p>
        : !fresh ? <p>Waiting for a current order book.</p>
        : !book.data?.acceptingOrders ? <p>Market trading is paused.</p>
        : !feeKnown ? <p>Market fee schedule unavailable.</p>
        : !levels.length ? <p>{side === "SELL" ? "No bids available." : "No asks available."}</p> : null}
      {quote && <div role="status">
        <strong>{quote.status.replace(/_/g, " ")}</strong>
        <p>{display(quote.shares).toFixed(6)} shares · {money(display(quote.notional))} before fees</p>
        <p>Estimated fee {money(display(quote.fee))} · Cash change {money(display(quote.cashDelta))}</p>
        {quote.unfilled > BigInt(0) && <p>Unfilled {side === "BUY" ? money(display(quote.unfilled)) : `${display(quote.unfilled).toFixed(6)} shares`}</p>}
      </div>}
      {paper.game && <button type="button" className="primary-action"
        disabled={!quote || quote.shares === BigInt(0) || !paperUnits(amount) || paper.pending[`order:${selection.assetId}:${side}`]}
        onClick={() => void paper.act(`order:${selection.assetId}:${side}`, {
          action: "order", gameId: paper.gameId, assetId: selection.assetId, side, amount: paperUnits(amount),
        })}>Place paper {side.toLowerCase()}</button>}
      {paper.messages[`order:${selection.assetId}:${side}`] && <small role="status">{paper.messages[`order:${selection.assetId}:${side}`]}</small>}
      <small>Preview uses the current book and market fee schedule. Paper orders use session balances.</small>
    </GradientPanel>
  );
}

export function TradingResearchWorkspace({
  feature,
  onFeatureChange,
  onBack,
  request,
  environment,
}: {
  feature: Feature;
  onFeatureChange: (feature: Feature) => void;
  onBack: () => void;
  request: PaperRequest;
  environment?: "mainnet" | "testnet";
}) {
  const paper = usePaperAdmin(request, environment);
  const [mode, setMode] = useState<"proportional" | "fixed">("proportional");
  const [balance, setBalance] = useState("1000");
  const [portfolio, setPortfolio] = useState("100000");
  const [trade, setTrade] = useState("5000");
  const [fixed, setFixed] = useState("50");
  const [cap, setCap] = useState("100");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<SelectedOutcome | null>(null);
  const markets = useResourcePoller<{ markets: Market[] }>(
    async (_token, signal) => {
      const response = await fetch("/api/market-research/predictions", { signal, cache: "no-store" });
      if (!response.ok) throw new Error("Market request failed");
      const result = await response.json() as { markets: Market[] };
      if (!Array.isArray(result.markets)) throw new Error("Invalid market response");
      return result;
    },
    () => {},
    30_000,
    feature === "prediction",
    "trading-research:polymarket:markets",
    () => {},
    "Bots",
  );
  const balanceUnits = decimalUnits(balance);
  const portfolioUnits = mode === "fixed" ? BigInt(1) : decimalUnits(portfolio);
  const tradeUnits = mode === "fixed" ? BigInt(0) : decimalUnits(trade);
  const fixedUnits = mode === "fixed" ? decimalUnits(fixed) : BigInt(0);
  const capUnits = decimalUnits(cap);
  const valid = balanceUnits !== null && portfolioUnits !== null && portfolioUnits > BigInt(0)
    && tradeUnits !== null && tradeUnits <= portfolioUnits && fixedUnits !== null && capUnits !== null;
  const plan = valid ? planPaperCopy({
    policy: { sizing: mode === "fixed" ? "FIXED" : "PROPORTIONAL", fixedUsd: fixedUnits,
      maxUsd: capUnits, mode: "AUTO", delayMs: 0, manualWindowMs: 0 },
    source: { id: "calculator", assetId: "calculator", side: "BUY", usdValue: tradeUnits,
      portfolioUsd: portfolioUnits, shares: BigInt(0), sourceSharesBefore: BigInt(0), detectedAt: 0 },
    availableCash: balanceUnits, heldShares: BigInt(0), minimumUsd: BigInt(0), minimumShares: BigInt(0),
  }) : null;
  const sized = plan && plan.status === "DELAYED" ? Number(plan.amount) / 1_000_000 : 0;
  const fields = [
    { label: "Available balance (USD)", value: balance, change: setBalance },
    ...(mode === "proportional"
      ? [
          { label: "Source portfolio (USD)", value: portfolio, change: setPortfolio },
          { label: "Source trade (USD)", value: trade, change: setTrade },
        ]
      : [{ label: "Fixed order size (USD)", value: fixed, change: setFixed }]),
    { label: "Maximum order size (USD)", value: cap, change: setCap },
  ];
  const visibleMarkets = (markets.data?.markets || []).filter((market) =>
    market.question.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="bot-flow">
      <button type="button" className="back-action" onClick={onBack}>
        <StateIcon name="arrow-left" /> Fleet overview
      </button>
      <div className="flow-kicker">
        <span className="eyebrow">BOTS</span>
        <h2>Trading tools</h2>
      </div>
      <div className="product-grid">
        <button type="button" className={`product-card ${feature === "copy" ? "selected" : ""}`} aria-pressed={feature === "copy"} onClick={() => onFeatureChange("copy")}>
          <span><strong>Copy Trading</strong><small>Position sizing</small></span><ChevronRight />
        </button>
        <button type="button" className={`product-card ${feature === "prediction" ? "selected" : ""}`} aria-pressed={feature === "prediction"} onClick={() => onFeatureChange("prediction")}>
          <span><strong>Prediction Markets</strong><small>Polymarket markets</small></span><ChevronRight />
        </button>
      </div>
      <PaperAdminPanel paper={paper} feature={feature} onPositionSelect={(assetId) => {
        setSelected({ assetId, name: "Prediction position", question: "Review the current bids before selling.", initialSide: "SELL" });
        onFeatureChange("prediction");
      }} />
      {feature === "copy" ? (
        <GradientPanel className={`bot-card ${styles.panel}`}>
          <h2>Copy sizing</h2>
          <p>Calculate an order size before fees.</p>
          <div className="initial-compound-options">
            <button type="button" className={mode === "proportional" ? "active" : ""} aria-pressed={mode === "proportional"} onClick={() => setMode("proportional")}>Proportional</button>
            <button type="button" className={mode === "fixed" ? "active" : ""} aria-pressed={mode === "fixed"} onClick={() => setMode("fixed")}>Fixed</button>
          </div>
          {fields.map(({ label, value, change }) => (
            <label key={label}>
              <span>{label}</span>
              <div className="amount-input">
                <span>$</span>
                <input inputMode="decimal" value={value} onChange={(event) => change(event.target.value.replace(/[^0-9.]/g, ""))} />
              </div>
            </label>
          ))}
          <p role="status">{!valid ? "Enter valid amounts to calculate the order size."
            : plan?.status === "REJECTED_INSUFFICIENT_FUNDS" ? "Order exceeds available cash."
            : `Order size before fees · ${money(sized)}`}</p>
          <small>No order is placed by this calculator.</small>
        </GradientPanel>
      ) : selected ? (
        <PaperBookPreview key={`${selected.assetId}:${paper.gameId}`} selection={selected} paper={paper} onBack={() => setSelected(null)} />
      ) : (
        <GradientPanel className={`bot-card ${styles.panel}`}>
          <h2>Polymarket</h2>
          <label>
            <span>Search markets</span>
            <div className="amount-input"><input value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          </label>
          {markets.hasResolved && visibleMarkets.length === 0 && <p>No matching markets.</p>}
          {visibleMarkets.map((market) => (
            <div className="product-card" key={market.id}>
              <span><strong>{market.question}</strong><small>{market.outcomes.map((outcome) => `${outcome.name} ${(outcome.price * 100).toFixed(1)}¢`).join(" · ")}</small></span>
              {market.outcomes.filter((outcome) => outcome.assetId).map((outcome) => (
                <button type="button" key={outcome.assetId} className="small-action" onClick={() => setSelected({
                  assetId: outcome.assetId!, name: outcome.name, question: market.question,
                })}>Preview {outcome.name}</button>
              ))}
            </div>
          ))}
        </GradientPanel>
      )}
    </div>
  );
}
