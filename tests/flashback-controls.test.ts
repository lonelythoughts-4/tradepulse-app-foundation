import assert from "node:assert/strict";
import test from "node:test";

import {
  flashbackDirectionAvailabilityMessage,
  getFlashbackStartAvailability,
  isDirectionFlashbackVersion,
  parseFlashbackEntryAmount,
  shouldOpenDirectionOnFlashbackEntry,
  shouldPollFlashbackStatus,
} from "../lib/flashback-controls.ts";

test("Flashback opens Direction directly only when no Direction is active and markets are available", () => {
  assert.equal(shouldOpenDirectionOnFlashbackEntry(true, [], true), true);
  assert.equal(shouldOpenDirectionOnFlashbackEntry(false, [], true), false);
  assert.equal(shouldOpenDirectionOnFlashbackEntry(true, [], false), false);
  assert.equal(shouldOpenDirectionOnFlashbackEntry(true, [
    { state: "sealed", product_version: "market-direction-v1" },
  ], true), false);
});

test("Flashback status polling continues while the automatic result is finalising", () => {
  assert.equal(
    shouldPollFlashbackStatus(true, [
      { state: "ready_to_reveal", product_version: "sealed-return-v2" },
    ]),
    true,
  );
  assert.equal(
    shouldPollFlashbackStatus(true, [
      { state: "revealed", product_version: "sealed-return-v2" },
    ]),
    false,
  );
  assert.equal(
    shouldPollFlashbackStatus(false, [
      { state: "sealed", product_version: "sealed-return-v2" },
    ]),
    false,
  );
});

test("Sealed Return is hidden and a legacy sealed session does not occupy the Direction slot", () => {
  assert.deepEqual(
    getFlashbackStartAvailability([
      { state: "sealed", product_version: "sealed-return-v2" },
    ]),
    { sealed: false, direction: true },
  );
});

test("one active Direction contract leaves no new Direction slot", () => {
  assert.deepEqual(
    getFlashbackStartAvailability([
      { state: "ready_to_reveal", product_version: "market-direction-v1" },
    ]),
    { sealed: false, direction: false },
  );
});

test("one active customer Direction v2 contract leaves no new Direction slot", () => {
  assert.deepEqual(
    getFlashbackStartAvailability([
      { state: "sealed", product_version: "market-direction-customer-v2" },
    ]),
    { sealed: false, direction: false },
  );
  assert.equal(shouldOpenDirectionOnFlashbackEntry(true, [
    { state: "sealed", product_version: "market-direction-customer-v2" },
  ], true), false);
});

test("customer Direction v2 is recognized as a Direction contract version", () => {
  assert.equal(isDirectionFlashbackVersion("market-direction-v1"), true);
  assert.equal(isDirectionFlashbackVersion("market-direction-customer-v2"), true);
  assert.equal(isDirectionFlashbackVersion("sealed-return-v2"), false);
});

test("Flashback does not call the catalog empty while dashboard details are loading", () => {
  assert.equal(
    flashbackDirectionAvailabilityMessage(false, false, false),
    "Checking Flashback Direction availability…",
  );
  assert.equal(
    flashbackDirectionAvailabilityMessage(true, false, false),
    "Flashback Direction is temporarily unavailable. Try again shortly.",
  );
  assert.equal(flashbackDirectionAvailabilityMessage(true, false, true), null);
  assert.equal(
    flashbackDirectionAvailabilityMessage(true, true, true),
    "A Flashback Direction contract is already active. It must settle before another can start.",
  );
});

test("both active slots remain unavailable even when starting a session from history", () => {
  assert.deepEqual(
    getFlashbackStartAvailability([
      { state: "sealed", product_version: "sealed-return-v2" },
      { state: "ready_to_reveal", product_version: "market-direction-v1" },
    ]),
    { sealed: false, direction: false },
  );
});

test("settled sessions do not occupy a Flashback Direction start slot", () => {
  assert.deepEqual(
    getFlashbackStartAvailability([
      { state: "revealed", product_version: "sealed-return-v2" },
    ]),
    { sealed: false, direction: true },
  );
});

test("entry input preserves valid cents and rejects blank or over-precision values", () => {
  assert.equal(parseFlashbackEntryAmount("20.5"), 20.5);
  assert.equal(parseFlashbackEntryAmount(".05"), 0.05);
  assert.equal(parseFlashbackEntryAmount("20."), 20);
  assert.equal(parseFlashbackEntryAmount(""), null);
  assert.equal(parseFlashbackEntryAmount("20.005"), null);
});
