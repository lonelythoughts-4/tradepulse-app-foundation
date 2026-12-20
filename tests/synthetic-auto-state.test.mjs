import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "components", "workspaces", "synthetic-workspace.tsx"), "utf8");
const botsSource = fs.readFileSync(path.join(root, "components", "workspaces", "bots-workspace.tsx"), "utf8");
const shellSource = fs.readFileSync(path.join(root, "components", "tradepulse-shell.tsx"), "utf8");
const styles = fs.readFileSync(path.join(root, "app", "globals.css"), "utf8");

test("funded Synthetic is Auto-managed without a Manual mode switch", () => {
  assert.match(source, /const hasSyntheticAllocation = environment === "testnet" && account\.user\.is_admin\s*\|\| Number\(syntheticBot\?\.capital_usd \|\| 0\) > 0/);
  assert.match(source, /const syntheticAutoOn = syntheticBot\?\.state === "running" && hasSyntheticAllocation/);
  assert.match(source, /const syntheticClosing = syntheticBot\?\.state === "closing"/);
  assert.match(source, /const executionStatus = syntheticBot\?\.state === "paused"[\s\S]*?syntheticClosing[\s\S]*?syntheticAutoOn[\s\S]*?"Waiting for funding"/);
  assert.match(source, /"LIVE QUOTE"/);
  assert.match(source, /setInterval\(\(\) => setNow\(Date\.now\(\)\), 1000\)/);
  assert.match(botsSource, /const syntheticExecution = bot\.state === "closing"[\s\S]*?bot\.state === "running" && Number\(bot\.capital_usd \|\| 0\) > 0[\s\S]*?"Monitoring"/);
  assert.doesNotMatch(source, /execution-mode|MANUAL|Enable Auto|Turn Auto off|executionModeKnown/);
  assert.doesNotMatch(botsSource, /data\.synthetic\?\.execution_mode \|\| "MANUAL"|Auto off/);
});

test("a closing bot keeps a retry action and shows product-specific close steps", () => {
  assert.match(botsSource, /isClosing \? "Finish closing bot" : "Close bot"/);
  assert.doesNotMatch(botsSource, /!isClosing && <button\s+className="danger-action"/);
  assert.match(botsSource, /Closing stops Synthetic Auto first\. It does not close open positions: close each one in Synthetic, then finish closing here to return the remaining allocation\./);
});

test("the fleet shows Synthetic and Memecoin recent customer-net summaries", () => {
  assert.doesNotMatch(botsSource, /ACTIVE AUTO ORDER|No Auto order open|autoPosition/);
  assert.match(botsSource, /const recentSyntheticSettlements = isSynthetic[\s\S]*?\(data\.synthetic\?\.recent_settlements \|\| \[\]\)\.slice\(0, 8\)/);
  assert.match(botsSource, /settlement\.user_net_pnl_usd \?\? settlement\.realized_pnl_usd/);
  assert.match(botsSource, /const recentSyntheticCustomerNet = recentSyntheticNetAmounts\.reduce/);
  assert.match(botsSource, /data\.synthetic\?\.recent_settlements\?\.\[0\]/);
  assert.match(botsSource, /data\.memecoin\?\.recent_settlements\?\.find/);
  assert.match(botsSource, /"RECENT CUSTOMER NET"/);
  assert.match(botsSource, /"LATEST SETTLEMENT"/);
});

test("the fleet refreshes settlement projections while its tab is visible", () => {
  assert.match(shellSource, /if \(tab !== "Bots" \|\| !data \|\| !isDocumentVisible\) return/);
  assert.match(shellSource, /dashboardRefreshRef\.current\(webEnvironment\)/);
  assert.match(shellSource, /window\.setInterval\(refresh, 30_000\)/);
});

test("Synthetic shows recent canonical settlements separately from open positions", () => {
  assert.match(source, /function SyntheticSettlementList/);
  assert.match(source, /const recent = settlements\.slice\(0, 5\)/);
  assert.match(source, /settlement\.user_net_pnl_usd/);
  assert.match(source, /formatSettlementExitReason\(reasonValue, hasNetPnl \? netPnl : undefined\)/);
  assert.match(source, /Recent closed trades/);
  assert.doesNotMatch(source, /View full history|synthetic-settlement-action-region/);
  assert.match(source, /<SyntheticPositionList[\s\S]*?<SyntheticSettlementList/);
  assert.match(source, /response\.position\.status === "closed"[\s\S]*?recent_settlements/);
});

test("Synthetic bot detail puts its selected-market chart directly above five recent closed trades", () => {
  assert.match(botsSource, /\/v1\/synthetic\/stream\?market=\$\{syntheticMarket\}/);
  assert.doesNotMatch(botsSource, /\/v1\/synthetic\/stream\?market=\$\{syntheticMarket\}&include_history=1/);
  assert.match(botsSource, /SYNTHETIC_MARKETS\.map/);
  assert.match(botsSource, /<MarketChart\s+key=\{syntheticMarket\}[\s\S]*?\/>\s*<SyntheticSettlementList\s+settlements=\{data\.synthetic\?\.recent_settlements \|\| \[\]\}/);
  assert.match(source, /export function SyntheticSettlementList[\s\S]*?const recent = settlements\.slice\(0, 5\)/);
  assert.match(styles, /@media \(max-width: 420px\) \{\s*\.synthetic-bot-chart-heading \{\s*grid-template-columns: minmax\(0, 1fr\);/);
});

test("Auto settings and status have a dedicated responsive group", () => {
  assert.match(source, /<section className="synthetic-auto-panel" aria-labelledby="synthetic-auto-title"/);
  assert.match(source, /className="synthetic-auto-state" role="status" aria-live="polite"/);
  assert.doesNotMatch(source, /Daily Auto progress:/);
  assert.doesNotMatch(source, /dailyGoalUsd|dailyNetUsd|dailyTargetLabel/);
  assert.match(source, /syntheticAutoOn && dailyExecutionPause/);
  assert.doesNotMatch(source, /0\.2–0\.3%|daily-loss reference|profit ceiling/);
  assert.match(source, /Auto uses your funded Synthetic allocation and includes eligible top-ups automatically\./);
  assert.match(source, /aria-label="Auto available and locked margin"/);
  assert.match(styles, /@media\(max-width:520px\)\{[\s\S]*?\.synthetic-auto-capacity\{grid-template-columns:minmax\(0,1fr\)\}/);
});

test("Synthetic contract and action controls keep readable theme-aware states", () => {
  assert.match(styles, /\.synthetic-contract-options button\{[^}]*background:var\(--tp-surface-raised\);color:var\(--tp-ink\)/);
  assert.match(styles, /\.synthetic-contract-options button:focus-visible\{outline:2px solid var\(--tp-accent-strong\)/);
  assert.match(styles, /\.synthetic-pilot \.activity-row>\.small-action\{[^}]*min-height:44px/);
  assert.match(styles, /\.synthetic-pilot \.activity-row>\.small-action:disabled\{[^}]*opacity:1/);
});

test("shared signals are informational and manual order controls are absent", () => {
  assert.match(source, /function SyntheticSignalList/);
  assert.match(source, /Current Auto signals/);
  assert.match(source, /Auto signal · expires in/);
  assert.match(source, /Auto feed/);
  assert.doesNotMatch(source, /signalSubmissions|signalResults|manualOrderPending|Approve signal/);
});

test("the mobile brand keeps its wordmark without the marked SVG", () => {
  const shell = fs.readFileSync(path.join(root, "components", "tradepulse-shell.tsx"), "utf8");
  const mobileBrand = shell.match(/<div className="mobile-brand">([\s\S]*?)<\/div>/)?.[1] || "";
  assert.match(mobileBrand, /TRADE<span>MEMO<\/span>/);
  assert.doesNotMatch(mobileBrand, /PulseMark/);
});

test("Auto only reports a daily stop after the scheduled UTC trades are complete", () => {
  assert.match(source, /snapshot\.execution\?\.daily_execution_locked/);
  assert.match(source, /Today's scheduled trades are complete\. Auto remains enabled and resumes with the next UTC session\./);
  assert.doesNotMatch(source, /Auto entries are paused for today because the protective daily loss limit was reached\./);
  assert.match(source, /syntheticAutoOn && dailyExecutionPause && <p className="synthetic-auto-hint" role="status">/);
  assert.doesNotMatch(source, /A protective loss-streak check is blocking new entries/);
});
