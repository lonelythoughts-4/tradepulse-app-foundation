"use client";

import { useState } from "react";
import { ChevronRight, GradientPanel, StateIcon, money } from "./shared-ui";
import { useResourcePoller } from "./use-resource-poller";
import styles from "./trading-research.module.css";
import { quotePaperBook } from "../../lib/paper-market-execution";
import { paperUnits, usePaperAdmin, type PaperAdmin, type PaperRequest } from "./paper-admin-panel";
import { CrosshairsDashboard } from "./crosshairs-dashboard";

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
        })}>Place {side.toLowerCase()} execution</button>}
      {paper.messages[`order:${selection.assetId}:${side}`] && <small role="status">{paper.messages[`order:${selection.assetId}:${side}`]}</small>}
      <small>Preview uses the current book and market fee schedule. Executions use your session bankroll.</small>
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
  const paper = usePaperAdmin(request, environment, feature === "prediction");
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
          <span><strong>Copy Trading</strong><small>Automatic allocation</small></span><ChevronRight />
        </button>
        <button type="button" className={`product-card ${feature === "prediction" ? "selected" : ""}`} aria-pressed={feature === "prediction"} onClick={() => onFeatureChange("prediction")}>
          <span><strong>Prediction Markets</strong><small>Polymarket markets</small></span><ChevronRight />
        </button>
      </div>
      {feature === "copy" && <CrosshairsDashboard request={request} environment={environment} />}
      {feature === "prediction" && (selected ? (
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
      ))}
    </div>
  );
}
