import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const shell = fs.readFileSync("components/tradepulse-shell.tsx", "utf8");

test("dashboard bootstrap does not block the first desk paint on detail reads", () => {
  assert.match(shell, /const includeDetails = checkingSession\s*\?\s*"0"/);
  assert.match(shell, /if \(checkingSession\) \{\s*window\.setTimeout\(\(\) => \{\s*void dashboardRefreshRef\.current\(targetEnvironment\)/);
});
