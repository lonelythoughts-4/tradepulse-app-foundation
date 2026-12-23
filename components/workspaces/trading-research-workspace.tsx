"use client";

import { StateIcon } from "./shared-ui";
import { type PaperRequest } from "./paper-admin-panel";
import { CrosshairsDashboard } from "./crosshairs-dashboard";

type Feature = "copy" | "prediction";

export function TradingResearchWorkspace({
  feature,
  onBack,
  request,
  environment,
}: {
  feature: Feature;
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
        <h2>{feature === "prediction" ? "Polymarket Copy-Trading Radar" : "Crypto Copy-Trading Radar"}</h2>
      </div>
      <CrosshairsDashboard key={domain} request={request} environment={environment} domain={domain} />
    </div>
  );
}
