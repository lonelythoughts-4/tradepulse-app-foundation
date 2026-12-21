import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [shell, poller, account, help, protection, admin, bots, wallet, dashboard] = await Promise.all([
  readFile(new URL("../components/tradepulse-shell.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/workspaces/use-resource-poller.ts", import.meta.url), "utf8"),
  readFile(new URL("../components/workspaces/account-workspace.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/workspaces/help-workspace.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/workspaces/protection-workspace.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/workspaces/admin-workspace.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/workspaces/bots-workspace.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/workspaces/wallet-workspace.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/workspaces/dashboard-workspace.tsx", import.meta.url), "utf8"),
]);

test("successful Account changes update the shared dashboard projection", () => {
  assert.match(account, /onNotificationsChange\?\.\(notifications\)/);
  assert.match(account, /onWhitelistChange\?\.\(result\.routes\)/);
  assert.match(account, /onSecurityCodeSetChange\?\.\(true\)/);
  assert.match(shell, /onNotificationsChange=\{\(notifications\) => updateDashboard/);
  assert.match(shell, /onWhitelistChange=\{\(whitelist\) => updateDashboard/);
  assert.match(shell, /onSecurityCodeSetChange=\{\(enabled\) => updateDashboard/);
  assert.match(shell, /current && current\.user\.id === data\.user\.id && current\.environment === data\.environment/);
  assert.match(shell, /onDashboardRefresh=\{\(\) => \{ void reloadDashboard\(\); \}\}/);
  assert.match(shell, /deskStore\.applyResource\("syntheticSnapshots", \{\}\)/);
});

test("Help recovery cases use the shared projection across tab remounts", () => {
  assert.match(help, /const recoveryCases = data\.recovery_cases \|\| \[\]/);
  assert.match(help, /onRecoveryCasesChange\(\[/);
  assert.doesNotMatch(help, /useState\(data\.recovery_cases/);
  assert.match(help, /\) : hasLoadedData \? \(/);
  assert.match(shell, /onRecoveryCasesChange=\{\(recovery_cases\) => updateDashboard/);
});

test("cold failures remain unresolved until the first confirmed data arrives", () => {
  assert.match(poller, /if \(value === undefined\)[\s\S]*?previous\.hasResolved \? "ready" : "idle"/);
  assert.match(poller, /isInitialLoading: isPolling[\s\S]*?&& !cachedState\.hasResolved/);
  assert.doesNotMatch(poller, /isInitialLoading:[\s\S]{0,180}cachedState\.status === "loading"/);
  assert.match(poller, /merge\?: ResourcePollMerge<T>/);
  assert.match(poller, /const next = mergeRef\.current && previous\.hasResolved/);
  assert.match(poller, /status === "loading"/);
  assert.match(poller, /const refresh = useMemo\(\(\) => async \(\) => \{\s*await pollerRef\.current\?\.tick\(\);/);
  assert.match(poller, /if \(pollerRef\.current === poller\) pollerRef\.current = null/);
});

test("Wallet and Dashboard share the same account projection cache", () => {
  assert.match(dashboard, /"dashboard",\s*onPollError,\s*"Dashboard"/);
  assert.match(wallet, /"dashboard",\s*\(\) => onNotice\(""\),\s*"Wallet"/);
  assert.doesNotMatch(wallet, /wallet-dashboard:/);
});

test("a dashboard read cannot overwrite a newer action projection", () => {
  assert.match(shell, /dashboardRevisionAtRequest = deskStore\.getState\(\)\.revisions\.dashboard \?\? -1/);
  assert.match(shell, /if \(\(deskStore\.getState\(\)\.revisions\.dashboard \?\? -1\) === dashboardRevisionAtRequest\)/);
  assert.match(shell, /retryAfterConcurrentDashboardUpdate = true/);
  assert.match(shell, /if \(retryAfterConcurrentDashboardUpdate\)\s*\{\s*window\.setTimeout/);
});

test("Protection and referral values do not present snapshot defaults as confirmed data", () => {
  assert.match(protection, /hasLoadedData \? money\(Number\(protection\?\.protected_loss_usd/);
  assert.match(protection, /\) : hasLoadedData \? \(/);
  assert.match(shell, /const hasReferralLink = hasLoadedData && \//);
  assert.match(shell, /hasLoadedData \? money\(data\.referral\.accrued_usd\) : "—"/);
  assert.match(shell, /LiveEarnScreen data=\{data\} hasLoadedData=\{dashboardDataReady\}/);
});

test("Admin reads reject malformed lists and keep each profile request in its environment", () => {
  assert.match(admin, /!Array\.isArray\(response\.investors\)[\s\S]*?throw new TypeError\("Investor directory response was incomplete\./);
  assert.match(admin, /!Array\.isArray\(response\.auto_rejections\)[\s\S]*?throw new TypeError\("Synthetic Auto rejection response was incomplete\./);
  assert.match(admin, /fundingActivityDataEnvironment !== environment/);
  assert.match(admin, /requestId !== investorProfileRequest\.current \|\| environmentRef\.current !== requestEnvironment/);
  assert.match(admin, /setFundingActivityDataEnvironment\(environment\)/);
  assert.match(admin, /currentFundingActivityResolved && !fundingActivityPending\.refresh && !currentFundingActivity\.length/);
});

test("Memecoin reads reject malformed snapshots so the shared last-good cache remains visible", () => {
  assert.match(bots, /Memecoin catalogue response was incomplete/);
  assert.match(bots, /snapshot\.symbol !== memecoinMarket/);
  assert.match(bots, /snapshot\.environment !== data\.environment/);
  assert.match(bots, /\(!snapshot\.partial && !Array\.isArray\(snapshot\.positions\)\)/);
  assert.doesNotMatch(bots, /setMemecoinCatalog\(Array\.isArray\(response\.assets\) \? response\.assets : \[\]\)/);
  assert.doesNotMatch(bots, /Memecoin intelligence is temporarily unavailable\./);
});
