"use client";

import { useState } from "react";
import { ChevronRight, GradientPanel, StateIcon, money } from "./shared-ui";
import { useResourcePoller } from "./use-resource-poller";
import styles from "./trading-research.module.css";

type Feature = "copy" | "prediction";
type Market = { id: string; question: string; outcomes: Array<{ name: string; price: number }> };

export function TradingResearchWorkspace({
  feature,
  onFeatureChange,
  onBack,
}: {
  feature: Feature;
  onFeatureChange: (feature: Feature) => void;
  onBack: () => void;
}) {
  const [mode, setMode] = useState<"proportional" | "fixed">("proportional");
  const [balance, setBalance] = useState("1000");
  const [portfolio, setPortfolio] = useState("100000");
  const [trade, setTrade] = useState("5000");
  const [fixed, setFixed] = useState("50");
  const [cap, setCap] = useState("100");
  const [search, setSearch] = useState("");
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
  const values = [balance, portfolio, trade, fixed, cap].map(Number);
  const relevantValues = mode === "fixed" ? [balance, fixed, cap] : [balance, portfolio, trade, cap];
  const valid = relevantValues.every((value) => value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0)
    && (mode === "fixed" || (values[1] > 0 && values[2] <= values[1]));
  const requested = mode === "fixed" ? values[3] : values[0] * values[2] / values[1];
  const sized = valid ? Math.min(requested, values[0], values[4]) : 0;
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
          <p role="status">{valid ? `Order size before fees · ${money(sized)}` : "Enter valid amounts to calculate the order size."}</p>
          <small>No order is placed by this calculator.</small>
        </GradientPanel>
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
            </div>
          ))}
        </GradientPanel>
      )}
    </div>
  );
}
