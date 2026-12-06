import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("review dialog keeps control clicks inside while backdrop and Escape remain dismissible", async () => {
  const dialog = await readFile(
    new URL("../components/accessible-dialog.tsx", import.meta.url),
    "utf8",
  );

  assert.match(dialog, /onClick=\{\(event\) => event\.stopPropagation\(\)\}/);
  assert.match(dialog, /event\.target === event\.currentTarget && dismissible/);
  assert.match(dialog, /event\.key === "Escape"/);
});

test("Arbitrage acknowledgement controls creation and retains estimate disclosures", async () => {
  const workspace = await readFile(
    new URL("../components/workspaces/bots-workspace.tsx", import.meta.url),
    "utf8",
  );
  const styles = await readFile(
    new URL("../app/workspaces.css", import.meta.url),
    "utf8",
  );

  assert.match(workspace, /checked=\{arbitrageDisclosureAcknowledged\}/);
  assert.match(workspace, /disabled=\{isActionPending\("bot:create"\)\} onChange=\{\(event\) => setArbitrageDisclosureAcknowledged/);
  assert.match(
    workspace,
    /dismissible=\{product !== "arbitrage" && !isActionPending\("bot:create"\)\}/,
  );
  assert.match(styles, /\.synthetic-review-heading \.modal-close\s*\{\s*position:\s*relative;/);
  assert.match(workspace, /setArbitrageDisclosureAcknowledged\(event\.target\.checked\)/);
  assert.match(
    workspace,
    /product === "arbitrage" && !arbitrageDisclosureAcknowledged/,
  );
  assert.match(workspace, /arbitrage_disclosure_acknowledged: arbitrageDisclosureAcknowledged/);
  assert.match(
    workspace,
    /Simulated execution · 1:1 allocation · settled net results update TradeMemo wallet and bot balances\./,
  );
  assert.match(workspace, /<span>I understand\.<\/span>/);
  assert.match(workspace, /Trading fees, MEV protection, slippage, and gas are estimates\./);
  assert.match(workspace, /arbitrageMoney\(Number\(position\.wallet_settlement\.performance_fee_usd\), 2\)/);
  assert.match(workspace, /const observedQuotePath = routePath\.length > 1/);
  assert.match(workspace, /Observed quotes: \{observedQuotePath\.join\(" ↔ "\)\}/);
  assert.doesNotMatch(
    workspace,
    /No exchange orders are submitted|Live spreads are observational|live CEX–DEX spread scanner|CEX vs\. DEX live spread matrix|OBSERVED KRAKEN AND DEX QUOTES/,
  );
  assert.doesNotMatch(
    workspace,
    /Cross-Venue Arbitrage uses modeled multi-venue execution at 1:1 margin|Your USD allocation is reserved from available balance|Results are for display only|Performance is display-only/,
  );
});
