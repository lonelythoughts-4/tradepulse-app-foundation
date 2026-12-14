import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const workspace = fs.readFileSync("components/workspaces/bots-workspace.tsx", "utf8");

test("Memecoin intelligence is customer-visible and uses the scoped route", () => {
  assert.match(workspace, /\/v1\/memecoin\/intelligence\?bot_id=/);
  assert.match(workspace, /selected\.product === "memecoin" && \(/);
  assert.doesNotMatch(workspace, /selected\.product === "memecoin" && data\.user\.is_admin/);
  assert.doesNotMatch(workspace, /data\.user\.is_admin && selected\?\.product === "memecoin"/);
});
