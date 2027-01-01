import { formatSettlementExitReason } from "./settlement-label.ts";

export type ActivityRecord = {
  id?: number;
  activity_id?: string;
  kind: string;
  status?: string;
  asset?: string;
  chain?: string;
  trade_detail?: {
    bot_name?: string;
    position?: {
      symbol?: string;
      direction?: string;
      close_reason?: string;
      realized_pnl?: number;
      user_net_pnl_usd?: number;
    };
  };
};

type ActivityPresentation = {
  title: string;
  summary: string;
  status: string;
};

const networkNames: Record<string, string> = {
  ERC20: "Ethereum",
  BEP20: "BNB Chain",
  BASE: "Base",
  ARBITRUM: "Arbitrum",
  POLYGON: "Polygon",
  SPL: "Solana",
  TON: "TON",
  ETH_SEPOLIA: "Ethereum Sepolia",
  BNB_TESTNET: "BNB Smart Chain Testnet",
  BASE_SEPOLIA: "Base Sepolia",
  ARB_SEPOLIA: "Arbitrum Sepolia",
  POLYGON_AMOY: "Polygon Amoy",
  SOL_DEVNET: "Solana Devnet",
};

const statusNames: Record<string, string> = {
  settled: "Settled",
  simulated: "Simulated",
  simulated_settled: "Simulated",
  credited: "Credited",
  accrued: "Accrued",
  applied: "Applied",
  reserved: "Reserved",
  queued: "Queued",
  locked: "Locked",
  pending: "Pending",
  pending_admin_release: "Awaiting release",
  nonwithdrawable: "Trading credit",
};

const titleWords = (value: string) => value
  .replaceAll("_", " ")
  .replace(/\b\w/g, (letter) => letter.toUpperCase());

function isOpaqueMarketIdentifier(value: string): boolean {
  return /^0x[0-9a-f]{20,}$/i.test(value)
    || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
}

/** Keep customer activity details from exposing an opaque market identifier. */
export function formatCustomerMarket(value?: string, fallback = "Market"): string {
  const market = typeof value === "string" ? value.trim() : "";
  return market && !isOpaqueMarketIdentifier(market) ? market : fallback;
}

export function formatActivityStatus(status = ""): string {
  const normalized = status.toLowerCase();
  return statusNames[normalized] || "Recorded";
}

const customerStateNames: Record<string, string> = {
  open: "Open",
  closed: "Closed",
  running: "Running",
  paused: "Paused",
  closing: "Closing",
  pending: "Pending",
  queued: "Queued",
  processing: "Processing",
  confirmed: "Confirmed",
  credited: "Credited",
  settled: "Settled",
  scanning: "Scanning",
  executing: "Executing",
  standby: "Standby",
  complete: "Complete",
  completed: "Complete",
  review: "Review",
  failed: "Needs attention",
  awaiting_authorization: "Activation pending",
  ready_to_reveal: "Finalising",
  sealed: "Active",
  revealed: "Settled",
  routing: "Routing",
  leg_1_cex_fill: "CEX fill",
  leg_2_dex_hop: "DEX route",
  settled_cycle: "Settled",
};

/** Convert provider/engine state codes into bounded customer-facing labels. */
export function formatCustomerState(state?: string, fallback = "Recorded"): string {
  const normalized = typeof state === "string" ? state.trim().toLowerCase() : "";
  return customerStateNames[normalized] || fallback;
}

export function isDepositOrWithdrawal(kind: string): boolean {
  return ["deposit_credit", "withdraw"].includes(kind.toLowerCase());
}

export function isBotActivity(entry: ActivityRecord): boolean {
  const kind = entry.kind.toLowerCase();
  return Boolean(entry.trade_detail)
    || /bot|trade|engine|strategy/.test(kind)
    || kind === "memecoin_beta_authorized";
}

export function formatActivityExitReason(reason?: string, netPnl?: number): string {
  if (!reason) return "Closed at the recorded settlement price";
  const value = reason.trim();
  if (!value) return "Closed at the recorded settlement price";
  const normalized = value.toLowerCase();
  if (
    normalized === "take_profit"
    || normalized === "stop_loss"
    || normalized === "user_close"
    || normalized === "fixed_expiry"
    || normalized === "contract_expiry"
    || normalized.startsWith("game_")
    || normalized === "auto_daily_goal"
    || normalized === "auto_daily_loss_limit"
    || normalized === "liquidation"
  ) {
    return formatSettlementExitReason(value, netPnl);
  }
  return "Closed at the recorded settlement price";
}

const network = (chain?: string) => chain ? networkNames[chain] || "Selected network" : "";

const route = (entry: ActivityRecord) => {
  const asset = formatCustomerMarket(entry.asset, "Asset");
  return [asset, network(entry.chain)].filter(Boolean).join(" on ");
};

const isSimulatedEvent = (kind: string) => kind.startsWith("autouser_");

export function describeActivity(entry: ActivityRecord): ActivityPresentation {
  const kind = entry.kind.toLowerCase();
  const rawStatus = entry.status?.toLowerCase() || "";
  const status = formatActivityStatus(entry.status);
  const detail = entry.trade_detail;
  const position = detail?.position;
  const strategyName = detail?.bot_name || "Automated strategy";

  if (kind === "deposit_credit") {
    return { title: "Deposit credited", summary: `${route(entry) || "Verified deposit"} added to your available wallet balance`, status };
  }
  if (kind === "withdraw") {
    const withdrawalSummary = rawStatus === "reserved"
      ? "held from your available balance until release"
      : rawStatus === "queued"
        ? "submitted for processing"
        : "recorded for this withdrawal";
    return { title: `Withdrawal ${status.toLowerCase()}`, summary: `${route(entry) || "Withdrawal"} · ${withdrawalSummary}`, status };
  }
  if (kind === "strategy_protection_credit") {
    return { title: "Strategy Protection credited", summary: "Protection credit added to your available wallet balance", status };
  }
  if (kind === "performance_fee") {
    const feeScope = detail?.bot_name?.trim();
    const title = feeScope && feeScope.toLowerCase() !== "bot"
      ? `${feeScope} performance fee charged`
      : "Performance fee charged";
    return { title, summary: "Applied to eligible profit above this strategy's high-water mark", status };
  }
  if (kind === "demo_fee_credit_used") {
    return { title: "Demo fee credit applied", summary: "Eligible fee credit used for this settled strategy", status };
  }
  if (kind === "demo_conversion_trade_credit") {
    return { title: "Demo trading credit issued", summary: "Non-withdrawable trading credit added to your desk", status };
  }
  if (kind === "bot_topup") {
    return { title: "Strategy allocation funded", summary: "Capital moved from your wallet into the strategy allocation", status };
  }
  if (kind === "bot_allocation_release") {
    return { title: "Strategy allocation returned", summary: "Matured allocation funds returned to your available balance", status };
  }
  if (kind === "admin_funding") {
    return { title: "Wallet funding credited", summary: "Funds added to your available wallet balance", status };
  }
  if (kind === "bot_start_bonus") {
    return { title: "Gift from TradeMemo", summary: "Trading credit added for bot allocation", status };
  }
  if (kind === "identity_change_fee") {
    return { title: "Identity change fee charged", summary: "Fee recorded for your confirmed account identity change", status };
  }
  if (kind === "memecoin_beta_authorized") {
    return { title: "Memecoin automation authorized", summary: "Your saved automatic-entry rules are now active", status };
  }
  if (kind === "flashback_allocation") {
    return { title: "Flashback entry locked", summary: "Entry remains locked until the sealed result is revealed", status };
  }
  if (kind === "flashback_return" || kind === "flashback_direction_return") {
    return { title: "Flashback return credited", summary: "Settled return added to your available wallet balance", status };
  }
  if (kind === "flashback_refund" || kind === "flashback_direction_refund") {
    return { title: "Flashback entry returned", summary: "The locked entry was returned to your available wallet balance", status };
  }
  if (kind === "flashback_loss" || kind === "flashback_direction_loss") {
    return { title: "Flashback result recorded", summary: "The sealed result has been settled for this entry", status };
  }
  if (kind.startsWith("autouser_simulated_")) {
    const event = kind.replace("autouser_simulated_", "");
    const simulatedTitles: Record<string, string> = {
      deposit: "Testnet deposit credited",
      withdrawal: "Testnet withdrawal completed",
      topup: "Testnet strategy allocation funded",
    };
    const simulatedSummaries: Record<string, string> = {
      deposit: "Test funds added to your separate testnet balance",
      withdrawal: "Test funds removed from your separate testnet balance",
      topup: "Test funds moved into the testnet strategy allocation",
    };
    return {
      title: simulatedTitles[event] || "Testnet account event completed",
      summary: simulatedSummaries[event] || "Recorded only in your separate testnet workspace",
      status,
    };
  }
  if (kind === "autouser_event_allocation") {
    return { title: "Testnet allocation funded", summary: "Test funds assigned to your separate testnet balance", status };
  }
  if (kind === "autouser_event_bot_started") {
    return { title: "Testnet bot started", summary: "The test strategy is active in your separate testnet workspace", status };
  }
  if (["trading_profit", "profit", "trading_loss", "loss", "trading_settlement", "synthetic_settlement"].includes(kind)) {
    const outcome = kind.includes("profit") ? "profit" : kind.includes("loss") ? "loss" : "settlement";
    const title = `Trading settlement ${outcome}`;
    if (position?.symbol && !isOpaqueMarketIdentifier(position.symbol.trim())) {
      return {
        title: position.symbol,
        summary: formatActivityExitReason(
          position.close_reason,
          position.user_net_pnl_usd ?? position.realized_pnl,
        ),
        status,
      };
    }
    if (strategyName.toLowerCase().includes("arbitrage")) {
      return {
        title: strategyName,
        summary: outcome === "settlement" ? "Trade settled" : `Trade ${outcome}`,
        status,
      };
    }
    return { title, summary: "Settled result recorded in your wallet balance", status };
  }
  if (isSimulatedEvent(kind)) {
    return { title: "Testnet account event", summary: "Recorded only in your separate testnet workspace", status };
  }
  return {
    title: "Account activity",
    summary: route(entry) || "This account event was recorded with its current status",
    status,
  };
}
