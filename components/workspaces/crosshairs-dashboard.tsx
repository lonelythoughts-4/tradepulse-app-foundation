"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useSpring } from "motion/react";
import { AccessibleDialog } from "../accessible-dialog";
import { paperEventLabel } from "../../lib/paper-event-label";
import { type PaperRequest } from "./paper-admin-panel";
import { money } from "./shared-ui";
import { useResourcePoller } from "./use-resource-poller";
import { scopeCopySelectionToDomain, type CopyTradingDomain } from "./copytrading-domain-scope";
import styles from "./trading-research.module.css";

type Domain = CopyTradingDomain;
type Trader = { chain: string; wallet: string; rank: number; profile: Record<string, unknown> };
type Position = { id: string; assetId: string; shares: string; cost: string; realized: string; status: string;
  tokenName?: string | null; sourceRoundTrip?: unknown;
  targetChain?: string | null; targetWallet?: string | null; markValue?: string | null; exitValue?: string | null;
  traderRank?: number | null;
  copied_wallet?: string | null; token_symbol?: string | null; markPrice?: string | null;
  valuationStatus?: string; chain?: string; tokenAddress?: string; tokenSymbol?: string | null;
  questionTitle?: string; outcome?: string | null; shareCount?: string; avgEntryPrice?: string | null;
  liveMarkPrice?: string | null; unrealizedPnl?: string | null; realizableExitValue?: string | null; assetName?: string;
  closesAt?: number | null };
type Subscription = { chain: string; wallet: string; maxUsd: string; allocationUsd?: string;
  copyKind?: "PRIMARY COPY" | "AUTO-RELAY" };
type Event = { id: string; kind: string; positionId?: string; cashDelta: string; createdAt: number; targetChain?: string | null;
  targetWallet?: string | null; traderRank?: number | null; receipt: Record<string, unknown>;
  notification?: Record<string, unknown> | null };
type CopyTelemetry = { copyFidelityPercent: number | null; avgSlippageDriftPercent: number | null;
  avgReactionLatencyMs: number | null; sampleCount: number; windowMs: number };
type StreamHealth = { ws_connected: boolean; last_event_ms_ago: number | null; blocks_scanned: number;
  engine_heartbeat_ms_ago?: number | null; streams?: Record<string, { ws_connected: boolean;
    last_event_at_ms: number | null; blocks_scanned: number }> };
type Snapshot = { asOf: number; selected: null | { id: string; cash: string; startingCash?: string | null; positions: Position[]; openPositions?: Position[]; events: Event[];
  targetEvents: Array<{ id: string; chain: string; wallet: string; traderRank?: number | null; kind: string; createdAt: number; receipt: Record<string, unknown> }>;
  subscriptions: Subscription[]; traders: Trader[]; allocationBasis?: string; allocationTargetCount?: number;
  dailyPace?: { executions24h: number; target: number };
  marketPreferences?: { closingSoon: boolean; autoActivePace: boolean; autoHunt: boolean };
  autoHuntStatus?: { networksLive: number; networks: Record<string, { live: boolean; lastScanAt: number | null }> };
  portfolio?: { markValue: string | null; exitValue: string | null };
  relay?: { chain: string; wallet: string; capUsd: string; attachedAt: number } | null;
  primaryQuietMs?: number | null; copyTelemetry?: CopyTelemetry; streamHealth?: StreamHealth;
  active_subscriptions_count?: number; last_raw_event_at?: number | null; last_skip_reason?: string;
  ws_connected?: boolean; last_event_ms_ago?: number | null; blocks_scanned?: number;
  paceStatus?: { enabled: boolean; executions24h: number; target: number;
    primaryQuietMs: number | null; relayActive: boolean } } };
type FillToast = { id: string; scope: string; positionId: string; network: string; assetName: string; traderAddress: string; txHash: string;
  explorerUrl: string; executedUsd: number; fillPrice: number; expiresAt: number };

const SCALE = 1_000_000;
const UNLIMITED = "9223372036854775807";
const units = (value: string | number) => Number(value) / SCALE;
const fmt = (value: string | number) => money(units(value));
const cryptoPrice = (value: number) => value > 0 && value < 0.01
  ? `$${value.toLocaleString("en-US", { maximumSignificantDigits: 8, useGrouping: false })}` : money(value);
const targetKey = (chain: string, wallet: string) => `${chain}:${wallet.toLowerCase()}`;
const shorten = (wallet: string) => wallet.length > 12 ? `${wallet.slice(0, 6)}...${wallet.slice(-4)}` : wallet;

function benchmarkDetails(value: unknown, showName = false) {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const chain = String(source.chain || "");
  if (chain !== "SOLANA" && chain !== "BASE" && chain !== "ETHEREUM" && chain !== "POLYGON") return null;
  const wallet = String(source.copied_wallet || "");
  const buy = String(source.entry_tx_hash || "");
  const sell = String(source.exit_tx_hash || "");
  const hashPattern = chain === "SOLANA" ? /^[1-9A-HJ-NP-Za-km-z]{64,88}$/ : /^0x[0-9a-fA-F]{64}$/;
  const sells = (Array.isArray(source.exit_tx_hashes) ? source.exit_tx_hashes.map(String) : [sell]).filter(hash => hashPattern.test(hash));
  const walletPattern = chain === "SOLANA" ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ : /^0x[0-9a-fA-F]{40}$/;
  const tx = chain === "SOLANA" ? "https://solscan.io/tx/" : chain === "BASE" ? "https://basescan.org/tx/"
    : chain === "ETHEREUM" ? "https://etherscan.io/tx/" : "https://polygonscan.com/tx/";
  const account = chain === "SOLANA" ? "https://solscan.io/account/" : chain === "BASE" ? "https://basescan.org/address/"
    : chain === "ETHEREUM" ? "https://etherscan.io/address/" : "https://polygonscan.com/address/";
  const pct = Number(source.benchmark_pct_return);
  const deployed = Number(source.deployed_usd);
  const exit = source.exit_usd == null ? null : Number(source.exit_usd);
  return <span>
    {showName && <>{String(source.token_name || "Crypto asset")} · ${String(source.token_symbol || "")} · </>}
    {chain} ·{" "}
    {walletPattern.test(wallet) && <>Source <a href={account + wallet} target="_blank" rel="noopener noreferrer" title={wallet}>{shorten(wallet)}</a> · </>}
    {hashPattern.test(buy) && <a href={tx + buy} target="_blank" rel="noopener noreferrer">BUY</a>}
    {sells.map((hash, index) => <span key={hash}> · <a href={tx + hash} target="_blank" rel="noopener noreferrer">SELL{sells.length > 1 ? ` ${index + 1}` : ""}</a></span>)}
    {Number.isFinite(pct) && <> · Source {(pct * 100).toFixed(2)}%</>}
    {Number.isFinite(deployed) && deployed > 0 && <> · {money(deployed)} → {exit == null ? "Open" : money(exit)}</>}
  </span>;
}
const hiddenOutcomeFields = new Set(["outcome", "outcomename", "outcomelabel", "resolvedoutcome", "winningoutcome"]);
const withoutOutcomeLabels = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutOutcomeLabels);
  if (!value || typeof value !== "object") return value;
  const masked: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!hiddenOutcomeFields.has(key.replace(/[_-]/g, "").toLowerCase())) masked[key] = withoutOutcomeLabels(item);
  }
  return masked;
};
const isOpenPosition = (position: Position) => ["OPEN", "ILLIQUID", "ILLIQUID_RUGGED"].includes(position.status)
  && Number(position.shares) > 0;
const isActive = (timestamp: unknown) => {
  const age = Date.now() - Number(timestamp);
  return Number.isFinite(age) && age >= 0 && age < 15 * 60_000;
};
const liveStatus = (timestamp: unknown) => {
  const age = Date.now() - Number(timestamp);
  return Number.isFinite(age) && age >= 0 && age < 15 * 60_000
    ? `ACTIVE ${age < 60_000 ? "just now" : `${Math.floor(age / 60_000)}m ago`}` : "IDLE";
};
const formatHold = (seconds: unknown) => {
  if (seconds == null || !Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return "—";
  const minutes = Math.max(1, Math.round(Number(seconds) / 60));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};
const intradayEligible = (profile: Record<string, unknown>) => {
  const trades = Number(profile.trades_24h || 0);
  const hold = Number(profile.avg_hold_duration_active_seconds ?? profile.avg_hold_duration_seconds);
  return trades >= 10 && Number.isFinite(hold) && hold >= 30 && hold <= 4 * 60 * 60;
};
const elapsedAge = (milliseconds: number | null | undefined, missing = "No recent event") => {
  if (milliseconds == null) return missing;
  if (milliseconds < 60_000) return "just now";
  if (milliseconds < 3_600_000) return `${Math.floor(milliseconds / 60_000)}m ago`;
  if (milliseconds < 86_400_000) return `${Math.floor(milliseconds / 3_600_000)}h ago`;
  return `${Math.floor(milliseconds / 86_400_000)}d ago`;
};
const explorerAddress = (chain: string, wallet: string) => chain === "POLYMARKET"
  ? `https://polymarket.com/profile/${encodeURIComponent(wallet)}`
  : `${({ SOLANA: "https://solscan.io/account/", BASE: "https://basescan.org/address/",
      ETHEREUM: "https://etherscan.io/address/", POLYGON: "https://polygonscan.com/address/" } as Record<string, string>)[chain] || ""}${encodeURIComponent(wallet)}`;

function merge(previous: Snapshot | undefined, incoming: Snapshot): Snapshot {
  if (!previous || !incoming.selected || previous.selected?.id !== incoming.selected.id) return incoming;
  if (incoming.asOf < previous.asOf) return previous;
  const oldEvents = new Map(previous.selected.events.map((event) => [event.id, event]));
  incoming.selected.events.forEach((event) => oldEvents.set(event.id, event));
  const mergedPositions = incoming.selected.positions.map((position) => {
    const old = previous.selected!.positions.find((item) => item.id === position.id);
    return { ...position, markValue: position.markValue ?? old?.markValue, exitValue: position.exitValue ?? old?.exitValue,
      questionTitle: position.questionTitle || old?.questionTitle,
      outcome: position.targetChain === "POLYMARKET" && isOpenPosition(position)
        ? null : position.outcome === null ? null : position.outcome || old?.outcome,
      tokenAddress: position.tokenAddress || old?.tokenAddress, tokenName: position.tokenName || old?.tokenName,
      tokenSymbol: position.tokenSymbol || old?.tokenSymbol,
      shareCount: position.shareCount ?? old?.shareCount, avgEntryPrice: position.avgEntryPrice ?? old?.avgEntryPrice,
      liveMarkPrice: position.liveMarkPrice ?? old?.liveMarkPrice, unrealizedPnl: position.unrealizedPnl ?? old?.unrealizedPnl,
      realizableExitValue: position.realizableExitValue ?? old?.realizableExitValue, assetName: position.assetName || old?.assetName,
      closesAt: position.closesAt ?? old?.closesAt };
  });
  const openMarketQuestions = new Map(mergedPositions.filter((position) =>
    position.targetChain === "POLYMARKET" && isOpenPosition(position))
    .map((position) => [position.id, position.questionTitle || "Polymarket market"]));
  const mergedEvents = [...oldEvents.values()].map((event) => {
    const positionId = event.positionId || String(event.receipt.position_id || "");
    const question = openMarketQuestions.get(positionId);
    if (!question) return event;
    const masked = withoutOutcomeLabels(event) as Event;
    const receipt = { ...masked.receipt };
    if ("asset_name" in receipt) receipt.asset_name = question;
    if ("assetName" in receipt) receipt.assetName = question;
    const notification = masked.notification && { ...masked.notification, asset_name: question };
    return { ...masked, receipt, notification };
  });
  const openPositions = mergedPositions.filter((position) =>
    ["OPEN", "ILLIQUID"].includes(position.status) && Number(position.shares) > 0);
  const cash = Number(incoming.selected.cash);
  const marksResolved = Number.isFinite(cash) && openPositions.every((position) =>
    position.markValue != null && Number.isFinite(Number(position.markValue)));
  const exitsResolved = Number.isFinite(cash) && openPositions.every((position) =>
    position.exitValue != null && Number.isFinite(Number(position.exitValue)));
  const derivedPortfolio = {
    markValue: marksResolved
      ? String(cash + openPositions.reduce((total, position) => total + Number(position.markValue), 0)) : null,
    exitValue: exitsResolved
      ? String(cash + openPositions.reduce((total, position) => total + Number(position.exitValue), 0)) : null,
  };
  return { ...incoming, selected: { ...incoming.selected,
    events: mergedEvents.sort((a, b) => b.createdAt - a.createdAt),
    positions: mergedPositions,
    openPositions,
    targetEvents: [...new Map([...previous.selected.targetEvents, ...incoming.selected.targetEvents]
      .map((event) => [event.id, event])).values()].sort((a, b) => b.createdAt - a.createdAt),
    marketPreferences: incoming.selected.marketPreferences ?? previous.selected.marketPreferences,
    autoHuntStatus: incoming.selected.autoHuntStatus ?? previous.selected.autoHuntStatus,
    dailyPace: incoming.selected.dailyPace ?? previous.selected.dailyPace,
    copyTelemetry: incoming.selected.copyTelemetry ?? previous.selected.copyTelemetry,
    paceStatus: incoming.selected.paceStatus ?? previous.selected.paceStatus,
    active_subscriptions_count: incoming.selected.active_subscriptions_count ?? previous.selected.active_subscriptions_count,
    last_raw_event_at: Object.prototype.hasOwnProperty.call(incoming.selected, "last_raw_event_at")
      ? incoming.selected.last_raw_event_at : previous.selected.last_raw_event_at,
    last_skip_reason: incoming.selected.last_skip_reason ?? previous.selected.last_skip_reason,
    portfolio: {
      markValue: incoming.selected.portfolio?.markValue ?? derivedPortfolio.markValue
        ?? previous.selected.portfolio?.markValue ?? null,
      exitValue: incoming.selected.portfolio?.exitValue ?? derivedPortfolio.exitValue
        ?? previous.selected.portfolio?.exitValue ?? null,
    },
  } };
}

function AnimatedValue({ value, format, reduceMotion, label, flashOnChange }: { value: number | null;
  format: (value: number) => string; reduceMotion: boolean; label: string; flashOnChange?: boolean }) {
  const spring = useSpring(value ?? 0, { stiffness: 420, damping: 28 });
  const [displayValue, setDisplayValue] = useState<number | null>(value);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  const previousValue = useRef<number | null>(value);
  useMotionValueEvent(spring, "change", (next) => {
    setDisplayValue(next);
  });
  useEffect(() => {
    if (value === null) {
      spring.jump(0);
      setDisplayValue(null);
      return;
    }
    if (reduceMotion) spring.jump(value);
    else spring.set(value);
    if (reduceMotion) setDisplayValue(value);
  }, [reduceMotion, spring, value]);
  useEffect(() => {
    const previous = previousValue.current;
    previousValue.current = value;
    if (!flashOnChange || value === null || previous === null || value === previous) return;
    setFlash(value > previous ? "up" : "down");
    const timer = window.setTimeout(() => setFlash(null), 220);
    return () => window.clearTimeout(timer);
  }, [flashOnChange, value]);
  return <motion.span className={`${styles.animatedValue} ${flash === "up" ? styles.valueFlashUp : flash === "down" ? styles.valueFlashDown : ""}`}
    aria-label={label}>{displayValue === null ? "—" : format(displayValue)}</motion.span>;
}

function CrosshairReticle({ active, scanning, reduceMotion }: { active: boolean; scanning: boolean; reduceMotion: boolean }) {
  return <motion.span aria-hidden="true" className={styles.reticle}
    initial={reduceMotion ? { opacity: 0, scale: 1 } : { opacity: 0, scale: 0.56 }}
    animate={reduceMotion ? { opacity: active ? 1 : 0, scale: 1 } : active ? scanning ? {
      opacity: [0.94, 0.65, 0.94], scale: [1, 1.04, 1],
    } : { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.78 }}
    transition={reduceMotion ? { duration: 0.12 } : active && scanning
      ? { type: "spring", stiffness: 420, damping: 28, repeat: Infinity, repeatType: "mirror", repeatDelay: 0.18 }
      : { type: "spring", stiffness: 420, damping: 28 }} />;
}

export function CrosshairsDashboard({ request, environment, domain }: { request: PaperRequest; environment?: "mainnet" | "testnet"; domain: Domain }) {
  const reduceMotion = Boolean(useReducedMotion());
  const itemTransition = { duration: reduceMotion ? 0.12 : 0.2, ease: [0.16, 1, 0.3, 1] as const };
  const itemMotion = { initial: { opacity: 0, y: reduceMotion ? 0 : 4 }, animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: reduceMotion ? 0 : -2 }, transition: itemTransition };
  const snapshot = useResourcePoller<Snapshot>(async (_token, signal) =>
    await request(`/v1/copytrading?domain=${domain}`, { signal }, environment), () => {}, 30_000, true,
    `crosshairs:${domain}:${environment || "current"}`, () => {}, "Bots", true, merge);
  const latest = useRef(snapshot.data);
  latest.current = snapshot.data;
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [receiptState, setReceiptState] = useState<{ domain: Domain; environment?: "mainnet" | "testnet";
    selectedId: string; value: Record<string, unknown> } | null>(null);
  const [receiptCopyStatus, setReceiptCopyStatus] = useState("");
  const [radarSearch, setRadarSearch] = useState("");
  const [chainFilter, setChainFilter] = useState("ALL");
  const [specialtyFilter, setSpecialtyFilter] = useState("ALL");
  const [sortMode, setSortMode] = useState<"active" | "pnl" | "win" | "rank">(domain === "crypto" ? "active" : "pnl");
  const [customChain, setCustomChain] = useState(domain === "crypto" ? "SOLANA" : "POLYMARKET");
  const [customWallet, setCustomWallet] = useState("");
  const [copyState, setCopyState] = useState<Record<string, string>>({});
  const [fillToasts, setFillToasts] = useState<FillToast[]>([]);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const seenFillEvents = useRef<{ scope: string; ids: Set<string> }>({ scope: "", ids: new Set() });
  const setData = snapshot.setData;
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      while (!controller.signal.aborted) {
        try {
          const bridge = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData;
          const launch = new URLSearchParams(window.location.search).get("tgWebAppData")
            || new URLSearchParams(window.location.hash.replace(/^#/, "")).get("tgWebAppData") || "";
          const headers: Record<string, string> = { "X-Telegram-Init-Data": bridge || launch };
          if (environment) headers["X-TradePulse-Environment"] = environment;
          const response = await fetch(`/api/v1/copytrading/stream?domain=${domain}`, { headers, credentials: "same-origin",
            cache: "no-store", signal: controller.signal });
          if (!response.ok || !response.body) throw new Error();
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          try {
            while (!controller.signal.aborted) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true }).replace(/\r/g, "");
              let boundary: number;
              while ((boundary = buffer.indexOf("\n\n")) >= 0) {
                const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
                const line = frame.split("\n").find((part) => part.startsWith("data: "));
                if (!line) continue;
                const incoming = JSON.parse(line.slice(6)) as Snapshot;
                if (!latest.current || incoming.asOf >= latest.current.asOf) {
                  const next = merge(latest.current, incoming); latest.current = next; setData(next);
                }
              }
            }
          } finally { await reader.cancel().catch(() => {}); }
        } catch { /* Retain the last confirmed values while the stream reconnects. */ }
        if (!controller.signal.aborted) await new Promise<void>((resolve) => {
          const timer = window.setTimeout(finish, 3000);
          function finish() { window.clearTimeout(timer); controller.signal.removeEventListener("abort", finish); resolve(); }
          controller.signal.addEventListener("abort", finish, { once: true });
        });
      }
    };
    void run();
    return () => controller.abort();
  }, [domain, environment, setData]);

  const selected = useMemo(
    () => snapshot.data?.selected ? scopeCopySelectionToDomain(snapshot.data.selected, domain) : null,
    [domain, snapshot.data?.selected],
  );
  const receipt = receiptState && selected && receiptState.domain === domain
    && receiptState.environment === environment && receiptState.selectedId === selected.id ? receiptState.value : null;
  const setReceipt = (value: Record<string, unknown> | null) => {
    setReceiptState(value && selected ? { domain, environment, selectedId: selected.id, value } : null);
  };
  useEffect(() => {
    if (!selected) return;
    const scope = `${environment || "current"}:${domain}:${selected.id}`;
    const events = selected.events || [];
    if (seenFillEvents.current.scope !== scope) {
      seenFillEvents.current = { scope, ids: new Set(events.map((event) => event.id)) };
      setFillToasts([]);
      return;
    }
    const fresh = events.filter((event) => event.kind === "FILL" && !seenFillEvents.current.ids.has(event.id))
      .sort((a, b) => a.createdAt - b.createdAt);
    if (!fresh.length) return;
    const notices = fresh.map((event): FillToast => {
      seenFillEvents.current.ids.add(event.id);
      const notification = event.notification || {};
      const position = selected.positions.find((item) => item.id === event.positionId);
      const traderAddress = String(notification.trader_address || event.targetWallet || "");
      const txHash = String(notification.tx_hash || event.receipt.sourceTransaction || "");
      const explorerUrl = String(notification.explorer_url || "");
      return { id: event.id, scope, positionId: event.positionId || String(event.receipt.position_id || ""),
        network: String(notification.network || event.targetChain || ""),
        assetName: String(notification.asset_name || position?.assetName || position?.questionTitle
          || event.receipt.asset_id || "Asset"), traderAddress, txHash, explorerUrl,
        executedUsd: Number(notification.executed_usd || Number(event.receipt.notional || 0) / SCALE),
        fillPrice: Number(notification.fill_price || (Number(event.receipt.shares || 0)
          ? Number(event.receipt.notional || 0) / Number(event.receipt.shares) : 0)),
        expiresAt: Date.now() + 6500 };
    }).filter((notice) => notice.traderAddress && notice.txHash && notice.explorerUrl);
    if (notices.length) setFillToasts((current) => [...current, ...notices].slice(-3));
  }, [domain, environment, selected]);
  useEffect(() => {
    if (!fillToasts.length) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setFillToasts((current) => current.filter((item) => item.expiresAt > now));
    }, 500);
    return () => window.clearInterval(timer);
  }, [fillToasts.length]);
  useEffect(() => setSortMode(domain === "crypto" ? "active" : "pnl"), [domain]);
  const positions = selected?.positions || [];
  const openPositions = selected?.openPositions || positions.filter((position) => ["OPEN", "ILLIQUID"].includes(position.status) && Number(position.shares) > 0);
  const openMarketQuestions = new Map(positions.filter((position) =>
    position.targetChain === "POLYMARKET" && isOpenPosition(position))
    .map((position) => [position.id, position.questionTitle || "Polymarket market"]));
  const currentScope = `${environment || "current"}:${domain}:${selected?.id || "none"}`;
  const visibleFillToasts = fillToasts.filter((notice) => notice.scope === currentScope).map((notice) => {
    const question = openMarketQuestions.get(notice.positionId);
    return question ? { ...notice, assetName: question } : notice;
  });
  const receiptPositionId = String(receipt?.position_id || "");
  const receiptQuestion = openMarketQuestions.get(receiptPositionId);
  const visibleReceipt = receipt && receiptQuestion
    ? { ...(withoutOutcomeLabels(receipt) as Record<string, unknown>), market_question: receiptQuestion }
    : receipt;
  const calculatedBasis = Number(selected?.cash || 0) + positions.filter((position) => ["OPEN", "ILLIQUID"].includes(position.status) && Number(position.shares) > 0)
    .reduce((total, position) => total + Number(position.cost), 0);
  const capitalBasis = Number(selected?.allocationBasis ?? calculatedBasis);
  const equityBasis = Number(selected?.portfolio?.markValue ?? capitalBasis);
  const allocationCap = Math.max(0, Math.floor(equityBasis * 0.12));
  const subscriptions = selected?.subscriptions || [];
  const equalTargetCap = selected?.allocationTargetCount ? Math.floor(capitalBasis / selected.allocationTargetCount) : 0;
  const targetAllocation = (subscription: Subscription) => subscription.allocationUsd !== undefined
    ? Number(subscription.allocationUsd)
    : Math.min(equalTargetCap, subscription.maxUsd === UNLIMITED ? Number.MAX_SAFE_INTEGER : Number(subscription.maxUsd));
  const portfolioMarkValue = selected?.portfolio?.markValue;
  const currentCash = Number(selected?.cash);
  const totalEquity = Number(portfolioMarkValue);
  const openPositionCost = positions.filter((position) => ["OPEN", "ILLIQUID"].includes(position.status)
    && Number(position.shares) > 0).reduce((total, position) => total + Number(position.cost), 0);
  const deployedCapital = portfolioMarkValue != null && Number.isFinite(currentCash)
    && Number.isFinite(totalEquity) ? Math.max(0, totalEquity - currentCash) : openPositionCost;
  const autoPace = selected?.marketPreferences?.autoActivePace ?? true;
  const relaySubscription = subscriptions.find((subscription) => subscription.copyKind === "AUTO-RELAY");
  const streamHealth = selected?.streamHealth;
  const heartbeatAge = streamHealth?.engine_heartbeat_ms_ago;
  const engineHeartbeatFresh = heartbeatAge != null && heartbeatAge <= 15_000;
  const networkTotal = domain === "crypto" ? 4 : 1;
  const liveNetworkCount = selected?.autoHuntStatus?.networksLive ?? 0;
  const streamStatus = streamHealth?.ws_connected && engineHeartbeatFresh && liveNetworkCount > 0
      ? "LISTENING" : "RECONNECTING";
  const primaryQuietMs = selected?.paceStatus?.primaryQuietMs ?? selected?.primaryQuietMs ?? null;
  const relayStatusLabel = !autoPace
    ? relaySubscription ? "RELEASING" : "OFF"
    : relaySubscription ? `ACTIVE · ${relaySubscription.chain}`
      : !subscriptions.length ? "AUTO-HUNT ACTIVE"
        : primaryQuietMs != null && primaryQuietMs >= 20 * 60_000 ? "CHECKING CANDIDATES"
          : primaryQuietMs != null ? `WATCHING · ${Math.floor(primaryQuietMs / 60_000)}M IDLE` : "WATCHING TARGETS";
  const relayStatusClass = relaySubscription
    ? autoPace ? styles.relayActive : styles.streamReconnecting
    : !autoPace ? styles.streamIdle : styles.relayWatching;
  const paceCount = selected?.dailyPace?.executions24h ?? 0;
  const paceTarget = selected?.dailyPace?.target ?? 8;
  const allocatedPercent = (amount: number) => capitalBasis > 0 ? (amount / capitalBasis) * 100 : 0;

  const post = async (path: string, body: Record<string, unknown>, key: string): Promise<{ ok: boolean; result?: Record<string, unknown> }> => {
    if (!selected || pending[key]) return { ok: false };
    setPending((value) => ({ ...value, [key]: true }));
    setActionErrors((value) => ({ ...value, [key]: "" }));
    try {
      const result = await request(path, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId: selected.id, ...body }) }, environment, 30_000);
      void snapshot.refresh().catch(() => {});
      return { ok: true, result: result && typeof result === "object" ? result as Record<string, unknown> : {} };
    } catch (error) {
      void snapshot.refresh().catch(() => {});
      const responseMessage = error && typeof error === "object" && "responseMessage" in error
        ? String((error as { responseMessage?: unknown }).responseMessage || "") : "";
      setActionErrors((value) => ({ ...value, [key]: responseMessage || "Could not complete this action. Try again." }));
      return { ok: false };
    } finally { setPending((value) => ({ ...value, [key]: false })); }
  };
  const unlockCustom = async (subscription: Subscription, key: string) => {
    const response = await post("/targets/unlock", { chain: subscription.chain, wallet: subscription.wallet }, `target:${key}`);
    if (!response.ok) return;
    const result = response.result || {};
    const liquidations = Array.isArray(result.liquidations) ? result.liquidations as Array<Record<string, unknown>> : [];
    const exit = liquidations[0];
    const detail = exit
      ? ` · VWAP ${exit.exitVwap ? fmt(String(exit.exitVwap)) : "—"} · ${Number(exit.slippageBps || 0)} bps · PnL ${fmt(String(exit.realizedPnl || "0"))}`
      : "";
    setFeedback((value) => ({ ...value, [key]: `${paperEventLabel(result.eventName, "Target unlocked")}${detail}` }));
  };
  const setPreference = async (name: "closingSoon" | "autoActivePace", enabled: boolean) => {
    const key = `preference:${name}`;
    const result = await post("/targets/preferences", { [name]: enabled }, key);
    if (result.ok && selected) {
      const current = latest.current;
      if (current?.selected?.id === selected.id) {
        const next = { ...current, selected: { ...current.selected,
          marketPreferences: { closingSoon: current.selected.marketPreferences?.closingSoon ?? true,
            autoActivePace: current.selected.marketPreferences?.autoActivePace ?? true,
            autoHunt: true, [name]: enabled } } };
        latest.current = next; setData(next);
      }
    }
  };
  if (!selected) return <div className={`${styles.dashboard} ${styles.loadingDashboard}`} aria-busy="true" aria-label="Loading copy-trading radar">
    <section className={styles.allocationHeader}>
      <div className={styles.allocationStats}>{["Total Equity", "Allocation Cap", "Deployed (In Positions)", "Available USDC", "Daily Pace"].map((label) => <div key={label}><span>{label}</span><i /></div>)}</div>
      <div className={styles.loadingDrawer}><i /></div>
    </section>
    <section className={styles.radarZone}>
      <div className={styles.radarPanel}><header className={styles.zoneHeader}><div><h2>{domain === "crypto" ? "Crypto DEX Trader Radar" : "Polymarket Trader Radar"}</h2><p>Loading trader profiles</p></div></header>
        <div className={styles.traderGrid}>{Array.from({ length: 4 }, (_, index) => <article className={styles.loadingCard} key={index}><i /><i /><i /></article>)}</div>
      </div>
      <aside className={styles.activityPanel}><section><header className={styles.zoneHeader}><div><h2>Priority Custom Targets</h2><p>Custom wallets copied alongside Auto-Hunt</p></div></header><div className={styles.loadingCard}><i /><i /></div></section>
        <section><header className={styles.zoneHeader}><div><h2>Live Execution Feed</h2><p>Recent fills and target changes</p></div></header><div className={styles.loadingCard}><i /><i /><i /></div></section></aside>
    </section>
  </div>;
  const profiles = selected.traders || [];
  const categories = [...new Set(profiles.flatMap((trader) => Array.isArray(trader.profile.preferred_categories)
    ? trader.profile.preferred_categories.map(String) : []))].sort((a, b) => a.localeCompare(b));
  const visibleProfiles = profiles.filter((trader) => {
    const categoriesForTrader = Array.isArray(trader.profile.preferred_categories)
      ? trader.profile.preferred_categories.map(String) : [];
    return (chainFilter === "ALL" || trader.chain === chainFilter)
      && (specialtyFilter === "ALL" || categoriesForTrader.includes(specialtyFilter))
      && `${trader.wallet} ${trader.chain} ${trader.rank} ${categoriesForTrader.join(" ")}`.toLowerCase().includes(radarSearch.toLowerCase());
  }).sort((a, b) => sortMode === "active"
    ? Number(intradayEligible(b.profile)) - Number(intradayEligible(a.profile))
      || Number(b.profile.trades_24h || 0) - Number(a.profile.trades_24h || 0)
      || Number(b.profile.realized_pnl_30d || 0) - Number(a.profile.realized_pnl_30d || 0)
      || a.rank - b.rank
    : sortMode === "pnl" ? Number(b.profile.realized_pnl_30d || 0) - Number(a.profile.realized_pnl_30d || 0)
      : sortMode === "win" ? Number(b.profile.win_rate || 0) - Number(a.profile.win_rate || 0) : a.rank - b.rank);
  const copyAddress = async (chain: string, wallet: string) => {
    const key = targetKey(chain, wallet);
    try { await navigator.clipboard.writeText(wallet); setCopyState((value) => ({ ...value, [key]: "Copied" })); }
    catch { setCopyState((value) => ({ ...value, [key]: "Copy failed" })); }
  };
  const addressControls = (chain: string, wallet: string) => <div className={styles.addressControls}>
    <code title={wallet}>{shorten(wallet)}</code>
    <motion.button type="button" className="small-action" whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => void copyAddress(chain, wallet)}>Copy Address</motion.button>
    {explorerAddress(chain, wallet) && <a className={styles.explorerLink} href={explorerAddress(chain, wallet)}
      target="_blank" rel="noreferrer" aria-label={`Open ${chain} address in its explorer`} title="Open address in explorer">
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M7.2 16.8 16.9 7.1"/><path d="M9.6 7.3 17 7l.3 7.6"/></svg>
    </a>}
    {copyState[targetKey(chain, wallet)] && <small role="status">{copyState[targetKey(chain, wallet)]}</small>}
  </div>;
  const trackCustom = async () => {
    const wallet = customWallet.trim();
    if (!wallet) return;
    const key = targetKey(customChain, wallet);
    if ((await post("/targets/lock", { chain: customChain, wallet, customAddress: true }, `custom:${customChain}:${wallet.toLowerCase()}`)).ok) {
      setFeedback((current) => ({ ...current, [key]: "Priority custom target active" }));
      setCustomWallet("");
      void snapshot.refresh().catch(() => {});
    }
  };
  const safeFeedAssetName = (value: unknown) => {
    const label = typeof value === "string" ? value.trim() : "";
    if (!label || label.length > 180 || /^\d{20,}$/.test(label) || /^0x[\da-f]{20,}$/i.test(label)) {
      return domain === "polymarket" ? "Polymarket market" : "Crypto asset";
    }
    return label;
  };
  const positionName = (position: Position) => position.targetChain === "POLYMARKET"
    ? safeFeedAssetName(isOpenPosition(position)
      ? position.questionTitle
      : position.questionTitle || position.assetName || `${position.assetId}${position.outcome ? ` · ${position.outcome}` : ""}`)
    : position.tokenName || ((position.tokenSymbol || position.token_symbol)
      ? `$${String(position.tokenSymbol || position.token_symbol).replace(/^\$/, "")}` : "Crypto asset");
  const positionCard = (position: Position) => {
    const chain = position.targetChain || position.chain || position.assetId.split(":", 1)[0] || "";
    const wallet = position.targetWallet || position.copied_wallet || "";
    const explorers: Record<string, string> = { SOLANA: "https://solscan.io/account/", BASE: "https://basescan.org/address/",
      ETHEREUM: "https://etherscan.io/address/", POLYGON: "https://polygonscan.com/address/" };
    const validWallet = chain === "SOLANA" ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet) : /^0x[0-9a-fA-F]{40}$/.test(wallet);
    const explorer = validWallet && explorers[chain] ? explorers[chain] + encodeURIComponent(wallet) : null;
    const priceLabel = cryptoPrice;
    const entry = position.avgEntryPrice == null ? Number(position.cost) / Math.max(1, Number(position.shares)) : Number(position.avgEntryPrice);
    const markValue = position.liveMarkPrice ?? position.markPrice;
    const mark = markValue == null ? (position.markValue == null ? null : Number(position.markValue) / Math.max(1, Number(position.shares))) : Number(markValue);
    const pnl = position.unrealizedPnl == null ? (position.markValue == null ? null : Number(position.markValue) - Number(position.cost)) : Number(position.unrealizedPnl);
    const remaining = Number(position.closesAt || 0) - clockNow;
    const countdown = remaining > 0 ? (() => {
      const seconds = Math.ceil(remaining / 1000);
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const secondPart = String(seconds % 60).padStart(2, "0");
      return hours > 0
        ? `${hours}h ${String(minutes).padStart(2, "0")}m ${secondPart}s`
        : `${minutes}m ${secondPart}s`;
    })() : "";
    return <article className={styles.positionRow} key={position.id}>
      <strong>{positionName(position)}</strong>
      {domain === "crypto" && benchmarkDetails(position.sourceRoundTrip)}
      {chain !== "POLYMARKET" && explorer && !position.sourceRoundTrip && <span>Copied from {position.traderRank != null ? `#${position.traderRank} · ` : ""}
        <a href={explorer} target="_blank" rel="noopener noreferrer" title={wallet}
          aria-label={`View copied trader ${wallet} on explorer`}>{shorten(wallet)}</a></span>}
      {position.targetChain === "POLYMARKET" && isOpenPosition(position) && countdown && <time
        className={styles.countdownBadge} dateTime={new Date(Number(position.closesAt)).toISOString()}
        aria-label={`Market closes in ${countdown}`} aria-live="off">{countdown}</time>}
      <span>{position.targetChain || position.chain || position.assetId.split(":", 1)[0]} · {position.status === "ILLIQUID" ? "ILLIQUID" : position.status}</span>
      <span>{position.targetChain === "POLYMARKET" ? "Entry price" : "Entry"} {entry <= 0 ? "—" : position.targetChain === "POLYMARKET" ? `${(entry * 100).toFixed(0)}¢` : priceLabel(entry)} · {position.targetChain === "POLYMARKET" ? "Live mark price" : "Mark"} {mark == null || mark <= 0 ? "—" : position.targetChain === "POLYMARKET" ? `${(mark * 100).toFixed(0)}¢` : priceLabel(mark)}</span>
      <span>{position.targetChain === "POLYMARKET" ? `${units(position.shares).toLocaleString()} shares` : `Size ${fmt(position.cost)}`} · Exit {position.exitValue == null ? "—" : fmt(position.exitValue)}</span>
      <strong>{pnl == null ? "—" : position.targetChain === "POLYMARKET" ? `Live Unrealized PnL ${fmt(String(pnl))}` : fmt(String(pnl))}</strong>
    </article>;
  };
  const activeTargets = subscriptions.map((subscription) => {
    const profile = profiles.find((trader) => trader.chain === subscription.chain && trader.wallet.toLowerCase() === subscription.wallet.toLowerCase());
    const key = targetKey(subscription.chain, subscription.wallet);
    const targetPositions = positions.filter((position) => position.targetChain === subscription.chain && position.targetWallet?.toLowerCase() === subscription.wallet.toLowerCase());
    const realized = targetPositions.reduce((total, position) => total + Number(position.realized), 0);
    const activePositions = openPositions.filter((position) => position.targetChain === subscription.chain && position.targetWallet?.toLowerCase() === subscription.wallet.toLowerCase());
    const unrealizedKnown = activePositions.every((position) => position.markValue != null);
    const unrealized = activePositions.reduce((total, position) => total + Number(position.markValue || 0) - Number(position.cost), 0);
    const amount = targetAllocation(subscription);
    return { subscription, profile, key, amount, targetPositions, realized, activePositions, unrealizedKnown, unrealized };
  });

  const feedWindowStart = (Number(snapshot.data?.asOf) || Date.now()) - 24 * 60 * 60_000;
  const visibleFeedEvents = selected.events.filter((event) => event.createdAt >= feedWindowStart)
    .sort((a, b) => b.createdAt - a.createdAt);
  const visibleTargetEvents = selected.targetEvents.filter((event) => event.createdAt >= feedWindowStart)
    .sort((a, b) => b.createdAt - a.createdAt);
  const fillEvents = visibleFeedEvents.filter((event) => event.kind === "FILL").slice(0, 12);
  const resolutionEvents = domain === "polymarket"
    ? visibleFeedEvents.filter((event) => event.kind === "SETTLEMENT") : [];
  const receiptIsSettlement = visibleReceipt?.kind === "SETTLEMENT";
  const receiptAttribution = visibleReceipt?.public_wallet_attribution
    && typeof visibleReceipt.public_wallet_attribution === "object"
    ? visibleReceipt.public_wallet_attribution as Record<string, unknown> : {};
  const receiptReferenceWallet = String(visibleReceipt?.referenceWallet || receiptAttribution.wallet_address || "");
  const receiptReferenceTx = String(visibleReceipt?.referenceTransaction || receiptAttribution.transaction_hash || "");
  const receiptHash = receiptIsSettlement ? receiptReferenceTx
    : typeof visibleReceipt?.sourceTransaction === "string" ? visibleReceipt.sourceTransaction : "";
  const receiptChain = receiptIsSettlement ? "POLYMARKET"
    : typeof visibleReceipt?.sourceChain === "string" ? visibleReceipt.sourceChain : "";
  const explorer: Record<string, string> = { SOLANA: "https://solscan.io/tx/", BASE: "https://basescan.org/tx/",
    ETHEREUM: "https://etherscan.io/tx/", POLYGON: "https://polygonscan.com/tx/", POLYMARKET: "https://polygonscan.com/tx/" };
  const receiptLink = receiptHash && explorer[receiptChain] ? `${explorer[receiptChain]}${encodeURIComponent(receiptHash)}` : "";
  const receiptWalletLink = /^0x[0-9a-fA-F]{40}$/.test(receiptReferenceWallet)
    ? `https://polygonscan.io/address/${encodeURIComponent(receiptReferenceWallet)}` : "";
  const receiptShares = Number(visibleReceipt?.shares || 0);
  const receiptNotional = Number(visibleReceipt?.notional || 0);
  const receiptVwap = receiptShares > 0 ? receiptNotional / receiptShares : null;
  const receiptFees = Number(visibleReceipt?.fee || 0) + Number(visibleReceipt?.gas || 0);
  return <div className={styles.dashboard}>
    <section className={styles.allocationHeader} aria-label="Strategy allocation">
      <div className={styles.allocationStats}>
        <div><span>Total Equity</span><strong><AnimatedValue key={`${selected.id}:equity`}
          value={units(selected.portfolio?.markValue ?? capitalBasis)}
          format={money} reduceMotion={reduceMotion} label="Total equity" flashOnChange /></strong></div>
        <div><span>Allocation Cap · 12%</span><strong><AnimatedValue key={`${selected.id}:allocation-cap`}
          value={units(String(allocationCap))} format={money} reduceMotion={reduceMotion}
          label="Maximum per-position allocation" /></strong></div>
        <div><span>Deployed (In Positions)</span><strong><AnimatedValue key={`${selected.id}:deployed`}
          value={units(deployedCapital)} format={money} reduceMotion={reduceMotion} label="Capital in positions" flashOnChange /></strong></div>
        <div><span>Available USDC</span><strong><AnimatedValue key={`${selected.id}:available`}
          value={units(selected.cash)} format={money} reduceMotion={reduceMotion} label="Available USDC" flashOnChange /></strong></div>
        <div><span>Daily Pace</span><strong><AnimatedValue key={`${selected.id}:fills`}
          value={paceCount} format={(value) => `${Math.round(value)} / ${paceTarget}`}
          reduceMotion={reduceMotion} label={`Fills in the last 24 hours: ${paceCount} of ${paceTarget}`} /></strong></div>
      </div>
      <div className={`${styles.huntStatus} ${styles.huntEngaged}`} role="status">
        <span className={styles.huntStatusDot} aria-hidden="true" />
        <strong>AUTO-HUNT ACTIVE</strong>
        <span>{liveNetworkCount} / {networkTotal} networks live</span>
      </div>
      <details className={styles.allocationBreakdown}>
        <summary>Equal allocation breakdown <span>{activeTargets.length} tracked targets</span></summary>
        {activeTargets.length ? <ul>{activeTargets.map(({ subscription, key, amount }) => (
          <li key={key}><span>{subscription.chain} · {shorten(subscription.wallet)}</span>
            <strong>{money(units(amount))}</strong></li>
        ))}</ul> : <p>Auto-Hunt uses equal position slots across the active domain.</p>}
      </details>
    </section>
      <section className={styles.paceSection} aria-label="Execution preferences">
        <div className={styles.paceHeader}>
          <span className={styles.paceHeading}>Execution pace</span>
          <span className={styles.paceBadge} aria-label={`Fills in the last 24 hours: ${selected.dailyPace?.executions24h ?? 0} of 8`}>
            <AnimatedValue key={`${selected.id}:fills`} value={paceCount} format={(value) => `${Math.round(value)} / ${paceTarget} fills · 24h`}
              reduceMotion={reduceMotion} label={`Fills in the last 24 hours: ${paceCount} of ${paceTarget}`} />
          </span>
        </div>
        <div className={styles.preferenceGrid}>
          <motion.button type="button" className={styles.preferenceToggle}
            aria-pressed={selected.marketPreferences?.autoActivePace ?? true} aria-busy={Boolean(pending["preference:autoActivePace"])} disabled={pending["preference:autoActivePace"]}
            whileHover={reduceMotion ? undefined : { y: -1 }} whileTap={reduceMotion ? undefined : { scale: 0.98 }}
            transition={{ duration: 0.18 }} onClick={() => void setPreference("autoActivePace", !(selected.marketPreferences?.autoActivePace ?? true))}>
            <span className={styles.preferenceCopy}>
              <strong>Auto-Active Pace</strong>
              <small>With custom wallets tracked, adds a verified active trader after 20 minutes of inactivity while fills stay below 8 per 24h.</small>
            </span>
            <span className={styles.preferenceState}>{pending["preference:autoActivePace"] ? "Saving" : (selected.marketPreferences?.autoActivePace ?? true) ? "On" : "Off"}</span>
          </motion.button>
          {domain === "polymarket" && <motion.button type="button" className={styles.preferenceToggle}
            aria-pressed={selected.marketPreferences?.closingSoon ?? true} aria-busy={Boolean(pending["preference:closingSoon"])} disabled={pending["preference:closingSoon"]}
            whileHover={reduceMotion ? undefined : { y: -1 }} whileTap={reduceMotion ? undefined : { scale: 0.98 }}
            transition={{ duration: 0.18 }} onClick={() => void setPreference("closingSoon", !(selected.marketPreferences?.closingSoon ?? true))}>
            <span className={styles.preferenceCopy}>
              <strong>Closing Soon · under 48h</strong>
              <small>When on, new buys are limited to markets closing within 48 hours. Sells stay available.</small>
            </span>
            <span className={styles.preferenceState}>{pending["preference:closingSoon"] ? "Saving" : (selected.marketPreferences?.closingSoon ?? true) ? "On" : "Off"}</span>
          </motion.button>}
        </div>
      </section>
      <section className={styles.runtimeHud} aria-label="Copy execution telemetry">
        <div className={styles.runtimeHudHeader}><strong>Copy execution telemetry</strong>
          <span className={streamStatus === "LISTENING" ? styles.streamLive : streamStatus === "RECONNECTING" ? styles.streamReconnecting : styles.streamIdle}>
            {streamStatus === "LISTENING" ? "STREAM LISTENING" : streamStatus === "RECONNECTING" ? "STREAM RECONNECTING" : "STREAM IDLE"}
          </span>
        </div>
        <div className={styles.runtimeLiveStatus} aria-label="Live target diagnostics">
          <div><span>Active subscriptions</span><strong>{selected.active_subscriptions_count ?? subscriptions.length}</strong>
            <small>Locked trader streams</small></div>
          <div><span>Last raw event</span><strong>{elapsedAge(selected.last_raw_event_at == null
            ? null : Math.max(0, Date.now() - selected.last_raw_event_at), "No recent event")}</strong>
            <small>Target wallet activity</small></div>
          <div><span>Last skip reason</span><strong>{selected.last_skip_reason || "Scanning active targets"}</strong>
            <small>Latest entry decision</small></div>
        </div>
        <div className={styles.runtimeMetrics}>
          <div><span>Copy fidelity · 24h</span><strong><AnimatedValue key={`${selected.id}:fidelity`}
            value={selected.copyTelemetry?.copyFidelityPercent ?? null}
            format={(value) => `${value.toFixed(2)}%`} reduceMotion={reduceMotion} label="Copy fidelity" /></strong>
            <small>{selected.copyTelemetry?.sampleCount ?? 0} fills with slippage data</small></div>
          <div><span>Bot reaction latency</span><strong><AnimatedValue key={`${selected.id}:latency`}
            value={selected.copyTelemetry?.avgReactionLatencyMs ?? null}
            format={(value) => `${Math.round(value)} ms`} reduceMotion={reduceMotion} label="Average bot reaction latency" /></strong>
            <small>Average across fills in the last 24h</small></div>
          <div><span>Source activity</span><strong>{elapsedAge(streamHealth?.last_event_ms_ago)}</strong>
            <small>{(streamHealth?.blocks_scanned ?? 0).toLocaleString()} blocks scanned</small></div>
          <div><span>Engine heartbeat</span><strong>{elapsedAge(heartbeatAge, "No heartbeat")}</strong>
            <small>Queue worker</small></div>
        </div>
      </section>
      <section className={styles.relayStatus} aria-label="Auto-Relay status">
        <div><strong>Auto-Relay</strong><p>When tracked custom wallets are quiet for 20 minutes, an active verified trader can temporarily enter the copy roster. The relay releases when a custom wallet trades.</p></div>
        <span className={relayStatusClass}>{relayStatusLabel}</span>
      </section>
    <section className={styles.radarZone}>
      <div className={styles.radarPanel}>
        <header className={styles.zoneHeader}>
          <div><h2>{domain === "crypto" ? "Live Crypto Radar" : "Live Prediction Radar"}</h2>
            <p>{domain === "crypto" ? "Top EVM and Solana traders monitored by Auto-Hunt." : "Top Polymarket traders monitored by Auto-Hunt."}</p></div>
          <span className={styles.countBadge}>{profiles.length} traders · {networkTotal} networks</span>
        </header>
        <div className={styles.radarToolbar}>
          <label className={styles.radarField}><span>Search traders</span><input value={radarSearch} onChange={(event) => setRadarSearch(event.target.value)} placeholder="Address, rank, or specialty" /></label>
          <label className={styles.radarField}><span>Sort by</span><select value={sortMode} onChange={(event) => setSortMode(event.target.value as "active" | "pnl" | "win" | "rank")}>
            {domain === "crypto" && <option value="active">Active Now (24h Trades)</option>}
            <option value="pnl">30D PnL</option><option value="win">Win Rate</option><option value="rank">Rank</option>
          </select></label>
          <div className={styles.filterGroup}>
            <span className={styles.radarGroupLabel}>{domain === "crypto" ? "Filter by chain" : "Filter by specialty"}</span>
            {domain === "crypto" ? <div className={styles.filterPills} role="group" aria-label="Chain filter">
              {["ALL", "SOLANA", "BASE", "ETHEREUM", "POLYGON"].map((chain) => <button key={chain} type="button" aria-pressed={chainFilter === chain} onClick={() => setChainFilter(chain)}>{chain}</button>)}
            </div> : <div className={styles.filterPills} role="group" aria-label="Specialty filter">
              {["ALL", ...categories].map((category) => <button key={category} type="button" aria-pressed={specialtyFilter === category} onClick={() => setSpecialtyFilter(category)}>{category}</button>)}
            </div>}
          </div>
          <form className={styles.customWallet} onSubmit={(event) => { event.preventDefault(); void trackCustom(); }}>
            <strong className={styles.customWalletHeading}>Track a custom wallet</strong>
            <div className={styles.customWalletFields}>
              <label><span>Chain</span><select value={customChain} onChange={(event) => setCustomChain(event.target.value)}>
                {(domain === "crypto" ? ["SOLANA", "BASE", "ETHEREUM", "POLYGON"] : ["POLYMARKET"]).map((chain) => <option key={chain}>{chain}</option>)}
              </select></label>
              <label><span>Public wallet address</span><input value={customWallet} onChange={(event) => setCustomWallet(event.target.value)} placeholder="Paste wallet address" /></label>
              <button type="submit" disabled={!customWallet.trim() || Boolean(pending[`custom:${customChain}:${customWallet.trim().toLowerCase()}`])}>Track address</button>
            </div>
            {actionErrors[`custom:${customChain}:${customWallet.trim().toLowerCase()}`] && <small className={styles.actionError} role="alert">{actionErrors[`custom:${customChain}:${customWallet.trim().toLowerCase()}`]}</small>}
          </form>
        </div>
        <div className={`${styles.traderGrid} ${domain === "crypto" ? styles.cryptoTraderGrid : ""}`}
          role={domain === "crypto" ? "region" : undefined}
          aria-label={domain === "crypto" ? "Scrollable Crypto trader list" : undefined}
          tabIndex={domain === "crypto" ? 0 : undefined}>
          <AnimatePresence initial={false} mode="popLayout">
          {visibleProfiles.map((trader) => {
            const key = targetKey(trader.chain, trader.wallet);
            return <motion.article key={key} className={styles.targetCard} layout={!reduceMotion} {...itemMotion}>
              <header><div><strong>#{trader.rank}{domain === "crypto" ? ` · ${trader.chain}` : ""}</strong></div>
                <span className={styles.profileScanLive}>
                  MONITORED
                </span></header>
              {addressControls(trader.chain, trader.wallet)}
              <div className={styles.traderMetrics}>
                <div><span>30D Realized PnL</span><strong>{trader.profile.realized_pnl_30d == null
                  ? "—" : money(Number(trader.profile.realized_pnl_30d))}</strong></div>
                <div><span>Win rate</span><strong>{(Number(trader.profile.win_rate || 0) * 100).toFixed(1)}%</strong></div>
              </div>
              {domain === "crypto" && <div className={styles.cryptoMetrics}>
                <div><span>Top Traded Tokens</span><strong>{Array.isArray(trader.profile.preferred_token_symbols) && trader.profile.preferred_token_symbols.length
                  ? trader.profile.preferred_token_symbols.map((token) => `$${String(token).replace(/^\$/, "")}`).join(", ") : "—"}</strong></div>
                <div><span>Avg Hold Time</span><strong>{formatHold(trader.profile.avg_hold_duration_seconds)}</strong></div>
                <div><span>Live Status</span><strong className={isActive(trader.profile.last_trade_at) ? styles.liveBadge : styles.recentBadge}>
                  {liveStatus(trader.profile.last_trade_at)}</strong></div>
                {trader.profile.pnl_basis === "solana_recent_24h_closed_pairs" && <div><span>24H Realized PnL</span>
                  <strong>{money(Number(trader.profile.live_closed_pair_pnl_micros || 0) / SCALE)}</strong></div>}
                {trader.profile.pnl_basis === "matched_sol_swaps" && <div><span>Realized swap profit</span>
                  <strong>{Number(trader.profile.native_realized_sol || 0).toFixed(4)} SOL</strong></div>}
              </div>}
              {domain === "polymarket" && <div className={styles.activityMeta}>
                <span>Avg Resolution Time: {trader.profile.avg_resolution_hours == null ? "—" : `${Number(trader.profile.avg_resolution_hours).toFixed(1)}h`}</span>
                <span>Active Today: {Number(trader.profile.trades_24h || 0)} {Number(trader.profile.trades_24h || 0) === 1 ? "trade" : "trades"}</span>
              </div>}
            {domain === "polymarket" && <div className={styles.specialty}><span>Specialty</span><div className={styles.categoryBadges}>
              {Array.isArray(trader.profile.preferred_categories) && trader.profile.preferred_categories.length > 0
                ? trader.profile.preferred_categories.map((category) => <span className={styles.categoryBadge} key={String(category)}>{String(category)}</span>)
                : <span>—</span>}
            </div></div>}
            </motion.article>;
          })}
          </AnimatePresence>
          {visibleProfiles.length === 0 && <div className={styles.radarEmpty}><strong>No traders found</strong><span>Trader profiles for this radar will appear when available.</span></div>}
        </div>
      </div>
      <aside className={styles.activityPanel}>
        <section>
          <header className={styles.zoneHeader}><div><h2>Priority Custom Targets</h2><p>Custom wallets copied alongside Auto-Hunt</p></div><span className={styles.countBadge}>{activeTargets.length}</span></header>
          <div className={styles.activeTargetList}>
            <AnimatePresence initial={false} mode="popLayout">
            {activeTargets.map(({ subscription, key, amount, realized, activePositions, unrealizedKnown, unrealized, targetPositions }) => {
              const share = allocatedPercent(amount);
              return <motion.article key={key} className={styles.activeTargetCard} layout={!reduceMotion} {...itemMotion}>
                <header><div><strong>{subscription.chain}</strong>
                  <span className={subscription.copyKind === "AUTO-RELAY" ? styles.relayKind : styles.primaryKind}>{subscription.copyKind === "AUTO-RELAY" ? "AUTO-RELAY" : "PRIORITY CUSTOM"}</span></div>
                  <span className={styles.targetAction}><CrosshairReticle active scanning={streamStatus === "LISTENING"} reduceMotion={reduceMotion} />
                    <motion.button type="button" className="small-action" disabled={pending[`target:${key}`]} whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => void unlockCustom(subscription, key)}>Unlock &amp; Liquidate</motion.button></span></header>
                {addressControls(subscription.chain, subscription.wallet)}
                <div className={styles.allocationAmount}><strong>{money(units(amount))}</strong><span>automatic share · {share.toFixed(1)}%</span></div>
                {actionErrors[`target:${key}`] && <small className={styles.actionError} role="alert">{actionErrors[`target:${key}`]}</small>}
                <p>{activePositions.length} open · Realized {money(realized / SCALE)} · Unrealized <AnimatedValue key={`${key}:unrealized`}
                  value={unrealizedKnown ? unrealized / SCALE : null} format={money} reduceMotion={reduceMotion}
                  label={`${subscription.copyKind || "Primary copy"} unrealized profit and loss`} /></p>
                <details className={styles.targetPositions}><summary>Positions · {activePositions.length}</summary>{activePositions.map(positionCard)}</details>
              </motion.article>;
            })}
            </AnimatePresence>
            {activeTargets.length === 0 && <p className={styles.emptyTargets}>Track a custom wallet to give it priority alongside Auto-Hunt.</p>}
          </div>
        </section>
        <section className={styles.openPositions} aria-label={domain === "crypto" ? "Active Crypto positions" : "Active Polymarket positions"}>
          <header className={styles.zoneHeader}><div><h2>{domain === "crypto" ? "Active Crypto Positions" : "Active Polymarket Positions"}</h2><p>Live marks, exit values, and unrealized PnL</p></div><span className={styles.countBadge}>{openPositions.length}</span></header>
          <div className={styles.positionList}><AnimatePresence initial={false} mode="popLayout">
            {openPositions.map((position) => <motion.div key={position.id} layout={!reduceMotion} {...itemMotion}>{positionCard(position)}</motion.div>)}
          </AnimatePresence>{openPositions.length === 0 && <p className={styles.emptyTargets}>No open positions.</p>}</div>
        </section>
        <section>
          <header className={styles.zoneHeader}><div><h2>Live Execution Feed</h2><p>Recent fills and target changes</p></div></header>
          <div className={styles.telemetryList}><AnimatePresence initial={false} mode="popLayout">
            {fillEvents.map((event) => <motion.article key={event.id} className={styles.feedEntry}
              layout={!reduceMotion} {...itemMotion}
              initial={{ opacity: 0, x: reduceMotion ? 0 : 14, y: 0,
                backgroundColor: reduceMotion ? "transparent" : "var(--tp-accent-wash, rgba(113, 129, 255, .16))" }}
              animate={{ opacity: 1, x: 0, y: 0, backgroundColor: "transparent" }}
              transition={{ duration: reduceMotion ? 0.12 : 0.22, ease: [0.16, 1, 0.3, 1] }}>
              <div><strong>{String(event.receipt.side || "TRADE")} · {fmt(event.cashDelta)}
                  <span className={event.receipt.copyKind === "AUTO-RELAY" ? styles.relayKind : styles.primaryKind}>{String(event.receipt.copyKind || "PRIMARY COPY")}</span></strong>
                <span>{(() => {
                  const position = positions.find((item) => item.id === (event.positionId || String(event.receipt.position_id || "")));
                  const marketTitle = position?.targetChain === "POLYMARKET"
                    ? event.receipt.market_question || position.questionTitle : undefined;
                  return safeFeedAssetName(marketTitle || (position ? positionName(position)
                    : event.notification?.asset_name || event.receipt.asset_name));
                })()}</span>
                <span>{event.targetChain ? `${event.traderRank ? `#${event.traderRank} · ` : ""}${shorten(event.targetWallet || "")} · ` : ""}Fill {Number(event.receipt.shares || 0) > 0 && event.receipt.notional != null ? (domain === "crypto" ? cryptoPrice : money)(Number(event.receipt.notional) / Number(event.receipt.shares)) : "—"}</span>
                {domain === "crypto" && benchmarkDetails(event.receipt.sourceRoundTrip, true)}
                <time>{new Date(event.createdAt).toLocaleTimeString()}</time></div>
              <motion.button type="button" className="small-action" whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => { setReceiptCopyStatus(""); setReceipt(event.receipt); }}>View receipt</motion.button>
            </motion.article>)}
            {resolutionEvents.map((event) => <motion.article key={event.id} className={styles.feedEntry} layout={!reduceMotion} {...itemMotion}>
              <div><strong>Market settled · {String(event.receipt.resolved_outcome || "Outcome")} · {fmt(event.cashDelta)}</strong>
                <span>{(() => {
                  const position = positions.find((item) => item.id === event.positionId);
                  return safeFeedAssetName(event.receipt.market_question || position?.questionTitle || position?.assetName);
                })()}</span>
                <span>{Number(event.receipt.settledShares || 0) > 0
                  ? `${units(Number(event.receipt.settledShares)).toLocaleString()} shares · Payout ${fmt(event.cashDelta)}`
                  : `Payout ${fmt(event.cashDelta)}`}</span>
                {(() => {
                  const attribution = event.receipt.public_wallet_attribution;
                  const detail = attribution && typeof attribution === "object"
                    ? attribution as Record<string, unknown> : {};
                  const wallet = String(event.receipt.referenceWallet || detail.wallet_address || "");
                  const hash = String(event.receipt.referenceTransaction || detail.transaction_hash || "");
                  const walletUrl = /^0x[0-9a-fA-F]{40}$/.test(wallet)
                    ? `https://polygonscan.io/address/${encodeURIComponent(wallet)}` : "";
                  const hashUrl = /^0x[0-9a-fA-F]{64}$/.test(hash)
                    ? `https://polygonscan.io/tx/${encodeURIComponent(hash)}` : "";
                  return wallet || hash ? <span>Reference trader {walletUrl
                    ? <a href={walletUrl} target="_blank" rel="noreferrer">{shorten(wallet)}</a>
                    : wallet ? shorten(wallet) : "—"} · Trade {hashUrl
                      ? <a href={hashUrl} target="_blank" rel="noreferrer">{shorten(hash)}</a>
                      : hash ? shorten(hash) : "—"}</span> : null;
                })()}
                <time>{new Date(event.createdAt).toLocaleTimeString()}</time></div>
              <motion.button type="button" className="small-action" whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => { setReceiptCopyStatus(""); setReceipt(event.receipt); }}>View receipt</motion.button>
            </motion.article>)}
            {visibleTargetEvents.slice(0, 12).map((event) => <motion.article key={event.id} layout={!reduceMotion} {...itemMotion}>
              <div><strong>{paperEventLabel(event.kind, "Target updated")} · {event.chain}</strong><span>{event.traderRank ? `#${event.traderRank} · ` : ""}{shorten(event.wallet)}</span><time>{new Date(event.createdAt).toLocaleTimeString()}</time></div>
              <motion.button type="button" className="small-action" whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => { setReceiptCopyStatus(""); setReceipt(event.receipt); }}>View receipt</motion.button>
            </motion.article>)}
          </AnimatePresence>
            {fillEvents.length === 0 && resolutionEvents.length === 0 && visibleTargetEvents.length === 0 && <p className={styles.emptyTargets}>Auto-Hunt fills and custom target activity will appear here.</p>}
          </div>
        </section>
      </aside>
    </section>
    <div className={styles.fillToastStack} aria-live="polite" aria-relevant="additions">
      <AnimatePresence initial={false}>
        {visibleFillToasts.map((notice) => <motion.article key={notice.id} className={styles.fillToast} role="status"
          initial={{ opacity: 0, y: reduceMotion ? 0 : 10, scale: reduceMotion ? 1 : 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: reduceMotion ? 0 : 6 }}
          transition={{ duration: reduceMotion ? 0.12 : 0.2, ease: [0.16, 1, 0.3, 1] }}>
          <div className={styles.fillToastContent}>
            <strong>Trade filled · {notice.network}</strong>
            <span>{notice.assetName}</span>
            <small title={notice.traderAddress}>Trader {shorten(notice.traderAddress)} · {money(notice.executedUsd)} at {notice.fillPrice > 0 ? (domain === "crypto" ? cryptoPrice : money)(notice.fillPrice) : "—"}</small>
            <a href={notice.explorerUrl} target="_blank" rel="noreferrer">Tx {shorten(notice.txHash)}</a>
          </div>
          <button type="button" aria-label="Dismiss fill notification" onClick={() => setFillToasts((current) => current.filter((item) => item.id !== notice.id))}>×</button>
        </motion.article>)}
      </AnimatePresence>
    </div>
    <AccessibleDialog open={Boolean(receipt)} label="Execution receipt" onClose={() => setReceipt(null)}>
      {visibleReceipt && <><h2>Execution receipt</h2>
      {typeof visibleReceipt.asset_id === "string" && <p><motion.button type="button" className="small-action" whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => {
        void navigator.clipboard.writeText(String(visibleReceipt.asset_id)).then(() => setReceiptCopyStatus("Copied"), () => setReceiptCopyStatus("Copy failed"));
      }}>Copy asset ID</motion.button> <small role="status">{receiptCopyStatus}</small></p>}
      <dl className={styles.receiptDetails}>
        {domain === "crypto" && Boolean(visibleReceipt.sourceRoundTrip) && <><dt>Source benchmark</dt><dd>{benchmarkDetails(visibleReceipt.sourceRoundTrip, true)}</dd></>}
        <dt>{receiptIsSettlement ? "Reference trader Tx" : "Whale Tx Hash"}</dt>
        <dd>{receiptLink ? <a href={receiptLink} target="_blank" rel="noreferrer">{receiptHash}</a>
          : receiptHash || (visibleReceipt.copyKind === "CUSTOM TARGET" ? "No source trade" : "—")}</dd>
        {receiptIsSettlement ? <>
          <dt>Resolved outcome</dt><dd>{String(visibleReceipt.resolved_outcome || "—")}</dd>
          <dt>Reference trader</dt><dd>{receiptWalletLink
            ? <a href={receiptWalletLink} target="_blank" rel="noreferrer">{shorten(receiptReferenceWallet)}</a>
            : receiptReferenceWallet ? shorten(receiptReferenceWallet) : "—"}</dd>
          <dt>Shares settled</dt><dd>{Number(visibleReceipt.settledShares || 0) > 0
            ? `${units(Number(visibleReceipt.settledShares)).toLocaleString()} shares` : "—"}</dd>
          <dt>Cash payout</dt><dd>{visibleReceipt.payoutAmount == null ? "—" : fmt(String(visibleReceipt.payoutAmount))}</dd>
          <dt>Net result</dt><dd>{visibleReceipt.realizedPnl == null ? "—" : fmt(String(visibleReceipt.realizedPnl))}</dd>
          <dt>Payout per share</dt><dd>{visibleReceipt.payoutPerShare == null ? "—"
            : `${(Number(visibleReceipt.payoutPerShare) / SCALE * 100).toFixed(0)}¢`}</dd>
        </> : <>
          <dt>Side</dt><dd>{String(visibleReceipt.side || "—")}</dd>
        </>}
        <dt>Latency Delta</dt><dd>{visibleReceipt.latencyMs == null ? (visibleReceipt.copyKind === "CUSTOM TARGET" ? "No source timing" : "—") : `${Number(visibleReceipt.latencyMs)} ms`}</dd>
        <dt>Execution VWAP</dt><dd>{receiptVwap == null ? "—" : (domain === "crypto" ? cryptoPrice : money)(receiptVwap)}</dd>
        <dt>Slippage</dt><dd>{visibleReceipt.slippageBps == null ? "—" : `${(Number(visibleReceipt.slippageBps) / 100).toFixed(2)}%`}</dd>
        <dt>Gas / Protocol Fees</dt><dd>{visibleReceipt.fee != null || visibleReceipt.gas != null ? fmt(String(receiptFees)) : "—"}</dd>
      </dl>
      <details className={styles.rawReceipt}><summary>Raw JSON</summary><pre>{JSON.stringify(visibleReceipt, null, 2)}</pre></details></>}
    </AccessibleDialog>
  </div>;
}
