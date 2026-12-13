import assert from "node:assert/strict";
import test from "node:test";
import { customerNotice, customerSafeMessage } from "../lib/desk-api.ts";

test("customer notices reject technical and internal environment wording", () => {
  assert.equal(customerNotice("datapool busy", "Saved."), "Saved.");
  assert.equal(customerNotice("Testnet activity queued", "Saved."), "Saved.");
  assert.equal(customerNotice("Preference saved.", "Saved."), "Preference saved.");
  assert.equal(customerSafeMessage("The review feed is retrying"), "");
});
