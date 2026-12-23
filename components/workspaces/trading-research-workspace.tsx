"use client";

import { ChevronRight, StateIcon } from "./shared-ui";
import { type PaperRequest } from "./paper-admin-panel";
import { CrosshairsDashboard } from "./crosshairs-dashboard";

type Feature = "copy" | "prediction";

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
  const domain = feature === "prediction" ? "polymarket" : "crypto";
  return (
    <div className="bot-flow">
      <button type="button" className="back-action" onClick={onBack}>
        <StateIcon name="arrow-left" /> Fleet overview
      </button>
      <div className="flow-kicker">
        <span className="eyebrow">BOTS</span>
        <h2>Copy-Trading Radar</h2>
      </div>
      <div className="product-grid">
        <button className={`product-card ${feature === "copy" ? "selected" : ""}`} type="button" aria-pressed={feature === "copy"} onClick={() => onFeatureChange("copy")}>
          <span><strong>Crypto Copy Trading</strong><small>EVM and Solana DEX traders</small></span><ChevronRight />
        </button>
        <button className={`product-card ${feature === "prediction" ? "selected" : ""}`} type="button" aria-pressed={feature === "prediction"} onClick={() => onFeatureChange("prediction")}>
          <span><strong>Polymarket Copy Trading</strong><small>Prediction trader radar</small></span><ChevronRight />
        </button>
      </div>
      <CrosshairsDashboard key={domain} request={request} environment={environment} domain={domain} />
    </div>
  );
}
