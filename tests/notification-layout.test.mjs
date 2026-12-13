import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("notification drawer keeps its panel and message copy measurable", async () => {
  const component = await readFile("components/notice-center.tsx", "utf8");
  const css = await readFile("app/globals.css", "utf8");

  assert.match(component, /className=\"notification-modal\"/);
  assert.match(component, /center\.notices\.filter\(\(item\) => !center\.read\.includes\(item\.id\)\)/);
  assert.match(component, /function normalizeNotices\(items: WebNotice\[\]\)/);
  assert.match(component, /customerNotice\(item\.title, "TradeMemo update"\)/);
  assert.match(component, /customerNotice\(item\.body, "Your account has a new update\."\)/);
  assert.match(component, /if \(!scope \|\| !initial\.length\) return;/);
  assert.match(component, /const requestRevision = projectionRevisionRef\.current/);
  assert.match(component, /requestRevision !== projectionRevisionRef\.current/);
  assert.match(css, /\.notification-modal\s*\{/);
  assert.match(css, /\.notification-item\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.notification-copy\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.notification-copy strong\s*\{[^}]*display:\s*block/);
  assert.match(css, /\.notification-copy \.notification-body\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.notification-copy \.notification-body\s*\{[^}]*-webkit-line-clamp:\s*3/);
});
