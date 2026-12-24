import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const files = [
  "components/notice-center.tsx",
  "components/session-expired-state.tsx",
  "components/tradepulse-shell.tsx",
  "components/workspaces/account-workspace.tsx",
  "components/workspaces/bots-workspace.tsx",
  "components/workspaces/desk-workspace.tsx",
  "components/workspaces/help-workspace.tsx",
  "components/workspaces/market-chart.tsx",
  "components/workspaces/protection-workspace.tsx",
  "components/workspaces/synthetic-workspace.tsx",
  "components/workspaces/wallet-workspace.tsx",
];

test("customer workspaces avoid internal and filler copy", async () => {
  const source = (await Promise.all(files.map((file) => readFile(file, "utf8")))).join("\n");
  const forbidden = [
    "privacy-safe sample threshold",
    "Trade the shared synthetic engine",
    "internally settle",
    "Auto terms are chosen privately",
    "The server confirms the final contract terms",
    "Escalate to admin",
    "admin queue",
    "future desk activation screens",
    "configured cooling period",
    "Waiting for the first verified market tick",
    "DEPOSIT / ONE-TIME ROUTE",
    "Create secure route",
    "Share the upside",
    "Action failed.",
    "The alert may have been created, but its saved record could not be confirmed.",
    "Refresh alerts before retrying.",
  ];
  for (const phrase of forbidden) assert.equal(source.includes(phrase), false, phrase);
  for (const phrase of ["Feed reconnecting", "FEED RECONNECTING", "internal model-generated", "simulate a market trade", "AI provider is not configured", "Provider needs attention", "NOT AVAILABLE IN TESTNET", "Retrying your secure connection", "desk is temporarily busy", "taking longer than expected", "Market unavailable", "History unavailable", "Market data could not be refreshed", "Synthetic market data is unavailable for this account environment", "Net P&L unavailable", "Scanner unavailable", "Quotes stale", "Quote status unknown", "ADMIN ONLY"]) {
    assert.equal(source.includes(phrase), false, phrase);
  }
  const protection = await readFile("components/workspaces/protection-workspace.tsx", "utf8");
  for (const phrase of ["testnet", "virtual funds", "simulated", "admin-only", "customer presentation"]) {
    assert.equal(protection.toLowerCase().includes(phrase), false, phrase);
  }
});

test("customer workspaces use clear action language", async () => {
  const source = (await Promise.all(files.map((file) => readFile(file, "utf8")))).join("\n");
  for (const phrase of [
    "Create automation",
    "Create deposit address",
    "Transaction history",
    "Contact support",
    "Waiting for live market data",
    "Sign in again",
  ]) assert.equal(source.includes(phrase), true, phrase);
});

test("Protection shows credited rows only and Polymarket radar labels stay concise", async () => {
  const protection = await readFile("components/workspaces/protection-workspace.tsx", "utf8");
  const research = await readFile("components/workspaces/trading-research-workspace.tsx", "utf8");
  const radar = await readFile("components/workspaces/crosshairs-dashboard.tsx", "utf8");
  assert.match(protection, /item\.status\.toLowerCase\(\) === "credited" && Number\(item\.credit_usd\) > 0/);
  assert.match(protection, /<h2 id="protection-history-title">Wallet credits<\/h2>/);
  assert.match(protection, /Credits added after qualifying losses\./);
  assert.match(research, /"Polymarket Copy Trading"/);
  assert.ok(radar.includes('domain === "crypto" ? ` · ${trader.chain}` : ""'));
  assert.match(radar, /domain === "polymarket"\s+\? profile \? `#\$\{profile\.rank\}` : "Target"/);
});

test("Memecoin positions use catalogue identity and logo data when available", async () => {
  const source = await readFile("components/workspaces/bots-workspace.tsx", "utf8");
  assert.match(source, /logoUrl: catalogueAsset\?\.logo_url/);
  assert.match(source, /MemecoinMark symbol=\{position\.symbol\} compact logoUrl=\{identity\.logoUrl\}/);
  assert.match(source, /\[1-9A-HJ-NP-Za-km-z\]\{32,44\}/);
});

test("Trench rows retry changed token logos and never substitute a ticker initial", async () => {
  const source = await readFile("components/workspaces/bots-workspace.tsx", "utf8");
  const config = await readFile("next.config.mjs", "utf8");
  assert.match(source, /failedLogoUrl !== logoUrl/);
  assert.match(source, /allowCoreLogo=\{false\}/);
  assert.match(source, /const logoUrl = item\.logo_url;/);
  assert.doesNotMatch(source, /item\.logo_url \|\| catalogueAsset\?\.logo_url/);
  assert.doesNotMatch(source, /memecoin-mark-fallback|normalized\.slice\(0, 1\)/);
  assert.match(config, /https:\/\/ipfs\.io https:\/\/arweave\.net/);
});

test("admin issue rows do not render raw backend error text", async () => {
  const admin = await readFile("components/workspaces/admin-workspace.tsx", "utf8");
  assert.match(admin, /const issueDetail = customerSafeMessage\(issue\.last_error\) \|\| "Action requires attention\."/);
  assert.doesNotMatch(admin, /\/\{issue\.last_error\}/);
  assert.match(admin, /customerSafeMessage\(admin\.user_metrics_status\.message\)/);
  assert.match(admin, /customerSafeMessage\(event\.render_error\) \|\| "delivery outcome needs review"/);
  assert.match(admin, /customerSafeMessage\(admin\.community_cards\?\.renderer\?\.reason\)/);
  assert.match(admin, /customerSafeMessage\(event\.reason\) \|\| "Auto signal was not eligible\."/);
});

test("Memecoin watchlist reasons use the customer-safe copy boundary", async () => {
  const bots = await readFile("components/workspaces/bots-workspace.tsx", "utf8");
  assert.match(bots, /customerSafeMessage\(item\.reason\)/);
});

test("deposit confirmation copy does not expose backend status values", async () => {
  const shell = await readFile("components/tradepulse-shell.tsx", "utf8");
  assert.doesNotMatch(shell, /Transfer detected\. Status: \$\{result\.status\}/);
  assert.match(shell, /Transfer detected\. Credit happens after confirmation\./);
});
