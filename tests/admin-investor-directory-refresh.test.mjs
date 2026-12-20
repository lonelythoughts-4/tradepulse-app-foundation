import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the open investor directory refreshes and retains rows during refresh", async () => {
  const source = await readFile(
    new URL("../components/workspaces/admin-workspace.tsx", import.meta.url),
    "utf8",
  );
  const poller = await readFile(
    new URL("../components/workspaces/use-resource-poller.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /useResourcePoller<\{[\s\S]*?investors: InvestorDirectoryRow\[\]/);
  assert.match(source, /30_000,\s*investorDirectoryOpen,\s*`admin-investor-directory:\$\{environment\}`/);
  assert.match(source, /onToggle=\{\(event\) => \{\s*setInvestorDirectoryOpen\(event\.currentTarget\.open\);/);
  assert.match(source, /await request\("\/v1\/admin\/investors"/);
  assert.match(source, /investorDirectoryPending && !investorDirectory/);
  assert.match(source, /const investorDirectory = investorDirectoryResource\.data\?\.investors \?\? null/);
  assert.doesNotMatch(source, /Refresh failed; showing the last verified investor directory|temporarily unavailable/);
  assert.doesNotMatch(source, /if \(investorDirectoryPending \|\| investorDirectory\) return/);
  assert.match(poller, /const cached = readResourceState<T>\(scopedResourceKey\);[\s\S]*?if \(cached\.hasResolved && cached\.data !== undefined\) \{\s*applyRef\.current\(cached\.data\);/);
  assert.match(poller, /document\.addEventListener\("visibilitychange", updateVisibility\)/);
});

test("growing Admin record lists use bounded ten-row pages", async () => {
  const source = await readFile(
    new URL("../components/workspaces/admin-workspace.tsx", import.meta.url),
    "utf8",
  );
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(source, /const ADMIN_LIST_PAGE_SIZE = 10/);
  assert.match(source, /rows\.slice\(firstRow, firstRow \+ ADMIN_LIST_PAGE_SIZE\)/);
  assert.match(source, /aria-label=\{`Previous \$\{label\} page`\}/);
  assert.match(source, /aria-label=\{`Next \$\{label\} page`\}/);
  assert.match(source, /label="Investor directory"/);
  assert.match(source, /label="Withdrawal approvals"/);
  assert.match(source, /label="Support queue"/);
  assert.match(source, /label="Pending movement"/);
  assert.match(source, /label="Awaiting customer remainder"/);
  assert.match(styles, /\.admin-list-scroll\{max-height:min\(52vh,420px\);overflow-y:auto/);
});
