import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the admin workspace exposes a retractable protected signer control", async () => {
  const source = await readFile(
    new URL("../components/workspaces/admin-workspace.tsx", import.meta.url),
    "utf8",
  );

  assert.match(source, /Protected signer/);
  assert.match(source, /request\("\/v1\/admin\/signer"/);
  assert.match(source, /type="password"/);
  assert.match(source, /name="signer-unlock-pin"/);
  assert.match(source, /action: "unlock", pin/);
  assert.match(source, /action: "lock"/);
  assert.match(source, /setSignerPin\(""\)/);
  assert.match(source, /Unlock signer/);
  assert.match(source, /Lock signer/);
  assert.match(source, /<details className="admin-table signer-control" aria-labelledby="signer-control-title">/);
  assert.match(source, /<summary className="signer-control-reserve-summary">/);
  assert.match(source, /<div className="signer-control-body">/);
  assert.doesNotMatch(source, /<details className="admin-table signer-control"[^>]*open/);
  assert.match(source, /setSignerStatus\("locked"\);\s*setSignerError\(error instanceof Error \? error\.message/);
  assert.doesNotMatch(source, /localStorage.*signer|sessionStorage.*signer/);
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
