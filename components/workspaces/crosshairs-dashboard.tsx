"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AccessibleDialog } from "../accessible-dialog";
import { type PaperRequest } from "./paper-admin-panel";
import { money } from "./shared-ui";
import { useResourcePoller } from "./use-resource-poller";
import styles from "./trading-research.module.css";

type Domain = "crypto" | "polymarket";
type Trader = { chain: string; wallet: string; rank: number; profile: Record<string, unknown> };
type Position = { id: string; assetId: string; shares: string; cost: string; realized: string; status: string;
  targetChain?: string | null; targetWallet?: string | null; markValue?: string | null; exitValue?: string | null;
  valuationStatus?: string; chain?: string; tokenAddress?: string; tokenSymbol?: string | null;
  questionTitle?: string; outcome?: string | null; shareCount?: string; avgEntryPrice?: string | null;
  liveMarkPrice?: string | null; unrealizedPnl?: string | null; realizableExitValue?: string | null; assetName?: string;
  closesAt?: number | null };
type Subscription = { chain: string; wallet: string; mode: string; maxUsd: string; allocationUsd?: string };
type Event = { id: string; kind: string; cashDelta: string; createdAt: number; targetChain?: string | null;
  targetWallet?: string | null; traderRank?: number | null; receipt: Record<string, unknown> };
type Snapshot = { asOf: number; selected: null | { id: string; cash: string; positions: Position[]; openPositions?: Position[]; events: Event[];
  targetEvents: Array<{ id: string; chain: string; wallet: string; traderRank?: number | null; kind: string; createdAt: number; receipt: Record<string, unknown> }>;
  subscriptions: Subscription[]; traders: Trader[]; allocationBasis?: string; allocationTargetCount?: number;
  dailyPace?: { executions24h: number; target: number };
  marketPreferences?: { closingSoon: boolean; autoActivePace: boolean };
  allocationMode?: "equal" | "custom";
  portfolio?: { markValue: string | null; exitValue: string | null } } };

const SCALE = 1_000_000;
const UNLIMITED = "9223372036854775807";
const units = (value: string | number) => Number(value) / SCALE;
const fmt = (value: string | number) => money(units(value));
const targetKey = (chain: string, wallet: string) => `${chain}:${wallet.toLowerCase()}`;
const shorten = (wallet: string) => wallet.length > 12 ? `${wallet.slice(0, 6)}...${wallet.slice(-4)}` : wallet;
const intradayEligible = (profile: Record<string, unknown>) => {
  const trades = Number(profile.trades_24h || 0);
  const hold = Number(profile.avg_hold_duration_active_seconds ?? profile.avg_hold_duration_seconds);
  return trades >= 10 && Number.isFinite(hold) && hold >= 30 && hold <= 4 * 60 * 60;
};
const activityAge = (timestamp: unknown) => {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - value) / 1000));
  if (seconds < 60) return "Last active: now";
  if (seconds < 3600) return `Last active: ${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `Last active: ${Math.floor(seconds / 3600)}h ago`;
  return `Last active: ${Math.floor(seconds / 86400)}d ago`;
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
      questionTitle: position.questionTitle || old?.questionTitle, outcome: position.outcome || old?.outcome,
      tokenAddress: position.tokenAddress || old?.tokenAddress, tokenSymbol: position.tokenSymbol || old?.tokenSymbol,
      shareCount: position.shareCount ?? old?.shareCount, avgEntryPrice: position.avgEntryPrice ?? old?.avgEntryPrice,
      liveMarkPrice: position.liveMarkPrice ?? old?.liveMarkPrice, unrealizedPnl: position.unrealizedPnl ?? old?.unrealizedPnl,
      realizableExitValue: position.realizableExitValue ?? old?.realizableExitValue, assetName: position.assetName || old?.assetName,
      closesAt: position.closesAt ?? old?.closesAt };
  });
  return { ...incoming, selected: { ...incoming.selected,
    events: [...oldEvents.values()].sort((a, b) => b.createdAt - a.createdAt),
    positions: mergedPositions,
    openPositions: mergedPositions.filter((position) => ["OPEN", "ILLIQUID"].includes(position.status) && Number(position.shares) > 0),
    targetEvents: [...new Map([...previous.selected.targetEvents, ...incoming.selected.targetEvents]
      .map((event) => [event.id, event])).values()].sort((a, b) => b.createdAt - a.createdAt),
    marketPreferences: incoming.selected.marketPreferences ?? previous.selected.marketPreferences,
    dailyPace: incoming.selected.dailyPace ?? previous.selected.dailyPace,
    portfolio: incoming.selected.portfolio && {
      markValue: incoming.selected.portfolio.markValue ?? previous.selected.portfolio?.markValue ?? null,
      exitValue: incoming.selected.portfolio.exitValue ?? previous.selected.portfolio?.exitValue ?? null,
    },
  } };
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
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [receiptCopyStatus, setReceiptCopyStatus] = useState("");
  const [allocationMode, setAllocationMode] = useState<"equal" | "custom">("equal");
  const [sliderValues, setSliderValues] = useState<Record<string, number>>({});
  const [radarSearch, setRadarSearch] = useState("");
  const [chainFilter, setChainFilter] = useState("ALL");
  const [specialtyFilter, setSpecialtyFilter] = useState("ALL");
  const [sortMode, setSortMode] = useState<"active" | "pnl" | "win" | "rank">(domain === "crypto" ? "active" : "pnl");
  const [customChain, setCustomChain] = useState(domain === "crypto" ? "SOLANA" : "POLYMARKET");
  const [customWallet, setCustomWallet] = useState("");
  const [copyState, setCopyState] = useState<Record<string, string>>({});
  const setData = snapshot.setData;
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

  const selected = snapshot.data?.selected;
  useEffect(() => setSortMode(domain === "crypto" ? "active" : "pnl"), [domain]);
  useEffect(() => {
    if (!selected) return;
    setAllocationMode(selected.allocationMode || "equal");
  }, [selected?.id, selected?.allocationMode]);

  const positions = selected?.positions || [];
  const openPositions = selected?.openPositions || positions.filter((position) => ["OPEN", "ILLIQUID"].includes(position.status) && Number(position.shares) > 0);
  const calculatedBasis = Number(selected?.cash || 0) + positions.filter((position) => ["OPEN", "ILLIQUID"].includes(position.status) && Number(position.shares) > 0)
    .reduce((total, position) => total + Number(position.cost), 0);
  const capitalBasis = Number(selected?.allocationBasis ?? calculatedBasis);
  const subscriptions = selected?.subscriptions || [];
  const equalTargetCap = selected?.allocationTargetCount ? Math.floor(capitalBasis / selected.allocationTargetCount) : 0;
  const targetAllocation = (subscription: Subscription) => subscription.allocationUsd !== undefined
    ? Number(subscription.allocationUsd)
    : Math.min(equalTargetCap, subscription.maxUsd === UNLIMITED ? Number.MAX_SAFE_INTEGER : Number(subscription.maxUsd));
  const allocatedCapital = subscriptions.reduce((total, subscription) => total + targetAllocation(subscription), 0);
  const deployedCapital = positions.filter((position) => ["OPEN", "ILLIQUID"].includes(position.status) && Number(position.shares) > 0)
    .reduce((total, position) => total + Number(position.cost), 0);
  const hasOtherDomainTargets = Number(selected?.allocationTargetCount || 0) > subscriptions.length;
  const totalEquity = selected?.portfolio?.markValue == null ? null : Number(selected.portfolio.markValue);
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
  const act = async (trader: Trader) => {
    if (!selected) return;
    const wallet = trader.wallet.toLowerCase();
    const key = targetKey(trader.chain, wallet);
    const locked = subscriptions.some((item) => item.chain === trader.chain && item.wallet.toLowerCase() === wallet);
    setFeedback((value) => ({ ...value, [key]: "" }));
    if (locked) {
      const response = await post("/targets/unlock", { chain: trader.chain, wallet: trader.wallet }, `target:${key}`);
      if (!response.ok) return;
      const result = response.result || {};
      const liquidations = Array.isArray(result.liquidations) ? result.liquidations as Array<Record<string, unknown>> : [];
      const exit = liquidations[0];
      const detail = exit
        ? ` · VWAP ${exit.exitVwap ? fmt(String(exit.exitVwap)) : "—"} · ${Number(exit.slippageBps || 0)} bps · PnL ${fmt(String(exit.realizedPnl || "0"))}`
        : "";
      setFeedback((value) => ({ ...value, [key]: `${String(result.eventName || "Target unlocked")}${detail}` }));
    } else if ((await post("/targets/lock", { chain: trader.chain, wallet: trader.wallet }, `target:${key}`)).ok) {
      setFeedback((value) => ({ ...value, [key]: "Target active" }));
    }
  };
  const setMode = async (mode: "equal" | "custom") => {
    if (mode === allocationMode || !selected) return;
    if ((await post("/targets/allocation", { mode }, `allocation-mode`)).ok) setAllocationMode(mode);
  };
  const setPreference = async (name: "closingSoon" | "autoActivePace", enabled: boolean) => {
    const key = `preference:${name}`;
    const result = await post("/targets/preferences", { [name]: enabled }, key);
    if (result.ok && selected) {
      const current = latest.current;
      if (current?.selected?.id === selected.id) {
        const next = { ...current, selected: { ...current.selected,
          marketPreferences: { closingSoon: current.selected.marketPreferences?.closingSoon ?? true,
            autoActivePace: current.selected.marketPreferences?.autoActivePace ?? true, [name]: enabled } } };
        latest.current = next; setData(next);
      }
    }
  };
  const saveCap = async (subscription: Subscription, dollars: number) => {
    const key = targetKey(subscription.chain, subscription.wallet);
    const maxUsd = Math.max(0, Math.round(dollars * SCALE));
    if ((await post("/targets/allocation", { mode: "custom", chain: subscription.chain, wallet: subscription.wallet, maxUsd }, `allocation:${key}`)).ok) {
      setSliderValues((value) => ({ ...value, [key]: dollars }));
    }
  };

  if (!selected) return <div className={`${styles.dashboard} ${styles.loadingDashboard}`} aria-busy="true" aria-label="Loading copy-trading radar">
    <section className={styles.allocationHeader}>
      <div className={styles.allocationStats}>{["Total Equity", "Allocation Cap", "Deployed (In Positions)", "Available USDC"].map((label) => <div key={label}><span>{label}</span><i /></div>)}</div>
      <div className={styles.allocationControls}><strong>Allocation mode</strong><div><i /><i /></div></div>
      <div className={styles.loadingDrawer}><i /></div>
    </section>
    <section className={styles.radarZone}>
      <div className={styles.radarPanel}><header className={styles.zoneHeader}><div><h2>{domain === "crypto" ? "Crypto DEX Trader Radar" : "Polymarket Trader Radar"}</h2><p>Loading trader profiles</p></div></header>
        <div className={styles.traderGrid}>{Array.from({ length: 4 }, (_, index) => <article className={styles.loadingCard} key={index}><i /><i /><i /></article>)}</div>
      </div>
      <aside className={styles.activityPanel}><section><header className={styles.zoneHeader}><div><h2>Active Targets</h2><p>Allocated capital and live target PnL</p></div></header><div className={styles.loadingCard}><i /><i /></div></section>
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
    if ((await post("/targets/lock", { chain: customChain, wallet, customAddress: true }, `custom:${customChain}:${wallet.toLowerCase()}`)).ok) {
      setCustomWallet("");
      void snapshot.refresh().catch(() => {});
    }
  };
  const positionName = (position: Position) => position.targetChain === "POLYMARKET"
    ? position.assetName || `${position.questionTitle || position.assetId}${position.outcome ? ` · ${position.outcome}` : ""}`
    : position.assetName || `${position.tokenSymbol || shorten(position.tokenAddress || position.assetId.split(":").at(-1) || position.assetId)} · ${position.targetChain || ""}`;
  const positionCard = (position: Position) => {
    const entry = position.avgEntryPrice == null ? Number(position.cost) / Math.max(1, Number(position.shares)) : Number(position.avgEntryPrice);
    const mark = position.liveMarkPrice == null ? (position.markValue == null ? null : Number(position.markValue) / Math.max(1, Number(position.shares))) : Number(position.liveMarkPrice);
    const pnl = position.unrealizedPnl == null ? (position.markValue == null ? null : Number(position.markValue) - Number(position.cost)) : Number(position.unrealizedPnl);
    const remaining = Number(position.closesAt || 0) - Date.now();
    const countdown = remaining > 0 ? `Closes in ${Math.floor(remaining / 3_600_000)}h ${Math.floor((remaining % 3_600_000) / 60_000)}m` : "";
    return <article className={styles.positionRow} key={position.id}>
      <strong>{positionName(position)}</strong>
      <span>{position.targetChain || position.chain} · {position.status === "ILLIQUID" ? "ILLIQUID" : position.status}</span>
      <span>Entry {position.targetChain === "POLYMARKET" ? `${(entry * 100).toFixed(0)}¢` : money(entry)} · Mark {mark == null ? "—" : position.targetChain === "POLYMARKET" ? `${(mark * 100).toFixed(0)}¢` : money(mark)}</span>
      <span>{position.targetChain === "POLYMARKET" ? `${units(position.shares).toLocaleString()} shares` : `Size ${fmt(position.cost)}`} · Exit {position.exitValue == null ? "—" : fmt(position.exitValue)}</span>
      {position.targetChain === "POLYMARKET" && countdown && <span className={styles.countdownBadge}>{countdown}</span>}
      <strong>{pnl == null ? "—" : fmt(String(pnl))}</strong>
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

  const fillEvents = selected.events.filter((event) => event.kind === "FILL").slice(0, 12);
  const receiptHash = typeof receipt?.sourceTransaction === "string" ? receipt.sourceTransaction : "";
  const receiptChain = typeof receipt?.sourceChain === "string" ? receipt.sourceChain : "";
  const explorer: Record<string, string> = { SOLANA: "https://solscan.io/tx/", BASE: "https://basescan.org/tx/",
    ETHEREUM: "https://etherscan.io/tx/", POLYGON: "https://polygonscan.com/tx/", POLYMARKET: "https://polygonscan.com/tx/" };
  const receiptLink = receiptHash && explorer[receiptChain] ? `${explorer[receiptChain]}${encodeURIComponent(receiptHash)}` : "";
  const receiptShares = Number(receipt?.shares || 0);
  const receiptNotional = Number(receipt?.notional || 0);
  const receiptVwap = receiptShares > 0 ? receiptNotional / receiptShares : null;
  const receiptFees = Number(receipt?.fee || 0) + Number(receipt?.gas || 0);
  return <div className={styles.dashboard}>
    <section className={styles.allocationHeader} aria-label="Capital allocation">
      <div className={styles.allocationStats}>
        <div><span>Total Equity</span><strong>{totalEquity == null ? "—" : money(units(totalEquity))}</strong></div>
        <div><span>Allocation Cap</span><strong>{money(units(allocatedCapital))}</strong></div>
        <div><span>Deployed (In Positions)</span><strong>{money(units(deployedCapital))}</strong></div>
        <div><span>Available USDC</span><strong>{fmt(selected.cash)}</strong></div>
      </div>
      <div className={styles.allocationControls}>
        <strong>Allocation mode</strong>
        <div role="group" aria-label="Allocation mode">
          <button type="button" aria-pressed={allocationMode === "equal"} disabled={pending["allocation-mode"]} onClick={() => void setMode("equal")}>Auto-Split Equally</button>
          <button type="button" aria-pressed={allocationMode === "custom"} disabled={pending["allocation-mode"] || subscriptions.length === 0}
            title={subscriptions.length === 0 ? "Lock a target before setting custom caps" : undefined} onClick={() => void setMode("custom")}>Custom Allocation</button>
        </div>
        {actionErrors["allocation-mode"] && <small className={styles.actionError} role="alert">{actionErrors["allocation-mode"]}</small>}
      </div>
      <div className={styles.paceControls}>
        <span className={styles.paceBadge}>Daily Pace: {selected.dailyPace?.executions24h ?? 0} / 8 Trades</span>
        <motion.button type="button" className={styles.preferenceToggle}
          aria-pressed={selected.marketPreferences?.autoActivePace ?? true} disabled={pending["preference:autoActivePace"]}
          whileHover={reduceMotion ? undefined : { y: -1 }} whileTap={reduceMotion ? undefined : { scale: 0.98 }}
          transition={{ duration: 0.18 }} onClick={() => void setPreference("autoActivePace", !(selected.marketPreferences?.autoActivePace ?? true))}>
          Auto-Active Pace {selected.marketPreferences?.autoActivePace ?? true ? "On" : "Off"}
        </motion.button>
        {domain === "polymarket" && <motion.button type="button" className={styles.preferenceToggle}
          aria-pressed={selected.marketPreferences?.closingSoon ?? true} disabled={pending["preference:closingSoon"]}
          whileHover={reduceMotion ? undefined : { y: -1 }} whileTap={reduceMotion ? undefined : { scale: 0.98 }}
          transition={{ duration: 0.18 }} onClick={() => void setPreference("closingSoon", !(selected.marketPreferences?.closingSoon ?? true))}>
          Closing Soon (&lt; 48h) {selected.marketPreferences?.closingSoon ?? true ? "On" : "Off"}
        </motion.button>}
      </div>
      {hasOtherDomainTargets && <span className={styles.domainScopeBadge} title="Total equity and available USDC include both product domains. Allocated Capital shows this radar's targets.">
        Targets active in the other domain
      </span>}
      <details className={styles.allocationDrawer}>
        <summary>Allocation breakdown</summary>
        <div>
          {activeTargets.map(({ subscription, profile, key, amount }) => <p key={key}>
            <span>{profile ? `#${profile.rank} · ` : ""}{subscription.chain}</span>
            <strong>{money(units(amount))} · {allocatedPercent(amount).toFixed(1)}%</strong>
          </p>)}
          {activeTargets.length === 0 && <p>No active target allocations.</p>}
        </div>
      </details>
    </section>
    <section className={styles.radarZone}>
      <div className={styles.radarPanel}>
        <header className={styles.zoneHeader}>
          <div><h2>{domain === "crypto" ? "Crypto DEX Trader Radar" : "Polymarket Trader Radar"}</h2>
            <p>{domain === "crypto" ? "EVM and Solana traders ranked by recent performance." : "Prediction traders ranked by 30D PnL, win rate, and category."}</p></div>
          <span className={styles.countBadge}>{profiles.length} traders</span>
        </header>
        <div className={styles.radarToolbar}>
          <label><span>Search</span><input value={radarSearch} onChange={(event) => setRadarSearch(event.target.value)} placeholder="Address, rank, or specialty" /></label>
          {domain === "crypto" ? <div className={styles.filterPills} role="group" aria-label="Chain filter">
            {["ALL", "SOLANA", "BASE", "ETHEREUM", "POLYGON"].map((chain) => <button key={chain} type="button" aria-pressed={chainFilter === chain} onClick={() => setChainFilter(chain)}>{chain}</button>)}
          </div> : <div className={styles.filterPills} role="group" aria-label="Specialty filter">
            {["ALL", ...categories].map((category) => <button key={category} type="button" aria-pressed={specialtyFilter === category} onClick={() => setSpecialtyFilter(category)}>{category}</button>)}
          </div>}
          <label><span>Sort</span><select value={sortMode} onChange={(event) => setSortMode(event.target.value as "active" | "pnl" | "win" | "rank")}>
            {domain === "crypto" && <option value="active">Active Now (24h Trades)</option>}
            <option value="pnl">30D PnL</option><option value="win">Win Rate</option><option value="rank">Rank</option>
          </select></label>
          <form className={styles.customWallet} onSubmit={(event) => { event.preventDefault(); void trackCustom(); }}>
            <label><span>Chain</span><select value={customChain} onChange={(event) => setCustomChain(event.target.value)}>
              {(domain === "crypto" ? ["SOLANA", "BASE", "ETHEREUM", "POLYGON"] : ["POLYMARKET"]).map((chain) => <option key={chain}>{chain}</option>)}
            </select></label>
            <label><span>Public wallet address</span><input value={customWallet} onChange={(event) => setCustomWallet(event.target.value)} placeholder="Paste wallet address" /></label>
            <button type="submit" disabled={!customWallet.trim() || Boolean(pending[`custom:${customChain}:${customWallet.trim().toLowerCase()}`])}>+ Track Custom Address</button>
            {actionErrors[`custom:${customChain}:${customWallet.trim().toLowerCase()}`] && <small className={styles.actionError} role="alert">{actionErrors[`custom:${customChain}:${customWallet.trim().toLowerCase()}`]}</small>}
          </form>
        </div>
        <div className={styles.traderGrid}>
          <AnimatePresence initial={false} mode="popLayout">
          {visibleProfiles.map((trader) => {
            const key = targetKey(trader.chain, trader.wallet);
            const subscription = subscriptions.find((item) => targetKey(item.chain, item.wallet) === key);
            return <motion.article key={key} className={styles.targetCard} layout={!reduceMotion} {...itemMotion}>
              <header><div><strong>#{trader.rank} · {trader.chain}</strong></div>
                <motion.button type="button" className="small-action" disabled={pending[`target:${key}`]} whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => void act(trader)}>
                  {subscription ? "ACTIVE TARGET" : "LOCK TARGET"}</motion.button></header>
              {addressControls(trader.chain, trader.wallet)}
              <div className={styles.traderMetrics}>
                <div><span>30D PnL</span><strong>{money(Number(trader.profile.realized_pnl_30d || 0))}</strong></div>
                <div><span>Win rate</span><strong>{(Number(trader.profile.win_rate || 0) * 100).toFixed(1)}%</strong></div>
              </div>
              {domain === "crypto" && <div className={styles.activityMeta}>
                <span className={intradayEligible(trader.profile) ? styles.liveBadge : styles.recentBadge}>
                  {intradayEligible(trader.profile) && <motion.span className={styles.liveDot} aria-hidden="true"
                    animate={reduceMotion ? { opacity: 1, scale: 1 } : { opacity: [1, 0.65, 1], scale: [1, 0.82, 1] }}
                    transition={{ duration: reduceMotion ? 0.15 : 1.5, repeat: reduceMotion ? 0 : Infinity, ease: "easeInOut" }} />}
                  {intradayEligible(trader.profile) ? "LIVE" : "24H"} · {Number(trader.profile.trades_24h || 0)} {Number(trader.profile.trades_24h || 0) === 1 ? "trade" : "trades"}/24h
                </span>
                {activityAge(trader.profile.last_trade_at) && <span>{activityAge(trader.profile.last_trade_at)}</span>}
              </div>}
              {domain === "polymarket" && <div className={styles.activityMeta}>
                <span>Avg Resolution: {trader.profile.avg_resolution_hours == null ? "—" : `${Number(trader.profile.avg_resolution_hours).toFixed(1)}h`}</span>
                <span>Active Today: {Number(trader.profile.trades_24h || 0)} {Number(trader.profile.trades_24h || 0) === 1 ? "trade" : "trades"}</span>
              </div>}
            <div className={styles.specialty}><span>Specialty</span><div className={styles.categoryBadges}>
              {Array.isArray(trader.profile.preferred_categories) && trader.profile.preferred_categories.length > 0
                ? trader.profile.preferred_categories.map((category) => <span className={styles.categoryBadge} key={String(category)}>{String(category)}</span>)
                : <span>—</span>}
            </div></div>
              {feedback[key] && <small role="status">{feedback[key]}</small>}
            {actionErrors[`target:${key}`] && <small className={styles.actionError} role="alert">{actionErrors[`target:${key}`]}</small>}
            </motion.article>;
          })}
          </AnimatePresence>
          {visibleProfiles.length === 0 && <div className={styles.radarEmpty}><strong>No traders found</strong><span>Trader profiles for this radar will appear when available.</span></div>}
        </div>
      </div>
      <aside className={styles.activityPanel}>
        <section>
          <header className={styles.zoneHeader}><div><h2>Active Targets</h2><p>Allocated capital and live target PnL</p></div><span className={styles.countBadge}>{activeTargets.length}</span></header>
          <div className={styles.activeTargetList}>
            <AnimatePresence initial={false} mode="popLayout">
            {activeTargets.map(({ subscription, profile, key, amount, realized, activePositions, unrealizedKnown, unrealized, targetPositions }) => {
              const share = allocatedPercent(amount);
              const currentSlider = Math.min(units(equalTargetCap), sliderValues[key] ?? units(subscription.maxUsd === UNLIMITED ? amount : subscription.maxUsd));
              return <motion.article key={key} className={styles.activeTargetCard} layout={!reduceMotion} {...itemMotion}>
                <header><div><strong>{profile ? `#${profile.rank} · ` : ""}{subscription.chain}</strong></div>
                  <motion.button type="button" className="small-action" disabled={pending[`target:${key}`]} whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => void act(profile || { chain: subscription.chain, wallet: subscription.wallet, rank: 0, profile: {} })}>Unlock</motion.button></header>
                {addressControls(subscription.chain, subscription.wallet)}
                <div className={styles.allocationAmount}><strong>{money(units(amount))}</strong><span>{share.toFixed(1)}% share</span></div>
                {allocationMode === "custom" && <label className={styles.sliderLabel}><span>Target cap · {money(currentSlider)}</span>
                  <input type="range" min="0" max={Math.max(1, units(equalTargetCap))} step="1" value={currentSlider}
                    disabled={pending[`allocation:${key}`]}
                    onChange={(event) => setSliderValues((value) => ({ ...value, [key]: Number(event.target.value) }))}
                    onPointerUp={(event) => void saveCap(subscription, Number(event.currentTarget.value))}
                    onKeyUp={(event) => void saveCap(subscription, Number(event.currentTarget.value))} />
                </label>}
                {actionErrors[`allocation:${key}`] && <small className={styles.actionError} role="alert">{actionErrors[`allocation:${key}`]}</small>}
                {actionErrors[`target:${key}`] && <small className={styles.actionError} role="alert">{actionErrors[`target:${key}`]}</small>}
                <p>{activePositions.length} open · Realized {money(realized / SCALE)} · Unrealized {unrealizedKnown ? money(unrealized / SCALE) : "—"}</p>
                <details className={styles.targetPositions}><summary>Positions · {activePositions.length}</summary>{activePositions.map(positionCard)}</details>
              </motion.article>;
            })}
            </AnimatePresence>
            {activeTargets.length === 0 && <p className={styles.emptyTargets}>Lock a trader to start allocating your bankroll.</p>}
          </div>
          <section className={styles.openPositions} aria-label="Active positions and predictions">
            <header className={styles.zoneHeader}><div><h2>Active Positions &amp; Predictions</h2><p>Live marks, exit values, and unrealized PnL</p></div><span className={styles.countBadge}>{openPositions.length}</span></header>
            <div className={styles.positionList}><AnimatePresence initial={false} mode="popLayout">
              {openPositions.map((position) => <motion.div key={position.id} layout={!reduceMotion} {...itemMotion}>{positionCard(position)}</motion.div>)}
            </AnimatePresence>{openPositions.length === 0 && <p className={styles.emptyTargets}>No open positions.</p>}</div>
          </section>
        </section>
        <section>
          <header className={styles.zoneHeader}><div><h2>Live Execution Feed</h2><p>Recent fills and target changes</p></div></header>
          <div className={styles.telemetryList}><AnimatePresence initial={false} mode="popLayout">
            {fillEvents.map((event) => <motion.article key={event.id} layout={!reduceMotion} {...itemMotion}>
              <div><strong>{String(event.receipt.side || "TRADE")} · {fmt(event.cashDelta)}</strong>
                <span>{(() => { const position = positions.find((item) => item.id === event.receipt.position_id); return position ? positionName(position) : String(event.receipt.asset_id || "Asset"); })()}</span>
                <span>{event.targetChain ? `${event.traderRank ? `#${event.traderRank} · ` : ""}${shorten(event.targetWallet || "")} · ` : ""}Fill {Number(event.receipt.shares || 0) > 0 && event.receipt.notional != null ? money(Number(event.receipt.notional) / Number(event.receipt.shares)) : "—"}</span>
                <time>{new Date(event.createdAt).toLocaleTimeString()}</time></div>
              <motion.button type="button" className="small-action" whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => { setReceiptCopyStatus(""); setReceipt(event.receipt); }}>View receipt</motion.button>
            </motion.article>)}
            {selected.targetEvents.slice(0, 12).map((event) => <motion.article key={event.id} layout={!reduceMotion} {...itemMotion}>
              <div><strong>{event.kind} · {event.chain}</strong><span>{event.traderRank ? `#${event.traderRank} · ` : ""}{shorten(event.wallet)}</span><time>{new Date(event.createdAt).toLocaleTimeString()}</time></div>
              <motion.button type="button" className="small-action" whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => { setReceiptCopyStatus(""); setReceipt(event.receipt); }}>View receipt</motion.button>
            </motion.article>)}
          </AnimatePresence>
            {fillEvents.length === 0 && selected.targetEvents.length === 0 && <p className={styles.emptyTargets}>Execution activity will appear here.</p>}
          </div>
        </section>
      </aside>
    </section>
    <AccessibleDialog open={Boolean(receipt)} label="Execution receipt" onClose={() => setReceipt(null)}>
      {receipt && <><h2>Execution receipt</h2>
      {typeof receipt.asset_id === "string" && <p><motion.button type="button" className="small-action" whileHover={reduceMotion ? undefined : { scale: 1.015 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.16 }} onClick={() => {
        void navigator.clipboard.writeText(String(receipt.asset_id)).then(() => setReceiptCopyStatus("Copied"), () => setReceiptCopyStatus("Copy failed"));
      }}>Copy asset ID</motion.button> <small role="status">{receiptCopyStatus}</small></p>}
      <dl className={styles.receiptDetails}>
        <dt>Whale Tx Hash</dt><dd>{receiptLink ? <a href={receiptLink} target="_blank" rel="noreferrer">{receiptHash}</a> : receiptHash || "—"}</dd>
        <dt>Side</dt><dd>{String(receipt.side || "—")}</dd>
        <dt>Latency Delta</dt><dd>{receipt.latencyMs == null ? "—" : `${Number(receipt.latencyMs)} ms`}</dd>
        <dt>Execution VWAP</dt><dd>{receiptVwap == null ? "—" : money(receiptVwap)}</dd>
        <dt>Slippage</dt><dd>{receipt.slippageBps == null ? "—" : `${(Number(receipt.slippageBps) / 100).toFixed(2)}%`}</dd>
        <dt>Gas / Protocol Fees</dt><dd>{receipt?.fee != null || receipt?.gas != null ? fmt(String(receiptFees)) : "—"}</dd>
      </dl>
      <details className={styles.rawReceipt}><summary>Raw JSON</summary><pre>{JSON.stringify(receipt, null, 2)}</pre></details></>}
    </AccessibleDialog>
  </div>;
}
