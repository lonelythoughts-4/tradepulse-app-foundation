import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const shell = readFileSync(new URL("../components/tradepulse-shell.tsx", import.meta.url), "utf8");
const auth = readFileSync(new URL("../components/auth-entry.tsx", import.meta.url), "utf8");
const messages = readFileSync(new URL("../lib/desk-i18n.ts", import.meta.url), "utf8");

test("first-run copy names the products and provides a clear activation intro", () => {
  for (const source of [shell, auth]) {
    assert.match(source, /Memecoin/);
    assert.match(source, /Synthetic/);
  }
  assert.match(shell, /Your TradeMemo desk/);
  assert.doesNotMatch(shell, /Pause, resume, or close automation at any time\./);
});

test("first-run copy does not expose implementation or roadmap notes", () => {
  for (const phrase of [
    "Full desk localization will continue to expand",
    "onboarding-channel gate is disabled",
    "This gate is not ready to enforce",
    "Channel verification is not active",
    "you will not be trapped here",
  ]) {
    assert.doesNotMatch(shell, new RegExp(phrase));
    assert.doesNotMatch(auth, new RegExp(phrase));
  }
});

test("activation shows its single step without the TradePulse mark", () => {
  assert.match(shell, /activationProgress\[language\]/);
  assert.match(shell, /en: "Activation 1 of 1"/);
  assert.doesNotMatch(shell, /className="activation-mark"/);
});

test("activation asks for a language after channel verification and before acceptance", () => {
  const start = shell.indexOf("function ActivationJourney");
  const end = shell.indexOf("export type LiveDashboard", start);
  const journey = shell.slice(start, end);
  const gateStart = journey.indexOf("if (!verified) {");
  const channelTitle = journey.indexOf('translateDesk(language, "activation.channelTitle")');
  const channelIntro = journey.indexOf('translateDesk(language, "activation.channelIntro")');
  const languageSelection = journey.indexOf('<fieldset className="activation-languages"');
  const acceptance = journey.indexOf('translateDesk(language, "activation.continue")');

  assert.ok(gateStart >= 0);
  assert.ok(channelTitle > gateStart);
  assert.ok(channelIntro > channelTitle);
  assert.ok(languageSelection > channelIntro);
  assert.ok(acceptance > languageSelection);
});

test("the official channel gate is mandatory and uses the only configured channel", () => {
  assert.match(messages, /Join @TradememoLabs/);
  assert.match(messages, /the only official channel we operate/);
  assert.match(messages, /replaceAll\("@TradememoLabs", "@TradememoLab"\)/);
  assert.match(shell, /channel\?\.url \|\| "https:\/\/t\.me\/TradememoLab"/);
  assert.match(shell, /if \(!verified\) \{/);
  assert.match(shell, /activation\.channelIntro/);
});

test("first-run identity is required, confirms immediately, and has no decorative portrait overlays", () => {
  const identityStart = shell.indexOf("function PulseAvatar");
  const pickerStart = shell.indexOf("function AvatarPicker", identityStart);
  const sidebarStart = shell.indexOf("function Sidebar", pickerStart);
  const identityComponents = shell.slice(identityStart, sidebarStart);
  const identityStyles = readFileSync(new URL("../app/identity.css", import.meta.url), "utf8");
  const avatarEffectStart = shell.indexOf("const accountAvatar =");
  const avatarEffectEnd = shell.indexOf("const chooseAvatar =", avatarEffectStart);
  const chooseAvatarEnd = shell.indexOf("const [amount", avatarEffectEnd);
  const avatarFlow = shell.slice(avatarEffectEnd, chooseAvatarEnd);

  assert.doesNotMatch(identityComponents, /<i\s*\/>/);
  assert.doesNotMatch(identityStyles, /pulse-avatar>i\{|avatar-\w+>i\{/);
  assert.match(shell.slice(avatarEffectStart, avatarEffectEnd), /if \(!accountAvatar\)[\s\S]*setAvatarPickerRequired\(true\)[\s\S]*setAvatarPickerOpen\(true\)/);
  assert.match(identityComponents, /dismissible=\{!required && !pending\}/);
  assert.match(shell, /required=\{avatarPickerRequired\}/);
  assert.match(avatarFlow, /const firstSelection = !data\?\.user\.avatar_id;/);
  assert.match(avatarFlow, /setNotice\("Saving your identity…"\);[\s\S]*setAvatarPickerOpen\(false\);[\s\S]*await persistAvatar\(next\)/);
  assert.match(avatarFlow, /if \(firstSelection\) \{\s*setAvatarPickerRequired\(true\);\s*setAvatarPickerOpen\(true\);/);
});
