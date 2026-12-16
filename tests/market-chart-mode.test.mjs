import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const shellSource = await readFile(new URL("../components/tradepulse-shell.tsx", import.meta.url), "utf8");
const syntheticSource = await readFile(new URL("../components/workspaces/synthetic-workspace.tsx", import.meta.url), "utf8");
const botSource = await readFile(new URL("../components/workspaces/bots-workspace.tsx", import.meta.url), "utf8");

test("Synthetic charts request the live price series", () => {
  assert.match(syntheticSource, /<MarketChartView points=\{points\} market=\{market\} chartType="price" \/>/);
  assert.match(botSource, /feedError=\{syntheticChartFeedError \? "Updating Synthetic market feed" : undefined\}\s+chartType="price"/);
  assert.match(shellSource, /chartType === "price"/);
  assert.match(shellSource, /isPriceSeries && pricePoints\.length > 1 && <path d=\{priceTrace\}/);
});
