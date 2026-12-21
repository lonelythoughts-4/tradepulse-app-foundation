import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  describeActivity,
  formatCustomerState,
  formatCustomerMarket,
  isBotActivity,
  isDepositOrWithdrawal,
} from "../lib/activity-presentation.ts";

test("keeps wallet transfer history separate from bot activity", async () => {
  assert.equal(isDepositOrWithdrawal("deposit_credit"), true);
  assert.equal(isDepositOrWithdrawal("withdraw"), true);
  assert.equal(isDepositOrWithdrawal("deposit_bonus_expired"), false);
  assert.equal(isDepositOrWithdrawal("trading_profit"), false);

  assert.equal(isBotActivity({ kind: "trading_profit", trade_detail: {} }), true);
  assert.equal(isBotActivity({ kind: "bot_topup" }), true);
  assert.equal(isBotActivity({ kind: "memecoin_beta_authorized" }), true);
  assert.equal(isBotActivity({ kind: "deposit_credit" }), false);
  assert.equal(isBotActivity({ kind: "withdraw" }), false);

  const wallet = await readFile(
    new URL("../components/workspaces/wallet-workspace.tsx", import.meta.url),
    "utf8",
  );
  assert.match(wallet, /if \(!isDepositOrWithdrawal\(entry\.kind\)\) return false;/);
  assert.match(wallet, /data\.ledger\s*\.filter\(isBotActivity\)/);
  assert.match(wallet, /<strong>\{t\("History"\)\}<\/strong>/);
});

test("describes a settled market outcome with the actual market and exit", () => {
  const activity = describeActivity({
    kind: "trading_profit",
    status: "settled",
    asset: "USD",
    trade_detail: {
      bot_name: "Memecoin",
      position: { symbol: "WIF", direction: "long", close_reason: "take_profit" },
    },
  });

  assert.deepEqual(activity, {
    title: "WIF",
    summary: "Take profit",
    status: "Settled",
  });
});

test("uses the canonical settlement label when legacy detail is unavailable", () => {
  assert.deepEqual(
    describeActivity({
      kind: "trading_profit",
      status: "settled",
      asset: "USD",
    }),
    {
      title: "Trading settlement profit",
      summary: "Settled result recorded in your wallet balance",
      status: "Settled",
    },
  );
});

test("does not expose contract or mint identifiers as customer activity titles", () => {
  const evm = describeActivity({
    kind: "trading_profit",
    status: "settled",
    trade_detail: {
      bot_name: "Memecoin",
      position: { symbol: "0x9B5E260000000000000000000000000000000000", close_reason: "take_profit" },
    },
  });
  const solana = describeActivity({
    kind: "trading_profit",
    status: "settled",
    trade_detail: {
      bot_name: "Memecoin",
      position: { symbol: "So11111111111111111111111111111111111111112", close_reason: "take_profit" },
    },
  });

  assert.equal(evm.title, "Trading settlement profit");
  assert.equal(solana.title, "Trading settlement profit");
});

test("does not expose contract or mint identifiers in activity details", () => {
  assert.equal(formatCustomerMarket("WIF"), "WIF");
  assert.equal(formatCustomerMarket("0x9B5E260000000000000000000000000000000000"), "Market");
  assert.equal(formatCustomerMarket("So11111111111111111111111111111111111111112"), "Market");
});

test("normalizes legacy game exits from the signed customer P&L", () => {
  const profit = describeActivity({
    kind: "trading_profit",
    status: "settled",
    trade_detail: {
      bot_name: "Memecoin",
      position: { symbol: "WIF", direction: "long", close_reason: "game_scheduled", realized_pnl: 8.54 },
    },
  });
  const loss = describeActivity({
    kind: "trading_loss",
    status: "settled",
    trade_detail: {
      bot_name: "Memecoin",
      position: { symbol: "WIF", direction: "long", close_reason: "auto_daily_loss_limit", realized_pnl: -1.02 },
    },
  });

  assert.equal(profit.title, "WIF");
  assert.equal(profit.summary, "Take profit");
  assert.equal(loss.title, "WIF");
  assert.equal(loss.summary, "Stop loss");
});

test("keeps other activity exit labels humanized", () => {
  const activity = describeActivity({
    kind: "trading_loss",
    status: "settled",
    trade_detail: {
      bot_name: "Synthetic",
      position: { symbol: "SYN-25", close_reason: "liquidation", realized_pnl: -1 },
    },
  });

  assert.equal(activity.title, "SYN-25");
  assert.equal(activity.summary, "Liquidation");
});

test("unknown activity fields use neutral customer fallbacks", () => {
  const activity = describeActivity({
    kind: "provider_internal_event",
    status: "datapool_busy",
    asset: "0x9B5E260000000000000000000000000000000000",
    chain: "UNKNOWN_PROVIDER_CHAIN",
    trade_detail: {
      bot_name: "Synthetic",
      position: { symbol: "SYN-25", close_reason: "provider_timeout", realized_pnl: -1 },
    },
  });

  assert.equal(activity.title, "Account activity");
  assert.equal(activity.status, "Recorded");
  assert.equal(activity.summary, "Asset on Selected network");
});

test("customer state labels never echo unknown engine values", () => {
  assert.equal(formatCustomerState("awaiting_authorization"), "Activation pending");
  assert.equal(formatCustomerState("closed"), "Closed");
  assert.equal(formatCustomerState("provider_timeout"), "Recorded");
  assert.equal(formatCustomerState("LEG_2_DEX_HOP"), "DEX route");
});

test("describes Synthetic activity with its market and settlement outcome", () => {
  const activity = describeActivity({
    kind: "synthetic_settlement",
    status: "settled",
    trade_detail: {
      bot_name: "Synthetic",
      position: { symbol: "SYN-25", direction: "long", close_reason: "game_scheduled", user_net_pnl_usd: 8.54 },
    },
  });

  assert.equal(activity.title, "SYN-25");
  assert.equal(activity.summary, "Take profit");
});

test("keeps an Arbitrage wallet settlement concise without repeating its strategy name", () => {
  const activity = describeActivity({
    kind: "trading_profit",
    status: "settled",
    trade_detail: { bot_name: "Cross-Venue Arbitrage" },
  });

  assert.deepEqual(activity, {
    title: "Cross-Venue Arbitrage",
    summary: "Trade profit",
    status: "Settled",
  });
});

test("identifies the strategy attached to each performance fee", () => {
  const memecoinFee = describeActivity({
    kind: "performance_fee",
    status: "settled",
    trade_detail: { bot_name: "Memecoin" },
  });
  const arbitrageFee = describeActivity({
    kind: "performance_fee",
    status: "settled",
    trade_detail: { bot_name: "Cross-Venue Arbitrage" },
  });

  assert.equal(memecoinFee.title, "Memecoin performance fee charged");
  assert.equal(arbitrageFee.title, "Cross-Venue Arbitrage performance fee charged");
  assert.match(memecoinFee.summary, /eligible profit above this strategy's high-water mark/);
});

test("describes a withdrawal hold with its customer consequence", () => {
  const activity = describeActivity({
    kind: "withdraw",
    status: "reserved",
    asset: "USDC",
    chain: "BASE",
  });

  assert.deepEqual(activity, {
    title: "Withdrawal reserved",
    summary: "USDC on Base · held from your available balance until release",
    status: "Reserved",
  });
});

test("describes a protection credit without generic account wording", () => {
  const activity = describeActivity({
    kind: "strategy_protection_credit",
    status: "credited",
    asset: "USD",
  });

  assert.deepEqual(activity, {
    title: "Strategy Protection credited",
    summary: "Protection credit added to your available wallet balance",
    status: "Credited",
  });
});

test("describes a simulated testnet deposit as a testnet event", () => {
  const activity = describeActivity({
    kind: "autouser_simulated_deposit",
    status: "simulated_settled",
    asset: "USD",
  });

  assert.deepEqual(activity, {
    title: "Testnet deposit credited",
    summary: "Test funds added to your separate testnet balance",
    status: "Simulated",
  });
});

test("activity views display the API's canonical signed amount without inferring direction", async () => {
  const shell = await readFile(
    new URL("../components/tradepulse-shell.tsx", import.meta.url),
    "utf8",
  );
  const wallet = await readFile(
    new URL("../components/workspaces/wallet-workspace.tsx", import.meta.url),
    "utf8",
  );

  assert.match(shell, /const amount = entry\.amount_usd;/);
  assert.match(wallet, /const amount = entry\.amount_usd;/);
  assert.doesNotMatch(
    `${shell}\n${wallet}`,
    /signedActivityAmount|Math\.abs\(Number\(amount/,
  );
  assert.match(wallet, /const sortedBotActivity = data\.ledger/);
  assert.match(wallet, /\.filter\(isBotActivity\)/);
  assert.match(wallet, /sortedBotActivity\.length \? \(/);
  assert.doesNotMatch(wallet, /\[\.\.\.data\.engine,\s*\.\.\.data\.ledger\]/);
  assert.doesNotMatch(wallet, /data\.engine\.map\(\(entry\) => \(\{/);
});

test("activity detail titles retain the market-specific presentation", async () => {
  const shell = await readFile(
    new URL("../components/tradepulse-shell.tsx", import.meta.url),
    "utf8",
  );
  const dialogStart = shell.indexOf("export function ActivityDetailDialog");
  const dialogEnd = shell.indexOf("\nfunction ", dialogStart + 1);
  const dialog = shell.slice(dialogStart, dialogEnd);

  assert.match(dialog, /<h2>\{describeActivity\(entry\)\.title\}<\/h2>/);
  assert.doesNotMatch(dialog, /activityLabel\(entry\.kind/);
});

test("shows realized product P&L only when the source supplies a verified amount", async () => {
  const shell = await readFile(
    new URL("../components/tradepulse-shell.tsx", import.meta.url),
    "utf8",
  );
  const bots = await readFile(
    new URL("../components/workspaces/bots-workspace.tsx", import.meta.url),
    "utf8",
  );
  const sharedUi = await readFile(
    new URL("../components/workspaces/shared-ui.tsx", import.meta.url),
    "utf8",
  );

  assert.match(shell, /bot\.product === "memecoin"\s+\?\s+data\.memecoin\?\.pnl_summary\?\.last_24h_usd/);
  assert.match(shell, /bot\.pnlLabel \|\| "24H NET P&L"/);
  assert.match(shell, /factual && pnlValue !== null/);
  assert.doesNotMatch(shell, /24H NET P&amp;L/);
  const dashboardActivity = shell.slice(shell.indexOf("function Activity("), shell.indexOf("function activityExitLabel("));
  assert.doesNotMatch(dashboardActivity, /Equity rebalance|Risk threshold reached|USDC · Wallet/);
  assert.match(dashboardActivity, /const items: ActivityItem\[\] = Array\.isArray\(ledger\)/);
  assert.doesNotMatch(dashboardActivity, /Checking recent activity/);
  assert.match(dashboardActivity, /loaded && Array\.isArray\(ledger\)/);
  assert.match(
    bots,
    /ProductPnlSummary product="Memecoin" summary=\{data\.memecoin\?\.pnl_summary\}/,
  );
  assert.match(sharedUi, /if \([\s\S]*?!summary[\s\S]*?return null;/);
  assert.doesNotMatch(sharedUi, /Unavailable|Checking/);
  assert.match(bots, /typeof memecoinSettledNet === "number"[\s\S]{0,180}SETTLED NET/);
  assert.doesNotMatch(bots, /pnl_summary\?\.all_time_usd[^\n]*"Unavailable"|pnl_summary\?\.all_time_usd[^\n]*"Checking"/);
  assert.match(bots, /isResolvedArbitrageDaily\(arbitrageDaily\)/);
  assert.doesNotMatch(bots, /settled_net_pnl_usd \|\| 0/);
  assert.match(bots, /typeof value\.settled_net_pnl_usd === "number"[\s\S]{0,90}Number\.isFinite\(value\.settled_net_pnl_usd\)/);
});

test("tab summaries keep checking until their detail reads resolve", async () => {
  const shell = await readFile(
    new URL("../components/tradepulse-shell.tsx", import.meta.url),
    "utf8",
  );
  const account = await readFile(
    new URL("../components/workspaces/account-workspace.tsx", import.meta.url),
    "utf8",
  );
  const desk = await readFile(
    new URL("../components/workspaces/desk-workspace.tsx", import.meta.url),
    "utf8",
  );
  const sharedUi = await readFile(
    new URL("../components/workspaces/shared-ui.tsx", import.meta.url),
    "utf8",
  );

  assert.match(shell, /tab === "Bots"[\s\S]{0,300}tab === "Account"/);
  assert.match(shell, /preserveDashboardDetails\(current, next\)/);
  assert.match(shell, /flashback_sessions: current\.flashback_sessions/);
  assert.match(shell, /hasLoadedDashboard=\{dashboardDetailsReady\}/);
  assert.match(shell, /hasLoadedData=\{dashboardDetailsReady\}/);
  assert.match(account, /hasLoadedData \? \([\s\S]{0,300}No saved destinations/);
  assert.match(account, /Checking saved destinations/);
  assert.match(desk, /hasLoadedData \? \([\s\S]{0,300}No active alerts/);
  assert.match(desk, /Checking active alerts/);
  assert.doesNotMatch(sharedUi, /hasResolved \? "Unavailable" : "Checking"/);
});

test("dashboard position summaries retain values from stale position reads", async () => {
  const shell = await readFile(
    new URL("../components/tradepulse-shell.tsx", import.meta.url),
    "utf8",
  );

  assert.match(shell, /positionsStale\s*\?\s*previous\?\.positions \|\| \[\]/);
  assert.match(shell, /positionsAvailable \? "No open positions for this account" : "Checking open positions/);
});

test("dashboard and bot fleet share the customer bot slot limit", async () => {
  const shell = await readFile(
    new URL("../components/tradepulse-shell.tsx", import.meta.url),
    "utf8",
  );
  const bots = await readFile(
    new URL("../components/workspaces/bots-workspace.tsx", import.meta.url),
    "utf8",
  );
  const statStart = shell.indexOf("function StatChips");
  const statEnd = shell.indexOf("\nfunction Activity", statStart);
  const statChips = shell.slice(statStart, statEnd);
  const mappingStart = shell.indexOf("const visualBots: Bot[]");
  const mappingEnd = shell.indexOf("\n  const visualModel", mappingStart);
  const botMapping = shell.slice(mappingStart, mappingEnd);

  assert.ok(statStart >= 0 && statEnd > statStart);
  assert.ok(mappingStart >= 0 && mappingEnd > mappingStart);
  assert.match(statChips, /slotLimit = CUSTOMER_BOT_SLOT_LIMIT/);
  assert.match(statChips, /String\(slotLimit\)\.padStart\(2, "0"\)/);
  assert.match(shell, /slotLimit=\{CUSTOMER_BOT_SLOT_LIMIT\}/);
  assert.match(bots, /const maxBotSlots = CUSTOMER_BOT_SLOT_LIMIT/);
  assert.match(botMapping, /bot\.product === "arbitrage"\s*\?\s*"Cross-Venue Arbitrage"/);
  assert.match(
    botMapping,
    /bot\.product === "arbitrage"\s*\?\s*bot\.arbitrage_daily_net_pnl_usd \?\? null/,
  );
  assert.match(botMapping, /pnlLabel: bot\.product === "arbitrage" \? "UTC-DAY NET P&L"/);
  assert.match(
    botMapping,
    /bot\.product === "synthetic"\s*\?\s*data\.synthetic\?\.pnl_summary\?\.last_24h_usd[\s\S]*?: null/,
  );
});

test("referral copy falls back when native clipboard access is unavailable", async () => {
  const shell = await readFile(
    new URL("../components/tradepulse-shell.tsx", import.meta.url),
    "utf8",
  );
  const helperStart = shell.indexOf("async function copyTextToClipboard");
  const helperEnd = shell.indexOf("\nfunction activityAmountTone", helperStart);
  const helper = shell.slice(helperStart, helperEnd);

  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  assert.match(helper, /navigator\.clipboard\?\.writeText/);
  assert.match(helper, /document\.execCommand\("copy"\)/);
});

test("withdrawal failures show the safe API reason when one is available", async () => {
  const wallet = await readFile(
    new URL("../components/workspaces/wallet-workspace.tsx", import.meta.url),
    "utf8",
  );

  assert.match(wallet, /error instanceof DeskApiError \? error\.responseMessage\.trim\(\) : ""/);
  assert.match(wallet, /const safeResponseMessage = customerSafeMessage\(responseMessage\)/);
  assert.match(wallet, /safeResponseMessage\s*\?\s*t\(safeResponseMessage\)/);
});
