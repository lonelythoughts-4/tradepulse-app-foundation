import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the live referral desk uses concise labels and inset metric cards", async () => {
  const [source, styles] = await Promise.all([
    readFile(new URL("../components/tradepulse-shell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(source, /<h2>Referral rates<\/h2>/);
  assert.match(source, /ACCRUED REFERRAL FEES/);
  assert.match(source, /LINKED DIRECT REFERRALS/);
  assert.doesNotMatch(
    source,
    /Ledger accrual only|Users linked when they started through your invite|Your commission comes from the eligible performance fee/,
  );
  assert.match(styles, /\.earn-grid>\.gradient-panel\{[^}]*padding:16px/);
});
