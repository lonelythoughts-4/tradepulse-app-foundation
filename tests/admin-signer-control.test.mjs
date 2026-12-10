import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the retired signer control is absent from the admin workspace", async () => {
  const source = await readFile(
    new URL("../components/workspaces/admin-workspace.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(source, /Protected signer/);
  assert.doesNotMatch(source, /signer-unlock-pin/);
  assert.doesNotMatch(source, /Unlock signer|Lock signer/);
  assert.doesNotMatch(source, /<details className="admin-table signer-control"/);
});

test("the Admin funding history replaces the gas-reserve panel with cursor pagination", async () => {
  const source = await readFile(
    new URL("../components/workspaces/admin-workspace.tsx", import.meta.url),
    "utf8",
  );

  assert.match(source, /Verified deposits &amp; withdrawals/);
  assert.match(source, /Settled deposits and completed withdrawals/);
  assert.match(source, /Refreshes when opened\. Use Refresh history to check again/);
  assert.match(source, /\/v1\/admin\/funding-activity\?\$\{query\.toString\(\)\}/);
  assert.match(source, /before_created_at/);
  assert.match(source, /Load older records/);
  assert.doesNotMatch(source, /Network gas reserves|\/v1\/admin\/gas-vaults/);
});
