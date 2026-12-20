import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const shellSource = await readFile(new URL("../components/tradepulse-shell.tsx", import.meta.url), "utf8");
const syntheticSource = await readFile(new URL("../components/workspaces/synthetic-workspace.tsx", import.meta.url), "utf8");
const botSource = await readFile(new URL("../components/workspaces/bots-workspace.tsx", import.meta.url), "utf8");
const noticeSource = await readFile(new URL("../components/notice-center.tsx", import.meta.url), "utf8");
const accountSource = await readFile(new URL("../components/workspaces/account-workspace.tsx", import.meta.url), "utf8");
const dashboardWorkspaceSource = await readFile(new URL("../components/workspaces/dashboard-workspace.tsx", import.meta.url), "utf8");

test("Synthetic charts request the live price series", () => {
  assert.match(syntheticSource, /<MarketChartView points=\{points\} market=\{market\} chartType="price" \/>/);
  assert.match(botSource, /feedError=\{syntheticChartFeedError \? "Updating Synthetic market feed" : undefined\}\s+chartType="price"/);
  assert.match(shellSource, /chartType === "price"/);
  assert.match(shellSource, /isPriceSeries && pricePoints\.length > 1 && <path d=\{priceTrace\}/);
  assert.match(shellSource, /chartType=\{isMemecoin \? "candles" : "price"\}/);
  assert.match(syntheticSource, /request\("\/v1\/synthetic\/" \+ market \+ "\?view=trading"/);
  assert.match(syntheticSource, /request\("\/v1\/synthetic\/stream\?market=" \+ market/);
  assert.doesNotMatch(syntheticSource, /\/v1\/synthetic\/stream\?market=" \+ market \+ "&include_history=1/);
});

test("Synthetic history and web notices continue refreshing without opening a trade", () => {
  assert.doesNotMatch(syntheticSource, /if \(!hasSyntheticAllocation && environment === "mainnet"\) return undefined;/);
  assert.match(noticeSource, /window\.setInterval\(\(\) => void refresh\(\), 15_000\)/);
  assert.match(noticeSource, /document\.addEventListener\("visibilitychange", refreshWhenVisible\)/);
});

test("check-in card keeps the customer copy concise", () => {
  assert.doesNotMatch(accountSource, /The amount stays hidden until you claim|Never withdrawable/);
});

test("dashboard details refresh immediately after snapshot hydration", () => {
  assert.match(dashboardWorkspaceSource, /The shell may hydrate this workspace from the fast local snapshot/);
  assert.match(dashboardWorkspaceSource, /"Dashboard",\s*true,\s*\);/);
});

test("dashboard chart refreshes retain confirmed points for the same market", () => {
  assert.match(shellSource, /retainSameMarketChartPoints\(previous, item\.value\)/);
});
