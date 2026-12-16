import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("notification drawer keeps its panel and message copy measurable", async () => {
  const component = await readFile("components/notice-center.tsx", "utf8");
  const css = await readFile("app/globals.css", "utf8");

  assert.match(component, /className=\"notification-modal\"/);
  assert.match(component, /export type NoticeProjection/);
  assert.match(component, /unread_count/);
  assert.match(component, /markAllRead/);
  assert.match(component, /notification-detail/);
  assert.match(component, /const closeNotifications = \(\) => \{\s*center\.closeDetail\(\);\s*center\.setOpen\(false\);\s*\}/);
  assert.match(component, /onClose=\{closeNotifications\}/);
  assert.match(component, /onClick=\{closeNotifications\}/);
  assert.match(component, /legacy-read-state/);
  assert.match(component, /const storageKey = `tradepulse\.notice-read:\$\{scope\}`/);
  assert.match(component, /localStorage\.getItem\(storageKey\)/);
  assert.match(component, /localStorage\.removeItem\(storageKey\)/);
  assert.match(component, /function normalizeNotices\(items: WebNotice\[\]\)/);
  assert.match(component, /customerNotice\(item\.title, "TradeMemo update"\)/);
  assert.match(component, /customerNotice\(item\.body, "Your account has a new update\."\)/);
  assert.match(component, /if \(!scope\) return;/);
  assert.match(component, /const requestRevision = projectionRevisionRef\.current/);
  assert.match(component, /requestRevision !== projectionRevisionRef\.current/);
  assert.match(css, /\.notification-modal\s*\{/);
  assert.match(css, /\.notification-item\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.notification-copy\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.notification-copy strong\s*\{[^}]*display:\s*block/);
  assert.match(css, /\.notification-copy \.notification-body\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.notification-copy \.notification-body\s*\{[^}]*-webkit-line-clamp:\s*3/);
  assert.match(css, /\.notification-list>\.notification-item\s*\{[^}]*min-height:\s*78px/);
  assert.match(css, /\.notification-list>\.notification-item \.notification-body\s*\{[^}]*display:\s*block/);
  assert.match(css, /\.notification-list\s*\{[^}]*scrollbar-gutter:\s*stable/);
  assert.match(css, /\.flashback-history-list\s*\{[^}]*max-height:min\(52vh,360px\)/);
  assert.match(css, /\.flashback-history-list\s*\{[^}]*overflow-y:auto/);
});
