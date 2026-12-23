"use client";

import { useEffect, useRef, useState } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import { DeskApiError } from "../../lib/desk-api";
import { paperEventLabel } from "../../lib/paper-event-label";
import { GradientPanel, money } from "./shared-ui";
import { useResourcePoller } from "./use-resource-poller";
import styles from "./trading-research.module.css";

export type PaperRequest = (path: string, options?: RequestInit, environment?: "mainnet" | "testnet", timeoutMs?: number) => Promise<any>;
type Game = { id: string; name: string; status: string; cash: string; slippageBps: number; endsAt: number };
type Snapshot = {
  asOf: number;
  games: Game[];
  selected: null | {
    id: string;
    positions: Array<{ id: string; assetId: string; shares: string; cost: string; realized: string; status: string;
      markValue?: string | null; exitValue?: string | null; valuationStatus?: string }>;
    orders: Array<{ id: string; assetId: string; side: string; amount: string; filled: string; state: string; expiresAt: number | null;
      readyAt?: number; blocksRemaining?: number }>;
    events: Array<{ id: string; kind: string; cashDelta: string; createdAt: number; receipt: Record<string, unknown> }>;
    transitions?: Array<{ orderId: string; revision: number; state: string; reason: string | null; createdAt: number }>;
    portfolio?: { markValue: string | null; exitValue: string | null };
    leaderboard?: Array<{ rank: number; userId: string; markValue: string; exitValue: string }>;
    traders?: Array<{ chain: string; wallet: string; rank: number; profile: Record<string, unknown> }>;
    patternRules?: Record<string, unknown>;
    filtered?: Array<{ sourceId: string; state: string; createdAt: number }>;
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

function mergePaperSnapshot(previous: Snapshot | undefined, incoming: Snapshot): Snapshot {
  if (!previous || !incoming.selected || previous.selected?.id !== incoming.selected.id) return incoming;
  if (previous.asOf > incoming.asOf) return previous;
  const before = previous.selected;
  const after = incoming.selected;
  const positions = new Map(before.positions.map((position) => [position.id, position]));
  const events = new Map(before.events.map((event) => [event.id, event]));
  for (const event of after.events) events.set(event.id, event);
  const transitions = new Map((before.transitions || []).map((event) => [`${event.orderId}:${event.revision}`, event]));
  for (const event of after.transitions || []) transitions.set(`${event.orderId}:${event.revision}`, event);
  return { ...incoming, selected: { ...after,
    positions: after.positions.map((position) => {
      const old = positions.get(position.id);
      return { ...position, markValue: position.markValue ?? old?.markValue, exitValue: position.exitValue ?? old?.exitValue };
    }),
    portfolio: after.portfolio && { markValue: after.portfolio.markValue ?? before.portfolio?.markValue ?? null,
      exitValue: after.portfolio.exitValue ?? before.portfolio?.exitValue ?? null },
    events: [...events.values()].sort((a, b) => b.createdAt - a.createdAt),
    transitions: [...transitions.values()].sort((a, b) => b.createdAt - a.createdAt),
  } };
}

function transactionLink(chain: unknown, hash: unknown): string | null {
  if (typeof hash !== "string" || !/^[a-zA-Z0-9]+$/.test(hash.replace(/^0x/, ""))) return null;
  const explorers: Record<string, string> = { SOLANA: "https://solscan.io/tx/", BASE: "https://basescan.org/tx/",
    ETHEREUM: "https://etherscan.io/tx/", POLYGON: "https://polygonscan.com/tx/", POLYMARKET: "https://polygonscan.com/tx/" };
  return typeof chain === "string" && explorers[chain] ? explorers[chain] + encodeURIComponent(hash) : null;
}

export function usePaperAdmin(request: PaperRequest, environment?: "mainnet" | "testnet", enabled = true) {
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
    () => {}, 30000, enabled, `paper-admin:${environment || "current"}:${gameId || "games"}`, () => {}, "Bots",
    true, mergePaperSnapshot,
  );
  const latest = useRef(snapshot.data);
  latest.current = snapshot.data;
  const setStreamData = snapshot.setData;
  useEffect(() => {
    if (!gameId) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const run = async () => {
      while (!signal.aborted) {
        try {
          const bridge = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData;
          const launch = new URLSearchParams(window.location.search).get("tgWebAppData")
            || new URLSearchParams(window.location.hash.replace(/^#/, "")).get("tgWebAppData") || "";
          const headers: Record<string, string> = { "X-Telegram-Init-Data": bridge || launch };
          if (environment) headers["X-TradePulse-Environment"] = environment;
          const response = await fetch(`/api/v1/admin/paper-trading/stream?game_id=${encodeURIComponent(gameId)}`, {
            headers, credentials: "same-origin", cache: "no-store", signal,
          });
          if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) throw new Error();
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          try {
            while (!signal.aborted) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true }).replace(/\r/g, "");
              let boundary: number;
              while ((boundary = buffer.indexOf("\n\n")) >= 0) {
                const frame = buffer.slice(0, boundary);
                buffer = buffer.slice(boundary + 2);
                const line = frame.split("\n").find((part) => part.startsWith("data: "));
                if (!line || signal.aborted) continue;
                const incoming = JSON.parse(line.slice(6)) as Snapshot;
                if (incoming.selected?.id === gameId && (!latest.current || incoming.asOf >= latest.current.asOf)) {
                  const merged = mergePaperSnapshot(latest.current, incoming);
                  latest.current = merged;
                  setStreamData(merged);
                }
              }
            }
          } finally { await reader.cancel().catch(() => {}); }
        } catch { /* The shared poller retains the last confirmed snapshot. */ }
        if (!signal.aborted) await new Promise<void>((resolve) => {
          const timer = window.setTimeout(done, 3000);
          function done() { window.clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
          signal.addEventListener("abort", done, { once: true });
        });
      }
    };
    void run();
    return () => controller.abort();
  }, [gameId, environment, setStreamData]);
  const act = async (key: string, body: Record<string, unknown>, path = "/v1/admin/paper-trading") => {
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
      const result = await request(path, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, requestId: entry.id }),
      }, environment, 30_000);
      requestIds.current.delete(key);
      const liquidation = Array.isArray(result.liquidations) ? result.liquidations[0] : null;
      const resultMessage = liquidation
        ? `${paperEventLabel(result.eventName, "Target unlocked")} · VWAP ${liquidation.exitVwap ? display(String(liquidation.exitVwap)) : "—"} · ${liquidation.slippageBps ?? 0} bps · PnL ${display(String(liquidation.realizedPnl || "0"))}`
        : result.state ? paperEventLabel(result.state, "Saved") : "Saved";
      setMessages((value) => ({ ...value, [key]: resultMessage }));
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

export function PaperAdminPanel({ paper, feature, onPositionSelect }: {
  paper: PaperAdmin;
  feature: "copy" | "prediction";
  onPositionSelect: (assetId: string) => void;
}) {
  const [name, setName] = useState("Copy Arena");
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
  const [delayBlocks, setDelayBlocks] = useState("0");
  const [windowMs, setWindowMs] = useState("10000");
  const [copyFeedback, setCopyFeedback] = useState("");
  const [assetFeedback, setAssetFeedback] = useState<Record<string, string>>({});
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [highConviction, setHighConviction] = useState(false);
  const [specialty, setSpecialty] = useState(false);
  const [consensus, setConsensus] = useState(false);
  const [multiplier, setMultiplier] = useState("0.5");
  const [winRate, setWinRate] = useState("0.55");
  const [cohort, setCohort] = useState("");
  const [windowMinutes, setWindowMinutes] = useState("15");
  const [now, setNow] = useState(Date.now());
  const loadedRules = useRef("");
  const cashUnits = paperUnits(cash);
  const bps = /^\d{1,5}$/.test(slippage) ? Number(slippage) : -1;
  const fixedUnits = paperUnits(fixed);
  const capUnits = paperUnits(cap);
  const selected = paper.snapshot.data?.selected?.id === paper.gameId ? paper.snapshot.data.selected : null;
  useEffect(() => {
    if (!selected || loadedRules.current === selected.id) return;
    loadedRules.current = selected.id;
    const rules = selected.patternRules || {};
    setHighConviction(rules.high_conviction === true); setSpecialty(rules.specialty === true);
    setConsensus(rules.consensus === true); setMultiplier(String(rules.multiplier ?? "0.5"));
    setWinRate(String(rules.minimum_win_rate ?? "0.55"));
    setCohort(Array.isArray(rules.cohort) ? rules.cohort.join(", ") : "");
    setWindowMinutes(String(Number(rules.window_ms ?? 900000) / 60000));
  }, [selected]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const numeric = (value: string) => /^\d{1,9}$/.test(value) ? Number(value) : -1;
  const feedback = (key: string) => paper.messages[key] ? <small role="status">{paper.messages[key]}</small> : null;
  return (
    <GradientPanel className={`bot-card ${styles.panel}`}>
      <h2>Copy Arena sessions</h2>
      <p>Session bankrolls stay separate from TradeMemo wallets.</p>
      <label><span>Session</span>
        <select value={paper.gameId} onChange={(event) => paper.setGameId(event.target.value)}>
          <option value="">Select a session</option>
          {paper.snapshot.data?.games.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}
        </select>
      </label>
      {paper.game && <p>Available bankroll · {display(paper.game.cash)}</p>}
      {selected?.portfolio && <section>
        <h3>Portfolio value</h3>
        <p>Market value · {selected.portfolio.markValue === null ? "Unavailable" : display(selected.portfolio.markValue)}</p>
        <p>Realizable exit · {selected.portfolio.exitValue === null ? "Unavailable" : display(selected.portfolio.exitValue)}</p>
      </section>}
      {selected?.leaderboard && <details><summary>Session leaderboard</summary>
        {selected.leaderboard.map((entry) => <p key={entry.userId}>
          #{entry.rank} · Account {entry.userId} · Market {display(entry.markValue)} · Exit {display(entry.exitValue)}
        </p>)}
      </details>}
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
          {["POLYGON", "SOLANA", "BASE", "ETHEREUM", "POLYMARKET"].map((value) => <option key={value}>{value}</option>)}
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
        <label><span>Delay (blocks)</span><input inputMode="numeric" value={delayBlocks} onChange={(event) => setDelayBlocks(event.target.value)} /></label>
        <label><span>Manual window (ms)</span><input value={windowMs} onChange={(event) => setWindowMs(event.target.value)} /></label>
        <button type="button" className="small-action" disabled={!wallet.trim() || !fixedUnits || !capUnits || numeric(delay) < 0 || numeric(delayBlocks) < 0 || numeric(delayBlocks) > 10000 || numeric(windowMs) < 0 || paper.pending.subscribe}
          onClick={() => void paper.act("subscribe", { action: "subscribe", gameId: paper.gameId, chain, wallet: wallet.trim(),
            sizing, fixedUsd: fixedUnits, maxUsd: capUnits, mode, delayMs: numeric(delay), delayBlocks: numeric(delayBlocks), windowMs: numeric(windowMs) })}>Save copy settings</button>
        {feedback("subscribe")}
        {selected?.subscriptions.map((sub) => <p key={sub.chain + sub.wallet}>{sub.chain} · {sub.wallet} · {sub.sizing} · {sub.mode}</p>)}
      </details>}
      {feature === "copy" && selected && <details><summary>Discovered traders and filters</summary>
        {selected.traders?.map((trader) => <div key={`${trader.chain}:${trader.wallet}`}>
          {(() => {
            const locked = selected.subscriptions.some((sub) => sub.chain === trader.chain && sub.wallet.toLowerCase() === trader.wallet.toLowerCase());
            const key = `target:${trader.chain}:${trader.wallet.toLowerCase()}`;
            return <><button type="button" className="small-action" disabled={paper.pending[key] || !paper.gameId}
              onClick={() => void paper.act(key, { gameId: paper.gameId, chain: trader.chain, wallet: trader.wallet },
                locked ? "/targets/unlock" : "/targets/lock")}>{locked ? "ACTIVE TARGET" : "LOCK TARGET"}</button>{feedback(key)}</>;
          })()}
          <strong>#{trader.rank} · {trader.chain}</strong><p>{trader.wallet}</p>
          <p>Win rate {(Number(trader.profile.win_rate) * 100).toFixed(1)}% · 30D PnL {display(String(Number(trader.profile.realized_pnl_30d) * 1000000))}</p>
          <p>Average bet {money(Number(trader.profile.avg_bet_size_usd))} · {Array.isArray(trader.profile.preferred_categories)
            ? trader.profile.preferred_categories.join(", ") : ""}</p>
          <p>Median bet {money(Number(trader.profile.median_bet_size_usd))} · Profit factor {trader.profile.profit_factor == null
            ? "No realized losses" : Number(trader.profile.profit_factor).toFixed(2)}</p>
          {trader.profile.avg_hold_duration_seconds != null && <p>Average hold {Math.round(Number(trader.profile.avg_hold_duration_seconds))}s</p>}
          {trader.chain !== "POLYMARKET" && Array.isArray(trader.profile.preferred_tokens) && <div>
            Preferred tokens · {trader.profile.preferred_tokens.length} <details><summary>Token details</summary>
              {trader.profile.preferred_tokens.map((token) => <div key={String(token)}><code>{String(token)}</code>
                <button type="button" className="small-action" onClick={() => {
                  void navigator.clipboard.writeText(String(token)).then(
                    () => setAssetFeedback((value) => ({ ...value, [String(token)]: "Copied" })),
                    () => setAssetFeedback((value) => ({ ...value, [String(token)]: "Copy unavailable" })),
                  );
                }}>Copy token ID</button> <small role="status">{assetFeedback[String(token)]}</small></div>)}
            </details>
          </div>}
          <button type="button" className="small-action" onClick={() => { setChain(trader.chain); setWallet(trader.wallet); }}>Select trader</button>
        </div>)}
        <button type="button" className="small-action" disabled={paper.pending.assign || !fixedUnits || !capUnits || numeric(delay) < 0 || numeric(delayBlocks) < 0 || numeric(delayBlocks) > 10000 || numeric(windowMs) < 0}
          onClick={() => void paper.act("assign", { action: "auto-assign", gameId: paper.gameId, chain, sizing, fixedUsd: fixedUnits,
            maxUsd: capUnits, mode, delayMs: numeric(delay), delayBlocks: numeric(delayBlocks), windowMs: numeric(windowMs) })}>Assign top five on selected chain</button>
        {feedback("assign")}
        <label><input type="checkbox" checked={highConviction} onChange={(e) => setHighConviction(e.target.checked)} /> High conviction</label>
        <label><span>Average bet multiplier</span><input value={multiplier} onChange={(e) => setMultiplier(e.target.value)} /></label>
        <label><input type="checkbox" checked={specialty} onChange={(e) => setSpecialty(e.target.checked)} /> Specialty filter</label>
        <label><span>Minimum win rate (0–1)</span><input value={winRate} onChange={(e) => setWinRate(e.target.value)} /></label>
        <label><input type="checkbox" checked={consensus} onChange={(e) => setConsensus(e.target.checked)} /> Consensus cluster</label>
        <label><span>Cohort wallets (5–20, comma separated)</span><input value={cohort} onChange={(e) => setCohort(e.target.value)} /></label>
        <label><span>Consensus window (minutes)</span><input value={windowMinutes} onChange={(e) => setWindowMinutes(e.target.value)} /></label>
        <button type="button" className="small-action" disabled={paper.pending.rules} onClick={() => void paper.act("rules", {
          action: "rules", gameId: paper.gameId, rules: { high_conviction: highConviction, multiplier, specialty,
            minimum_win_rate: winRate, consensus, cohort: cohort.split(",").map((w) => w.trim()).filter(Boolean),
            window_ms: Number(windowMinutes) * 60000 },
        })}>Save pattern filters</button>{feedback("rules")}
      </details>}
      {selected && <details>
        <summary>Positions and orders</summary>
        {selected.positions.length === 0 && selected.orders.length === 0 && <p>No positions or executions.</p>}
        {selected.positions.map((position) => <div key={position.id}>
          <strong>{position.assetId.includes(":") ? "DEX" : "Prediction"} position · {
            position.valuationStatus === "ILLIQUID" || position.status === "ILLIQUID_RUGGED" ? "ILLIQUID" : position.status.replace(/_/g, " ")}</strong>
          <p>{(Number(position.shares) / 1_000_000).toFixed(6)} shares · Cost {display(position.cost)} · Realized {display(position.realized)}</p>
          <p>Market {position.markValue == null ? "Unavailable" : display(position.markValue)} · Exit {position.exitValue == null ? "Unavailable" : display(position.exitValue)}</p>
          {!position.assetId.includes(":") && position.status === "OPEN" && BigInt(position.shares) > BigInt(0) && <button type="button" className="small-action"
            onClick={() => onPositionSelect(position.assetId)}>Review sell</button>}
          <details><summary>Asset details</summary><code>{position.assetId}</code>
            <button type="button" className="small-action" onClick={() => {
              void navigator.clipboard.writeText(position.assetId).then(
                () => setAssetFeedback((value) => ({ ...value, [position.id]: "Copied" })),
                () => setAssetFeedback((value) => ({ ...value, [position.id]: "Copy unavailable" })),
              );
            }}>Copy asset ID</button> <small role="status">{assetFeedback[position.id]}</small>
          </details>
        </div>)}
        {selected.orders.map((order) => <div key={order.id}>
          <strong>{order.side} · {order.state.replace(/_/g, " ")}</strong>
          {order.state === "AWAITING_COPY" && <button type="button" className="small-action" disabled={paper.pending[order.id] || (order.readyAt ?? 0) > now || (order.blocksRemaining ?? 0) > 0}
            onClick={() => void paper.act(order.id, { action: "copy", gameId: paper.gameId, orderId: order.id })}>Copy order{order.blocksRemaining ? ` · ${order.blocksRemaining} blocks` : order.expiresAt ? ` · ${Math.max(0, Math.ceil((order.expiresAt - now) / 1000))}s` : ""}</button>}
          {feedback(order.id)}
        </div>)}
      </details>}
      {selected && <details><summary>Ledger activity</summary>
        {selected.events.length === 0 && <p>No ledger events.</p>}
        {selected.events.map((event) => <div key={event.id}><p>{event.kind} · {display(event.cashDelta)}</p>
          <button type="button" className="small-action" onClick={() => setReceiptId(event.id)}>View receipt</button>
        </div>)}
      </details>}
      {selected && <details><summary>Live order activity</summary>
        {selected.filtered?.map((event) => <p key={event.sourceId}>{new Date(event.createdAt).toLocaleTimeString()} · Filtered by pattern</p>)}
        {selected.transitions?.map((event) => <p key={`${event.orderId}:${event.revision}`}>
          {new Date(event.createdAt).toLocaleTimeString()} · {event.state.replace(/_/g, " ")}{event.reason ? ` · ${event.reason.replace(/_/g, " ")}` : ""}
        </p>)}
      </details>}
      {receiptId && selected?.events.find((event) => event.id === receiptId) && <AccessibleDialog
        label="Execution receipt" onClose={() => setReceiptId(null)}>
        <h2>Execution receipt</h2>
        {(() => {
          const receipt = selected.events.find((event) => event.id === receiptId)?.receipt;
          const link = transactionLink(receipt?.sourceChain, receipt?.sourceTransaction);
          return <>{link && <p><a href={link} target="_blank" rel="noreferrer">View source transaction</a></p>}
            {typeof receipt?.latencyMs === "number" && <p>Execution latency · {receipt.latencyMs} ms</p>}
            {typeof receipt?.slippageBps === "number" && <p>Slippage · {receipt.slippageBps} bps</p>}
            {typeof receipt?.fee === "number" && <p>Trading fee · {display(String(receipt.fee))}</p>}
            {typeof receipt?.gas === "number" && <p>Network fee · {display(String(receipt.gas))}</p>}</>;
        })()}
        <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(
          selected.events.find((event) => event.id === receiptId)?.receipt, null, 2)}</pre>
        <button type="button" className="small-action" data-dialog-initial-focus onClick={() => setReceiptId(null)}>Done</button>
      </AccessibleDialog>}
    </GradientPanel>
  );
}
