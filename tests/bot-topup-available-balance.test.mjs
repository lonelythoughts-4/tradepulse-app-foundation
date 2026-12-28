import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workspace = await readFile(new URL("../components/workspaces/bots-workspace.tsx", import.meta.url), "utf8");

test("product top-ups report minimum, allocation availability, and success outcomes in a modal", () => {
  assert.match(workspace, /AVAILABLE FOR BOT ALLOCATION/);
  assert.match(workspace, /<strong>\{money\(totalBotFundingAvailable\)\}<\/strong>/);
  assert.match(workspace, /Number\(data\.min_bot_investment_usd\)/);
  assert.match(workspace, /topUpAmount < minimumTopUp/);
  assert.match(workspace, /topUpAmount > totalBotFundingAvailable/);
  assert.match(workspace, /disabled=\{isActionPending\(`bot:\$\{selected\.id\}:topup`\)\}/);
  assert.match(workspace, /action: "topup"/);
  assert.match(workspace, /className="account-modal topup-feedback-modal"/);
  assert.match(workspace, /Minimum top-up: \{money\(topUpFeedback\.minimum\)\}/);
  assert.match(workspace, /Available for bot allocation: \{money\(topUpFeedback\.available\)\}\. Reduce the amount and try again\./);
  assert.match(workspace, /Added \{money\(topUpFeedback\.amount\)\} to \{topUpFeedback\.botName\}\./);
  assert.doesNotMatch(workspace, /Top-up not confirmed|kind: "unconfirmed"/);
});
