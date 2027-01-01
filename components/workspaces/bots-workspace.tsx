"use client";

import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import { DeskLocalized } from "../desk-language";
import { ActionFeedback } from "../ui/action-feedback";
import { formatSettlementExitReason } from "../../lib/settlement-label";
import { MEMECOIN_CORE_ASSETS, MEMECOIN_CORE_LOGOS, MEMECOIN_CORE_NAMES, visibleTrenchMarketRows } from "../../lib/memecoin-markets";
import { CUSTOMER_BOT_SLOT_LIMIT } from "../../lib/bot-limits";
import { formatCustomerState } from "../../lib/activity-presentation";
import { flashbackSettlementPresentation } from "../../lib/financial-flow-reconciliation";
import { customerNotice, customerSafeMessage, DeskApiError, logDeskFailure } from "../../lib/desk-api";
import { mergeSyntheticTicks, reconcileSyntheticTicks } from "../../lib/synthetic-ticks";
import {
  flashbackDirectionAvailabilityMessage,
  getFlashbackStartAvailability,
  isDirectionFlashbackVersion,
  parseFlashbackEntryAmount,
  shouldOpenDirectionOnFlashbackEntry,
  shouldPollFlashbackStatus,
} from "../../lib/flashback-controls";
import type { WorkspaceDashboard } from "./workspace-dashboard";
import { useResourcePoller } from "./use-resource-poller";
import { TradingResearchWorkspace } from "./trading-research-workspace";
import { MarketChart, formatMarketPrice, type MarketCandle, type MarketPoint } from "./market-chart";
import { SyntheticSettlementList, SYNTHETIC_MARKETS } from "./synthetic-workspace";
import { ChevronRight, GradientPanel, PaymentMark, Plus, ProductPnlSummary, StateIcon, StateSwapIcon, X, Zap, money } from "./shared-ui";

type SyntheticStreamTick = {
  market?: string;
  sequence?: number;
  price?: number;
  reference?: number;
  timestamp?: number;
  created_at?: number;
};
type SyntheticStreamSnapshot = {
  market?: string;
  latest?: SyntheticStreamTick | null;
  ticks?: SyntheticStreamTick[];
  history_available?: boolean;
  history_stale?: boolean;
};
type SyntheticChartState = {
  environment: "mainnet" | "testnet" | null;
  market: string | null;
  points: MarketPoint[];
  historyDelayed: boolean;
  historyUnavailable: boolean;
  feedError: boolean;
};
type ArbitrageLifecycle = {
  state?: string;
  elapsed_seconds?: number;
  elapsed_ms?: number;
  remaining_seconds?: number;
  progress_percent?: number;
  live_net_spread_percent?: number | null;
  indicative_live_spread_pnl_usd?: number | null;
  live_quote_fresh?: boolean;
  pnl_disclaimer?: string;
  timeline?: Array<{ state?: string; at?: number; status?: string }>;
  agents?: Array<{ name?: string; status?: string }>;
};
type ArbitrageSnapshot = {
  simulation_only?: boolean;
  settled_pnl_affects_wallet?: boolean;
  principal_reservation_affects_wallet?: boolean;
  daily_pnl_is_settled_account_result?: boolean;
  shared_schedule_id?: string;
  cycle_state?: string;
  agents?: Array<{ name?: string; status?: string }>;
  updated_at?: number;
  bot?: { id?: string; state?: string; allocation_usd?: number; compound_percent?: number } | null;
  wallet?: Partial<WorkspaceDashboard["wallet"]>;
  markets?: Array<{
    asset_label?: string;
    asset_symbol?: string;
    dex_venue?: string;
    chain_label?: string;
    liquidity_usd?: number;
    gross_spread_percent?: number | null;
    estimated_costs_usd?: number | null;
    gas_estimate_usd?: number | null;
    mev_guard_estimate_usd?: number | null;
    kraken_fee_estimate_usd?: number | null;
    dex_fee_estimate_usd?: number | null;
    hedge_estimate_usd?: number | null;
    slippage_estimate_usd?: number | null;
    net_spread_percent?: number | null;
    buy_venue?: string;
    sell_venue?: string;
    status?: string;
    fresh?: boolean;
    usable?: boolean;
    dex_quote_age_seconds?: number;
  }>;
  positions?: Array<{
    id?: string;
    asset_label?: string;
    asset_symbol?: string;
    status?: string;
    allocation_usd?: number;
    leverage?: number;
    gross_spread_percent?: number;
    net_spread_percent?: number;
    estimated_costs_usd?: number;
    gas_estimate_usd?: number;
    mev_guard_estimate_usd?: number;
    fee_breakdown_usd?: { kraken?: number; dex_pool?: number; funding_hedge?: number; mev_guard?: number; slippage?: number; gas?: number };
    simulated_net_pnl_usd?: number | null;
    receipt_net_result_usd?: number | null;
    wallet_settlement?: {
      status?: string;
      user_net_pnl_usd?: number;
      net_realized_usd?: number;
      performance_fee_usd?: number;
      settled_at?: number;
    };
    cycle_duration_seconds?: number;
    observed_dex_venue?: string;
    observed_quote_path?: string[];
    route_hops?: Array<{ leg?: number; venue?: string; action?: string; status?: string; quote_source?: string }>;
    route_path?: string[];
    expires_at?: number;
    close_after_seconds?: number;
    exit_reason?: string;
    leg_timestamps?: {
      scanning_at?: number;
      routing_at?: number;
      leg_1_at?: number;
      leg_2_at?: number;
      settlement_at?: number;
    };
    execution_timeline?: Array<{ state?: string; at?: number; agent?: string }>;
    agent_audit?: Array<{ agent?: string; state?: string; timestamp?: number; completed_at?: number; status?: string }>;
    shared_schedule_id?: string;
    shared_opportunity_id?: string;
    target_net_percent?: number;
    lifecycle?: ArbitrageLifecycle;
    opened_at?: number;
    settled_at?: number | null;
  }>;
  daily?: {
    settled_cycles?: number;
    settled_net_pnl_usd?: number;
    daily_target_percent?: number;
    scheduled_cycles?: number;
    pending_cycles?: number;
    execution_status?: string;
  };
};
type ResolvedArbitrageDaily = NonNullable<ArbitrageSnapshot["daily"]> & {
  settled_cycles: number;
  settled_net_pnl_usd: number;
  execution_status: "running" | "complete" | "recovery_waiting_for_quote";
};

function isResolvedArbitrageDaily(value?: ArbitrageSnapshot["daily"]): value is ResolvedArbitrageDaily {
  return Boolean(
    value
    && Number.isSafeInteger(value.settled_cycles)
    && Number(value.settled_cycles) >= 0
    && typeof value.settled_net_pnl_usd === "number"
    && Number.isFinite(value.settled_net_pnl_usd)
    && ["running", "complete", "recovery_waiting_for_quote"].includes(String(value.execution_status))
    && (value.execution_status !== "recovery_waiting_for_quote" || Number.isSafeInteger(value.pending_cycles)),
  );
}

type MemecoinIntelligence = {
  health?: { status?: string; assets?: number; latest_tick_at?: number | null; trench_eligible?: number; trench_pending?: number };
  trench_eligible?: Array<{ symbol?: string; market_id?: string; name?: string; chain_label?: string; display_liquidity_usd?: number; reason?: string; logo_url?: string; price_usd?: number; fdv_usd?: number; price_change_24h?: number; dex_id?: string; pair_created_at?: number }>;
  trench_pending?: Array<{ symbol?: string; market_id?: string; name?: string; chain_label?: string; display_liquidity_usd?: number; reason?: string; logo_url?: string; price_usd?: number; fdv_usd?: number; price_change_24h?: number; dex_id?: string; pair_created_at?: number }>;
  arena?: Array<{ alias?: string; roi?: number; win_rate?: number; max_drawdown?: number; risk_band?: string }>;
  decisions?: Array<{ bot_id?: number; kind?: string; decision?: string; symbol?: string; direction?: string; reason?: string; momentum?: number; created_at?: number }>;
  metrics?: { open_positions?: number; settled_positions?: number; settled_pnl_usd?: number; active_bots?: number };
};

function arbitrageStepLabel(state?: string) {
  switch (state) {
    case "SCANNING": return "Spread scan";
    case "ROUTING": return "Route selection";
    case "LEG_1_CEX_FILL": return "CEX reference leg";
    case "LEG_2_DEX_HOP": return "DEX pool reference";
    case "SETTLED": return "Funding hedge and settlement";
    default: return String(state || "Cycle step").replace(/_/g, " ");
  }
}

const arbitrageReceiptStages = [
  { agent: "SpreadScout", state: "SCANNING", timestampKey: "scanning_at" },
  { agent: "PathOptimizer", state: "ROUTING", timestampKey: "routing_at" },
  { agent: "ExecRelay", state: "LEG_1_CEX_FILL", timestampKey: "leg_1_at" },
  { agent: "ExecRelay", state: "LEG_2_DEX_HOP", timestampKey: "leg_2_at" },
  { agent: "MEVGuard", state: "SETTLED", timestampKey: "settlement_at" },
] as const;

function arbitrageRouteLegLabel(hop: { leg?: number; venue?: string }) {
  const venue = hop.venue || (hop.leg === 1 ? "CEX" : hop.leg === 2 ? "DEX" : "Funding Hedge");
  if (hop.leg === 1) return `Leg 1: ${venue} CEX route`;
  if (hop.leg === 2) return `Leg 2: ${venue} DEX pool route`;
  return `Leg 3: ${venue}`;
}

function BotProductCard({ name, description, selected, onClick }: { name: string; description: string; selected?: boolean; onClick: () => void }) {
  return <DeskLocalized><button className={`product-card ${selected ? "selected" : ""}`} onClick={onClick}><span><strong>{name}</strong><small>{description}</small></span><ChevronRight /></button></DeskLocalized>;
}
function EmptyBots({ onLaunch, isAdmin = false }: { onLaunch?: () => void; isAdmin?: boolean }) {
  return <DeskLocalized><GradientPanel className="empty-bots"><img src="/illustrations/empty-bots.png" alt="No bots running" className="illustration-empty-bots pointer-events-none select-none" draggable={false} decoding="async" loading="eager" /><span className="eyebrow">YOUR BOT FLEET</span><h2>Set up your first automation</h2><p>{isAdmin ? "Choose Memecoin, Synthetic Indices, or Cross-Venue Arbitrage when at least $20 is available." : "Choose Memecoin, Synthetic Indices, or Polytrading when your balance meets its minimum."}</p><button className="empty-bots-action" onClick={onLaunch}>Choose a strategy <ChevronRight size={14} /></button></GradientPanel></DeskLocalized>;
}

const memecoinNames = MEMECOIN_CORE_NAMES;
const memecoinLogos = MEMECOIN_CORE_LOGOS;

function MemecoinMark({ symbol, compact = false, logoUrl, allowCoreLogo = true }: { symbol: string; compact?: boolean; logoUrl?: string; allowCoreLogo?: boolean }) {
  const normalized = symbol.toUpperCase();
  const size = compact ? 16 : 18;
  const source = allowCoreLogo ? memecoinLogos[normalized] : undefined;
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  useEffect(() => setFailedLogoUrl(null), [logoUrl]);
  if (logoUrl && failedLogoUrl !== logoUrl) return <img className="memecoin-mark memecoin-token-logo" src={logoUrl} alt="" aria-hidden="true" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedLogoUrl(logoUrl)} />;
  return source
    ? <img className="memecoin-mark" src={source} alt="" aria-hidden="true" width={size} height={size} />
    : null;
}

function percentageFromMargin(amount: number, margin: number) {
  return margin > 0 ? (amount / margin) * 100 : 0;
}

function percentageLabel(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function CompoundSelectionDialog({
  product,
  percent,
  onClose,
}: {
  product: "memecoin" | "synthetic" | "arbitrage" | "copytrading" | "prediction";
  percent: number;
  onClose: () => void;
}) {
  const productLabel = product === "memecoin" ? "Memecoin"
    : product === "arbitrage" ? "Cross-Venue Arbitrage"
      : product === "copytrading" ? "Crypto Copy Trading"
        : product === "prediction" ? "Polytrading" : "Synthetic";
  const handling = percent === 0
    ? "Release gains"
    : percent === 50
      ? "Split gains"
      : "Recompound gains";
  const effect = percent === 0
    ? "After fees, net profit returns to your available balance."
    : percent === 50
      ? "Half of net profit returns to your balance; half stays in bot capital."
      : "Net profit stays in bot capital.";
  return (
    <AccessibleDialog
      label={`${productLabel} compounding selection`}
      onClose={onClose}
      className="topup-feedback-modal compound-feedback-modal"
    >
      <div className="topup-feedback-heading">
        <h2>Compounding selected</h2>
        <button
          type="button"
          className="modal-close"
          aria-label="Close compounding confirmation"
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      <p><strong>{productLabel} · {percent}% · {handling}</strong></p>
      <p>{effect}</p>
    </AccessibleDialog>
  );
}

type BotTopUpFeedback =
  | { kind: "success"; amount: number; botName: string }
  | { kind: "below-minimum"; minimum: number; available: number }
  | { kind: "over-available"; available: number };

function arbitrageMoney(value: number, maximumFractionDigits = 2) {
  const amount = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits,
  }).format(amount);
}

function remainingTargetLabel(mark: number, target: number, direction: string) {
  const distance = direction.toLowerCase() === "short"
    ? ((mark - target) / mark) * 100
    : ((target - mark) / mark) * 100;
  return distance <= 0.005 ? "Target reached" : `Target ${distance.toFixed(2)}% away`;
}

function remainingStopLabel(mark: number, stop: number, direction: string) {
  const distance = direction.toLowerCase() === "short"
    ? ((stop - mark) / mark) * 100
    : ((mark - stop) / mark) * 100;
  return distance <= 0.005 ? "Stop crossed" : `Stop ${distance.toFixed(2)}% away`;
}

function handleBotChoiceKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled):not([aria-disabled="true"])'));
  const index = choices.findIndex((choice) => choice === event.target);
  if (index < 0) return;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1
    : (index + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length;
  choices[next].focus();
  choices[next].click();
}

export function BotsWorkspace({
  data,
  hasLoadedDashboard,
  request,
  reload,
  onActionResult,
  onNotice,
  initialBotId = null,
  initialView = "fleet",
  flashbackOnly = false,
  onLeaveFlashback,
}: {
  data: WorkspaceDashboard;
  hasLoadedDashboard: boolean;
  request: (path: string, options?: RequestInit, environment?: "mainnet" | "testnet", timeoutMs?: number) => Promise<any>;
  reload: () => Promise<void>;
  onActionResult: (path: string, payload: Record<string, unknown>, response: Record<string, unknown>) => void;
  onNotice: (message: string) => void;
  initialBotId?: string | null;
  initialView?: "fleet" | "create" | "flashback";
  flashbackOnly?: boolean;
  onLeaveFlashback?: () => void;
}) {
  const initialFlashbackSessions = data.flashback_sessions || (data.flashback ? [data.flashback] : []);
  const openDirectionOnEntry = shouldOpenDirectionOnFlashbackEntry(
    initialView === "flashback",
    initialFlashbackSessions,
    Boolean(data.flashback_direction?.markets?.length),
  );
  const [view, setView] = useState<"fleet" | "create" | "detail" | "flashback" | "research">(
    initialBotId ? "detail" : initialView,
  );
  const [product, setProduct] = useState<"memecoin" | "synthetic" | "arbitrage" | "copytrading" | "prediction">("memecoin");
  const [researchFeature, setResearchFeature] = useState<"copy" | "prediction">("copy");
  const [amount, setAmount] = useState("20");
  const [review, setReview] = useState(false);
  const [syntheticRiskAcknowledged, setSyntheticRiskAcknowledged] = useState(false);
  const [memecoinRiskAcknowledged, setMemecoinRiskAcknowledged] = useState(false);
  const [arbitrageDisclosureAcknowledged, setArbitrageDisclosureAcknowledged] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialBotId);
  // Pending state is scoped to the action and its resource. A slow request on
  // one bot must never make another bot, position, or Flashback control look
  // like it is processing.
  const [pendingActions, setPendingActions] = useState<Record<string, boolean>>({});
  const inFlightActionKeysRef = useRef(new Set<string>());
  const [compoundErrors, setCompoundErrors] = useState<Record<string, string>>({});
  const [reviewError, setReviewError] = useState("");
  const [topUpFeedback, setTopUpFeedback] = useState<BotTopUpFeedback | null>(null);
  const [closeReview, setCloseReview] = useState(false);
  const [flashbackAmount, setFlashbackAmount] = useState("20");
  const flashbackDefaultAmountRef = useRef("20");
  const [flashbackReview, setFlashbackReview] = useState(false);
  const [flashbackNewSession, setFlashbackNewSession] = useState(false);
  const [selectedFlashbackId, setSelectedFlashbackId] = useState<string | null>(null);
  const [flashbackType, setFlashbackType] = useState<"sealed" | "direction" | null>(() => openDirectionOnEntry ? "direction" : null);
  const [flashbackDirectionMarket, setFlashbackDirectionMarket] = useState("");
  const [flashbackDirectionChoice, setFlashbackDirectionChoice] = useState<"up" | "down" | null>(null);
  const flashbackMarketStepRef = useRef<HTMLHeadingElement | null>(null);
  const flashbackCallStepRef = useRef<HTMLHeadingElement | null>(null);
  const flashbackEntryStepRef = useRef<HTMLHeadingElement | null>(null);
  const [flashbackNow, setFlashbackNow] = useState(() => Date.now());
  const [flashbackClockOffset, setFlashbackClockOffset] = useState(0);
  const [compoundOverrides, setCompoundOverrides] = useState<Record<string, number>>({});
  const compoundRequestRevision = useRef<Record<string, number>>({});
  const [compoundFeedback, setCompoundFeedback] = useState<{
    context: "create" | "existing";
    botId?: string;
    product: "memecoin" | "synthetic" | "arbitrage" | "copytrading" | "prediction";
    percent: number;
  } | null>(null);
  const pollingWorkspace = flashbackOnly ? "Flashback" : "Bots";
  const requestEnvironment =
    data.environment === "mainnet" || data.environment === "testnet" ? data.environment : undefined;
  const syntheticChartEnvironment = requestEnvironment ?? null;
  const [initialCompoundPercent, setInitialCompoundPercent] = useState(0);
  const [allocationDeltas, setAllocationDeltas] = useState<Record<string, number>>({});
  const [stateOverrides, setStateOverrides] = useState<Record<string, string>>({});
  const [closedBotIds, setClosedBotIds] = useState<string[]>([]);
  const [memecoinMarket, setMemecoinMarket] = useState("DOGE");
  const [memecoinCatalog, setMemecoinCatalog] = useState<Array<{ symbol: string; market_id?: string; name?: string; chain_label?: string; logo_url?: string }>>([]);
  const [memecoinSnapshot, setMemecoinSnapshot] = useState<{ symbol?: string; bot_id?: number | null; environment?: string; partial?: boolean; points?: MarketPoint[]; candles?: MarketCandle[]; latest?: { source?: string }; positions?: Array<{ id: string; symbol: string; direction: string; status: string; margin_usd: number; entry_price: number; mark_price?: number; unrealized_pnl?: number; realized_pnl?: number; close_reason?: string; stop_loss_price?: number; take_profit_price?: number; execution_type?: "automatic" | "manual"; idempotency_key?: string }> }>({});
  const [arbitrageSnapshot, setArbitrageSnapshot] = useState<ArbitrageSnapshot | null>(null);
  const [arbitrageSnapshotUnavailableBotId, setArbitrageSnapshotUnavailableBotId] = useState<string | null>(null);
  const [arbitrageClock, setArbitrageClock] = useState(() => Date.now());
  const [syntheticMarket, setSyntheticMarket] = useState<(typeof SYNTHETIC_MARKETS)[number]>("SYN-25");
  const [syntheticChart, setSyntheticChart] = useState<SyntheticChartState>({
    environment: null,
    market: null,
    points: [],
    historyDelayed: false,
    historyUnavailable: false,
    feedError: false,
  });
  useEffect(() => {
    setSelectedId(initialBotId);
    setView(initialBotId ? "detail" : initialView);
  }, [initialBotId, initialView]);
  const displayBots = data.bots
    .filter((bot) => !bot.demo_trial && !bot.demo_credit_only && !closedBotIds.includes(bot.id))
    .filter((bot) => data.user.is_admin || bot.product !== "copytrading")
    .map((bot) => ({
      ...bot,
      state: stateOverrides[bot.id] ?? bot.state,
      compound_percent: compoundOverrides[bot.id] ?? bot.compound_percent,
      capital_usd: bot.capital_usd + (allocationDeltas[bot.id] || 0),
    }));
  const selected =
    displayBots.find((bot) => bot.id === selectedId) || (selectedId ? undefined : displayBots[0]);
  const selectedBotLabel = selected?.product === "prediction" ? "Polytrading" : selected?.name || "Bot";
  const memecoinSettledNet = data.memecoin?.pnl_summary?.all_time_usd;
  useEffect(() => {
    if (view !== "detail" || selected?.product !== "arbitrage") return;
    const tick = () => setArbitrageClock(Date.now());
    tick();
    const clock = window.setInterval(tick, 1_000);
    return () => window.clearInterval(clock);
  }, [selected?.id, selected?.product, view]);
  const runningStrategies = displayBots.filter((bot) => bot.state === "running");
  const latestFlashback = data.flashback || null;
  const flashbackSessions = (data.flashback_sessions || (latestFlashback ? [latestFlashback] : []))
    .filter((session) => isDirectionFlashbackVersion(session.product_version));
  const activeFlashbacks = flashbackSessions.filter((session) => session.state === "sealed" || session.state === "ready_to_reveal");
  const recentFlashbackSessions = flashbackSessions
    .filter((session) => session.state === "revealed")
    .slice(0, 8);
  // The selected contract is a reading choice. Its state must never pause the
  // clock for another contract that is still live.
  const activeCountdownSession = activeFlashbacks.find((session) => session.state === "sealed") || null;
  const flashback = flashbackSessions.find((session) => session.id === selectedFlashbackId) || flashbackSessions[0] || null;
  const flashbackSessionIds = flashbackSessions.map((session) => session.id).join("|");
  const flashbackSessionChoices = [
    ...activeFlashbacks,
    ...(flashback && !activeFlashbacks.some((session) => session.id === flashback.id) ? [flashback] : []),
  ];
  const flashbackRules = data.flashback_rules;
  const flashbackDirection = data.flashback_direction;
  const directionMarkets = flashbackDirection?.markets || [];
  const directionV2 = flashbackDirection?.product_version === "market-direction-customer-v2";
  const flashbackMinEntry = Number((directionV2 ? flashbackDirection?.min_entry_usd : flashbackRules?.min_entry_usd) || 20);
  const flashbackMaxEntry = Number(flashbackRules?.max_entry_usd || 1000);
  useEffect(() => {
    const next = directionV2 ? String(flashbackMinEntry) : "20";
    const previous = flashbackDefaultAmountRef.current;
    flashbackDefaultAmountRef.current = next;
    setFlashbackAmount((amount) => amount === previous ? next : amount);
  }, [directionV2, flashbackMinEntry]);
  const flashbackAmountValue = parseFlashbackEntryAmount(flashbackAmount);
  const flashbackAmountNumber = flashbackAmountValue ?? 0;
  const flashbackAmountIssue = flashbackAmountValue === null
    ? "Enter a valid USD amount with no more than two decimal places."
    : flashbackAmountValue < flashbackMinEntry
      ? `The minimum entry is ${money(flashbackMinEntry)}.`
      : flashbackAmountValue > flashbackMaxEntry
        ? `The maximum entry is ${money(flashbackMaxEntry)}.`
        : flashbackAmountValue > data.wallet.available
          ? "The entry exceeds your available wallet balance."
          : "";
  const flashbackAmountWithinLimits = !flashbackAmountIssue;
  const flashbackSlotAvailability = getFlashbackStartAvailability(activeFlashbacks);
  const canStartSealedReturn = flashbackSlotAvailability.sealed;
  const canStartDirection = flashbackSlotAvailability.direction && directionMarkets.length > 0;
  const canStartAnyFlashback = canStartDirection;
  const hasActiveDirection = activeFlashbacks.some((session) => isDirectionFlashbackVersion(session.product_version));
  const flashbackStartBlockedMessage = flashbackDirectionAvailabilityMessage(
    hasLoadedDashboard,
    hasActiveDirection,
    directionMarkets.length > 0,
  ) || "Flashback Direction is temporarily unavailable. Try again shortly.";
  const flashbackTypeAvailable = flashbackType === "sealed"
    ? canStartSealedReturn
    : flashbackType === "direction" && canStartDirection;
  const flashbackTypeUnavailableMessage = flashbackDirectionAvailabilityMessage(
    hasLoadedDashboard,
    hasActiveDirection,
    directionMarkets.length > 0,
  ) || flashbackStartBlockedMessage;
  const flashbackInCreationFlow = flashbackNewSession || flashbackType !== null || !flashback;
  const directionContract = isDirectionFlashbackVersion(flashback?.product_version);
  const customerWebSettlement = flashback?.product_version === "market-direction-customer-v2";
  const liveDirectionReference = directionContract && !customerWebSettlement ? flashback?.live_reference : undefined;
  const directionMultiplier = (amount: number) => Number(flashbackDirection?.schedule?.find((item) => item.up_to_usd === null || amount <= Number(item.up_to_usd))?.multiplier || 0);
  const directionEntryAmount = Number(flashback?.allocation_usd || 0);
  const directionTerms = flashback?.payout_table && !Array.isArray(flashback.payout_table)
    ? flashback.payout_table as Record<string, unknown>
    : undefined;
  const directionMultiplierFromTerms = Number(directionTerms?.multiplier || 0);
  const directionMultiplierFromResult = Number(flashback?.payout_multiplier || 0);
  const directionPayoutMultiplier = directionMultiplierFromTerms > 0
    ? directionMultiplierFromTerms
    : flashback?.close_reason === "correct" && directionMultiplierFromResult > 0
      ? directionMultiplierFromResult
      : directionMultiplier(directionEntryAmount);
  const directionReturnAmount = (() => {
    const reason = String(flashback?.close_reason || "");
    if (reason === "correct" && directionPayoutMultiplier > 0) {
      return Math.round((directionEntryAmount * directionPayoutMultiplier + Number.EPSILON) * 100) / 100;
    }
    if (reason === "tie_refund" || reason === "reference_unavailable_refund") return directionEntryAmount;
    if (reason === "incorrect") return 0;
    if (flashback?.return_usd !== undefined) return Number(flashback.return_usd || 0);
    return directionEntryAmount + Number(flashback?.user_net_usd || 0);
  })();
  const directionNetChange = directionReturnAmount - directionEntryAmount;
  const flashbackReturnTable = (amount: number) => {
    const band = flashbackRules?.bands?.find((item) => item.up_to_usd === null || amount <= Number(item.up_to_usd));
    return band?.table || flashbackRules?.payout_tables?.[String(amount)] || [];
  };
  const flashbackTableSummary = (table: Array<{ multiplier: number; probability: number }>) => {
    const probability = (lower: number, upper: number) => table.reduce((total, row) => total + (Number(row.multiplier) >= lower && Number(row.multiplier) <= upper ? Number(row.probability) : 0), 0);
    return [
      ["CRASH", `${(probability(0, 0) * 100).toFixed(1)}%`],
      ["LADDER", "1.01×–3.00× / 0.01× steps"],
      ["1.01×–1.50×", `${(probability(1.01, 1.5) * 100).toFixed(1)}%`],
      ["1.51×–3.00×", `${(probability(1.51, 3) * 100).toFixed(1)}%`],
    ] as const;
  };
  const flashbackReturnRows = flashbackReturnTable(flashbackAmountNumber);
  const flashbackSealedTermsAvailable = flashbackReturnRows.length > 0;
  const currentDirectionMultiplier = directionMultiplier(flashbackAmountNumber);
  const canConfirmFlashback = flashbackAmountWithinLimits
    && flashbackTypeAvailable
    && (flashbackType !== "sealed" || flashbackSealedTermsAvailable)
    && (flashbackType !== "direction"
      || (Boolean(flashbackDirectionChoice) && Boolean(flashbackDirectionMarket) && currentDirectionMultiplier > 0));
  const sealedReturn = flashback?.product_version === "sealed-return-v2";
  const flashbackSettlement = flashbackSettlementPresentation(flashback || {});
  const sealedEntropyRefund = flashbackSettlement.isEntropyRefund;
  useEffect(() => {
    setSelectedFlashbackId((current) => flashbackSessions.some((session) => session.id === current)
      ? current
      : flashbackSessions[0]?.id || null);
  }, [flashbackSessionIds]);
  useEffect(() => {
    if (view !== "flashback" || flashbackType !== "direction") return;
    const target = !flashbackDirectionMarket
      ? flashbackMarketStepRef.current
      : !flashbackDirectionChoice
        ? flashbackCallStepRef.current
        : flashbackEntryStepRef.current;
    target?.focus();
  }, [flashbackDirectionChoice, flashbackDirectionMarket, flashbackType, view]);
  useEffect(() => {
    const clientNow = Date.now();
    const serverSeconds = Number(data.server_time);
    const serverNow = Number.isFinite(serverSeconds) && serverSeconds > 0
      ? serverSeconds * 1000
      : clientNow;
    setFlashbackClockOffset(serverNow - clientNow);
    setFlashbackNow(clientNow);
  }, [data.server_time]);
  useEffect(() => {
    if (view !== "flashback" || !activeCountdownSession) return;
    const tick = () => setFlashbackNow(Date.now());
    tick();
    const countdown = window.setInterval(tick, 1_000);
    return () => {
      window.clearInterval(countdown);
    };
  }, [activeCountdownSession?.expires_at, activeCountdownSession?.id, activeCountdownSession?.product_version, view]);
  useResourcePoller(
    async (_token, signal) => {
      const snapshot = await request("/v1/flashback", { signal });
      return snapshot?.session && typeof snapshot.session === "object"
        ? snapshot
        : undefined;
    },
    (snapshot) => onActionResult("/v1/flashback/refresh", {}, snapshot),
    3_000,
    shouldPollFlashbackStatus(view === "flashback", flashbackSessions),
    `flashback:${flashbackSessionIds}`,
    (error) => logDeskFailure("bots.flashback-refresh", error),
    pollingWorkspace,
  );
  const arbitrageResource = useResourcePoller<ArbitrageSnapshot>(
    async (_token, signal) => {
      const snapshot = await request(
        `/v1/arbitrage/snapshot?bot_id=${encodeURIComponent(selected?.id || "")}`,
        { signal },
      ) as ArbitrageSnapshot;
      if (
        String(snapshot?.bot?.id ?? "") !== String(selected?.id ?? "")
        || !Array.isArray(snapshot.markets)
        || !Array.isArray(snapshot.positions)
        || !Array.isArray(snapshot.agents)
        || !isResolvedArbitrageDaily(snapshot.daily)
        || !Number.isFinite(Number(snapshot.updated_at))
      ) {
        throw new TypeError("Arbitrage snapshot did not match the selected bot.");
      }
      return snapshot;
    },
    (snapshot) => {
      setArbitrageSnapshot(snapshot || null);
      setArbitrageSnapshotUnavailableBotId(null);
      if (snapshot) onActionResult("/v1/arbitrage/snapshot", {}, { ...snapshot });
    },
    15_000,
    Boolean(!flashbackOnly && view === "detail" && selected?.product === "arbitrage"),
    `arbitrage:${selected?.id || ""}`,
    (error) => {
      logDeskFailure("bots.arbitrage-snapshot", error);
      setArbitrageSnapshotUnavailableBotId(String(selected?.id || ""));
    },
    pollingWorkspace,
    true,
    (previous, incoming) => {
      if (
        String(previous?.bot?.id ?? "") !== String(incoming.bot?.id ?? "")
        || !previous?.positions?.length
        || incoming.positions?.length
      ) return incoming;
      return { ...incoming, positions: previous.positions };
    },
  );
  useEffect(() => {
    setCompoundOverrides((current) => {
      let changed = false;
      const next = { ...current };
      for (const [botId, percent] of Object.entries(current)) {
        const bot = data.bots.find((item) => item.id === botId);
        if (bot && bot.compound_percent === percent) {
          delete next[botId];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [data.bots]);
  useResourcePoller(
    async (_token, signal) => {
      const response = await request("/v1/memecoin/catalog", { signal });
      if (!Array.isArray(response.assets) || response.assets.length === 0) {
        throw new TypeError("Memecoin catalogue response was incomplete.");
      }
      return response;
    },
    (response) => setMemecoinCatalog(response.assets),
    120_000,
    Boolean(!flashbackOnly && selected?.product === "memecoin"),
    `memecoin-catalog:${data.environment}`,
    (error) => logDeskFailure("bots.memecoin-catalog", error),
    pollingWorkspace,
  );
  const approvedMarketName = (value?: string) => {
    const label = String(value || "").trim();
    return label && !["unknown", "unknown launch"].includes(label.toLowerCase()) ? label : "";
  };
  const catalogueAssetFor = (symbol: string, marketId?: string) => memecoinCatalog.find((asset) =>
    (marketId && (
      String(asset.market_id || "").toLowerCase() === marketId.toLowerCase()
      || String(asset.symbol || "").toLowerCase() === marketId.toLowerCase()
    ))
    || String(asset.symbol || "").toUpperCase() === symbol.toUpperCase(),
  );
  const memecoinMarketLabel = (symbol: string) => {
    const normalizedSymbol = symbol.toUpperCase();
    const catalogueName = approvedMarketName(catalogueAssetFor(symbol)?.name);
    return catalogueName || memecoinNames[normalizedSymbol] || "Memecoin market";
  };
  const isMarketIdentifier = (value: string, marketId?: string) => {
    const candidate = String(value || "").trim();
    const identifier = String(marketId || "").trim().split(":").slice(1).join(":");
    return Boolean(candidate && (
      /^0x[0-9a-f]{20,}$/i.test(candidate)
      || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(candidate)
      || (identifier.length >= 8 && identifier.toLowerCase().startsWith(candidate.toLowerCase()))
    ));
  };
  const memecoinWatchlistLabel = (item: { name?: string; symbol?: string; market_id?: string }) => {
    const symbol = String(item.symbol || "");
    const catalogueName = approvedMarketName(catalogueAssetFor(symbol, item.market_id)?.name);
    const namedMarket = approvedMarketName(item.name);
    return catalogueName || (namedMarket && !isMarketIdentifier(namedMarket, item.market_id) ? namedMarket : "");
  };
  const memecoinPositionIdentity = (symbol: string) => {
    const catalogueAsset = catalogueAssetFor(symbol);
    const approvedName = approvedMarketName(catalogueAsset?.name) || memecoinNames[symbol.toUpperCase()];
    return {
      chainLabel: catalogueAsset?.chain_label,
      logoUrl: catalogueAsset?.logo_url,
      label: approvedName || "Memecoin market",
      title: approvedName || "Market label is being verified",
    };
  };
  useResourcePoller(
    async (_token, signal) => request(
      `/v1/memecoin/snapshot?bot_id=${selected?.id}&symbol=${memecoinMarket}`,
      { signal },
    ).then((snapshot) => {
      if (
        !snapshot
        || snapshot.symbol !== memecoinMarket
        || String(snapshot.bot_id ?? "") !== String(selected?.id ?? "")
        || snapshot.environment !== data.environment
        || !Array.isArray(snapshot.points)
        || !Array.isArray(snapshot.candles)
        || (!snapshot.partial && !Array.isArray(snapshot.positions))
      ) {
        throw new TypeError("Memecoin snapshot did not match the selected bot and market.");
      }
      return snapshot;
    }),
    (snapshot) => {
      if (!snapshot?.partial) {
        setMemecoinSnapshot(snapshot || {});
        return;
      }
      setMemecoinSnapshot((current) => {
        const sameMarket = current.symbol === snapshot.symbol;
        const sameOwnerScope = current.bot_id === snapshot.bot_id && current.environment === snapshot.environment;
        const responseMatchesSelection =
          String(snapshot.bot_id) === String(selected?.id) && snapshot.environment === data.environment;
        const canApplyOwnerData = sameOwnerScope || responseMatchesSelection;
        const positions = Array.isArray(snapshot.positions)
          ? snapshot.positions
          : sameOwnerScope ? current.positions : [];
        return {
          ...current,
          bot_id: snapshot.bot_id,
          environment: snapshot.environment,
          symbol: snapshot.symbol,
          points: sameMarket && current.points?.length ? current.points : snapshot.points || [],
          candles: sameMarket && current.candles?.length ? current.candles : snapshot.candles || [],
          latest: sameMarket && current.latest ? current.latest : snapshot.latest,
          positions: canApplyOwnerData ? positions : [],
        };
      });
    },
    5_000,
    Boolean(!flashbackOnly && selected && selected.product === "memecoin"),
    `memecoin:${selected?.id || ""}:${memecoinMarket}`,
    (error) => logDeskFailure("bots.memecoin-snapshot", error),
    "Bots",
    true,
    (previous, incoming) => {
      const sameMarket = previous?.symbol === incoming.symbol;
      const sameOwnerScope = String(previous?.bot_id ?? "") === String(incoming.bot_id ?? "")
        && previous?.environment === incoming.environment;
      if (!sameMarket || !sameOwnerScope) return incoming;
      return {
        ...previous,
        ...incoming,
        points: incoming.points?.length ? incoming.points : previous.points ?? [],
        candles: incoming.candles?.length ? incoming.candles : previous.candles ?? [],
        latest: incoming.latest ?? previous.latest,
        positions: incoming.partial
          ? incoming.positions ?? previous.positions
          : incoming.positions,
      };
    },
  );
  const currentMemecoinBotSnapshot =
    String(memecoinSnapshot.bot_id ?? "") === String(selected?.id ?? "")
    && memecoinSnapshot.environment === data.environment
    ? memecoinSnapshot
    : {};
  const currentMemecoinMarketSnapshot = currentMemecoinBotSnapshot.symbol === memecoinMarket
    ? currentMemecoinBotSnapshot
    : {};
  const memecoinIntelligenceResource = useResourcePoller<MemecoinIntelligence>(
    async (_token, signal) => {
      const response = await request(
        `/v1/memecoin/intelligence?bot_id=${selected?.id || ""}`,
        { signal },
        requestEnvironment,
        25_000,
      );
      if (
        !Array.isArray(response.trench_eligible)
        || !Array.isArray(response.trench_pending)
        || !Array.isArray(response.arena)
        || !Array.isArray(response.decisions)
      ) {
        throw new TypeError("Memecoin intelligence response was incomplete.");
      }
      return response as MemecoinIntelligence;
    },
    () => {},
    15_000,
    Boolean(!flashbackOnly && view === "detail" && selected?.product === "memecoin"),
    `memecoin-intelligence:${selected?.id || ""}`,
    (error) => {
      logDeskFailure("bots.memecoin-intelligence", error);
    },
    "Bots",
  );
  const memecoinIntelligence = memecoinIntelligenceResource.data ?? null;
  const currentMemecoinDecisionStates = (() => {
    const latest = new Map<string, NonNullable<MemecoinIntelligence["decisions"]>[number]>();
    const qualifiedCutoff = Math.floor(Date.now() / 1000) - 120;
    const decisions = [...(memecoinIntelligence?.decisions || [])]
      .sort((left, right) => Number(right.created_at || 0) - Number(left.created_at || 0));
    for (const decision of decisions) {
      if (!["strategy_decision", "strategy_rejected", "trench_decision"].includes(String(decision.kind || ""))) continue;
      if (String(decision.decision || "").toLowerCase() === "candidate" && Number(decision.created_at || 0) < qualifiedCutoff) continue;
      const key = String(decision.symbol || "").trim() || "__strategy__";
      if (!latest.has(key)) latest.set(key, decision);
    }
    return [...latest.values()].slice(0, 8);
  })();
  useResourcePoller<SyntheticStreamSnapshot>(
    async (_token, signal) => {
      if (!syntheticChartEnvironment) {
        return undefined;
      }
      const snapshot = await request(
        `/v1/synthetic/stream?market=${syntheticMarket}`,
        { signal },
        syntheticChartEnvironment,
      ) as SyntheticStreamSnapshot;
      const incomingTicks = Array.isArray(snapshot?.ticks) ? snapshot.ticks : [];
      const hasValidLatest = Boolean(
        snapshot?.latest
        && (!snapshot.latest.market || snapshot.latest.market === syntheticMarket)
        && Number.isInteger(Number(snapshot.latest.sequence))
        && Number.isFinite(Number(snapshot.latest.reference ?? snapshot.latest.price))
        && Number(snapshot.latest.reference ?? snapshot.latest.price) > 0,
      );
      const hasValidHistory = incomingTicks.some((tick) =>
        (!tick.market || tick.market === syntheticMarket)
        && Number.isInteger(Number(tick.sequence))
        && Number.isFinite(Number(tick.reference ?? tick.price))
        && Number(tick.reference ?? tick.price) > 0,
      );
      if (snapshot?.market !== syntheticMarket || (!hasValidLatest && !hasValidHistory)) {
        throw new TypeError("Synthetic stream did not match the selected market.");
      }
      return snapshot;
    },
    (snapshot) => {
      if (snapshot?.market && snapshot.market !== syntheticMarket) return;
      const latest = snapshot?.latest;
      const latestPrice = Number(latest?.reference ?? latest?.price);
      const latestValid = Boolean(
        latest
          && (!latest.market || latest.market === syntheticMarket)
          && Number.isInteger(Number(latest.sequence))
          && Number.isFinite(latestPrice)
          && latestPrice > 0,
      );
      const sourceTicks = [
        ...(Array.isArray(snapshot?.ticks) ? snapshot.ticks : []),
        ...(latestValid && latest ? [latest] : []),
      ].filter((tick): tick is SyntheticStreamTick => Boolean(tick && typeof tick === "object"));
      const points = reconcileSyntheticTicks(sourceTicks.map((tick) => ({
        market: tick.market || snapshot?.market || syntheticMarket,
        sequence: Number(tick.sequence),
        price: Number(tick.reference ?? tick.price),
        timestamp: tick.timestamp ?? tick.created_at,
      })), syntheticMarket).slice(-80);
      setSyntheticChart({
        environment: syntheticChartEnvironment,
        market: syntheticMarket,
        points,
        historyDelayed: snapshot?.history_stale === true,
        historyUnavailable: snapshot?.history_available === false,
        feedError: !latestValid,
      });
    },
    1_000,
    Boolean(!flashbackOnly && view === "detail" && selected?.product === "synthetic" && syntheticChartEnvironment),
    `synthetic:${selected?.id || ""}:${data.environment}:${syntheticMarket}`,
    (error) => {
      logDeskFailure("bots.synthetic-stream", error);
      setSyntheticChart((current) => ({
        environment: syntheticChartEnvironment,
        market: syntheticMarket,
        points: current.environment === syntheticChartEnvironment && current.market === syntheticMarket ? current.points : [],
        historyDelayed: current.environment === syntheticChartEnvironment && current.market === syntheticMarket ? current.historyDelayed : false,
        historyUnavailable: current.environment === syntheticChartEnvironment && current.market === syntheticMarket ? current.historyUnavailable : false,
        feedError: true,
      }));
    },
    pollingWorkspace,
    true,
    (previous, incoming) => {
      if (incoming.market !== syntheticMarket) return incoming;
      const toTicks = (values: SyntheticStreamTick[] | undefined) => (values || []).flatMap((tick) => {
        const market = String(tick.market || syntheticMarket);
        const sequence = Number(tick.sequence);
        const price = Number(tick.reference ?? tick.price);
        if (market !== syntheticMarket || !Number.isInteger(sequence) || !Number.isFinite(price) || price <= 0) return [];
        const timestamp = Number(tick.timestamp ?? tick.created_at);
        return [{ market, sequence, price, ...(Number.isFinite(timestamp) ? { timestamp } : {}) }];
      });
      const ticks = mergeSyntheticTicks(
        toTicks(previous?.ticks),
        [...toTicks(incoming.ticks), ...toTicks(incoming.latest ? [incoming.latest] : [])],
        syntheticMarket,
      ).map((tick) => ({
        market: tick.market,
        sequence: tick.sequence,
        price: tick.price,
        reference: tick.price,
        timestamp: tick.timestamp,
      }));
      return {
        ...previous,
        ...incoming,
        market: syntheticMarket,
        ticks,
        latest: incoming.latest ?? previous?.latest,
        history_available: typeof incoming.history_available === "boolean"
          ? incoming.history_available
          : previous?.history_available,
        history_stale: typeof incoming.history_stale === "boolean"
          ? incoming.history_stale
          : previous?.history_stale,
      };
    },
  );
  const chartMatchesEnvironment = syntheticChart.environment === syntheticChartEnvironment
    && syntheticChart.market === syntheticMarket;
  const syntheticChartPoints = chartMatchesEnvironment ? syntheticChart.points : [];
  const syntheticChartFeedError = chartMatchesEnvironment && syntheticChart.feedError;
  const syntheticChartHistoryDelayed = chartMatchesEnvironment && syntheticChart.historyDelayed;
  const syntheticChartHistoryUnavailable = chartMatchesEnvironment && syntheticChart.historyUnavailable;
  const syntheticChartStatus = !syntheticChartEnvironment
    ? "Connecting"
    : syntheticChartFeedError
      ? "Updating market feed"
      : syntheticChartHistoryDelayed
        ? "Updating market feed"
        : syntheticChartHistoryUnavailable
          ? "Updating market feed"
          : syntheticChartPoints.length
            ? "Index feed"
            : "Connecting";
  const syntheticChartStatusTone = syntheticChartStatus === "Index feed" ? "running" : "paused";
  const actionKeyFor = (path: string, payload: Record<string, unknown>) => {
    const botAction = path.match(/^\/v1\/bots\/(\d+)\/actions$/);
    if (botAction) {
      return payload.action === "compound"
        ? `bot:${botAction[1]}:compound:${String(payload.percent)}`
        : `bot:${botAction[1]}:${String(payload.action || "action")}`;
    }
    const position = path.match(/^\/v1\/memecoin\/positions\/([^/]+)\/close$/);
    if (position) return `memecoin-position:${position[1]}:close`;
    const arbitragePosition = path.match(/^\/v1\/arbitrage\/positions\/([^/]+)\/close$/);
    if (arbitragePosition) return `arbitrage-position:${arbitragePosition[1]}:close`;
    if (path === "/v1/flashback/start") return "flashback:start";
    if (path === "/v1/flashback/direction/start") return "flashback:direction:start";
    if (path === "/v1/flashback/reveal") return `flashback:reveal:${String(payload.session_id || "current")}`;
    if (path === "/v1/bots") return "bot:create";
    return path;
  };
  const isActionPending = (key: string) => Boolean(pendingActions[key]);
  const run = async (path: string, payload: Record<string, unknown>) => {
    const actionKey = actionKeyFor(path, payload);
    if (inFlightActionKeysRef.current.has(actionKey) || isActionPending(actionKey)) return false;
    inFlightActionKeysRef.current.add(actionKey);
    // Create and close can include durable settlement work; keep the request
    // attached long enough to receive the authoritative outcome.
    const waitForDurableResult = path === "/v1/bots" || payload.action === "close" || path.endsWith("/close");
    setReviewError("");
    setPendingActions((current) => ({ ...current, [actionKey]: true }));
    try {
      const response = await request(path, {
        method: "POST",
        body: JSON.stringify(payload),
      }, undefined, waitForDurableResult ? 40_000 : undefined);
      const isTopUp = payload.action === "topup" && /^\/v1\/bots\/\d+\/actions$/.test(path);
      const isCompound = payload.action === "compound" && /^\/v1\/bots\/\d+\/actions$/.test(path);
      if (!isTopUp && !isCompound) onNotice(customerNotice(response.message, "Your changes were saved."));
      // The parent owns the desk snapshot. Apply an authoritative response
      // there rather than reaching across component scope; only responses
      // without a usable projection are reconciled in the background. The
      // completed action should not remain stuck behind a full dashboard load.
      const hasAuthoritativeResult = Boolean(response.bot || response.wallet || response.position || response.session);
      if (hasAuthoritativeResult) {
        onActionResult(path, payload, response);
      }
      if (path === "/v1/flashback/direction/start" && response.session?.id) {
        setSelectedFlashbackId(String(response.session.id));
      }
      // The immediate mutation result is used first, so this control never
      // waits behind a screen-wide reload.
      if (waitForDurableResult || !hasAuthoritativeResult) {
        void reload().catch((error) => logDeskFailure("bots.dashboard-reconcile", error));
      }
      return true;
    } catch (error) {
      logDeskFailure("bots.action", error);
      if (payload.action === "topup" && /^\/v1\/bots\/\d+\/actions$/.test(path)) {
        const responseMessage = error instanceof DeskApiError ? error.responseMessage : "";
        const minimum = Number(data.min_bot_investment_usd);
        const configuredMinimum = Number.isFinite(minimum) && minimum > 0 ? minimum : 20;
        const available = Number.isFinite(Number(data.wallet.available))
          ? Math.max(0, Number(data.wallet.available))
          : 0;
        if (/minimum product top-up is/i.test(responseMessage)) {
          const currentMinimum = responseMessage.match(/minimum product top-up is\s+\$([\d,]+(?:\.\d{1,2})?)/i);
          setTopUpFeedback({
            kind: "below-minimum",
            minimum: currentMinimum
              ? Number(currentMinimum[1].replace(/,/g, ""))
              : configuredMinimum,
            available,
          });
        } else if (/insufficient unassigned TradeMemo balance/i.test(responseMessage)) {
          const currentAvailable = responseMessage.match(/:\s*\$([\d,]+(?:\.\d{1,2})?)\s+available/i);
          setTopUpFeedback({
            kind: "over-available",
            available: currentAvailable
              ? Number(currentAvailable[1].replace(/,/g, ""))
              : available,
          });
        }
      }
      if (payload.action === "compound") {
        const botAction = path.match(/^\/v1\/bots\/(\d+)\/actions$/);
        if (botAction) {
          setCompoundErrors((current) => ({
            ...current,
            [`bot:${botAction[1]}:compound:${String(payload.percent)}`]:
              "The compounding change could not be confirmed. Refresh the bot state before trying again.",
          }));
        }
      }
      const isArbitrageCycleClose = /^\/v1\/arbitrage\/positions\/[^/]+\/close$/.test(path);
      setReviewError(
        isArbitrageCycleClose
          ? error instanceof DeskApiError && customerSafeMessage(error.responseMessage)
            ? customerSafeMessage(error.responseMessage)
            : "Cycle close could not be confirmed. Refresh the cycle status before trying again."
          : payload.action === "close"
            ? "Close status is not confirmed yet. Your allocation remains protected until the bot state is verified."
            : "",
      );
      void reload().catch((reloadError) => logDeskFailure("bots.dashboard-reconcile", reloadError));
      return false;
    } finally {
      inFlightActionKeysRef.current.delete(actionKey);
      setPendingActions((current) => {
        const next = { ...current };
        delete next[actionKey];
        return next;
      });
    }
  };
  const updateCompound = async (percent: number) => {
    const botId = selected?.id;
    const actionKey = botId ? `bot:${botId}:compound:${percent}` : "";
    const compoundProduct =
      selected?.product === "memecoin" || selected?.product === "synthetic" || selected?.product === "arbitrage"
        || selected?.product === "copytrading" || selected?.product === "prediction"
        ? selected.product
        : null;
    if (!botId || !compoundProduct || isActionPending(actionKey)) return;
    setCompoundErrors((current) => {
      if (!current[actionKey]) return current;
      const next = { ...current };
      delete next[actionKey];
      return next;
    });
    if (selected.compound_percent === percent) {
      setCompoundFeedback({
        context: "existing",
        botId,
        product: compoundProduct,
        percent,
      });
      return;
    }
    const revision = (compoundRequestRevision.current[botId] || 0) + 1;
    compoundRequestRevision.current[botId] = revision;
    const hadOverride = Object.prototype.hasOwnProperty.call(compoundOverrides, botId);
    const previous = compoundOverrides[botId] ?? selected.compound_percent;
    setCompoundOverrides((current) => ({ ...current, [botId]: percent }));
    const saved = await run(`/v1/bots/${botId}/actions`, {
      action: "compound",
      percent,
    });
    if (saved) {
      if (compoundRequestRevision.current[botId] !== revision) return;
      setCompoundFeedback({
        context: "existing",
        botId,
        product: compoundProduct,
        percent,
      });
      return;
    }
    if (compoundRequestRevision.current[botId] !== revision) return;
    setCompoundOverrides((current) => {
      if (hadOverride) return { ...current, [botId]: previous };
      const next = { ...current };
      delete next[botId];
      return next;
    });
  };
  const productLabel = product === "memecoin" ? "Memecoin" : product === "synthetic" ? "Synthetic Indices"
    : product === "arbitrage" ? "Cross-Venue Arbitrage"
      : product === "copytrading" ? "Crypto Copy Trading" : "Polytrading";
  const minimumAllocation = product === "copytrading" || product === "prediction" ? 40 : 20;
  const walletBalanceAvailable = Number.isFinite(Number(data.wallet.available))
    ? Math.max(0, Number(data.wallet.available))
    : 0;
  const reportedBotBonus = Number(data.wallet.bot_bonus_available || 0);
  const botBonusAvailable = data.environment === "mainnet" && Number.isFinite(reportedBotBonus)
    ? Math.max(0, reportedBotBonus)
    : 0;
  const totalBotFundingAvailable = walletBalanceAvailable + botBonusAvailable;
  const flashbackRemaining = flashback?.state === "sealed" && flashback.expires_at
    ? Math.max(0, Math.ceil((flashback.expires_at * 1000 - (flashbackNow + flashbackClockOffset)) / 1000))
    : 0;
  const flashbackTimeLabel = `${Math.floor(flashbackRemaining / 60)}:${String(flashbackRemaining % 60).padStart(2, "0")}`;
  const beginNewFlashbackSession = () => {
    setFlashbackAmount(directionV2 ? String(flashbackMinEntry) : "20");
    setFlashbackType("direction");
    setFlashbackDirectionMarket("");
    setFlashbackDirectionChoice(null);
    setReviewError("");
    setFlashbackNewSession(true);
  };
  const startFlashback = async () => {
    if (!canConfirmFlashback || flashbackType !== "sealed") return;
    const started = await run("/v1/flashback/start", { amount: flashbackAmountNumber });
    if (started) {
      setFlashbackReview(false);
      setFlashbackNewSession(false);
      setFlashbackType(null);
      setFlashbackNow(Date.now());
    }
  };
  const startFlashbackDirection = async () => {
    if (!canConfirmFlashback || flashbackType !== "direction" || !flashbackDirectionChoice || !flashbackDirectionMarket) return;
    const started = await run("/v1/flashback/direction/start", { amount: flashbackAmountNumber, market: flashbackDirectionMarket, direction: flashbackDirectionChoice });
    if (started) {
      setFlashbackReview(false);
      setFlashbackNewSession(false);
      setFlashbackType(null);
      setFlashbackNow(Date.now());
    }
  };
  if (view === "flashback" || flashbackOnly)
    return (
      <DeskLocalized>
      <div className="bot-detail">
        <button className="back-action" onClick={() => {
          if (flashbackInCreationFlow && flashback) {
            setFlashbackNewSession(false);
            setFlashbackType(null);
            setFlashbackDirectionChoice(null);
            setReviewError("");
            return;
          }
          setFlashbackNewSession(false);
          if (flashbackOnly) onLeaveFlashback?.();
          else setView("fleet");
        }}>
          <StateIcon name="arrow-left" /> {flashbackInCreationFlow && flashback
            ? flashback.state === "revealed" ? "Back to result" : "Back to current contract"
            : "Back to Bots"}
        </button>
        <GradientPanel className="detail-hero">
          <div>
            <h2>Flashback</h2>
            <span role="status" aria-live="polite" className={`status-chip ${flashback?.state === "ready_to_reveal" ? "paused" : "running"}`}>
              <i />
              {flashbackInCreationFlow ? "new contract" : flashback?.state === "sealed" ? (directionContract ? "direction active" : sealedReturn ? "sealed return" : "earlier session") : flashback?.state === "ready_to_reveal" ? "finalising" : flashback?.state === "revealed" ? "settled" : "choose a contract"}
            </span>
          </div>
        </GradientPanel>
        {!flashbackInCreationFlow && flashbackSessionChoices.length > 1 && <GradientPanel className="compound-panel">
          <h2>Choose a contract</h2>
          <p>Each contract has its own entry, settlement clock, and result. Select one to view its exact outcome.</p>
          <div className="segment-control flashback-session-selector" role="radiogroup" aria-label="Flashback contract" onKeyDown={handleBotChoiceKeyDown}>
            {flashbackSessionChoices.map((session) => {
              const isSelected = session.id === flashback?.id;
              const kind = isDirectionFlashbackVersion(session.product_version) ? "Direction" : "Flashback";
              const status = session.state === "ready_to_reveal"
                ? "Finalising"
                : session.state === "sealed"
                  ? `${Math.max(0, Math.ceil(((session.expires_at || 0) * 1000 - (flashbackNow + flashbackClockOffset)) / 1000))}s left`
                  : "Settled";
              return <button type="button" role="radio" aria-checked={isSelected} tabIndex={isSelected ? 0 : -1} className={isSelected ? "active" : ""} key={session.id} onClick={() => { setSelectedFlashbackId(session.id || null); setFlashbackNewSession(false); setFlashbackType(null); }}>{kind} · {money(Number(session.allocation_usd || 0))} · {status}</button>;
            })}
          </div>
        </GradientPanel>}
        <GradientPanel className="compound-panel">
          <h2>Active Direction</h2>
          <p>One Flashback Direction can be active. It settles automatically on a 30-second contract clock.</p>
          <div className="fact-block">{activeFlashbacks.length ? activeFlashbacks.map((session) => <span key={session.id}><b>DIRECTION · {session.market}/USD · {String(session.direction || "").toUpperCase()}</b><b>{session.state === "sealed" ? `${Math.max(0, Math.ceil(((session.expires_at || 0) * 1000 - (flashbackNow + flashbackClockOffset)) / 1000))}s LEFT` : "SETTLING AUTOMATICALLY"}</b></span>) : hasLoadedDashboard ? <span><b>NO ACTIVE DIRECTION</b><b>READY</b></span> : <span><b>CHECKING ACTIVE CONTRACTS</b><b>LOADING</b></span>}</div>
          {!flashbackInCreationFlow && activeFlashbacks.length > 0 && canStartAnyFlashback && <button type="button" className="small-action" onClick={beginNewFlashbackSession}>Choose another contract <Plus /></button>}
        </GradientPanel>
        {flashbackInCreationFlow && <>
          {!flashbackType && canStartDirection && <GradientPanel className="compound-panel">
            <h2>Flashback Direction</h2>
            <p>Choose BTC, ETH, SOL, XRP or DOGE and call Higher or Lower for 30 seconds.</p>
            <p><b>At risk:</b> an incorrect call loses the full entry. A tie returns the full entry.</p>
            <button className="small-action" onClick={() => { setFlashbackType("direction"); setFlashbackDirectionMarket(""); setFlashbackDirectionChoice(null); setReviewError(""); }}>
              Choose Direction <ChevronRight />
            </button>
          </GradientPanel>}
          {!flashbackType && !canStartAnyFlashback && <GradientPanel className="compound-panel" role="status">{flashbackStartBlockedMessage}</GradientPanel>}
        {flashbackType && !flashbackTypeAvailable && <GradientPanel className="compound-panel" role="alert">
            <p>{flashbackTypeUnavailableMessage}</p>
          </GradientPanel>}
          {flashbackType === "sealed" && canStartSealedReturn && <>
            <GradientPanel className="compound-panel">
              <h2>A sealed return</h2>
              <p>Choose an entry within the published range. Flashback locks its published return table, then keeps the determined return sealed until the reveal window closes. It is a sealed return product, not a market order.</p>
              <label className="amount-field">ENTRY AMOUNT (USD)<div className="amount-input"><span>$</span><input type="text" inputMode="decimal" required aria-invalid={!flashbackAmountWithinLimits} aria-describedby="flashback-entry-help" value={flashbackAmount} onChange={(event) => setFlashbackAmount(event.target.value)} aria-label="Sealed Return entry amount" /></div></label>
              <small id="flashback-entry-help">Enter {money(flashbackMinEntry)}–{money(flashbackMaxEntry)} USD, within your available wallet balance.</small>
              {flashbackSealedTermsAvailable
                ? <div className="fact-block">{flashbackTableSummary(flashbackReturnRows).map(([label, value]) => <span key={label}><b>{label}</b><b>{value}</b></span>)}</div>
                : <p className="security-feedback" role="alert">Published return terms are not available for this entry amount. You cannot start until valid terms are available.</p>}
            </GradientPanel>
            <div className="detail-stats"><GradientPanel><span>AMOUNT AT RISK</span><strong>{money(flashbackAmountNumber)}</strong></GradientPanel><GradientPanel><span>REVEAL WINDOW</span><strong>{Number(flashbackRules?.duration_seconds || 30)}s</strong></GradientPanel><GradientPanel><span>MAX RETURN</span><strong>{money(flashbackAmountNumber * Number(flashbackRules?.max_return_multiplier || 3))}</strong></GradientPanel></div>
            <GradientPanel className="compound-panel"><p>The complete entry can be lost. The published table includes the entry in every return, and larger outcomes are rarer. There is no performance fee, and a sealed return cannot be ended early.</p>{flashbackAmountIssue && <p className="security-feedback" role="alert">{flashbackAmountIssue}</p>}<button className="primary-action" disabled={!flashbackAmountWithinLimits || !canStartSealedReturn || !flashbackSealedTermsAvailable} onClick={() => { setReviewError(""); setFlashbackReview(true); }}>Review sealed Flashback <ChevronRight /></button><button className="ghost-action" onClick={() => { setFlashbackType(null); setFlashbackDirectionChoice(null); }}>Choose another type</button></GradientPanel>
          </>}
          {flashbackType === "direction" && canStartDirection && <>
            <GradientPanel className="compound-panel">
              <h2>Flashback Direction</h2>
              <p>Make one 30-second price call. First choose a market, then whether you expect its USD reference price to finish higher or lower.</p>
              <div className="flashback-direction-steps">
                <section className="flashback-direction-step" aria-labelledby="direction-market-step">
                  <div><span>1</span><h3 id="direction-market-step" ref={flashbackMarketStepRef} tabIndex={-1}>Choose a market</h3></div>
                  {flashbackDirectionMarket
                    ? <div className="flashback-direction-summary"><b>{flashbackDirectionMarket}/USD selected</b><button type="button" className="ghost-action" onClick={() => { setFlashbackDirectionMarket(""); setFlashbackDirectionChoice(null); }}>Change market</button></div>
                    : <div className="segment-control" role="radiogroup" aria-label="Flashback Direction market" onKeyDown={handleBotChoiceKeyDown}>{directionMarkets.map((item, index) => <button type="button" role="radio" aria-checked={false} tabIndex={index === 0 ? 0 : -1} key={item.symbol} onClick={() => { setFlashbackDirectionMarket(item.symbol); setFlashbackDirectionChoice(null); }}>{item.symbol}/USD</button>)}</div>}
                </section>
                {flashbackDirectionMarket && <section className="flashback-direction-step" aria-labelledby="direction-call-step">
                  <div><span>2</span><h3 id="direction-call-step" ref={flashbackCallStepRef} tabIndex={-1}>Make your call</h3></div>
                  {flashbackDirectionChoice
                    ? <div className="flashback-direction-summary"><b>{flashbackDirectionChoice === "up" ? "Higher" : "Lower"} selected</b><button type="button" className="ghost-action" onClick={() => setFlashbackDirectionChoice(null)}>Change call</button></div>
                    : <><p>At the 30-second expiry, will {flashbackDirectionMarket}/USD be higher or lower than its entry price?</p>
                      <div className="segment-control direction-call-control" role="radiogroup" aria-label="Flashback Direction choice" onKeyDown={handleBotChoiceKeyDown}><button type="button" role="radio" aria-checked={false} tabIndex={0} className="" onClick={() => setFlashbackDirectionChoice("up")}><b>Higher</b><small>Price finishes above entry</small></button><button type="button" role="radio" aria-checked={false} tabIndex={-1} className="" onClick={() => setFlashbackDirectionChoice("down")}><b>Lower</b><small>Price finishes below entry</small></button></div></>}
                </section>}
                {flashbackDirectionMarket && flashbackDirectionChoice && <section className="flashback-direction-step" aria-labelledby="direction-entry-step">
                  <div><span>3</span><h3 id="direction-entry-step" ref={flashbackEntryStepRef} tabIndex={-1}>Set your entry</h3></div>
                  <label className="amount-field">ENTRY AMOUNT (USD)<div className="amount-input"><span>$</span><input type="text" inputMode="decimal" required aria-invalid={!flashbackAmountWithinLimits} aria-describedby="flashback-entry-help" value={flashbackAmount} onChange={(event) => setFlashbackAmount(event.target.value)} aria-label="Flashback Direction entry amount" /></div></label>
                  <small id="flashback-entry-help">Enter {money(flashbackMinEntry)}–{money(flashbackMaxEntry)} USD, within your available wallet balance.</small>
                  {flashbackAmountIssue && <p className="security-feedback" role="alert">{flashbackAmountIssue}</p>}
                </section>}
              </div>
              {flashbackDirectionMarket && flashbackDirectionChoice && <div className="fact-block"><span>WINDOW <b>{Number(flashbackDirection?.duration_seconds || 30)} SECONDS</b></span><span>CORRECT RETURN <b>{currentDirectionMultiplier.toFixed(2)}×</b></span><span>SETTLEMENT <b>KRAKEN USD MIDPOINT</b></span><span>TIE <b>FULL ENTRY RETURNED</b></span></div>}
            </GradientPanel>
            {flashbackDirectionMarket && flashbackDirectionChoice && <GradientPanel className="compound-panel"><p>Your market and direction are fixed at confirmation. The entry cannot be changed or ended early. There is no performance fee.</p>{currentDirectionMultiplier <= 0 && <p className="security-feedback" role="alert">No published Direction return is available for this entry amount.</p>}<button className="primary-action" disabled={!canConfirmFlashback} onClick={() => { setReviewError(""); setFlashbackReview(true); }}>Review Flashback Direction <ChevronRight /></button></GradientPanel>}
          </>}
        </>}
        {flashback?.state === "sealed" && directionContract && !flashbackInCreationFlow && <>
          <div className="detail-stats"><GradientPanel><span>MARKET / CALL</span><strong>{flashback.market}/USD · {String(flashback.direction || "").toUpperCase()}</strong></GradientPanel><GradientPanel><span>SETTLES IN</span><strong>{flashbackRemaining === 0 ? "FINALISING" : flashbackTimeLabel}</strong></GradientPanel><GradientPanel><span>ENTRY</span><strong>{money(Number(flashback.allocation_usd || 0))}</strong></GradientPanel></div>
          <GradientPanel className="compound-panel"><h2>Direction is active</h2><p>The entry reference was captured at confirmation. This live reference helps you follow the move; it is not the settlement quote, which is captured automatically at expiry.</p><div className="fact-block"><span>ENTRY PRICE <b>{formatMarketPrice(Number(flashback.entry_price || 0))}</b></span><span>CURRENT REFERENCE <b>{liveDirectionReference?.price !== undefined ? formatMarketPrice(Number(liveDirectionReference.price)) : "REFRESHING"}</b></span><span>MOVE <b className={liveDirectionReference?.move_percent === undefined ? undefined : liveDirectionReference.move_percent > 0 ? "up" : liveDirectionReference.move_percent < 0 ? "down" : undefined}>{liveDirectionReference?.move_percent === undefined ? "—" : `${liveDirectionReference.move_percent > 0 ? "+" : ""}${liveDirectionReference.move_percent.toFixed(3)}%`}</b></span><span>YOUR CALL <b className={liveDirectionReference?.call_status === "ahead" ? "up" : liveDirectionReference?.call_status === "behind" ? "down" : undefined}>{liveDirectionReference?.call_status === "ahead" ? "AHEAD" : liveDirectionReference?.call_status === "behind" ? "BEHIND" : liveDirectionReference?.call_status === "flat" ? "LEVEL" : "REFRESHING"}</b></span><span>PUBLISHED RETURN <b>{Number((flashback.payout_table as Record<string, unknown>)?.multiplier || 0).toFixed(2)}×</b></span><span>PRICE SOURCE <b>{liveDirectionReference?.source || flashback.entry_source || "KRAKEN"}</b></span></div></GradientPanel>
        </>}
        {flashback?.state === "sealed" && !directionContract && !flashbackInCreationFlow && <>
          <div className="detail-stats">
            <GradientPanel><span>ENTRY</span><strong>{money(Number(flashback.allocation_usd || 0))}</strong></GradientPanel>
            <GradientPanel><span>REVEAL WINDOW</span><strong>{sealedReturn && flashbackRemaining === 0 ? "FINALISING" : flashbackTimeLabel}</strong></GradientPanel>
            <GradientPanel><span>STATUS</span><strong>SEALED</strong></GradientPanel>
          </div>
          <GradientPanel className="compound-panel">
            <h2>{sealedReturn ? "Return is sealed" : "Earlier session"}</h2>
            <p>{sealedReturn ? "The return table and entry are committed. The future external entropy source is used only after the reveal window ends, and TradeMemo reveals the result automatically at expiry." : "This session was created before the current sealed-return product. It will complete at its scheduled reveal time; early settlement is no longer available."}</p>
            {sealedReturn ? <div className="fact-block">
              <span>COMMITMENT <b>{String(flashback.commitment || "").slice(0, 16)}…</b></span>
              <span>MAX RETURN <b>{Number(flashbackRules?.max_return_multiplier || 3).toFixed(2)}×</b></span>
              {flashbackTableSummary(Array.isArray(flashback.payout_table) ? flashback.payout_table : []).map(([label, value]) => <span key={label}><b>{label}</b><b>{value}</b></span>)}
            </div> : <div className="fact-block"><span>COMMITMENT <b>{String(flashback.commitment || "").slice(0, 16)}…</b></span><span>STATUS <b>HISTORICAL TERMS</b></span></div>}
          </GradientPanel>
        </>}
        {flashback?.state === "ready_to_reveal" && !flashbackInCreationFlow && <>
          <GradientPanel className="compound-panel">
            <h2>Finalising your result</h2>
            <p>The reveal window has closed. TradeMemo is automatically applying the committed result.</p>
            <div className="fact-block"><span>ENTRY <b>{money(Number(flashback.allocation_usd || 0))}</b></span><span>COMMITMENT <b>{String(flashback.commitment || "").slice(0, 16)}…</b></span></div>
          </GradientPanel>
        </>}
        {flashback?.state === "revealed" && !flashbackInCreationFlow && <>
          {directionContract ? <>
            <div className="detail-stats"><GradientPanel><span>MARKET / CALL</span><strong>{flashback.market}/USD · {String(flashback.direction || "").toUpperCase()}</strong></GradientPanel><GradientPanel><span>RETURNED</span><strong>{money(directionReturnAmount)}</strong></GradientPanel><GradientPanel><span>NET CHANGE</span><strong className={directionNetChange >= 0 ? "up" : "down"}>{money(directionNetChange)}</strong></GradientPanel></div>
            <GradientPanel className="compound-panel flashback-reveal"><h2>Flashback Direction settled</h2><div className="fact-block"><span>ENTRY AMOUNT <b>{money(directionEntryAmount)}</b></span><span>ENTRY PRICE <b>{Number(flashback.entry_price || 0).toFixed(8)}</b></span><span>SETTLEMENT PRICE <b>{Number(flashback.exit_price || 0).toFixed(8)}</b></span><span>OUTCOME <b>{flashback.close_reason === "tie_refund" ? "TIE · ENTRY RETURNED" : flashback.close_reason === "reference_unavailable_refund" ? "REFERENCE UNAVAILABLE · ENTRY RETURNED" : directionNetChange > 0 ? "CORRECT" : "INCORRECT"}</b></span><span>RETURN <b>{directionPayoutMultiplier.toFixed(2)}×</b></span><span>REFERENCE <b>{flashback.exit_source || "KRAKEN"}</b></span><span>FEE <b>$0.00</b></span></div><button className="small-action" onClick={beginNewFlashbackSession}>Choose another contract <Plus /></button></GradientPanel>
          </> : sealedReturn ? <>
            <div className="detail-stats">
              <GradientPanel><span>OUTCOME</span><strong>{sealedEntropyRefund ? flashbackSettlement.outcome : Number(flashback.payout_multiplier || 0) === 0 ? "FULL LOSS" : `${Number(flashback.payout_multiplier || 0).toFixed(2)}×`}</strong></GradientPanel>
              <GradientPanel><span>RETURNED</span><strong>{money(Number(flashback.return_usd || 0))}</strong></GradientPanel>
              <GradientPanel><span>NET CHANGE</span><strong className={Number(flashback.user_net_usd || 0) >= 0 ? "up" : "down"}>{money(Number(flashback.user_net_usd || 0))}</strong></GradientPanel>
            </div>
            <GradientPanel className="compound-panel flashback-reveal">
              <h2>Flashback revealed</h2>
              <div className="fact-block">
                <span>ENTRY <b>{money(Number(flashback.allocation_usd || 0))}</b></span>
                <span>{sealedEntropyRefund ? "SETTLEMENT" : "RETURN"} <b>{sealedEntropyRefund ? flashbackSettlement.settlement : `${Number(flashback.payout_multiplier || 0).toFixed(2)}×`}</b></span>
                <span>FEE <b>$0.00</b></span>
                <span>ENTROPY SOURCE <b>{flashback.market || "—"}/USD · {flashback.exit_source || "—"}</b></span>
                <span>VERIFY HASH <b>{String(flashback.entropy_hash || "").slice(0, 16)}…</b></span>
                <span>COMMITMENT <b>{String(flashback.commitment || "").slice(0, 16)}…</b></span>
              </div>
              <p>{sealedEntropyRefund ? flashbackSettlement.explanation : "The revealed nonce, commitment, and external entropy hash preserve the sealed rules for this session."}</p>
              <button className="small-action" onClick={beginNewFlashbackSession}>Choose another contract <Plus /></button>
            </GradientPanel>
          </> : <>
            <div className="detail-stats">
              <GradientPanel><span>ENTRY</span><strong>{money(Number(flashback.allocation_usd || 0))}</strong></GradientPanel>
              <GradientPanel><span>NET CHANGE</span><strong className={Number(flashback.user_net_usd || 0) >= 0 ? "up" : "down"}>{money(Number(flashback.user_net_usd || 0))}</strong></GradientPanel>
              <GradientPanel><span>STATUS</span><strong>SETTLED</strong></GradientPanel>
            </div>
            <GradientPanel className="compound-panel">
              <h2>Earlier Flashback session</h2>
              <div className="fact-block">
                <span>COMMITMENT <b>{String(flashback.commitment || "").slice(0, 16)}…</b></span>
                <span>STATUS <b>HISTORICAL TERMS</b></span>
              </div>
              <p>This session was settled under earlier terms. Its original record remains available in account activity.</p>
              <button className="small-action" onClick={beginNewFlashbackSession}>Choose another contract <Plus /></button>
            </GradientPanel>
          </>}
        </>}
        {recentFlashbackSessions.length > 0 && <GradientPanel className="compound-panel">
          <h2>Recent Directions</h2>
          <p>Read-only settlement records from this account.</p>
          <div className="flashback-history-list">
            {recentFlashbackSessions.map((session) => <button type="button" key={session.id} onClick={() => { setSelectedFlashbackId(session.id || null); setFlashbackNewSession(false); setFlashbackType(null); }}>
              <span><b>{session.market}/USD · {String(session.direction || "").toUpperCase()}</b><small>{session.close_reason === "tie_refund" ? "Tie · entry returned" : session.close_reason === "reference_unavailable_refund" ? "Reference unavailable · entry returned" : Number(session.user_net_usd || 0) > 0 ? "Correct" : "Incorrect"}</small></span>
              <strong className={Number(session.user_net_usd || 0) >= 0 ? "up" : "down"}>{money(Number(session.user_net_usd || 0))}</strong>
            </button>)}
          </div>
        </GradientPanel>}
        {(customerWebSettlement || (flashbackInCreationFlow && flashbackType === "direction")) && <GradientPanel className="compound-panel"><h2>Flashback settlement</h2><p>The entry price and settlement price comes from Kraken.</p></GradientPanel>}
        {flashbackReview && <AccessibleDialog label={flashbackType === "direction" ? "Review Flashback Direction" : "Review Flashback"} onClose={() => setFlashbackReview(false)} dismissible={!isActionPending(flashbackType === "direction" ? "flashback:direction:start" : "flashback:start")}>
          <h2>{flashbackType === "direction" ? "Confirm Flashback Direction?" : "Start a sealed Flashback?"}</h2>
          {flashbackType === "direction" ? <><p>TradeMemo will lock {money(flashbackAmountNumber)} on {flashbackDirectionMarket}/USD · {String(flashbackDirectionChoice || "").toUpperCase()} for 30 seconds. A correct direction returns {money(flashbackAmountNumber * currentDirectionMultiplier)} ({currentDirectionMultiplier.toFixed(2)}×); an incorrect direction loses the full entry. An exact tie returns the full entry. Settlement uses the Kraken USD midpoint. There is no performance fee.</p><div className="fact-block"><span>AVAILABLE AFTER <b>{money(Math.max(0, data.wallet.available - flashbackAmountNumber))}</b></span><span>AMOUNT AT RISK <b>{money(flashbackAmountNumber)}</b></span><span>SETTLEMENT <b>AUTOMATIC</b></span></div></> : <><p>TradeMemo will lock {money(flashbackAmountNumber)} for {Number(flashbackRules?.duration_seconds || 30)} seconds and commit the published return table before the result is sealed. Your entire entry is at risk; the highest total return is {money(flashbackAmountNumber * Number(flashbackRules?.max_return_multiplier || 3))}. There is no performance fee.</p><div className="fact-block"><span>AVAILABLE AFTER <b>{money(Math.max(0, data.wallet.available - flashbackAmountNumber))}</b></span><span>AMOUNT AT RISK <b>{money(flashbackAmountNumber)}</b></span><span>RESULT <b>SEALED</b></span></div></>}
          {!flashbackTypeAvailable && <p className="security-feedback" role="alert">{flashbackTypeUnavailableMessage}</p>}
          {!flashbackAmountWithinLimits && <p className="security-feedback" role="alert">{flashbackAmountIssue}</p>}
          {flashbackType === "sealed" && !flashbackSealedTermsAvailable && <p className="security-feedback" role="alert">Published return terms are not available for this entry amount.</p>}
          {flashbackType === "direction" && currentDirectionMultiplier <= 0 && <p className="security-feedback" role="alert">No published Direction return is available for this entry amount.</p>}
          {reviewError && <p className="security-feedback" role="alert">{reviewError}</p>}
          <button className="primary-action" disabled={isActionPending(flashbackType === "direction" ? "flashback:direction:start" : "flashback:start") || !canConfirmFlashback} aria-busy={isActionPending(flashbackType === "direction" ? "flashback:direction:start" : "flashback:start")} onClick={() => void (flashbackType === "direction" ? startFlashbackDirection() : startFlashback())}>{isActionPending(flashbackType === "direction" ? "flashback:direction:start" : "flashback:start") ? "Starting…" : flashbackType === "direction" ? "Confirm Flashback Direction" : "Start sealed Flashback"} <StateIcon name="check" /></button>
          <button className="ghost-action" disabled={isActionPending(flashbackType === "direction" ? "flashback:direction:start" : "flashback:start")} onClick={() => setFlashbackReview(false)}>Go back</button>
        </AccessibleDialog>}
      </div>
      </DeskLocalized>
    );
  if (view === "research" && !flashbackOnly && (data.user.is_admin || researchFeature === "prediction"))
    return (
      <DeskLocalized>
        <TradingResearchWorkspace feature={researchFeature} onBack={() => setView("fleet")}
          request={request} environment={requestEnvironment} />
      </DeskLocalized>
    );
  if (view === "create")
    return (
      <DeskLocalized>
      <div className="bot-flow">
        <button
          className="back-action"
          onClick={() => {
            setReview(false);
            setCompoundFeedback(null);
            setView("fleet");
          }}
        >
          <StateIcon name="arrow-left" /> Fleet overview
        </button>
        <div className="flow-kicker">
          <span className="eyebrow">NEW AUTOMATION</span>
          <h2>Choose a product</h2>
          <p>
            "Each account can operate one bot per strategy."
          </p>
        </div>
        <div className="product-grid">
          <BotProductCard
            name="Memecoin"
            description="Automated crypto strategy"
            selected={product === "memecoin"}
            onClick={() => setProduct("memecoin")}
          />
          <BotProductCard
            name="Synthetic Indices"
            description="Automated synthetic index strategy"
            selected={product === "synthetic"}
            onClick={() => setProduct("synthetic")}
          />
          <BotProductCard
            name="Cross-Venue Arbitrage"
            description="CEX–DEX spread scanner · 1:1 cycles"
            selected={product === "arbitrage"}
            onClick={() => {
              setProduct("arbitrage");
              setInitialCompoundPercent(0);
              setArbitrageDisclosureAcknowledged(false);
            }}
          />
          {!flashbackOnly && data.user.is_admin && <BotProductCard name="Crypto Copy Trading" description="Fund a Crypto Radar strategy"
            selected={product === "copytrading"} onClick={() => { setProduct("copytrading"); setAmount("40"); setInitialCompoundPercent(0); }} />}
          {!flashbackOnly && data.environment === "mainnet" && <BotProductCard name="Polytrading" description="Fund a prediction trader strategy"
            selected={product === "prediction"} onClick={() => { setProduct("prediction"); setAmount("40"); setInitialCompoundPercent(0); }} />}
        </div>
        <div className="amount-input">
          <span>$</span>
          <input
            value={amount}
            onChange={(event) =>
              setAmount(event.target.value.replace(/[^0-9.]/g, ""))
            }
            inputMode="decimal"
            aria-label="Allocation amount"
          />
        </div>
        <div className="available-line">
          <span>AVAILABLE TO ALLOCATE</span>
          <strong>{money(totalBotFundingAvailable)}</strong>
        </div>
        <p className="minimum-hint">
          Minimum allocation is ${minimumAllocation.toFixed(2)}. Includes wallet balance and eligible bot bonus.
        </p>
        {botBonusAvailable > 0 && <>
          <p className="minimum-hint">
            Unused start bonus expires after 24 hours. Allocating it within that window starts a fresh 24-hour window.
          </p>
        </>}
        <fieldset className="initial-compound-choice">
          <legend>Profit handling</legend>
          <p>Choose where net realized profit goes after high-water-mark fees. You can change this later.</p>
          <div className="initial-compound-options" role="radiogroup" aria-label="Initial profit handling" onKeyDown={handleBotChoiceKeyDown}>
            {[
              [0, "Release gains", "Net profit returns to your available balance."],
              [50, "Split gains", "Half returns to your balance; half stays in bot capital."],
              [100, "Recompound gains", "Net profit stays in the bot as capital."],
            ].map(([percent, title, description]) => (
              <button key={percent} type="button" role="radio" aria-checked={initialCompoundPercent === percent} tabIndex={initialCompoundPercent === percent ? 0 : -1} className={initialCompoundPercent === percent ? "active" : ""} onClick={() => {
                const selectedPercent = percent as number;
                setInitialCompoundPercent(selectedPercent);
                setCompoundFeedback({
                  context: "create",
                  product,
                  percent: selectedPercent,
                });
              }}>
                <strong>{percent}% · {title}</strong><small>{description}</small>
              </button>
            ))}
          </div>
        </fieldset>
        {compoundFeedback?.context === "create" && (
          <CompoundSelectionDialog
            product={compoundFeedback.product}
            percent={compoundFeedback.percent}
            onClose={() => setCompoundFeedback(null)}
          />
        )}
        <button
          className="primary-action"
          disabled={
            Number(amount) < minimumAllocation || Number(amount) > totalBotFundingAvailable
          }
          onClick={() => { setReviewError(""); setSyntheticRiskAcknowledged(false); setMemecoinRiskAcknowledged(false); setReview(true); }}
        >
          Review allocation <ChevronRight />
        </button>
        {review && (
          <AccessibleDialog
            label={product === "synthetic" ? "Review Synthetic allocation" : product === "arbitrage" ? "Review Cross-Venue Arbitrage" : "Confirm allocation"}
            onClose={() => setReview(false)}
            className={product === "synthetic" ? "synthetic-auto-review-modal" : ""}
            dismissible={product !== "arbitrage" && !isActionPending("bot:create")}
          >
              {product === "synthetic" ? (
                <div className="synthetic-review-heading">
                  <div>
                    <h2>Review Synthetic allocation</h2>
                    <p>{data.environment === "mainnet" ? "Automatic execution starts after this allocation is created." : "Automatic execution becomes available when this allocation is active."}</p>
                  </div>
                  <button
                    type="button"
                    className="modal-close"
                    aria-label="Close Synthetic allocation review"
                    disabled={isActionPending("bot:create")}
                    onClick={() => setReview(false)}
                  >
                    <X />
                  </button>
                </div>
              ) : product === "arbitrage" ? (
                <div className="synthetic-review-heading">
                  <div>
                    <h2>Review Cross-Venue Arbitrage</h2>
                    <p>Cross-Venue Arbitrage · joins the next shared daily market opportunity.</p>
                  </div>
                  <button
                    type="button"
                    className="modal-close"
                    aria-label="Close Arbitrage review"
                    disabled={isActionPending("bot:create")}
                    onClick={() => setReview(false)}
                  >
                    <X />
                  </button>
                </div>
              ) : (
                <>
                  <span className="eyebrow">FINAL REVIEW</span>
                  <h2>Confirm allocation</h2>
                </>
              )}
              <div className="fact-block">
                <span>
                  PRODUCT <b>{productLabel}</b>
                </span>
                <span>
                  ALLOCATION <b>{money(Number(amount))}</b>
                </span>
                <span>
                  AVAILABLE AFTER{" "}
                  <b>
                    {money(Math.max(0, walletBalanceAvailable - Math.max(0, Number(amount) - botBonusAvailable)))}
                  </b>
                </span>
                {product !== "copytrading" && product !== "prediction" && <span>COMPOUNDING <b>{initialCompoundPercent}%</b></span>}
                {product === "memecoin" && <span>AUTO EXECUTION <b>ON AFTER CREATION</b></span>}
                {product === "memecoin" && <span>TRADING CAPACITY <b>100% OF ALLOCATION, INCLUDING TOP-UPS</b></span>}
                {product === "memecoin" && <span>TRENCH MODE <b>ON · CORE TOKENS INCLUDED</b></span>}
                {product === "synthetic" && <span>AUTO EXECUTION <b>{data.environment === "mainnet" ? "ON AFTER CREATION" : "MAINNET ACCESS REQUIRED"}</b></span>}
                {product === "arbitrage" && <span>EXECUTION <b>100% ALLOCATION · 1:1</b></span>}
                {product === "arbitrage" && <span>SETTLEMENT <b>TRADEMEMO WALLET + BOT BALANCE</b></span>}
              </div>
              {(product === "copytrading" || product === "prediction") && (
                <p>Each cash allocation and top-up remains committed for 30 days from funding. Closing stops new trades; each amount returns after its own 30-day period.</p>
              )}
              {product === "memecoin" && <>
                <p>Future top-ups are included automatically.</p>
                <label className="toggle-row">
                  <span>I understand and accept the Memecoin Auto and Trench Mode risks, including automated trading with my full allocation and the possibility of rapid losses.</span>
                  <input type="checkbox" checked={memecoinRiskAcknowledged} disabled={isActionPending("bot:create")} onChange={(event) => setMemecoinRiskAcknowledged(event.target.checked)} />
                  <i aria-hidden="true" />
                </label>
              </>}
              {product === "synthetic" && data.environment === "mainnet" && <label className="toggle-row">
                <span>Synthetic uses TradeMemo index references and settles within TradeMemo; no external exchange order is placed. Auto allocates 100% of your bot&apos;s funded balance as 1:1 margin per position, keeping position sizing straightforward and free from leverage amplification.</span>
                <input type="checkbox" checked={syntheticRiskAcknowledged} disabled={isActionPending("bot:create")} onChange={(event) => setSyntheticRiskAcknowledged(event.target.checked)} />
                <i aria-hidden="true" />
              </label>}
              {product === "synthetic" && data.environment === "mainnet" && <p>Future Synthetic top-ups are also available to Auto.</p>}
              {product === "arbitrage" && <>
                <p>Active execution · 1:1 allocation · settled net results update TradeMemo wallet and bot balances. Trading fees, MEV protection, slippage, and gas are estimates.</p>
                <label className="toggle-row">
                  <span>I understand.</span>
                  <input type="checkbox" checked={arbitrageDisclosureAcknowledged} disabled={isActionPending("bot:create")} onChange={(event) => setArbitrageDisclosureAcknowledged(event.target.checked)} />
                  <i aria-hidden="true" />
                </label>
              </>}
              {reviewError && <p className="security-feedback" role="alert">{reviewError}</p>}
              <button
                className="primary-action"
                disabled={isActionPending("bot:create") || (product === "synthetic" && data.environment === "mainnet" && !syntheticRiskAcknowledged) || (product === "memecoin" && !memecoinRiskAcknowledged) || (product === "arbitrage" && !arbitrageDisclosureAcknowledged)}
                aria-busy={isActionPending("bot:create")}
                onClick={async () => {
                  const created = await run("/v1/bots", {
                    product,
                    amount: Number(amount),
                    compound_percent: initialCompoundPercent,
                    ...(product === "memecoin" ? { live_risk_acknowledged: memecoinRiskAcknowledged } : {}),
                    ...(product === "synthetic" && data.environment === "mainnet" ? { live_risk_acknowledged: syntheticRiskAcknowledged } : {}),
                    ...(product === "arbitrage" ? { arbitrage_disclosure_acknowledged: arbitrageDisclosureAcknowledged } : {}),
                  });
                  if (created) {
                    setReview(false);
                    setCompoundFeedback(null);
                    if (product === "copytrading" || product === "prediction") {
                      setResearchFeature(product === "copytrading" ? "copy" : "prediction");
                      setView("research");
                    } else setView("fleet");
                  }
                }}
              >
                {isActionPending("bot:create")
                  ? `Creating ${productLabel} automation…`
                  : product === "synthetic"
                    ? data.environment === "mainnet" ? "Create Synthetic Auto" : "Create Synthetic bot"
                    : product === "arbitrage" ? "Create strategy" : "Create automation"} <Zap />
              </button>
              <button className="ghost-action" disabled={isActionPending("bot:create")} onClick={() => setReview(false)}>
                Go back
              </button>
          </AccessibleDialog>
        )}
      </div>
      </DeskLocalized>
    );
    if (view === "detail" && selected) {
      const paused = selected.state === "paused";
      const awaitingAuthorization = selected.product === "memecoin" && selected.state === "awaiting_authorization";
      const isClosing = selected.state === "closing";
      const isTimedCopyProduct = selected.product === "copytrading" || selected.product === "prediction";
      const topUpAmount = Number(amount);
      const availableBalance = Number.isFinite(data.wallet.available) ? Math.max(0, data.wallet.available) : 0;
      const configuredMinimum = Number(data.min_bot_investment_usd);
      const minimumTopUp = Number.isFinite(configuredMinimum) && configuredMinimum > 0 ? configuredMinimum : 20;
      const currentArbitrageSnapshot = String(arbitrageSnapshot?.bot?.id ?? "") === String(selected.id) ? arbitrageSnapshot : null;
      const arbitrageDaily = currentArbitrageSnapshot?.daily;
      const arbitrageMarkets = currentArbitrageSnapshot?.markets || [];
      const arbitrageVenueNames = [...new Set(arbitrageMarkets.map((market) => market.dex_venue).filter((venue): venue is string => Boolean(venue)))];
      const arbitragePositions = currentArbitrageSnapshot?.positions || [];
      const activeArbitragePosition = arbitragePositions.find((position) => position.status === "open");
      const activeLifecycle = activeArbitragePosition?.lifecycle;
      const activeDurationValue = Number(
        activeArbitragePosition?.cycle_duration_seconds
        || activeArbitragePosition?.close_after_seconds
        || 30,
      );
      const activeCycleDuration = Number.isFinite(activeDurationValue) && activeDurationValue > 0
        ? Math.round(activeDurationValue)
        : 30;
      const activeCexVenue = activeArbitragePosition?.route_hops?.find((hop) => hop.leg === 1)?.venue
        || activeArbitragePosition?.route_path?.[0]
        || "CEX";
      const activeDexVenue = activeArbitragePosition?.route_hops?.find((hop) => hop.leg === 2)?.venue
        || activeArbitragePosition?.route_path?.[1]
        || "DEX";
      const activeHedgeVenue = activeArbitragePosition?.route_hops?.find((hop) => hop.leg === 3)?.venue
        || activeArbitragePosition?.route_path?.[2]
        || "Funding Hedge";
      const snapshotTime = Number(currentArbitrageSnapshot?.updated_at || 0);
      const projectedElapsed = activeLifecycle && snapshotTime > 0
        ? Number(activeLifecycle.elapsed_seconds || 0) + Math.max(0, Math.floor(arbitrageClock / 1_000 - snapshotTime))
        : activeArbitragePosition?.opened_at
          ? Math.floor(arbitrageClock / 1_000) - Number(activeArbitragePosition.opened_at)
          : 0;
      const elapsedCycleSeconds = Math.max(0, Math.min(
        activeCycleDuration,
        projectedElapsed,
      ));
      const arbitrageAgents = currentArbitrageSnapshot?.agents || [];
      const arbitrageHasFreshQuote = arbitrageMarkets.some((market) => market.fresh === true);
      const arbitrageHasUsableQuote = arbitrageMarkets.some((market) => market.usable === true);
      const arbitrageStatus = arbitrageSnapshotUnavailableBotId === String(selected.id)
        ? "Updating market feed"
        : !currentArbitrageSnapshot
          ? "Connecting"
          : arbitrageHasFreshQuote
            ? "Quotes live"
            : arbitrageHasUsableQuote
              ? "Recent quotes"
              : "Updating market feed";
    return (
      <DeskLocalized>
      <div className={`bot-detail${selected.product === "copytrading" || selected.product === "prediction" ? " copy-strategy-detail" : ""}`}>
        <button className="back-action" onClick={() => { setCompoundFeedback(null); setView("fleet"); }}>
          <StateIcon name="arrow-left" /> Fleet overview
        </button>
        <GradientPanel className="detail-hero">
          <div>
            <span className="eyebrow">{selected.product === "arbitrage" ? "CROSS-VENUE ARBITRAGE" : "BOT"}</span>
            <h2>{selectedBotLabel}</h2>
            <span className={`status-chip ${paused || awaitingAuthorization || isClosing ? "paused" : "running"}`}>
              <i />
              {isClosing ? "closing protected positions" : awaitingAuthorization ? "activation pending" : paused ? "paused" : "active"}
            </span>
          </div>
        </GradientPanel>
        <div className="detail-stats">
          <GradientPanel>
            <span>ALLOCATION</span>
            <strong>{money(selected.capital_usd)}</strong>
          </GradientPanel>
          <GradientPanel>
            <span>PROFIT HANDLING</span>
            <strong>{selected.compound_percent}%</strong>
          </GradientPanel>
          <GradientPanel>
            <span>HIGH-WATER MARK</span>
            <strong>{money(Number(selected.hwm_usd ?? selected.capital_usd))}</strong>
          </GradientPanel>
        </div>
        {isClosing && isTimedCopyProduct && Number(selected.allocation_release_ready || 0) === 1 && Number(selected.allocation_locked_usd || 0) > 0 && (
          <GradientPanel className="compound-panel">
            <span>REMAINING ALLOCATION</span>
            <strong>{money(Number(selected.allocation_locked_usd || 0))}</strong>
            <p>
              {selected.next_allocation_release_at
                ? `Next return: ${new Date(Number(selected.next_allocation_release_at) * 1_000).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC.`
                : "Remaining funds will return after their release dates."}
            </p>
          </GradientPanel>
        )}
        {selected.product === "memecoin" && (
          <GradientPanel className="compound-panel memecoin-market-panel">
            <span className="eyebrow">LIVE MARKET CHART</span>
            <div className="segment-control" role="radiogroup" aria-label="Live Memecoin market" onKeyDown={handleBotChoiceKeyDown}>
              {MEMECOIN_CORE_ASSETS.map((symbol) => (
                <button type="button" role="radio" aria-checked={memecoinMarket === symbol} tabIndex={memecoinMarket === symbol ? 0 : -1} className={memecoinMarket === symbol ? "active" : ""} key={symbol} aria-label={memecoinMarketLabel(symbol)} onClick={() => setMemecoinMarket(symbol)}><span className="memecoin-choice-label"><MemecoinMark symbol={symbol} />{memecoinMarketLabel(symbol)}</span></button>
              ))}
            </div>
            <MarketChart points={currentMemecoinMarketSnapshot.points || []} ohlcCandles={currentMemecoinMarketSnapshot.candles} market={`${memecoinMarketLabel(memecoinMarket)} / USDT`} sourceLabel={currentMemecoinMarketSnapshot.latest?.source === "kraken" || currentMemecoinMarketSnapshot.latest?.source === "kraken_rest" ? "Kraken 1-minute" : "1-minute"} />
            {(currentMemecoinBotSnapshot.positions || []).length > 0 && (
              <div className="support-ticket-list">
                {(currentMemecoinBotSnapshot.positions || []).slice(0, 5).map((position) => {
                  const identity = memecoinPositionIdentity(position.symbol);
                  const entryType = position.execution_type === "automatic" || String(position.idempotency_key || "").startsWith("strategy:")
                    ? "automatic"
                    : "manual";
                  const mark = Number(position.mark_price);
                  const livePnl = Number(position.unrealized_pnl);
                  const hasLiveMark = position.status === "open" && Number.isFinite(mark) && mark > 0 && Number.isFinite(livePnl);
                  const livePnlPercent = hasLiveMark ? percentageFromMargin(livePnl, Number(position.margin_usd)) : 0;
                  const settlementRun = position.status === "open"
                    ? undefined
                    : data.engine.find((run) => run.event_key === `memecoin-close:${position.id}`);
                  return <div className="activity-row" key={position.id}>
                    <div className="activity-info">
                      <strong title={identity.title}><MemecoinMark symbol={position.symbol} compact logoUrl={identity.logoUrl} />{identity.label} · {position.direction.toUpperCase()} · {entryType} · {formatCustomerState(position.status)}</strong>
                      {position.status === "open"
                        ? <><small>{entryType === "automatic" ? "Auto-managed" : "Manual order"} · Margin {money(position.margin_usd)} · Entry {formatMarketPrice(position.entry_price)}{entryType === "automatic" && position.stop_loss_price && position.take_profit_price ? ` · Stop ${formatMarketPrice(position.stop_loss_price)} · Target ${formatMarketPrice(position.take_profit_price)}` : ""}</small><small className="memecoin-live-position">{hasLiveMark ? <><span>Mark {formatMarketPrice(mark)}</span><span>Live P&amp;L <b className={livePnl >= 0 ? "up" : "down"}>{livePnl >= 0 ? "+" : ""}{money(livePnl)} ({percentageLabel(livePnlPercent)})</b></span>{position.take_profit_price && <span className="memecoin-target-distance">{remainingTargetLabel(mark, Number(position.take_profit_price), position.direction)}</span>}{position.stop_loss_price && <span className="memecoin-stop-distance">{remainingStopLabel(mark, Number(position.stop_loss_price), position.direction)}</span>}</> : <span>Live reference awaiting a current executable price</span>}</small></>
                        : <>
                          <small>{entryType === "automatic" ? "Auto exit" : "Manual exit"} · Margin {money(position.margin_usd)} · P&amp;L <b className={Number(position.realized_pnl || 0) >= 0 ? "up" : "down"}>{Number(position.realized_pnl || 0) >= 0 ? "+" : ""}{money(Number(position.realized_pnl || 0))}</b>{position.close_reason ? ` · ${formatSettlementExitReason(position.close_reason, Number(position.realized_pnl || 0))}` : ""}</small>
                          {settlementRun && <small>Performance fee {money(Number(settlementRun.fee_usd || 0))}</small>}
                        </>}
                    </div>
                    {position.status === "open" && <button className="small-action" disabled={isActionPending(`memecoin-position:${position.id}:close`)} aria-busy={isActionPending(`memecoin-position:${position.id}:close`)} title={`Close this ${identity.label} position at the next executable market price`} aria-label={`Close ${identity.label} ${position.direction} position`} onClick={() => void run(`/v1/memecoin/positions/${position.id}/close`, {})}>{isActionPending(`memecoin-position:${position.id}:close`) ? "Closing…" : "Close position"} <X /></button>}
                  </div>;
                })}
              </div>
            )}
            </GradientPanel>
          )}
          {selected.product === "memecoin" && (
            <ProductPnlSummary product="Memecoin" summary={data.memecoin?.pnl_summary} />
          )}
          {selected.product === "memecoin" && (
            <GradientPanel className="compound-panel memecoin-intelligence-panel">
              <div className="synthetic-bot-chart-heading">
                <div className="synthetic-bot-chart-title-region">
                  <span className="eyebrow">MEMECOIN</span>
                  <h3>Intelligence</h3>
                </div>
              </div>
              {memecoinIntelligence ? (
                <>
                  <div className="detail-stats">
                    <GradientPanel><span>LAST QUOTE</span><strong>{memecoinIntelligence.health?.latest_tick_at ? new Date(Number(memecoinIntelligence.health.latest_tick_at) * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Awaiting"}</strong></GradientPanel>
                    <GradientPanel><span>TRENCH ELIGIBLE</span><strong>{Number(memecoinIntelligence.health?.trench_eligible || memecoinIntelligence.trench_eligible?.length || 0)}</strong></GradientPanel>
                    <GradientPanel><span>TRENCH PENDING</span><strong>{Number(memecoinIntelligence.health?.trench_pending || memecoinIntelligence.trench_pending?.length || 0)}</strong></GradientPanel>
                    {typeof memecoinSettledNet === "number" && Number.isFinite(memecoinSettledNet) && <GradientPanel><span>SETTLED NET</span><strong>{money(memecoinSettledNet)}</strong></GradientPanel>}
                  </div>
                  <div className="support-ticket-list">
                    <div className="activity-row"><div className="activity-info"><strong>Trench watchlist</strong><small>Eligible markets are shown by approved product name; pending rows are not entry instructions.</small></div></div>
                    {visibleTrenchMarketRows(memecoinIntelligence.trench_eligible, memecoinIntelligence.trench_pending).map((item, index) => {
                      const label = memecoinWatchlistLabel(item);
                      const logoUrl = item.logo_url;
                      const price = Number(item.price_usd);
                      const change = Number(item.price_change_24h);
                      const age = Number(item.pair_created_at);
                      const ageLabel = Number.isFinite(age) && age > 0 ? `${Math.max(0, Math.floor((Date.now() / 1000 - age) / 3600))}h` : "—";
                      return <div className="activity-row memecoin-watchlist-row" key={`${item.market_id || item.symbol || "market"}-${index}`}>
                        <MemecoinMark symbol={String(item.symbol || "")} compact logoUrl={logoUrl} allowCoreLogo={false} />
                        <div className="activity-info"><strong>{label ? `${label} · ` : ""}{item.status} <span className="memecoin-venue-badge">{String(item.dex_id || "DEX").toLowerCase()}</span></strong><small>{item.chain_label || ""} · {ageLabel}{Number.isFinite(Number(item.display_liquidity_usd)) ? ` · Liquidity ${money(Number(item.display_liquidity_usd))}` : ""}{customerSafeMessage(item.reason) ? ` · ${customerSafeMessage(item.reason)}` : ""}</small></div>
                        <div className="memecoin-watchlist-quote">{Number.isFinite(price) && price > 0 && <strong>${price < 0.01 ? price.toFixed(8) : price.toFixed(5)}</strong>}{Number.isFinite(change) && <small className={change >= 0 ? "up" : "down"}>{change >= 0 ? "+" : ""}{change.toFixed(2)}%</small>}</div>
                      </div>;
                    })}
                    {!(memecoinIntelligence.trench_eligible?.length || memecoinIntelligence.trench_pending?.length) && <div className="activity-row"><div className="activity-info"><small>No Trench candidates are currently ready.</small></div></div>}
                  </div>
                  <div className="support-ticket-list memecoin-state-list">
                    <div className="activity-row"><div className="activity-info"><strong>Current strategy state</strong><small>Qualified appears only during final entry checks. Completed trades remain in the trade history.</small></div></div>
                    {currentMemecoinDecisionStates.map((decision, index) => {
                      const rawAction = String(decision.decision || "").toLowerCase();
                      const state = rawAction === "opened" ? "Open" : rawAction === "candidate" ? "Qualified" : rawAction === "hold" || decision.kind === "strategy_rejected" ? "Held" : "Reviewed";
                      const label = decision.symbol ? memecoinMarketLabel(decision.symbol) : "Memecoin strategy";
                      const reason = decision.reason || (state === "Held" ? "Required conditions were not met." : "State recorded by the strategy engine.");
                      return <div className="activity-row" key={`${decision.symbol || "strategy"}-${index}`}><div className="activity-info"><strong>{label} · {state}</strong><small>{reason}{decision.direction ? ` · ${decision.direction.toUpperCase()}` : ""}</small></div></div>;
                    })}
                    {!currentMemecoinDecisionStates.length && <div className="activity-row"><div className="activity-info"><small>No current strategy states are available yet.</small></div></div>}
                  </div>
                  <div className="support-ticket-list">
                    <div className="activity-row"><div className="activity-info"><strong>Market review</strong><small>Past results are not forecasts.</small></div></div>
                    {(memecoinIntelligence.arena || []).slice(0, 5).map((entry, index) => <div className="activity-row" key={`${entry.alias || "review"}-${index}`}><div className="activity-info"><strong>{entry.alias || "Market review"} · {entry.risk_band || "unrated"}</strong><small>ROI {Number(entry.roi || 0).toFixed(2)}% · Win rate {Number(entry.win_rate || 0).toFixed(2)}% · Max drawdown {Number(entry.max_drawdown || 0).toFixed(2)}%</small></div></div>)}
                    {!(memecoinIntelligence.arena?.length) && <div className="activity-row"><div className="activity-info"><small>Market review will appear after enough settled observations.</small></div></div>}
                  </div>
                </>
              ) : (
                null
              )}
            </GradientPanel>
          )}
          {selected.product === "synthetic" && (
            <GradientPanel className="compound-panel synthetic-bot-chart-panel">
              <div className="synthetic-bot-chart-heading">
                <div className="synthetic-bot-chart-title-region">
                  <h3>Synthetic market chart</h3>
                </div>
                <div className="synthetic-bot-chart-status-region">
                  <span className={`status-chip ${syntheticChartStatusTone}`} role="status" aria-live="polite" aria-atomic="true">
                    <i />
                    {syntheticChartStatus}
                  </span>
                </div>
              </div>
              <div className="segment-control" role="radiogroup" aria-label="Synthetic market" onKeyDown={handleBotChoiceKeyDown}>
                {SYNTHETIC_MARKETS.map((market) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={syntheticMarket === market}
                    tabIndex={syntheticMarket === market ? 0 : -1}
                    className={syntheticMarket === market ? "active" : ""}
                    key={market}
                    onClick={() => {
                      if (market === syntheticMarket) return;
                      setSyntheticMarket(market);
                      setSyntheticChart((current) => ({
                        ...current,
                        market,
                        points: [],
                        historyDelayed: false,
                        historyUnavailable: false,
                        feedError: false,
                      }));
                    }}
                  >
                    {market}
                  </button>
                ))}
              </div>
              <MarketChart
                key={syntheticMarket}
                points={syntheticChartPoints}
                market={syntheticMarket}
                sourceLabel="Synthetic"
                emptyMessage={!syntheticChartEnvironment
                  ? "Connecting to the Synthetic market feed."
                  : syntheticChartFeedError
                    ? "Updating Synthetic market feed."
                    : "Waiting for Synthetic market ticks."}
                    feedError={syntheticChartFeedError ? "Updating Synthetic market feed" : undefined}
                chartType="price"
              />
              <SyntheticSettlementList
                settlements={data.synthetic?.recent_settlements || []}
                titleId="bots-synthetic-settlements-title"
                hasLoaded={hasLoadedDashboard}
              />
            </GradientPanel>
          )}
          {selected.product === "arbitrage" && (
            <GradientPanel className="compound-panel">
              <div className="synthetic-bot-chart-heading">
                <div className="synthetic-bot-chart-title-region">
                  <h3>CEX vs. DEX spread matrix</h3>
                  <p>Kraken Spot vs. {arbitrageVenueNames.length ? arbitrageVenueNames.join(" / ") : "available DEX pools"} · existing quote cache · estimates only</p>
                </div>
                <div className="synthetic-bot-chart-status-region">
                  <span className={`status-chip ${arbitrageStatus === "Quotes live" ? "running" : "paused"}`} role="status" aria-live="polite">
                    <i />
                    {arbitrageStatus}
                  </span>
                </div>
              </div>
              <p>Your allocation stays reserved while the strategy scans and settles cross-venue opportunities. Net results update your wallet and bot balance after fees.</p>
              <div className="arbitrage-agent-strip" aria-label="Sub-agent activity">
                {arbitrageAgents.map((agent) => (
                  <div className="arbitrage-agent" key={agent.name}>
                    <strong>{agent.name}</strong>
                    <span className={`status-chip ${agent.status === "Executing" ? "running" : agent.status === "Scanning" ? "paused" : ""}`}>
                      {formatCustomerState(agent.status, "Standby")}
                    </span>
                  </div>
                ))}
              </div>
              <div className="support-ticket-list">
                {arbitrageMarkets.length ? arbitrageMarkets.map((market, index) => {
                  const gross = Number(market.gross_spread_percent);
                  const net = Number(market.net_spread_percent);
                  const costs = Number(market.estimated_costs_usd);
                  return <div className="activity-row" key={`${market.asset_symbol || "asset"}:${market.dex_venue || "venue"}:${index}`}>
                    <div className="activity-info">
                      <strong>{market.asset_label || "Market"}{market.asset_symbol ? ` · ${market.asset_symbol}` : ""}</strong>
                      <small>{market.buy_venue || "Kraken Spot"} → {market.sell_venue || market.dex_venue || "DEX"} · {market.chain_label || "DEX"}</small>
                      <small>Liquidity {money(Number(market.liquidity_usd || 0))} · {market.fresh ? "Fresh quote" : market.usable ? "Recent quote" : "Updating"}{Number.isFinite(Number(market.dex_quote_age_seconds)) ? ` · DEX ${Number(market.dex_quote_age_seconds)}s old` : ""}</small>
                      <small>Observed gross {Number.isFinite(gross) ? `${gross >= 0 ? "+" : ""}${gross.toFixed(4)}%` : "—"} · Venue fees {arbitrageMoney(Number(market.kraken_fee_estimate_usd || 0) + Number(market.dex_fee_estimate_usd || 0) + Number(market.hedge_estimate_usd || 0))} · MEV guard {arbitrageMoney(Number(market.mev_guard_estimate_usd || 0))} · Slippage {arbitrageMoney(Number(market.slippage_estimate_usd || 0))} · Gas {arbitrageMoney(Number(market.gas_estimate_usd || 0))} · Observed net {Number.isFinite(net) ? `${net >= 0 ? "+" : ""}${net.toFixed(4)}%` : "—"}{Number.isFinite(costs) ? ` · Total ${arbitrageMoney(costs)}` : ""}</small>
                    </div>
                  </div>;
                }) : <p>{arbitrageSnapshotUnavailableBotId === String(selected.id) ? "Updating market feed." : "Waiting for fresh Kraken and DEX quotes."}</p>}
              </div>
              {activeArbitragePosition && activeLifecycle && (
                <section className="arbitrage-cycle-live" aria-labelledby="arbitrage-cycle-live-title">
                  <div className="synthetic-bot-chart-heading">
                    <div className="synthetic-bot-chart-title-region">
                      <h3 id="arbitrage-cycle-live-title">Active cycle</h3>
                      <p>{activeArbitragePosition.asset_label || "Market"} · {activeArbitragePosition.route_path?.join(" → ") || "Cross-venue route"} · Shared daily opportunity</p>
                    </div>
                    <div className="synthetic-bot-chart-status-region">
                      <span className="status-chip running" role="status" aria-live="polite" aria-atomic="true">{formatCustomerState(activeLifecycle.state, "Scanning")}</span>
                    </div>
                  </div>
                  <ol className="arbitrage-stepper" aria-label="Cycle progress">
                    {[
                      { key: "leg1", label: `Leg 1: ${activeCexVenue} CEX route`, complete: ["LEG_2_DEX_HOP", "SETTLED"].includes(activeLifecycle.state || ""), active: activeLifecycle.state === "LEG_1_CEX_FILL" },
                      { key: "leg2", label: `Leg 2: ${activeDexVenue} DEX pool route`, complete: activeLifecycle.state === "SETTLED", active: activeLifecycle.state === "LEG_2_DEX_HOP" },
                      { key: "leg3", label: `Leg 3: ${activeHedgeVenue}`, complete: activeLifecycle.state === "SETTLED", active: activeLifecycle.state === "LEG_2_DEX_HOP" && Number(activeLifecycle.progress_percent || 0) >= 84 },
                      { key: "settlement", label: "Settlement", complete: activeLifecycle.state === "SETTLED", active: activeLifecycle.state === "SETTLED" },
                    ].map((step) => (
                      <li
                        key={step.key}
                        className={step.complete ? "complete" : step.active ? "active" : ""}
                        aria-current={step.active ? "step" : undefined}
                      >
                        <span aria-hidden="true" />
                        <strong>{step.label}</strong>
                      </li>
                    ))}
                  </ol>
                  <div className="arbitrage-live-metrics">
                    <span>Elapsed <b>{elapsedCycleSeconds}s / {activeCycleDuration}s</b></span>
                    <span>Cycle duration <b>{activeCycleDuration}s</b></span>
                    <span>Indicative live net spread P&amp;L <b>{activeLifecycle.indicative_live_spread_pnl_usd == null
                      ? "Waiting for a fresh quote"
                      : `${Number(activeLifecycle.indicative_live_spread_pnl_usd) >= 0 ? "+" : "−"}${money(Math.abs(Number(activeLifecycle.indicative_live_spread_pnl_usd)))}`}</b></span>
                  </div>
                  <p>{activeLifecycle.pnl_disclaimer || "Indicative market-spread estimate only."}</p>
                  <p>All active bots settle this opportunity at the same scheduled time. Net results update the TradeMemo wallet and this bot's capital through the selected profit-handling setting.</p>
                </section>
              )}
              {isResolvedArbitrageDaily(arbitrageDaily) && <div className="fact-block">
                <span>CYCLES <b>{arbitrageDaily.settled_cycles}</b></span>
                <span>TODAY&apos;S SETTLED P&amp;L <b>{arbitrageDaily.settled_net_pnl_usd >= 0 ? "+" : "−"}{money(Math.abs(arbitrageDaily.settled_net_pnl_usd))}</b></span>
                <span>EXECUTION STATUS <b>{arbitrageDaily.execution_status === "recovery_waiting_for_quote"
                  ? `RECOVERY · ${Number(arbitrageDaily.pending_cycles || 0)} SLOT${Number(arbitrageDaily.pending_cycles || 0) === 1 ? "" : "S"} PENDING`
                  : arbitrageDaily.execution_status === "complete" ? "COMPLETE" : "RUNNING"}</b></span>
              </div>}
              <div className="support-ticket-list">
                {arbitragePositions.length ? arbitragePositions.slice(0, 8).map((position, index) => {
                  const pnl = position.receipt_net_result_usd == null
                    ? position.simulated_net_pnl_usd == null ? Number.NaN : Number(position.simulated_net_pnl_usd)
                    : Number(position.receipt_net_result_usd);
                  const hasWalletSettlement = Boolean(position.wallet_settlement || position.receipt_net_result_usd != null);
                  const observedDexVenue = position.observed_dex_venue
                    || position.observed_quote_path?.[1];
                  const routePath = [...(position.route_path || [])];
                  if (observedDexVenue && routePath.length > 1) {
                    routePath[1] = observedDexVenue;
                  }
                  const observedQuotePath = routePath.length > 1
                    ? [routePath[0], observedDexVenue || routePath[1]]
                    : position.observed_quote_path || [];
                  const hops = (position.route_hops || [])
                    .map((hop) => hop.leg === 2 && observedDexVenue
                      ? { ...hop, venue: observedDexVenue }
                      : hop)
                    .map(arbitrageRouteLegLabel)
                    .join(" · ");
                  const timeline = position.execution_timeline || [];
                  const audit = position.agent_audit || [];
                  const receiptTimeline = arbitrageReceiptStages.map((stage, stepIndex) => {
                    const auditStep = audit[stepIndex];
                    const timelineStep = timeline[stepIndex];
                    return {
                      agent: auditStep?.agent || timelineStep?.agent || stage.agent,
                      state: auditStep?.state || timelineStep?.state || stage.state,
                      at: auditStep?.timestamp ?? timelineStep?.at ?? position.leg_timestamps?.[stage.timestampKey],
                      status: "complete",
                    };
                  });
                  const durationValue = Number(
                    position.cycle_duration_seconds || position.close_after_seconds || 30,
                  );
                  const cycleDuration = Number.isFinite(durationValue) && durationValue > 0
                    ? Math.round(durationValue)
                    : 30;
                  const result = position.receipt_net_result_usd == null
                    ? pnl
                    : Number(position.receipt_net_result_usd);
                  const venueFees = Number(position.fee_breakdown_usd?.kraken || 0)
                    + Number(position.fee_breakdown_usd?.dex_pool || 0);
                  const timeLabel = (value?: number) => value
                    ? `${new Date(value * 1_000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC" })} UTC`
                    : "—";
                  return <div className="activity-row" key={position.id || `${position.asset_symbol || "asset"}:${index}`}>
                    <div className="activity-info">
                      <strong>{position.asset_label || "Market"} · {position.status === "open" ? "cycle open" : "cycle settled"} · 1:1</strong>
                      <small>{hops || "Three-leg route telemetry pending"} · Cycle duration {cycleDuration}s</small>
                      <small>Gross spread {Number(position.gross_spread_percent || 0) >= 0 ? "+" : "−"}{Math.abs(Number(position.gross_spread_percent || 0)).toFixed(6)}% · Net spread {Number(position.net_spread_percent || 0) >= 0 ? "+" : "−"}{Math.abs(Number(position.net_spread_percent || 0)).toFixed(6)}% · Venue fees {arbitrageMoney(venueFees)} · MEV guard {arbitrageMoney(Number(position.fee_breakdown_usd?.mev_guard || 0))} · Slippage {arbitrageMoney(Number(position.fee_breakdown_usd?.slippage || 0))} · Gas {arbitrageMoney(Number(position.fee_breakdown_usd?.gas || 0))}</small>
                      <small>{position.status === "closed"
                        ? hasWalletSettlement
                          ? `Settled net result ${Number.isFinite(result) ? `${result >= 0 ? "+" : "−"}${money(Math.abs(result))}` : "—"}`
                          : "Earlier cycle · no TradeMemo settlement"
                        : "Scheduled result pending"}</small>
                      {position.wallet_settlement?.performance_fee_usd !== undefined && (
                        <small>Performance fee {arbitrageMoney(Number(position.wallet_settlement.performance_fee_usd), 2)} · TradeMemo settlement confirmed</small>
                      )}
                      {position.status === "closed" && (
                        <details className="arbitrage-receipt">
                          <summary>Execution receipt · {position.exit_reason === "user_close" ? "User close" : "Scheduled settlement"}</summary>
                          <p>Route: {routePath.join(" → ") || "—"}</p>
                          {observedQuotePath.length ? (
                            <p>Observed quotes: {observedQuotePath.join(" ↔ ")}</p>
                          ) : null}
                          <ol aria-label="Five-step execution timeline">{receiptTimeline.map((item, stepIndex) => (
                            <li key={`${item.agent || "agent"}:${item.state || "stage"}:${stepIndex}`}>
                              <strong>{item.agent || "Sub-agent"} · {arbitrageStepLabel(item.state)}</strong>
                              <span>{timeLabel(item.at)} · {formatCustomerState(item.status)}</span>
                            </li>
                          ))}</ol>
                        </details>
                      )}
                    </div>
                  </div>;
                }) : arbitrageResource.hasResolved ? <p>No Cross-Venue Arbitrage cycles have settled yet.</p> : null}
              </div>
            </GradientPanel>
          )}
          {!isClosing && (
            <GradientPanel className="compound-panel">
              <span className="eyebrow">PROFIT HANDLING · {selected.compound_percent}%</span>
              <div className="segment-control" role="radiogroup" aria-label="Compounding" onKeyDown={handleBotChoiceKeyDown}>
                {[0, 50, 100].map((percent) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected.compound_percent === percent}
                    tabIndex={selected.compound_percent === percent ? 0 : -1}
                    className={
                      selected.compound_percent === percent ? "active" : ""
                    }
                    key={percent}
                    disabled={isActionPending(`bot:${selected.id}:compound:${percent}`)}
                    aria-busy={isActionPending(`bot:${selected.id}:compound:${percent}`)}
                    onClick={() => void updateCompound(percent)}
                  >
                    {percent}%
                  </button>
                ))}
              </div>
              {(selected.product === "copytrading" || selected.product === "prediction") && (
                <p className="compound-explainer">
                  After fees, 0% releases net profit to your available balance, 50% splits it evenly, and 100% keeps it in this strategy.
                </p>
              )}
              {[0, 50, 100].map((percent) => {
                const error = compoundErrors[`bot:${selected.id}:compound:${percent}`];
                return error ? <p key={percent} className="security-feedback" role="alert">{error}</p> : null;
              })}
            </GradientPanel>
          )}
          {compoundFeedback?.context === "existing" && compoundFeedback.botId === selected.id && (
            <CompoundSelectionDialog
              product={compoundFeedback.product}
              percent={compoundFeedback.percent}
              onClose={() => setCompoundFeedback(null)}
            />
          )}
          <div className="detail-actions">
            {!isClosing && selected.product !== "arbitrage" && <>
              <div className="available-line bot-topup-available">
                <span>AVAILABLE FOR BOT ALLOCATION</span>
                <strong>{money(totalBotFundingAvailable)}</strong>
              </div>
              <p className="minimum-hint">
                Wallet {money(availableBalance)} · Bonus {money(botBonusAvailable)}.
              </p>
              <div className="amount-input">
                <span>$</span>
                <input
                  value={amount}
                  onChange={(event) =>
                    setAmount(event.target.value.replace(/[^0-9.]/g, ""))
                  }
                  inputMode="decimal"
                  aria-label="Product top-up amount"
                />
              </div>
              {isTimedCopyProduct && <p className="minimum-hint">If you close the bot, this cash top-up becomes available after its 30-day term.</p>}
              <button
                className="small-action"
                disabled={isActionPending(`bot:${selected.id}:topup`)}
                aria-busy={isActionPending(`bot:${selected.id}:topup`)}
                onClick={async () => {
                  if (!Number.isFinite(topUpAmount) || topUpAmount < minimumTopUp) {
                    setTopUpFeedback({
                      kind: "below-minimum",
                      minimum: minimumTopUp,
                      available: totalBotFundingAvailable,
                    });
                    return;
                  }
                  if (topUpAmount > totalBotFundingAvailable) {
                    setTopUpFeedback({ kind: "over-available", available: totalBotFundingAvailable });
                    return;
                  }
                  setTopUpFeedback(null);
                  const succeeded = await run(`/v1/bots/${selected.id}/actions`, {
                    action: "topup",
                    amount: topUpAmount,
                  });
                  if (succeeded) {
                    setTopUpFeedback({
                      kind: "success",
                      amount: topUpAmount,
                      botName: selectedBotLabel,
                    });
                  }
                }}
              >
                {isActionPending(`bot:${selected.id}:topup`) ? "Updating…" : "Top up allocation"} <Plus />
              </button>
            </>}
          {topUpFeedback && (
            <AccessibleDialog
              className="account-modal topup-feedback-modal"
              label={{
                success: "Top-up complete",
                "below-minimum": "Amount below minimum",
                "over-available": "Amount exceeds bot allocation funds",
              }[topUpFeedback.kind]}
              onClose={() => setTopUpFeedback(null)}
            >
              <div className="topup-feedback-heading">
                <h2>
                  {{
                    success: "Top-up complete",
                    "below-minimum": "Amount below minimum",
                    "over-available": "Amount exceeds bot allocation funds",
                  }[topUpFeedback.kind]}
                </h2>
                <button
                  type="button"
                  className="modal-close"
                  aria-label="Close top-up message"
                  onClick={() => setTopUpFeedback(null)}
                >
                  <X />
                </button>
              </div>
              {topUpFeedback.kind === "success" && (
                <p role="status">Added {money(topUpFeedback.amount)} to {topUpFeedback.botName}.</p>
              )}
              {topUpFeedback.kind === "below-minimum" && (
                <p role="alert">
                  Minimum top-up: {money(topUpFeedback.minimum)}. Enter at least that amount.
                  {topUpFeedback.available < topUpFeedback.minimum
                    ? ` Available for bot allocation: ${money(topUpFeedback.available)}.`
                    : ""}
                </p>
              )}
              {topUpFeedback.kind === "over-available" && (
                <p role="alert">Available for bot allocation: {money(topUpFeedback.available)}. Reduce the amount and try again.</p>
              )}
            </AccessibleDialog>
          )}
          {paused && !isClosing && !awaitingAuthorization && <button
            className="primary-action"
            disabled={isActionPending(`bot:${selected.id}:resume`)}
            onClick={() =>
              run(`/v1/bots/${selected.id}/actions`, { action: "resume" })
            }
          >
            Resume bot <StateSwapIcon name="play" swapKey="bot-resume" />
          </button>}
            <button
              className="danger-action bot-close-action"
              disabled={isActionPending(`bot:${selected.id}:close`)}
              aria-busy={isActionPending(`bot:${selected.id}:close`)}
              onClick={() => { setReviewError(""); setCloseReview(true); }}
            >
              {isClosing ? "Finish closing bot" : "Close bot"} <X />
            </button>
          </div>
          {closeReview && (
            <AccessibleDialog label={`Close ${selectedBotLabel}`} onClose={() => setCloseReview(false)} dismissible={!isActionPending(`bot:${selected.id}:close`)}>
              <h2>Close {selectedBotLabel}?</h2>
              <p>{selected.product === "arbitrage"
                ? "Closing stops future opportunities. If a position is open, let it settle and retry. Settled results update your TradeMemo wallet and bot balance. The reserved allocation returns when the strategy closes."
                : selected.product === "copytrading" || selected.product === "prediction"
                  ? "Closing stops new trades, and open positions settle first. The cash portion of each allocation and top-up returns after its own 30-day period."
                : isClosing
                ? selected.product === "synthetic"
                  ? "Synthetic Auto is stopped. Close any remaining Synthetic positions, then finish closing here to return the remaining allocation."
                  : "No new Memecoin positions will open. Existing positions remain protected while the bot finishes closing them at executable market prices; the remaining allocation returns after settlement."
                : selected.product === "synthetic"
                  ? "Closing stops Synthetic Auto first. It does not close open positions: close each one in Synthetic, then finish closing here to return the remaining allocation."
                  : "Closing stops new Memecoin entries and closes open positions at executable market prices. The remaining allocation returns after settlements finish."}</p>
              {reviewError && <p className="security-feedback" role="alert">{reviewError}</p>}
              <button className="danger-action" disabled={isActionPending(`bot:${selected.id}:close`)} aria-busy={isActionPending(`bot:${selected.id}:close`)} onClick={async () => {
                const closed = await run(`/v1/bots/${selected.id}/actions`, { action: "close" });
                if (closed) setCloseReview(false);
              }}>{isActionPending(`bot:${selected.id}:close`) ? "Closing…" : isClosing ? "Continue closing bot" : "Close bot"} <X /></button>
              <button className="ghost-action" disabled={isActionPending(`bot:${selected.id}:close`)} onClick={() => setCloseReview(false)}>Go back</button>
            </AccessibleDialog>
          )}
        </div>
        </DeskLocalized>
    );
  }
  const deployedCapital = displayBots.reduce((sum, bot) => sum + bot.capital_usd, 0);
  const maxBotSlots = CUSTOMER_BOT_SLOT_LIMIT;
  return (
    <DeskLocalized>
    <div className="bots-screen">
      <div className="fleet-heading">
        <div>
          <h2>
            Bot fleet{" "}
            <small>{runningStrategies.length} active · {money(deployedCapital)} deployed · {displayBots.length} of {maxBotSlots} slots</small>
          </h2>
        </div>
        <div className="fleet-heading-actions">
          <button
            className="primary-action fleet-start-action"
            onClick={() => setView("create")}
            disabled={displayBots.length >= maxBotSlots}
          >
            <Plus /> Start strategy
          </button>
        </div>
      </div>
      {displayBots.length ? (
        <div className="fleet-bot-grid">
          {displayBots.map((bot) => {
            const status = bot.state === "awaiting_authorization" ? "activation pending" : bot.state.replace(/_/g, " ");
            const statusTone = bot.state === "running" ? "running" : "paused";
            const isSynthetic = bot.product === "synthetic";
            const isArbitrage = bot.product === "arbitrage";
            const syntheticExecution = bot.state === "closing"
              ? "Closing allocation"
              : bot.state === "paused"
              ? "Paused"
              : bot.state === "running" && Number(bot.capital_usd || 0) > 0
                ? data.synthetic?.open_positions?.length ? "Position open" : "Monitoring"
                : "Waiting for funding";
            const syntheticAllTimePnl = data.synthetic?.pnl_summary?.all_time_usd;
            const realizedSynthetic = typeof syntheticAllTimePnl === "number" && Number.isFinite(syntheticAllTimePnl)
              ? syntheticAllTimePnl
              : Number(data.synthetic?.realized_pnl_usd || 0);
            const noSettlementLabel = hasLoadedDashboard ? "No settled positions" : "Checking latest result…";
            const recentSyntheticSettlements = isSynthetic
              ? (data.synthetic?.recent_settlements || []).slice(0, 8)
              : [];
            const recentSyntheticNetAmounts = recentSyntheticSettlements
              .map((settlement) => settlement.user_net_pnl_usd ?? settlement.realized_pnl_usd)
              .filter((amount): amount is number => typeof amount === "number" && Number.isFinite(amount));
            const recentSyntheticCustomerNet = recentSyntheticNetAmounts.reduce((total, amount) => total + amount, 0);
            const hasRecentSyntheticCustomerNet = recentSyntheticSettlements.length > 0
              && recentSyntheticNetAmounts.length === recentSyntheticSettlements.length;
            const latestSyntheticSettlement = isSynthetic ? data.synthetic?.recent_settlements?.[0] : undefined;
            const latestMemecoinSettlement = !isSynthetic && !isArbitrage
              ? data.memecoin?.recent_settlements?.find((position) => Number(position.bot_id) === Number(bot.id))
              : undefined;
            const latestMemecoinEngine = latestMemecoinSettlement
              ? data.engine.find((run) => run.event_key === `memecoin-close:${latestMemecoinSettlement.id}`)
              : undefined;
            const latestPaperCopyRun = bot.product === "copytrading" || bot.product === "prediction"
              ? data.engine.find((run) => Number(run.bot_id) === Number(bot.id)
                && String(run.event_key || "").startsWith("paper-copy:"))
              : undefined;
            const latestArbitrageEngine = isArbitrage
              ? data.engine.find((run) => Number(run.bot_id) === Number(bot.id) && String(run.event_key || "").startsWith("arbitrage-simulation:"))
              : undefined;
            const latestSettlement = latestSyntheticSettlement || latestMemecoinSettlement;
            const latestSettlementPnl = latestSyntheticSettlement
              ? Number(latestSyntheticSettlement.user_net_pnl_usd ?? latestSyntheticSettlement.realized_pnl_usd ?? 0)
              : latestPaperCopyRun
                ? Number(latestPaperCopyRun.net_realized || 0) - Number(latestPaperCopyRun.fee_usd || 0)
              : latestMemecoinEngine
                ? Number(latestMemecoinEngine.net_realized || 0) - Number(latestMemecoinEngine.fee_usd || 0)
                : Number(latestMemecoinSettlement?.realized_pnl ?? 0);
            const recentBotSettlementRuns = data.engine.filter((run) => Number(run.bot_id) === Number(bot.id)
              && (bot.product === "copytrading" || bot.product === "prediction"
                ? String(run.event_key || "").startsWith("paper-copy:")
                : bot.product === "memecoin"
                  ? String(run.event_key || "").startsWith("memecoin-close:") : false));
            const settledPnl = isArbitrage
              ? 0
              : isSynthetic
              ? realizedSynthetic
              : recentBotSettlementRuns.length
                ? recentBotSettlementRuns.reduce((total, run) => total + Number(run.net_realized || 0) - Number(run.fee_usd || 0), 0)
                : latestSettlementPnl;
            const hasSettledPnl = isArbitrage
              ? false
              : isSynthetic
              ? Boolean(latestSyntheticSettlement)
              : recentBotSettlementRuns.length > 0 || Boolean(latestMemecoinSettlement);
            const rawSettlementMarket = latestSyntheticSettlement?.market || latestMemecoinSettlement?.symbol || "";
            // Contract and mint identifiers are audit data, not primary customer
            // copy. The API supplies approved aliases for both the qualified id
            // and raw address; retain a short neutral fallback during a cold
            // catalogue refresh instead of leaking an opaque identifier.
            const settlementMarket = isSynthetic
              ? rawSettlementMarket
              : latestPaperCopyRun
                ? bot.product === "prediction" ? "Prediction market" : "Copy Trading"
              : data.memecoin?.market_labels?.[rawSettlementMarket]
                || data.memecoin?.market_labels?.[rawSettlementMarket.toLowerCase()]
                || "Memecoin";
            const settlementDirection = latestSyntheticSettlement?.direction || latestMemecoinSettlement?.direction;
            const settlementReason = latestSyntheticSettlement?.close_reason || latestMemecoinSettlement?.close_reason;
            const latestSettlementAmount = `${latestSettlementPnl >= 0 ? "+" : "−"}${money(Math.abs(latestSettlementPnl))}`;
            const latestSettlementSummary = latestPaperCopyRun
              ? `${settlementMarket} · ${latestSettlementAmount}`
              : `${settlementMarket} · ${String(settlementDirection || "").toUpperCase()} · ${latestSettlementAmount}`;
            return (
            <GradientPanel className={`fleet-bot-card reveal-card ${isSynthetic ? "fleet-synthetic-card" : isArbitrage ? "fleet-arbitrage-card" : "fleet-memecoin-card"}`} key={bot.id}>
              <div className="fleet-bot-head">
                <div>
                  <div className="bot-title">
                    <strong>{bot.product === "prediction" ? "Polytrading" : bot.name}</strong>
                    <span className={`status-chip ${statusTone}`}>
                      <i />
                      {status}
                    </span>
                  </div>
                  <span className="eyebrow">ALLOCATION</span>
                  <strong className="fleet-amount">
                    {money(bot.capital_usd)}
                  </strong>
                </div>
              </div>
              <div className="fleet-metrics">
                <div>
                  <span>{isArbitrage ? "EXECUTION" : isSynthetic ? "EXECUTION" : "COMPOUND"}</span>
                  <strong>{isArbitrage ? "100% ALLOCATION · 1:1" : isSynthetic ? syntheticExecution : `${bot.compound_percent}%`}</strong>
                </div>
                <div>
                  <span>{isArbitrage ? "MARKET DATA" : isSynthetic ? "RECENT CUSTOMER NET" : "LATEST SETTLEMENT"}</span>
                  <strong className={isSynthetic
                    ? hasRecentSyntheticCustomerNet
                      ? recentSyntheticCustomerNet < 0 ? "down" : "up"
                      : ""
                    : latestPaperCopyRun || latestSettlement
                      ? latestSettlementPnl < 0 ? "down" : "up"
                    : statusTone === "running" ? "up" : "down"}>
                    {isArbitrage
                      ? "Live scanner in detail"
                      : isSynthetic
                      ? hasRecentSyntheticCustomerNet
                        ? `${recentSyntheticCustomerNet >= 0 ? "+" : "−"}${money(Math.abs(recentSyntheticCustomerNet))}`
                        : noSettlementLabel
                      : latestSettlement || latestPaperCopyRun ? latestSettlementSummary : noSettlementLabel}
                  </strong>
                </div>
                <div>
                  <span>{isArbitrage ? "CYCLES" : isSynthetic ? "LATEST SETTLEMENT" : "RECENT CUSTOMER NET"}</span>
                  <strong className={latestSettlement || latestPaperCopyRun ? (latestSettlementPnl >= 0 ? "up" : "down") : hasSettledPnl && settledPnl < 0 ? "down" : "up"}>
                    {isArbitrage ? `${Number(bot.settled_cycles || 0)} cycles today` : isSynthetic ? latestSettlement ? latestSettlementSummary : noSettlementLabel : hasSettledPnl ? `${settledPnl >= 0 ? "+" : "−"}${money(Math.abs(settledPnl))}` : noSettlementLabel}
                  </strong>
                  {latestSettlement && !latestPaperCopyRun && <small>{formatSettlementExitReason(settlementReason, latestSettlementPnl)}</small>}
                  {latestArbitrageEngine && <small>Performance fee {money(Number(latestArbitrageEngine.fee_usd || 0))} · latest settlement</small>}
                  {!isArbitrage && !isSynthetic && latestMemecoinEngine && <small>Performance fee {money(Number(latestMemecoinEngine.fee_usd || 0))} · latest settlement</small>}
                </div>
              </div>
              <div className="fleet-bot-actions">
                {(bot.product === "copytrading" || bot.product === "prediction")
                  ? <span className="compound-chip">FUNDED STRATEGY</span>
                  : <span className="compound-chip">
                    {isArbitrage ? `COMPOUND ${bot.compound_percent}%` : isSynthetic ? hasSettledPnl ? `${settledPnl >= 0 ? "ALL SETTLED P&L +" : "ALL SETTLED P&L −"}${money(Math.abs(settledPnl))}` : hasLoadedDashboard ? "NO SETTLED POSITIONS" : "CHECKING SETTLEMENTS" : `COMPOUND ${bot.compound_percent}%`}
                  </span>}
                {(bot.product === "copytrading" || bot.product === "prediction") && <button className="small-action" onClick={() => {
                  setResearchFeature(bot.product === "copytrading" ? "copy" : "prediction");
                  setView("research");
                }}>Open Radar <ChevronRight /></button>}
                <button
                  className="small-action"
                  onClick={() => {
                    setSelectedId(bot.id);
                    setView("detail");
                  }}
                >
                  Open detail <ChevronRight />
                </button>
              </div>
            </GradientPanel>
            );
          })}
        </div>
      ) : hasLoadedDashboard ? (
        <>
          <EmptyBots onLaunch={() => setView("create")} isAdmin={data.user.is_admin} />
        </>
      ) : (
        <GradientPanel className="empty-bots"><span className="eyebrow">YOUR BOT FLEET</span><h2>Checking your bots…</h2></GradientPanel>
      )}
      {displayBots.some((bot) => bot.state === "paused") && (
        <GradientPanel className="bot-card">
          <img
            src="/illustrations/engine-paused.png"
            alt="Paused automation"
            className="illustration-engine-paused"
            decoding="async"
          />
          <div>
            <span className="eyebrow">BOT PAUSED</span>
            <h2>One or more bots are paused</h2>
            <p>
              Paused bots keep their allocation but do not open new positions
              until you resume them.
            </p>
          </div>
        </GradientPanel>
      )}
    </div>
    </DeskLocalized>
  );
}
