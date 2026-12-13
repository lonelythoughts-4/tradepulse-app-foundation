import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(
  process.env.SYNTHETIC_SOURCE_PATH || path.join(root, "components", "workspaces", "synthetic-workspace.tsx"),
  "utf8",
);

test("Synthetic customer copy does not expose internal environment or unavailable-state wording", () => {
  assert.doesNotMatch(source, /Admin test environment|Virtual funds|Testnet is reserved|execution mode unavailable|Exit reason unavailable|Margin unavailable/);
  assert.doesNotMatch(source, /onNotice\(response\.message/);
});
