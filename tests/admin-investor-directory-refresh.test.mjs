import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the open investor directory refreshes and retains rows during refresh", async () => {
  const source = await readFile(
    new URL("../components/workspaces/admin-workspace.tsx", import.meta.url),
    "utf8",
  );

  assert.match(source, /investorDirectorySubmitting\.current\) return/);
  assert.match(source, /setInterval\(refresh, 30_000\)/);
  assert.match(source, /document\.addEventListener\("visibilitychange", refresh\)/);
  assert.match(source, /investorDirectoryOpen,?\s*\]/);
  assert.match(source, /if \(event\.currentTarget\.open\) void investorDirectoryLoadRef\.current\(\)/);
  assert.match(source, /await request\("\/v1\/admin\/investors"/);
  assert.match(source, /investorDirectoryPending && !investorDirectory/);
  assert.match(source, /Refresh failed; showing the last verified investor directory/);
  assert.doesNotMatch(source, /if \(investorDirectoryPending \|\| investorDirectory\) return/);
});
