import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("shared state choreography covers operational transitions and reduced motion", async () => {
  const tokens = await readFile("app/tokens.css", "utf8");
  const css = await readFile("app/globals.css", "utf8");

  assert.match(tokens, /--motion-duration-state/);
  assert.match(css, /\.workspace-transition\{/);
  assert.match(css, /\.status-chip\.running i\{animation:state-live-pulse/);
  assert.match(css, /\.market-chart-status-stale\{animation:state-stale-breathe/);
  assert.match(css, /\.reveal-card:focus-within\{/);
  assert.match(css, /\.activity-row,.asset-row,.support-ticket-row\{/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
});
