"use client";

import { useRef, useState } from "react";
import { DeskApiError } from "../../lib/desk-api";
import { GradientPanel, money } from "./shared-ui";
import { useResourcePoller } from "./use-resource-poller";
import styles from "./trading-research.module.css";

export type PaperRequest = (path: string, options?: RequestInit, environment?: "mainnet" | "testnet", timeoutMs?: number) => Promise<any>;
type Game = { id: string; name: string; status: string; cash: string; slippageBps: number; endsAt: number };
type Snapshot = {
  games: Game[];
  selected: null | {
    id: string;
    positions: Array<{ id: string; assetId: string; shares: string; cost: string; realized: string; status: string }>;
    orders: Array<{ id: string; assetId: string; side: string; amount: string; filled: string; state: string; expiresAt: number | null }>;
    events: Array<{ id: string; kind: string; cashDelta: string; createdAt: number }>;
    subscriptions: Array<{ chain: string; wallet: string; sizing: string; mode: string }>;
  };
};

export function paperUnits(value: string): string | null {
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const amount = BigInt(whole) * BigInt(1_000_000) + BigInt(fraction.padEnd(6, "0"));
  return amount > BigInt(0) ? amount.toString() : null;
}

function display(value: string) { return money(Number(value) / 1_000_000); }

export function usePaperAdmin(request: PaperRequest, environment?: "mainnet" | "testnet") {
  const [gameId, setGameId] = useState("");
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const inFlight = useRef(new Set<string>());
  const requestIds = useRef(new Map<string, string>());
  const snapshot = useResourcePoller<Snapshot>(
    async (_token, signal) => {
      const query = gameId ? `?game_id=${encodeURIComponent(gameId)}` : "";
      return await request(`/v1/admin/paper-trading${query}`, { signal }, environment);
    },
    () => {}, 5000, true, `paper-admin:${environment || "current"}:${gameId || "games"}`, () => {}, "Bots",
  );
  const act = async (key: string, body: Record<string, unknown>) => {
    if (inFlight.current.has(key)) return null;
    const fingerprint = JSON.stringify(body);
    const previous = requestIds.current.get(key);
    let entry = previous ? JSON.parse(previous) as { fingerprint: string; id: string } : null;
    if (!entry || entry.fingerprint !== fingerprint) {
      entry = { fingerprint, id: crypto.randomUUID() };
      requestIds.current.set(key, JSON.stringify(entry));
    }
    inFlight.current.add(key);
    setPending((value) => ({ ...value, [key]: true }));
    setMessages((value) => ({ ...value, [key]: "" }));
    try {
      const result = await request("/v1/admin/paper-trading", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, requestId: entry.id }),
      }, environment, 30_000);
      requestIds.current.delete(key);
      setMessages((value) => ({ ...value, [key]: result.state ? String(result.state).replace(/_/g, " ") : "Saved" }));
      if (result.gameId) setGameId(result.gameId);
      void snapshot.refresh();
      return result;
    } catch (error) {
      setMessages((value) => ({ ...value, [key]: error instanceof DeskApiError && error.responseMessage
        ? error.responseMessage : "Request could not be confirmed. Retry to check the same request." }));
      return null;
    } finally {
      inFlight.current.delete(key);
      setPending((value) => ({ ...value, [key]: false }));
    }
  };
  return { gameId, setGameId, snapshot, pending, messages, act, game: snapshot.data?.games.find((g) => g.id === gameId) };
}

export type PaperAdmin = ReturnType<typeof usePaperAdmin>;

export function PaperAdminPanel({ paper, feature }: { paper: PaperAdmin; feature: "copy" | "prediction" }) {
  const [name, setName] = useState("Paper session");
  const [cash, setCash] = useState("1000");
  const [slippage, setSlippage] = useState("100");
  const [joinId, setJoinId] = useState("");
  const [chain, setChain] = useState("POLYGON");
  const [wallet, setWallet] = useState("");
  const [sizing, setSizing] = useState("PROPORTIONAL");
  const [fixed, setFixed] = useState("50");
  const [cap, setCap] = useState("100");
  const [mode, setMode] = useState("MANUAL");
  const [delay, setDelay] = useState("1000");
  const [windowMs, setWindowMs] = useState("10000");
  const [copyFeedback, setCopyFeedback] = useState("");
  const cashUnits = paperUnits(cash);
  const bps = /^\d{1,5}$/.test(slippage) ? Number(slippage) : -1;
  const fixedUnits = paperUnits(fixed);
  const capUnits = paperUnits(cap);
  const selected = paper.snapshot.data?.selected;
  const numeric = (value: string) => /^\d{1,9}$/.test(value) ? Number(value) : -1;
  const feedback = (key: string) => paper.messages[key] ? <small role="status">{paper.messages[key]}</small> : null;
  return (
    <GradientPanel className={`bot-card ${styles.panel}`}>
      <h2>Paper sessions</h2>
      <p>Paper balances stay separate from TradeMemo wallets.</p>
      <label><span>Session</span>
        <select value={paper.gameId} onChange={(event) => paper.setGameId(event.target.value)}>
          <option value="">Select a session</option>
          {paper.snapshot.data?.games.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}
        </select>
      </label>
      {paper.game && <p>Available paper balance · {display(paper.game.cash)}</p>}
      <details>
        <summary>Create or join a session</summary>
        <label><span>Session name</span><input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} /></label>
        <label><span>Starting balance (USD)</span><input value={cash} inputMode="decimal" onChange={(event) => setCash(event.target.value)} /></label>
        <label><span>Maximum slippage (basis points)</span><input value={slippage} inputMode="numeric" onChange={(event) => setSlippage(event.target.value)} /></label>
        <button type="button" className="small-action" disabled={!name.trim() || !cashUnits || bps < 0 || bps > 10000 || paper.pending.create}
          onClick={() => void paper.act("create", { action: "create", name, cash: cashUnits, slippageBps: bps })}>Create session</button>
        {feedback("create")}
        <label><span>Session ID</span><input value={joinId} onChange={(event) => setJoinId(event.target.value)} /></label>
        <button type="button" className="small-action" disabled={!joinId.trim() || paper.pending.join}
          onClick={() => void paper.act("join", { action: "join", gameId: joinId.trim() })}>Join session</button>
        {feedback("join")}
      </details>
      {paper.game && <small>Session ID · {paper.game.id} <button type="button" className="small-action" onClick={() => {
        void navigator.clipboard.writeText(paper.game!.id).then(() => setCopyFeedback("Copied")).catch(() => setCopyFeedback("Copy unavailable"));
      }}>Copy ID</button> {copyFeedback}</small>}
      {feature === "copy" && paper.game && <details>
        <summary>Copy settings</summary>
        <label><span>Chain</span><select value={chain} onChange={(event) => setChain(event.target.value)}>
          {["POLYGON", "SOLANA", "BASE", "ETHEREUM"].map((value) => <option key={value}>{value}</option>)}
        </select></label>
        <label><span>Source wallet</span><input value={wallet} onChange={(event) => setWallet(event.target.value)} /></label>
        <label><span>Sizing</span><select value={sizing} onChange={(event) => setSizing(event.target.value)}>
          <option value="PROPORTIONAL">Proportional</option><option value="FIXED">Fixed</option>
        </select></label>
        <label><span>Fixed size (USD)</span><input value={fixed} onChange={(event) => setFixed(event.target.value)} /></label>
        <label><span>Maximum size (USD)</span><input value={cap} onChange={(event) => setCap(event.target.value)} /></label>
        <label><span>Copy mode</span><select value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="MANUAL">Manual</option><option value="AUTO">Automatic</option>
        </select></label>
        <label><span>Delay (ms)</span><input value={delay} onChange={(event) => setDelay(event.target.value)} /></label>
        <label><span>Manual window (ms)</span><input value={windowMs} onChange={(event) => setWindowMs(event.target.value)} /></label>
        <button type="button" className="small-action" disabled={!wallet.trim() || !fixedUnits || !capUnits || numeric(delay) < 0 || numeric(windowMs) < 0 || paper.pending.subscribe}
          onClick={() => void paper.act("subscribe", { action: "subscribe", gameId: paper.gameId, chain, wallet: wallet.trim(),
            sizing, fixedUsd: fixedUnits, maxUsd: capUnits, mode, delayMs: numeric(delay), windowMs: numeric(windowMs) })}>Save copy settings</button>
        {feedback("subscribe")}
        {selected?.subscriptions.map((sub) => <p key={sub.chain + sub.wallet}>{sub.chain} · {sub.wallet} · {sub.sizing} · {sub.mode}</p>)}
      </details>}
      {selected && <details>
        <summary>Positions and orders</summary>
        {selected.positions.length === 0 && selected.orders.length === 0 && <p>No paper positions or orders.</p>}
        {selected.positions.map((position) => <div key={position.id}>
          <strong>Prediction position · {position.status.replace(/_/g, " ")}</strong>
          <p>{(Number(position.shares) / 1_000_000).toFixed(6)} shares · Cost {display(position.cost)} · Realized {display(position.realized)}</p>
          <details><summary>Asset details</summary><code>{position.assetId}</code></details>
        </div>)}
        {selected.orders.map((order) => <div key={order.id}>
          <strong>{order.side} · {order.state.replace(/_/g, " ")}</strong>
          {order.state === "AWAITING_COPY" && <button type="button" className="small-action" disabled={paper.pending[order.id]}
            onClick={() => void paper.act(order.id, { action: "copy", gameId: paper.gameId, orderId: order.id })}>Copy order</button>}
          {feedback(order.id)}
        </div>)}
      </details>}
      {selected && <details><summary>Ledger activity</summary>
        {selected.events.length === 0 && <p>No ledger events.</p>}
        {selected.events.map((event) => <p key={event.id}>{event.kind} · {display(event.cashDelta)}</p>)}
      </details>}
    </GradientPanel>
  );
}
