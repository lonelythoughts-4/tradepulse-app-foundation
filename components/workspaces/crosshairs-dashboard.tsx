"use client";

import { useEffect, useRef, useState } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import { type PaperRequest } from "./paper-admin-panel";
import { GradientPanel, money } from "./shared-ui";
import { useResourcePoller } from "./use-resource-poller";
import styles from "./trading-research.module.css";

type Trader = { chain: string; wallet: string; rank: number; profile: Record<string, unknown> };
type Position = { id: string; assetId: string; shares: string; cost: string; realized: string; status: string;
  targetChain?: string | null; targetWallet?: string | null; markValue?: string | null; exitValue?: string | null };
type Snapshot = { asOf: number; selected: null | { id: string; cash: string; positions: Position[];
  events: Array<{ id: string; kind: string; cashDelta: string; createdAt: number; receipt: Record<string, unknown> }>;
  targetEvents: Array<{ id: string; chain: string; wallet: string; kind: string; createdAt: number; receipt: Record<string, unknown> }>;
  subscriptions: Array<{ chain: string; wallet: string; mode: string }>;
  traders: Trader[]; portfolio?: { markValue: string | null; exitValue: string | null } } };

const units = (value: string | number) => Number(value) / 1_000_000;
const fmt = (value: string | number) => money(units(value));

function merge(previous: Snapshot | undefined, incoming: Snapshot): Snapshot {
  if (!previous || !incoming.selected || previous.selected?.id !== incoming.selected.id) return incoming;
  if (incoming.asOf < previous.asOf) return previous;
  const oldEvents = new Map(previous.selected.events.map((event) => [event.id, event]));
  incoming.selected.events.forEach((event) => oldEvents.set(event.id, event));
  return { ...incoming, selected: { ...incoming.selected,
    events: [...oldEvents.values()].sort((a, b) => b.createdAt - a.createdAt),
    positions: incoming.selected.positions.map((position) => {
      const old = previous.selected!.positions.find((item) => item.id === position.id);
      return { ...position, markValue: position.markValue ?? old?.markValue, exitValue: position.exitValue ?? old?.exitValue };
    }),
    targetEvents: [...new Map([...previous.selected.targetEvents, ...incoming.selected.targetEvents]
      .map((event) => [event.id, event])).values()].sort((a, b) => b.createdAt - a.createdAt),
    portfolio: incoming.selected.portfolio && {
      markValue: incoming.selected.portfolio.markValue ?? previous.selected.portfolio?.markValue ?? null,
      exitValue: incoming.selected.portfolio.exitValue ?? previous.selected.portfolio?.exitValue ?? null,
    },
  } };
}

export function CrosshairsDashboard({ request, environment }: { request: PaperRequest; environment?: "mainnet" | "testnet" }) {
  const snapshot = useResourcePoller<Snapshot>(async (_token, signal) =>
    await request("/v1/copytrading", { signal }, environment), () => {}, 30_000, true,
    `crosshairs:${environment || "current"}`, () => {}, "Bots", true, merge);
  const latest = useRef(snapshot.data);
  latest.current = snapshot.data;
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [receiptCopyStatus, setReceiptCopyStatus] = useState("");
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
          const response = await fetch("/api/v1/copytrading/stream", { headers, credentials: "same-origin",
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
        } catch { /* Keep the last confirmed dashboard snapshot while the stream reconnects. */ }
        if (!controller.signal.aborted) await new Promise<void>((resolve) => {
          const timer = window.setTimeout(finish, 3000);
          function finish() { window.clearTimeout(timer); controller.signal.removeEventListener("abort", finish); resolve(); }
          controller.signal.addEventListener("abort", finish, { once: true });
        });
      }
    };
    void run();
    return () => controller.abort();
  }, [environment, setData]);

  const selected = snapshot.data?.selected;
  const act = async (trader: Trader) => {
    if (!selected) return;
    const wallet = trader.wallet.toLowerCase();
    const key = `${trader.chain}:${wallet}`;
    if (pending[key]) return;
    const locked = selected.subscriptions.some((item) => item.chain === trader.chain && item.wallet.toLowerCase() === wallet);
    setPending((value) => ({ ...value, [key]: true }));
    setFeedback((value) => ({ ...value, [key]: "" }));
    try {
      const result = await request(locked ? "/targets/unlock" : "/targets/lock", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gameId: selected.id, chain: trader.chain, wallet: trader.wallet }) }, environment, 30_000);
      if (Array.isArray(result.liquidations)) {
        const item = result.liquidations[0];
        setFeedback((value) => ({ ...value, [key]: item
          ? `${result.eventName} · VWAP ${item.exitVwap ? fmt(item.exitVwap) : "—"} · ${item.slippageBps ?? 0} bps · PnL ${fmt(item.realizedPnl || "0")}`
          : result.eventName }));
      } else setFeedback((value) => ({ ...value, [key]: result.locked ? "Target active" : "" }));
      void snapshot.refresh();
    } catch {
      // The next poll reconciles an uncertain mutation against the authoritative active-target roster.
      void snapshot.refresh();
    } finally { setPending((value) => ({ ...value, [key]: false })); }
  };

  if (!selected) return null;
  const open = selected.positions.filter((position) => position.status === "OPEN" && Number(position.shares) > 0);
  return <div className={`bot-card ${styles.panel}`}>
    <h2>Crosshairs</h2>
    <section aria-label="Portfolio radar">
      <h3>Portfolio equity</h3>
      <p>{selected.portfolio?.markValue == null ? "—" : fmt(selected.portfolio.markValue)}</p>
      <p>Realizable exit · {selected.portfolio?.exitValue == null ? "—" : fmt(selected.portfolio.exitValue)}</p>
      <p>{open.length} active positions · Available bankroll {fmt(selected.cash)}</p>
    </section>
    <h3>Trader Discovery Radar</h3>
    {(selected.traders || []).filter((trader) => ["BASE", "ETHEREUM", "POLYGON", "POLYMARKET"].includes(trader.chain)).map((trader) => {
      const wallet = trader.wallet.toLowerCase();
      const locked = selected.subscriptions.some((sub) => sub.chain === trader.chain && sub.wallet.toLowerCase() === wallet);
      const key = `${trader.chain}:${wallet}`;
      const positions = selected.positions.filter((position) => position.targetChain === trader.chain && position.targetWallet?.toLowerCase() === wallet);
      const realized = positions.reduce((total, position) => total + Number(position.realized), 0);
      const unsettled = positions.filter((position) => position.status === "OPEN");
      const unrealizedKnown = unsettled.every((position) => position.markValue != null);
      const unrealized = unsettled.reduce((total, position) => total + Number(position.markValue || 0) - Number(position.cost), 0);
      return <article key={key} className={`product-card ${styles.targetCard}`}>
        <header><strong>#{trader.rank} · {trader.chain}</strong>
          <button type="button" className="small-action" disabled={pending[key]} onClick={() => void act(trader)}>
            {locked ? "ACTIVE TARGET" : "LOCK TARGET"}</button></header>
        <p>{(Number(trader.profile.win_rate) * 100).toFixed(1)}% win rate · 30D PnL {money(Number(trader.profile.realized_pnl_30d || 0))}</p>
        <p>Specialty · {Array.isArray(trader.profile.preferred_categories) ? trader.profile.preferred_categories.join(", ") : "—"}</p>
        {locked && <p>Target PnL · Realized {money(realized / 1_000_000)} · Unrealized {unrealizedKnown ? money(unrealized / 1_000_000) : "—"}</p>}
        {feedback[key] && <small role="status">{feedback[key]}</small>}
      </article>;
    })}
    <h3>Open positions</h3>
    {open.map((position) => <p key={position.id}>{position.assetId.includes(":") ? "DEX position" : "Prediction position"}
      · Cost {fmt(position.cost)} · Mark {position.markValue == null ? "—" : fmt(position.markValue)}</p>)}
    <h3>Automatic execution feed</h3>
    {selected.events.filter((event) => event.kind === "FILL").slice(0, 20).map((event) => <p key={event.id}>
      {new Date(event.createdAt).toLocaleTimeString()} · {String(event.receipt.side || "TRADE")} · {fmt(event.cashDelta)}
      <button type="button" className="small-action" onClick={() => { setReceiptCopyStatus(""); setReceipt(event.receipt); }}>View receipt</button>
    </p>)}
    {selected.targetEvents.map((event) => <p key={event.id}>{new Date(event.createdAt).toLocaleTimeString()} · {event.kind} · {event.chain}
      <button type="button" className="small-action" onClick={() => { setReceiptCopyStatus(""); setReceipt(event.receipt); }}>View receipt</button></p>)}
    {receipt && <AccessibleDialog label="Execution receipt" onClose={() => setReceipt(null)}>
      <h2>Execution receipt</h2>
      {typeof receipt.asset_id === "string" && <p><button type="button" className="small-action" onClick={() => {
        void navigator.clipboard.writeText(String(receipt.asset_id)).then(() => setReceiptCopyStatus("Copied"), () => setReceiptCopyStatus("Copy failed"));
      }}>Copy asset ID</button> <small role="status">{receiptCopyStatus}</small></p>}
      <pre>{JSON.stringify(receipt, null, 2)}</pre>
    </AccessibleDialog>}
  </div>;
}
