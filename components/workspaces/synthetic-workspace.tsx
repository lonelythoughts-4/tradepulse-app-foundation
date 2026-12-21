"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import { DeskLocalized } from "../desk-language";
import { useDeskSelector, type DeskStore } from "../../lib/desk-store";
import type { ActionKey, DeskState } from "../../lib/desk-types";
import type { LiveDashboard } from "../tradepulse-shell";
import { mergeSyntheticTicks, reconcileSyntheticTicks } from "../../lib/synthetic-ticks";
import { contractReasonLabel, contractTypeLabel, normaliseManualContractType } from "../../lib/synthetic-contract-terms";
import { liveNetPnlLabel } from "../../lib/synthetic-position-pnl";
import { syntheticMarketFromSearch, SYNTHETIC_MARKETS, type SyntheticMarket } from "../../lib/synthetic-market";
import { syntheticQuoteStatus } from "../../lib/synthetic-quote-status";
import { formatSettlementExitReason } from "../../lib/settlement-label";
import { logDeskFailure } from "../../lib/desk-api";
import { useResourcePoller } from "./use-resource-poller";
import { ChevronRight, ProductPnlSummary, type ProductPnlSummaryData } from "./shared-ui";

export { SYNTHETIC_MARKETS };
type Market = SyntheticMarket;
type Signal = { id: string; market: string; direction: string; reference_price: number; expires_at: number };
type Snapshot = { market: string; partial?: boolean; execution_preferences_available?: boolean; history_available?: boolean; history_stale?: boolean; positions_stale?: boolean; positions_available?: boolean; latest: { market?: string; price?: number; reference?: number; sequence?: number; timestamp?: number; created_at?: number }; ticks: Array<{ market?: string; sequence?: number; price?: number; reference?: number; timestamp?: number; created_at?: number }>; positions: Array<{ id: string; market: string; direction: string; margin_usd: number; status: string; clearing_type?: string; spread_charged_usd?: number; tier_fee_usd?: number; user_net_unrealized_pnl_usd?: number; signal_id?: string; contract_type?: string; contract_expires_at?: number; maximum_loss_percent?: number; manual_stop_loss_percent?: number; contract_reason?: string }>; execution?: { auto_allocation_usd?: number | null; auto_available_usd?: number | null; auto_locked_usd?: number | null; manual_available_usd?: number | null; auto_margin_usd?: number | null; capacity_refresh_required?: boolean; daily_outcome?: "win" | "loss" | null; daily_goal_percent?: number | null; daily_goal_usd?: number | null; daily_settled_net_pnl_usd?: number; daily_open_net_pnl_usd?: number; daily_net_pnl_usd?: number; daily_loss_target_usd?: number | null; daily_loss_target_reached?: boolean; daily_safety_guard_reached?: boolean; daily_schedule_complete?: boolean; daily_execution_locked?: boolean; daily_lock_reason?: string | null; daily_goal_reached?: boolean }; auto_activity?: Array<{ timestamp: number; event_type: string; reason?: string; market?: string }>; settings?: Record<string, string>; allocation?: { available_usd: number; auto_allocation_usd?: number | null; manual_allocation_usd?: number | null; auto_available_usd?: number | null; manual_available_usd?: number | null } };
type SyntheticQuote = { market: string; latest: Snapshot["latest"]; ticks: Snapshot["ticks"]; history_available?: boolean; history_stale?: boolean; received_at: number; server_updated_at: number };
type SyntheticSnapshots = Record<string, Snapshot | undefined>;
type SyntheticQuotes = Record<string, SyntheticQuote | undefined>;
type Account = Pick<LiveDashboard, "user" | "wallet" | "bots" | "ledger" | "memecoin" | "synthetic">;
type Request = (path: string, options?: RequestInit, environment?: "mainnet" | "testnet", timeoutMs?: number) => Promise<Record<string, any>>;
export type SyntheticWorkspaceProps = { account: Account; environment: "mainnet" | "testnet"; hasLoadedDashboard: boolean; marketChart: ComponentType<{ points: Array<{ market?: string; sequence?: number; price: number; timestamp?: number }>; market: string; chartType?: "price" | "candles" }>; onDashboardPatch: (patch: (current: LiveDashboard | null) => LiveDashboard | null) => void; onNotice: (message: string) => void; onPickStrategy: () => void; request: Request; reload: () => Promise<void>; store: DeskStore };
const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value || 0));
const signedMoney = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${money(Math.abs(value))}`;
const capacityValue = (value: number | null | undefined, pending: boolean, fallback?: number) => {
  if (pending) return "Checking";
  const amount = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return typeof amount === "number" && Number.isFinite(amount) ? money(amount) : "—";
};
const selectSnapshots = (state: DeskState) => state.resources.syntheticSnapshots as SyntheticSnapshots | null;
const selectQuotes = (state: DeskState) => state.resources.syntheticQuotes as SyntheticQuotes | null;
const syntheticResourceKey = (environment: "mainnet" | "testnet", market: string) => environment + ":" + market;
const syntheticSnapshotKey = (userId: number, environment: "mainnet" | "testnet", market: string) => `${userId}:${environment}:${market}`;

function SyntheticQuoteStatus({ environment, error, market, store }: { environment: "mainnet" | "testnet"; error: boolean; market: string; store: DeskStore }) {
  const quotes = useDeskSelector(store, selectQuotes);
  const quote = quotes?.[syntheticResourceKey(environment, market)];
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const status = syntheticQuoteStatus({ error, market, now, quote });
  const label = status === "reconnecting"
    ? "Updating quote"
    : status === "live"
      ? "LIVE QUOTE"
      : status === "delayed"
        ? "Updating quote"
        : "Updating quote";
  return <span className="live-indicator" role="status"><i />{label}</span>;
}

const MemoizedQuoteStatus = memo(SyntheticQuoteStatus);

function SyntheticMarketData({ account, environment, executionLabel, market, marketChart: MarketChart, snapshot, store, syntheticAutoOn }: {
  account: Account;
  environment: "mainnet" | "testnet";
  executionLabel: string;
  market: string;
  marketChart: SyntheticWorkspaceProps["marketChart"];
  snapshot: Snapshot;
  store: DeskStore;
  syntheticAutoOn: boolean;
}) {
  const quotes = useDeskSelector(store, selectQuotes);
  const quote = quotes?.[syntheticResourceKey(environment, market)];
  const currentQuote = quote?.market === market ? quote : null;
  const MarketChartView = useMemo(() => memo(MarketChart), [MarketChart]);
  const chartTicks = useMemo(() => [
    ...(snapshot.market === market ? snapshot.ticks : []),
    ...(snapshot.market === market && snapshot.latest ? [snapshot.latest] : []),
    ...(currentQuote?.ticks || []),
    ...(currentQuote?.latest ? [currentQuote.latest] : []),
  ], [currentQuote, market, snapshot]);
  const points = useMemo(() => reconcileSyntheticTicks(chartTicks.map((tick) => ({
    market: tick.market || market,
    sequence: Number(tick.sequence),
    price: Number(tick.reference ?? tick.price),
    timestamp: tick.timestamp ?? tick.created_at,
  })), market).slice(-80), [chartTicks, market]);
  const latest = currentQuote?.latest ?? (snapshot.market === market ? snapshot.latest : null);
  const lastTick = Number(latest?.reference ?? latest?.price);
  const syntheticCapital = account.bots.find((bot) => bot.product === "synthetic")?.capital_usd || 0;
  return <>
    <MarketChartView points={points} market={market} chartType="price" />
    <div className="wallet-stat-grid synthetic-market-stats">
      <div><span className="eyebrow">LAST TICK</span><strong>{Number.isFinite(lastTick) && lastTick > 0 ? lastTick.toFixed(5) : "Connecting"}</strong></div>
      <div><span className="eyebrow">UNASSIGNED</span><strong>{money(account.wallet.available)}</strong></div>
      <div><span className="eyebrow">ALLOCATION</span><strong>{money(syntheticCapital)}</strong></div>
      <div><span className="eyebrow">EXECUTION</span><strong className={`synthetic-execution-value ${syntheticAutoOn ? "is-running" : ""}`}>{executionLabel}</strong></div>
    </div>
  </>;
}

const MemoizedSyntheticMarketData = memo(SyntheticMarketData);

function SyntheticSignalList({ signals, hasResolved }: {
  signals: Signal[];
  hasResolved: boolean;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!signals.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [signals.length]);
  const currentSignals = signals.filter((signal) => signal.expires_at * 1000 > now).slice(0, 3);
  return <section className="synthetic-signal-section" aria-labelledby="synthetic-signals-title">
    <div className="synthetic-section-heading"><h3 id="synthetic-signals-title">Current Auto signals</h3><span>Auto feed</span></div>
    {currentSignals.map((signal) => <div className="activity-row" key={signal.id}><div className="activity-info"><strong>{signal.market} · {signal.direction}</strong><small>Auto signal · expires in {Math.max(0, Math.ceil((signal.expires_at * 1000 - now) / 1000))}s</small></div></div>)}
    {!currentSignals.length && <p className="synthetic-empty-state" role="status">{hasResolved ? "No current signals. Waiting for the next update." : "Checking current signals…"}</p>}
  </section>;
}

function SyntheticPositionList({ positions, pending, confirmed, pendingFor, onClose }: {
  positions: Snapshot["positions"];
  pending: boolean;
  confirmed: boolean;
  pendingFor: (key: string) => boolean;
  onClose: (positionId: string) => void;
}) {
  const openPositions = positions.filter((position) => position.status === "open");
  const hasExpiries = openPositions.some((position) => normaliseManualContractType(position.contract_type) === "fixed" && Number.isFinite(Number(position.contract_expires_at)));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!hasExpiries) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasExpiries]);
  return <section className="synthetic-position-section" aria-labelledby="synthetic-positions-title">
    <div className="synthetic-section-heading"><h3 id="synthetic-positions-title">Open positions</h3><span>{pending ? "Updating" : confirmed ? `${openPositions.length} open` : ""}</span></div>
    {!openPositions.length
      ? confirmed ? <p className="synthetic-empty-state" role="status">No open positions right now.</p> : null
      : openPositions.map((position) => {
        const key = "synthetic-position:" + position.id + ":close";
        const expiry = Number(position.contract_expires_at);
        const secondsToExpiry = Number.isFinite(expiry) ? Math.ceil(expiry - now / 1000) : null;
        const expiryStatus = normaliseManualContractType(position.contract_type) === "fixed" && secondsToExpiry !== null ? secondsToExpiry > 0 ? " · scheduled close in " + secondsToExpiry + "s" : " · expiry reached; awaiting settlement" : "";
        return <div className="activity-row" key={position.id}><div className="activity-info"><strong>{position.market} · {position.direction}</strong><small>{liveNetPnlLabel(Number(position.user_net_unrealized_pnl_usd || 0))} · {money(position.margin_usd)} reserved · {position.clearing_type || "PRINCIPAL"}</small><small>Spread {money(position.spread_charged_usd || 0)} · tier fee {money(position.tier_fee_usd || 0)}</small><small className="synthetic-contract-record">{contractTypeLabel(position.contract_type)}{normaliseManualContractType(position.contract_type) === "open_ended" && Number.isFinite(Number(position.maximum_loss_percent)) ? " · max loss " + Number(position.maximum_loss_percent) + "%" : ""}{Number.isFinite(Number(position.manual_stop_loss_percent)) ? " · stop " + Number(position.manual_stop_loss_percent) + "%" : ""}{expiryStatus} · {contractReasonLabel(position.contract_reason)}</small></div><button className="small-action" disabled={pendingFor(key)} onClick={() => onClose(position.id)}>{pendingFor(key) ? "Closing…" : "Close"}</button></div>;
      })}
  </section>;
}

export function SyntheticSettlementList({ settlements, titleId = "synthetic-settlements-title", hasLoaded = true }: {
  settlements: NonNullable<NonNullable<Account["synthetic"]>["recent_settlements"]>;
  titleId?: string;
  hasLoaded?: boolean;
}) {
  const recent = settlements.slice(0, 5);
  return <section className="synthetic-settlement-section" aria-labelledby={titleId}>
    <div className="synthetic-section-heading">
      <div className="synthetic-settlement-title-region">
        <h3 id={titleId}>Recent closed trades</h3>
        <span>{recent.length === 5 ? "Latest 5" : `${recent.length} shown`}</span>
      </div>
    </div>
    {!recent.length && !hasLoaded
      ? <p className="synthetic-empty-state" role="status">Checking recent Synthetic trades…</p>
      : !recent.length
      ? <p className="synthetic-empty-state" role="status">No closed Synthetic trades have been confirmed yet.</p>
      : recent.map((settlement) => {
        const netPnl = settlement.user_net_pnl_usd;
        const hasNetPnl = typeof netPnl === "number" && Number.isFinite(netPnl);
        const pnlLabel = hasNetPnl ? signedMoney(netPnl) : "—";
        const modeValue = String(settlement.mode || "").toLowerCase();
        const mode = modeValue === "auto" ? "automatic" : modeValue === "manual" ? "manual" : "";
        const reasonValue = String(settlement.close_reason || "");
        const derivedReason = /^(game_|auto_daily_)/i.test(reasonValue);
        const exitReason = hasNetPnl || !derivedReason
          ? formatSettlementExitReason(reasonValue, hasNetPnl ? netPnl : undefined)
          : "Completed";
        const margin = settlement.margin_usd;
        const marginLabel = typeof margin === "number" && Number.isFinite(margin)
          ? `Margin ${money(margin)}`
          : "";
        return <div className="activity-row synthetic-settlement-row" key={settlement.id || `${settlement.market}-${settlement.closed_at}`}>
          <div className="activity-info">
            <strong>{settlement.market || "Synthetic market"} · {String(settlement.direction || "—").toUpperCase()}{mode ? ` · ${mode}` : ""} · closed</strong>
            <small>{marginLabel ? `${marginLabel} · ` : ""}P&amp;L <b className={hasNetPnl && netPnl > 0 ? "up" : hasNetPnl && netPnl < 0 ? "down" : ""}>{pnlLabel}</b> · {exitReason}</small>
          </div>
        </div>;
      })}
  </section>;
}

export function SyntheticWorkspace({ account, environment, hasLoadedDashboard, marketChart: MarketChart, onDashboardPatch, onNotice, onPickStrategy, request, reload, store }: SyntheticWorkspaceProps) {
  const settlementScopeRef = useRef(`${environment}:${account.user.id}`);
  const [confirmedSettlements, setConfirmedSettlements] = useState(account.synthetic?.recent_settlements || []);
  useEffect(() => {
    const scope = `${environment}:${account.user.id}`;
    const settlements = account.synthetic?.recent_settlements;
    if (settlementScopeRef.current !== scope) {
      settlementScopeRef.current = scope;
      setConfirmedSettlements(Array.isArray(settlements) ? settlements : []);
      return;
    }
    if (Array.isArray(settlements) && settlements.length) setConfirmedSettlements(settlements);
  }, [account.synthetic?.recent_settlements, account.user.id, environment]);
  const [market, setMarket] = useState<Market>("SYN-25");
  const marketRef = useRef(market);
  useEffect(() => {
    const linkedMarket = syntheticMarketFromSearch(window.location.search);
    if (linkedMarket) {
      marketRef.current = linkedMarket;
      setMarket(linkedMarket);
    }
    const params = new URLSearchParams(window.location.search);
    if (params.has("tm_market")) {
      params.delete("tm_market");
      const query = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
      );
    }
  }, []);
  const resourceKey = syntheticSnapshotKey(account.user.id, environment, market);
  const snapshots = useDeskSelector(store, selectSnapshots);
  const storedSnapshot = snapshots?.[resourceKey] ?? null;
  const fallbackSnapshot = useMemo<Snapshot>(() => ({ market, partial: true, latest: { market }, ticks: [], positions: [], settings: {} }), [market]);
  const snapshot = storedSnapshot?.market === market ? storedSnapshot : fallbackSnapshot;
  const syntheticBot = account.bots.find((bot) => bot.product === "synthetic");
  const hasSyntheticAllocation = environment === "testnet" && account.user.is_admin
    || Number(syntheticBot?.capital_usd || 0) > 0;
  const snapshotPositionCount = snapshot.positions.length;
  const [snapshotCheckedKey, setSnapshotCheckedKey] = useState<string | null>(null);
  const [snapshotRefreshFailed, setSnapshotRefreshFailed] = useState(false);
  const [hasStartedTradeThisSession, setHasStartedTradeThisSession] = useState(false);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [quoteError, setQuoteError] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    if (snapshotPositionCount > 0) setHasStartedTradeThisSession(true);
  }, [snapshotPositionCount]);
  useResourcePoller<ProductPnlSummaryData>(async (_token, signal) => {
    const result = await request("/v1/synthetic/pnl-summary", { signal }, environment);
    const summary = result.summary;
    if (
      !summary ||
      typeof summary.last_24h_usd !== "number" ||
      !Number.isFinite(summary.last_24h_usd) ||
      typeof summary.all_time_usd !== "number" ||
      !Number.isFinite(summary.all_time_usd)
    ) {
      throw new TypeError("Synthetic P&L response did not contain a complete summary.");
    }
    return {
      last_24h_usd: summary.last_24h_usd,
      all_time_usd: summary.all_time_usd,
    };
  }, (summary) => {
    onDashboardPatch((current) => current ? {
      ...current,
      synthetic: {
        ...current.synthetic,
        pnl_summary: summary,
      },
    } : current);
  }, 15_000, true, `synthetic-pnl:${account.user.id}:${environment}`, (error) => {
    logDeskFailure("synthetic.pnl-summary", error);
  }, "Synthetic");
  const pending = useDeskSelector(store, (state) => state.actions);
  const pendingFor = (key: string) => Boolean(pending[key as ActionKey]?.pending);
  const update = useCallback((next: Snapshot | null | ((current: Snapshot | null) => Snapshot | null)) => {
    const storedSnapshots = store.getState().resources.syntheticSnapshots as SyntheticSnapshots | null;
    const allSnapshots = storedSnapshots || {};
    const current = allSnapshots[resourceKey] ?? null;
    const value = typeof next === "function" ? (next as (current: Snapshot | null) => Snapshot | null)(current ?? fallbackSnapshot) : next;
    const updatedSnapshots = { ...allSnapshots };
    if (value) updatedSnapshots[resourceKey] = value;
    else delete updatedSnapshots[resourceKey];
    store.applyResource("syntheticSnapshots", updatedSnapshots);
  }, [fallbackSnapshot, resourceKey, store]);
  useEffect(() => {
    setQuoteError(false);
    setSnapshotRefreshFailed(false);
  }, [environment, market]);
  useResourcePoller<Snapshot>(async (_token, signal) => {
    try {
      const response = await request("/v1/synthetic/" + market + "?view=trading", { signal }, environment) as Snapshot;
      if (response.market !== market || !Array.isArray(response.positions)) {
        throw new TypeError("Synthetic snapshot did not match the selected market.");
      }
      const positionsNeedPreserving = response.positions_available === false
        || response.positions_stale === true
        || account.synthetic?.positions_available === false;
      const current = (store.getState().resources.syntheticSnapshots as SyntheticSnapshots | null)?.[resourceKey];
      return positionsNeedPreserving && current?.market === market
        ? { ...response, positions: current.positions }
        : response;
    }
    catch (error) {
      if (signal.aborted) throw error;
      logDeskFailure("synthetic.snapshot", error);
      if (marketRef.current === market) {
        setSnapshotRefreshFailed(true);
      }
      throw error;
    }
  }, (next) => {
    if (next.market !== marketRef.current) return;
    setSnapshotCheckedKey(resourceKey);
    setSnapshotRefreshFailed(false);
    update((current) => (next.positions_available === false || next.positions_stale === true || account.synthetic?.positions_available === false) && current?.market === market
      ? { ...next, positions: current.positions }
      : next);
  }, 5000, true, `synthetic:${environment}:${market}`, (error) => logDeskFailure("synthetic.snapshot", error), "Synthetic");
  const signalsResource = useResourcePoller<Signal[]>(async (_token, signal) => {
    const result = await request("/v1/synthetic/signals?market=" + market + "&limit=10", { signal });
    if (!Array.isArray(result.signals)) throw new TypeError("Synthetic signals response was incomplete.");
    return result.signals as Signal[];
  }, (next) => {
    if (market !== marketRef.current) return;
    setSignals((current) => current.length === next.length && current.every((signal, index) => {
      const updated = next[index];
      return signal.id === updated.id && signal.market === updated.market && signal.direction === updated.direction
        && signal.reference_price === updated.reference_price && signal.expires_at === updated.expires_at;
    }) ? current : next);
  }, 2000, true, `synthetic-signals:${environment}:${market}`, (error) => logDeskFailure("synthetic.signals", error), "Synthetic");
  useResourcePoller<Record<string, unknown>>(async (_token, signal) => {
    const stream = await request("/v1/synthetic/stream?market=" + market, { signal }, environment) as Record<string, unknown>;
    const latest = stream.latest as Snapshot["latest"] | null | undefined;
    const price = Number(latest?.reference ?? latest?.price);
    if (
      stream.market !== market
      || !Array.isArray(stream.ticks)
      || !latest
      || (latest.market && latest.market !== market)
      || !Number.isFinite(price)
      || price <= 0
      || !Number.isInteger(Number(latest.sequence))
    ) {
      throw new TypeError("Synthetic quote response did not match the selected market.");
    }
    return stream;
  }, (stream) => {
    if (market !== marketRef.current) return;
    const latest = stream.latest as Snapshot["latest"];
    const price = Number(latest?.reference ?? latest?.price);
    if ((latest?.market && latest.market !== market) || !Number.isFinite(price) || price <= 0 || !Number.isInteger(Number(latest?.sequence))) {
      setQuoteError(true);
      return;
    }
    setQuoteError(false);
    const storedQuotes = store.getState().resources.syntheticQuotes as SyntheticQuotes | null;
    store.applyResource("syntheticQuotes", {
      ...(storedQuotes || {}),
      [resourceKey]: {
        market,
        latest,
        ticks: Array.isArray(stream.ticks) ? stream.ticks as Snapshot["ticks"] : [],
        history_available: typeof stream.history_available === "boolean" ? stream.history_available : undefined,
        history_stale: stream.history_stale === true,
        received_at: Date.now(),
        server_updated_at: Number(stream.updated_at),
      } satisfies SyntheticQuote,
    });
  }, 1000, true, `synthetic-quotes:${environment}:${market}`, (error) => {
    logDeskFailure("synthetic.quotes", error);
    setQuoteError(true);
  }, "Synthetic", true, (previous, incoming) => {
    const toTicks = (value: unknown): Array<{ market: string; sequence: number; price: number; timestamp?: number }> =>
      Array.isArray(value) ? value.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const tick = item as Record<string, unknown>;
        const price = Number(tick.reference ?? tick.price);
        const sequence = Number(tick.sequence);
        const tickMarket = String(tick.market || market);
        if (tickMarket !== market || !Number.isInteger(sequence) || !Number.isFinite(price) || price <= 0) return [];
        const rawTime = tick.timestamp ?? tick.created_at;
        return [{ market, sequence, price, ...(Number.isFinite(Number(rawTime)) ? { timestamp: Number(rawTime) } : {}) }];
      }) : [];
    const latest = incoming.latest as Snapshot["latest"] | null | undefined;
    const mergedTicks = mergeSyntheticTicks(
      toTicks(previous?.ticks),
      [...toTicks(incoming.ticks), ...toTicks(latest ? [latest] : [])],
      market,
    );
    return {
      ...previous,
      ...incoming,
      market,
      ticks: mergedTicks.map((tick) => ({
        market: tick.market,
        sequence: tick.sequence,
        price: tick.price,
        reference: tick.price,
        timestamp: tick.timestamp,
      })),
      latest: latest ?? previous?.latest,
      history_available: typeof incoming.history_available === "boolean"
        ? incoming.history_available
        : previous?.history_available,
      history_stale: typeof incoming.history_stale === "boolean"
        ? incoming.history_stale
        : previous?.history_stale,
    };
  });
  const inFlightActionKeysRef = useRef(new Set<ActionKey>());
  const actionKey = (path: string, payload: Record<string, unknown>) => {
    const position = path.match(/^\/v1\/synthetic\/positions\/([^/]+)\/close$/); const bot = path.match(/^\/v1\/bots\/(\d+)\/actions$/);
    if (path === "/v1/synthetic/actions") {
      const action = String(payload.action || "action");
      const key = action === "open"
        ? `synthetic-testnet:open:${String(payload.market || "")}:${String(payload.direction || "")}`
        : `synthetic-testnet:${action}`;
      return key as ActionKey;
    }
    if (position) return ("synthetic-position:" + position[1] + ":close") as ActionKey;
    if (bot) return ("bot:" + bot[1] + ":" + String(payload.action || "action")) as ActionKey;
    return (path + ":action") as ActionKey;
  };
  const act = async (path: string, payload: Record<string, unknown>) => {
    const key = actionKey(path, payload);
    if (inFlightActionKeysRef.current.has(key) || pendingFor(key)) return false;
    inFlightActionKeysRef.current.add(key);
    // These actions are attached to the engine's durable 30-second execution
    // window. Keep the browser attached long enough to receive that outcome
    // instead of aborting at the generic 15-second desk timeout.
    const durableAction = /^\/v1\/synthetic\/positions\/[^/]+\/close$/.test(path);
    const shouldReconcile = durableAction || (path === "/v1/synthetic/actions" && payload.action === "open");
    const actionLabel = durableAction ? "Submitting close request…" : null;
    if (actionLabel) onNotice(actionLabel);
    try {
      const response = await store.runAction(key, () => request(path, { method: "POST", body: JSON.stringify(payload) }, environment, durableAction ? 40_000 : undefined));
      if (response.position || (path === "/v1/synthetic/actions" && payload.action === "open")) setHasStartedTradeThisSession(true);
      if (response.position) {
        update((current) => current ? { ...current, positions: [response.position, ...current.positions.filter((item) => item.id !== response.position.id)] } : current);
        if (response.position.status === "closed" && response.position.id) {
          onDashboardPatch((current) => {
            if (!current) return current;
            const previous = current.synthetic?.recent_settlements || [];
            const settlement = {
              id: String(response.position.id),
              market: response.position.market,
              mode: response.position.mode,
              direction: response.position.direction,
              margin_usd: response.position.margin_usd,
              user_net_pnl_usd: response.position.user_net_pnl_usd,
              close_reason: response.position.close_reason,
              closed_at: response.position.closed_at,
            };
            const recent_settlements = [settlement, ...previous.filter((item) => item.id !== settlement.id)]
              .sort((left, right) => Number(right.closed_at || 0) - Number(left.closed_at || 0))
              .slice(0, 8);
            return { ...current, synthetic: { ...current.synthetic, recent_settlements } };
          });
        }
      }
      const bot = path.match(/^\/v1\/bots\/(\d+)\/actions$/);
      if (bot && payload.action === "topup") onDashboardPatch((current) => current ? { ...current, wallet: response.wallet ? { ...current.wallet, ...response.wallet } : current.wallet, bots: current.bots.map((item) => item.id === bot[1] ? { ...item, ...(response.bot || {}) } : item) } : current);
      onNotice(payload.action === "open" ? "Synthetic position opened." : payload.action === "reset" ? "Synthetic account reset." : durableAction ? "Synthetic position closed." : "Synthetic update saved.");
      return true;
    } catch (error) {
      logDeskFailure("synthetic.action", error);
      onNotice("Synthetic update not confirmed yet. Your allocation remains protected.");
      throw error;
    } finally {
      inFlightActionKeysRef.current.delete(key);
      if (shouldReconcile) {
        void reload().catch((error) => logDeskFailure("synthetic.dashboard-reconcile", error));
      }
    }
  };
  const syntheticAutoOn = syntheticBot?.state === "running" && hasSyntheticAllocation;
  const syntheticClosing = syntheticBot?.state === "closing";
  const snapshotResolved = snapshotCheckedKey === resourceKey;
  const positionsPending = hasSyntheticAllocation && !snapshotResolved && !snapshotRefreshFailed;
  const positionsUnavailable = hasSyntheticAllocation && (
    (!snapshotResolved && snapshotRefreshFailed)
    || (snapshotResolved && (
      snapshot.positions_available === false
      || snapshot.positions_stale === true
      || account.synthetic?.positions_available === false
    ))
  );
  const capacityPending = !snapshotResolved && !snapshotRefreshFailed;
  const snapshotPending = positionsPending || positionsUnavailable;
  // Capacity preferences are a secondary read. A slow settings lookup must
  // not leave an otherwise live Synthetic workspace in a permanent checking
  // state; capacityValue renders an em dash until the server confirms it.
  const statusDataPending = positionsPending;
  const hasOpenSyntheticPosition = snapshot.positions.some((position) => position.status === "open");
  const executionStatus = syntheticBot?.state === "paused"
    ? "Paused"
    : syntheticClosing
      ? "Closing allocation"
      : statusDataPending
        ? "Checking"
        : hasOpenSyntheticPosition
          ? "Position open"
          : syntheticAutoOn
            ? "Monitoring"
            : "Waiting for funding";
  const executionLabel = syntheticBot?.state === "paused"
    ? "PAUSED"
    : syntheticClosing
      ? "CLOSING"
      : statusDataPending
        ? "CHECKING"
        : hasOpenSyntheticPosition
          ? "OPEN"
          : syntheticAutoOn
            ? "MONITORING"
            : "WAITING";
  const recentSettlements = confirmedSettlements.length
    ? confirmedSettlements
    : account.synthetic?.recent_settlements || [];
  const hasTradeHistory = account.ledger.some((entry) => Boolean(entry.trade_detail))
    || Boolean(account.memecoin?.recent_settlements?.length)
    || Boolean(account.synthetic?.recent_settlements?.length)
    || Boolean(account.synthetic?.open_positions?.length)
    || snapshot.positions.length > 0
    || hasStartedTradeThisSession;
  const shouldShowStrategyPicker = environment === "mainnet" && account.bots.length === 0 && !hasTradeHistory && !snapshotPending;
  const testnetLongPayload = { action: "open", market, direction: "long", amount: 20 };
  const testnetShortPayload = { action: "open", market, direction: "short", amount: 20 };
  const testnetResetPayload = { action: "reset" };
  const testnetLongKey = actionKey("/v1/synthetic/actions", testnetLongPayload);
  const testnetShortKey = actionKey("/v1/synthetic/actions", testnetShortPayload);
  const testnetResetKey = actionKey("/v1/synthetic/actions", testnetResetPayload);
  return <DeskLocalized><div className="desk-screen"><div className="gradient-panel synthetic-pilot">
    <div className="synthetic-market-header">
      <div className="synthetic-market-title-region"><h2>{market}</h2><MemoizedQuoteStatus environment={environment} error={quoteError} market={market} store={store} /></div>
      <div className="synthetic-market-action-region"><button type="button" className="small-action synthetic-help-link" onClick={() => setHelpOpen(true)}>How quotes work</button></div>
    </div>
    <div className="segment-control synthetic-market-rail" role="group" aria-label="Synthetic markets">
      {SYNTHETIC_MARKETS.map((item) => <button key={item} className={market === item ? "active" : ""} aria-pressed={market === item} onClick={() => { if (item !== market) { setSignals([]); marketRef.current = item; setMarket(item); } }}>{item}</button>)}
    </div>
    <div id="synthetic-market-snapshot" aria-label={market + " market snapshot"}>
      <MemoizedSyntheticMarketData account={account} environment={environment} executionLabel={executionLabel} market={market} marketChart={MarketChart} snapshot={snapshot} store={store} syntheticAutoOn={syntheticAutoOn} />
      <ProductPnlSummary product="Synthetic" summary={account.synthetic?.pnl_summary} />
      {environment === "mainnet" ? <>
        <section className="synthetic-auto-panel" aria-labelledby="synthetic-auto-title">
          <div className="synthetic-auto-heading">
            <div className="synthetic-auto-title"><h3 id="synthetic-auto-title">Automatic execution</h3><p>Auto uses your funded Synthetic allocation and includes eligible top-ups automatically.</p></div>
            <div className="synthetic-auto-state" role="status" aria-live="polite" aria-atomic="true"><span className={"status-chip " + (syntheticAutoOn ? "running" : "paused")}><i />{executionStatus}</span></div>
          </div>
          <div className="synthetic-auto-capacity" aria-label="Auto available and locked margin" aria-busy={capacityPending}><span>Auto available <b>{capacityValue(snapshot.execution?.auto_available_usd, capacityPending)}</b></span><span>Auto locked margin <b>{capacityValue(snapshot.execution?.auto_locked_usd, capacityPending)}</b></span></div>
          {shouldShowStrategyPicker && <button type="button" className="primary-action synthetic-strategy-entry" onClick={onPickStrategy}>Pick a strategy <ChevronRight size={14} /></button>}
        </section>
        <SyntheticSignalList signals={signals} hasResolved={signalsResource.hasResolved} />
      </> : account.user.is_admin ? <div className="button-row">
        <button className="small-action" disabled={pendingFor(testnetLongKey)} aria-busy={pendingFor(testnetLongKey)} onClick={() => void act("/v1/synthetic/actions", testnetLongPayload).catch(() => undefined)}>{pendingFor(testnetLongKey) ? "Opening…" : "Open $20 long"}</button>
        <button className="small-action" disabled={pendingFor(testnetShortKey)} aria-busy={pendingFor(testnetShortKey)} onClick={() => void act("/v1/synthetic/actions", testnetShortPayload).catch(() => undefined)}>{pendingFor(testnetShortKey) ? "Opening…" : "Open $20 short"}</button>
        <button className="danger-action" disabled={pendingFor(testnetResetKey)} aria-busy={pendingFor(testnetResetKey)} onClick={() => void act("/v1/synthetic/actions", testnetResetPayload).catch(() => undefined)}>{pendingFor(testnetResetKey) ? "Resetting…" : "Reset account"}</button>
      </div> : <p>Switch to mainnet to access Synthetic.</p>}
      {hasSyntheticAllocation && <SyntheticPositionList positions={snapshot.positions} pending={positionsPending} confirmed={snapshotResolved && !positionsUnavailable} pendingFor={pendingFor} onClose={(positionId) => void act("/v1/synthetic/positions/" + positionId + "/close", {}).catch(() => undefined)} />}
      <SyntheticSettlementList settlements={recentSettlements} hasLoaded={hasLoadedDashboard} />
    </div>
  </div>
  {helpOpen && <AccessibleDialog label="How Synthetic quotes work" onClose={() => setHelpOpen(false)}><span className="eyebrow">SYNTHETIC QUOTES</span><h2>How quotes work</h2><p>Each index uses TradeMemo’s market feed. The displayed reference updates about once a second; it is not an external spot-market price.</p><div className="fact-block"><span>ORDER PRICE <b>Checked again at execution</b></span><span>SPREAD <b>Shown before review</b></span><span>TIER FEE <b>Applied at execution</b></span></div><p>New entries use the latest confirmed quote. Existing positions remain unchanged until a valid close can be priced.</p><button type="button" className="primary-action" onClick={() => setHelpOpen(false)}>Back to market</button></AccessibleDialog>}
  </div></DeskLocalized>;
}
