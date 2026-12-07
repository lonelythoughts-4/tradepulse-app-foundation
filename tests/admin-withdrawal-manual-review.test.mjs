import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("manual-review withdrawals retain the mainnet mark-paid reconciliation action", async () => {
  const admin = await readFile(
    new URL("../components/workspaces/admin-workspace.tsx", import.meta.url),
    "utf8",
  );
  const markPaidEligibility = admin.match(
    /: environment === "mainnet" && \(([\s\S]*?)\);/,
  )?.[1] || "";

  assert.match(markPaidEligibility, /status === "pending_admin_release"/);
  assert.match(markPaidEligibility, /status === "approved"/);
  assert.match(markPaidEligibility, /status === "failed_manual_review"/);
  assert.match(admin, /Mark paid & queue card/);
});
