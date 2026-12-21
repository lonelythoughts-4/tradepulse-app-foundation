import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "components", "workspaces", "synthetic-workspace.tsx"), "utf8").replace(/\r\n/g, "\n");
const workspacesCss = fs.readFileSync(path.join(root, "app", "workspaces.css"), "utf8").replace(/\r\n/g, "\n");
const botsSource = fs.readFileSync(path.join(root, "components", "workspaces", "bots-workspace.tsx"), "utf8").replace(/\r\n/g, "\n");
const flashbackWorkspace = fs.readFileSync(path.join(root, "components", "workspaces", "flashback-workspace.tsx"), "utf8").replace(/\r\n/g, "\n");
const shellSource = fs.readFileSync(path.join(root, "components", "tradepulse-shell.tsx"), "utf8").replace(/\r\n/g, "\n");
const adminSource = fs.readFileSync(path.join(root, "components", "workspaces", "admin-workspace.tsx"), "utf8").replace(/\r\n/g, "\n");

test("Bots hides disabled Demo accounts and Flashback has a separate workspace", () => {
  assert.match(botsSource, /\.filter\(\(bot\) => !bot\.demo_trial && !bot\.demo_credit_only/);
  assert.doesNotMatch(botsSource, /fleet-flashback-action|Open Flashback|SHARED VIRTUAL DEMO/);
  assert.match(flashbackWorkspace, /initialView="flashback"\s+flashbackOnly/);
  assert.match(shellSource, /label: "Flashback"/);
  assert.match(shellSource, /<FlashbackWorkspace/);
});

test("a delayed account snapshot keeps verified values, records read failures, and can be refreshed", () => {
  assert.match(source, /request\("\/v1\/synthetic\/" \+ market \+ "\?view=trading"/);
  assert.match(source, /logDeskFailure\("synthetic\.snapshot", error\);[\s\S]*?throw error;/);
  assert.match(source, /useResourcePoller<Snapshot>/);
  assert.match(source, /const snapshot = storedSnapshot\?\.market === market \? storedSnapshot : fallbackSnapshot;/);
  assert.match(source, /if \(marketRef\.current === market\) \{\s+setSnapshotRefreshFailed\(true\);/);
  assert.match(source, /snapshot\.positions_available === false/);
  assert.match(source, /positionsNeedPreserving = response\.positions_available === false\s*\|\| response\.positions_stale === true/);
  assert.match(source, /syntheticSnapshotKey\(account\.user\.id, environment, market\)/);
  assert.match(source, /next\.positions_available === false \|\| next\.positions_stale === true/);
  assert.doesNotMatch(source, /account\.synthetic\?\.positions_available/);
  assert.match(source, /const positionsPending = hasSyntheticAllocation &&/);
  assert.match(source, /const positionsUnavailable = hasSyntheticAllocation &&/);
  assert.match(source, /confirmed \? <p className="synthetic-empty-state"/);
  assert.doesNotMatch(source, /Open positions could not be confirmed\./);
  assert.doesNotMatch(source, /Synthetic position data is temporarily unavailable\. The allocation remains protected while the dedicated read is retried/);
  assert.match(source, /const capacityValue = \(value: number \| null \| undefined, pending: boolean, fallback\?: number\)/);
  assert.match(source, /const capacityPending = !snapshotResolved && !snapshotRefreshFailed/);
  assert.match(source, /syntheticSnapshotKey\(account\.user\.id, environment, market\)/);
  assert.doesNotMatch(source, /execution-mode|MANUAL|Enable Auto|Turn Auto off/);
  assert.doesNotMatch(source, /loadError|Market data is temporarily unavailable/);
});

test("Synthetic settlement retention is scoped to the account and environment", () => {
  assert.match(source, /const settlementScopeRef = useRef\(`\$\{environment\}:\$\{account\.user\.id\}`\)/);
  assert.match(source, /if \(settlementScopeRef\.current !== scope\) \{[\s\S]*?setConfirmedSettlements\(Array\.isArray\(settlements\) \? settlements : \[\]\)/);
  assert.match(source, /if \(Array\.isArray\(settlements\) && settlements\.length\) setConfirmedSettlements\(settlements\)/);
});

test("Synthetic customer copy does not expose internal environment or unavailable-state wording", () => {
  assert.doesNotMatch(source, /Admin test environment|Virtual funds|Testnet is reserved|execution mode unavailable|Exit reason unavailable|Margin unavailable/);
  assert.doesNotMatch(source, /onNotice\(response\.message/);
});

test("Synthetic uses the full allocation and keeps risk acknowledgement in bot creation", () => {
  assert.match(source, /Auto available/);
  assert.match(source, /Auto locked margin/);
  assert.match(source, /execution\?\.(auto_locked_usd)/);
  assert.match(source, /Auto uses your funded Synthetic allocation and includes eligible top-ups automatically/);
  assert.match(workspacesCss, /\.synthetic-auto-panel\s*\{\s*container:\s*synthetic-auto\s*\/\s*inline-size/);
  assert.match(workspacesCss, /@container synthetic-auto \(max-width: 520px\)[\s\S]*?\.synthetic-auto-heading[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)[\s\S]*?\.synthetic-auto-state[\s\S]*?justify-content:\s*flex-start/);
  assert.doesNotMatch(source, /LIVE-RISK ACKNOWLEDGEMENT|live_disclosure_accepted === false|Set aside for Auto|Auto amount per order/);
  assert.doesNotMatch(source, /\/v1\/synthetic\/disclosure/);
  assert.doesNotMatch(source, /latestAuto|autoActivityTitle|autoActivityDetail/);
});

test("a dashboard outage does not send an existing browser session to sign-in", () => {
  const request = shellSource.slice(shellSource.indexOf("const request = useCallback"), shellSource.indexOf("const noticeCenter"));
  const load = shellSource.slice(shellSource.indexOf("const load = async"), shellSource.indexOf("const reloadDashboard"));
  const dashboardRequest = load.search(/request<LiveDashboard>\(`\/v1\/dashboard\?include_details=/);
  const catchStart = load.indexOf("} catch (error) {", dashboardRequest);
  const catchEnd = load.indexOf("} finally", catchStart);
  const loadCatch = load.slice(catchStart, catchEnd);
  assert.match(request, /if \(response\.status === 401\) \{[\s\S]*?const requestRoute = path\.split\("\?", 1\)\[0\];[\s\S]*?if \(!data \|\| requestRoute === "\/v1\/dashboard" \|\| requestRoute === "\/v1\/auth\/miniapp\/verify"\) \{[\s\S]*?setSessionHandoffRequired\(true\)/);
  assert.ok(dashboardRequest >= 0);
  assert.ok(catchStart >= 0);
  assert.match(load, /request<LiveDashboard>\(`\/v1\/dashboard\?include_details=\$\{includeDetails\}`, \{\}, targetEnvironment, DASHBOARD_REQUEST_TIMEOUT_MS\)/);
  assert.match(shellSource, /setNotice\("Connecting securely\. Please wait a moment\."\)/);
  assert.match(shellSource, /status=\{notice \|\| "Opening your desk…"\}/);
  assert.match(shellSource, /onRetry=\{notice && !sessionHandoffRequired \? \(\) => \{ void load\(\); \} : undefined\}/);
  assert.doesNotMatch(loadCatch, /setSessionHandoffRequired\(true\)/);
  assert.match(shellSource, /if \(!sessionHandoffRequired\) \{\s+return \(\s+<DeskLoading[\s\S]*?busy=\{false\}/);
  assert.match(shellSource, /if \(!sessionBootstrapComplete \|\| loading\) \{\s+return <DeskLoading status="Checking your saved session…"/);
  assert.match(shellSource, /<BrowserBotHandoff onComplete=/);
  assert.doesNotMatch(shellSource, /Your saved session has not been cleared/);
});

test("Synthetic Auto rejections are exposed in the admin workspace only", () => {
  assert.match(adminSource, /request\("\/v1\/admin\/synthetic-auto-rejections", \{ signal \}, environment\)/);
  assert.match(adminSource, /Recent Auto rejections/);
  assert.match(adminSource, /event\.reason/);
  assert.doesNotMatch(source, /auto_rejections|auto_signal_rejected/);
});

test("one-second quote updates stay separate from account controls", () => {
  assert.match(source, /useResourcePoller<Record<string, unknown>>/);
  assert.match(source, /1000, true, `synthetic-quotes:\$\{environment\}:\$\{market\}`/);
  assert.match(source, /store\.applyResource\("syntheticQuotes",/);
  assert.match(source, /\/v1\/synthetic\/stream\?market=" \+ market/);
  assert.doesNotMatch(source, /\/v1\/synthetic\/stream\?market=" \+ market \+ "&include_history=1/);
  assert.match(source, /history_stale: stream\.history_stale === true/);
  assert.match(source, /const quotes = useDeskSelector\(store, selectQuotes\);/);
  assert.match(source, /const current = allSnapshots\[resourceKey\] \?\? null;/);
  assert.match(source, /const MemoizedSyntheticMarketData = memo\(SyntheticMarketData\);/);
  assert.doesNotMatch(source, /positions: base\.partial && Array\.isArray\(stream\.positions\)/);
  assert.doesNotMatch(source, /snapshot\.partial \? <div className="activity-row" role="status"/);
  assert.doesNotMatch(source, /if \(snapshot\?\.partial\) \{ onNotice\(/);
  assert.doesNotMatch(source, /value > capacity/);
  assert.doesNotMatch(source, /Set aside at least|Set aside for Auto|Auto amount per order/);
  assert.doesNotMatch(source, /manualOrderPending|disabled=\{manualOrderPending/);
  const quotePoller = source.slice(source.indexOf("useResourcePoller<Record<string, unknown>>"), source.indexOf("const inFlightActionKeysRef"));
  assert.doesNotMatch(quotePoller, /if \(!hasSyntheticAllocation && environment === "mainnet"\) return undefined;/);
});

test("the chart retains same-market cached ticks and rejects a late market response", () => {
  assert.match(source, /snapshot\.market === market \? snapshot\.ticks : \[\]/);
  assert.match(source, /if \(market !== marketRef\.current\) return;\s+const latest = stream\.latest as Snapshot\["latest"\];/);
  assert.match(source, /latest\?\.market && latest\.market !== market/);
  assert.doesNotMatch(source, /Chart history is delayed\./);
  assert.doesNotMatch(source, /Position data is unavailable\./);
});

test("bot close errors use safe guidance without exposing raw backend copy", () => {
  assert.match(botsSource, /payload\.action === "close"\s*\?\s*"Close status is not confirmed yet\. Your allocation remains protected until the bot state is verified\."/);
  assert.doesNotMatch(botsSource, /const closeError = error instanceof DeskApiError/);
});

test("a partial Memecoin refresh merges cached owner-scoped positions", () => {
  const snapshotPoller = botsSource.slice(
    botsSource.indexOf("useResourcePoller(\n    async (_token, signal) => request(\n      `/v1/memecoin/snapshot"),
    botsSource.indexOf("Boolean(selected && selected.product === \"memecoin\")"),
  );
  assert.match(snapshotPoller, /Array\.isArray\(snapshot\.positions\)[\s\S]*?sameOwnerScope \? current\.positions : \[\]/);
  assert.match(snapshotPoller, /sameOwnerScope \|\| responseMatchesSelection/);
  assert.match(snapshotPoller, /snapshot\.environment === data\.environment/);
  assert.match(botsSource, /const currentMemecoinBotSnapshot =[\s\S]*?memecoinSnapshot\.bot_id[\s\S]*?memecoinSnapshot\.environment === data\.environment/);
  assert.match(botsSource, /const currentMemecoinMarketSnapshot = currentMemecoinBotSnapshot\.symbol === memecoinMarket/);
  assert.match(botsSource, /currentMemecoinMarketSnapshot\.points/);
  assert.match(botsSource, /currentMemecoinBotSnapshot\.positions/);
  assert.doesNotMatch(botsSource, /\(memecoinSnapshot\.positions \|\| \[\]\)/);
});

test("an Arbitrage refresh failure stays scoped to the bot that failed", () => {
  assert.match(botsSource, /arbitrageSnapshotUnavailableBotId, setArbitrageSnapshotUnavailableBotId/);
  assert.match(botsSource, /setArbitrageSnapshotUnavailableBotId\(String\(selected\?\.id \|\| ""\)\)/);
  assert.match(botsSource, /arbitrageSnapshotUnavailableBotId === String\(selected\.id\)/);
  assert.doesNotMatch(botsSource, /arbitrageSnapshotUnavailable\s*\?/);
});

test("a one-tick chart keeps the current price visible across the plot", () => {
  const shell = fs.readFileSync(path.join(root, "components", "tradepulse-shell.tsx"), "utf8");
  assert.match(shell, /candles\.length === 1 && <path d=\{`M0 \$\{y\(candles\[0\]\.close\)\}H\$\{chartWidth\}`\}/);
});

test("the dashboard chart uses the lightweight market stream", () => {
  const shell = fs.readFileSync(path.join(root, "components", "tradepulse-shell.tsx"), "utf8");
  assert.match(shell, /request\("\/v1\/synthetic\/stream\?market=SYN-25&include_history=1", \{ signal: controller\.signal \}\)/);
  assert.match(shell, /snapshot\.ticks\?\.length \? snapshot\.ticks : snapshot\.latest \? \[snapshot\.latest\] : \[\]/);
});

test("the operations desk identifies a cached overview while the API recovers", () => {
  const shell = fs.readFileSync(path.join(root, "components", "tradepulse-shell.tsx"), "utf8");
  assert.match(shell, /admin\.stale && <p role="status">Showing the last verified operations data while the next refresh is checked\.<\/p>/);
});
