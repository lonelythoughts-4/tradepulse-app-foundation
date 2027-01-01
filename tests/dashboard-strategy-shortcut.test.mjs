import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Dashboard shows the first-automation card when the fleet is empty", async () => {
  const shell = await readFile(
    new URL("../components/tradepulse-shell.tsx", import.meta.url),
    "utf8",
  );
  const botsWorkspace = await readFile(
    new URL("../components/workspaces/bots-workspace.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(shell, /onChooseStrategy/);
  assert.doesNotMatch(shell, /Pick a strategy/);
  assert.match(shell, /bots\.length === 0 \? \(/);
  assert.match(shell, /<GradientPanel className="empty-bots">/);
  assert.match(shell, /src="\/illustrations\/empty-bots\.png"/);
  assert.match(shell, /<h2>Start a new strategy<\/h2>/);
  assert.match(shell, /Set up your first automation/);
  assert.match(shell, /onClick=\{\(\) => onManage\?\.\(\)\}/);
  assert.match(shell, /bots\.length > 0 && \(/);
  assert.match(shell, /<button className="view-all" onClick={onManage}>\s*Manage/);
  assert.match(botsWorkspace, /<h2>Set up your first automation<\/h2>/);
  assert.match(botsWorkspace, /Choose Memecoin, Synthetic Indices, or Polytrading when your balance meets its minimum\./);
  assert.match(botsWorkspace, /Choose a strategy/);
  assert.match(botsWorkspace, /EmptyBots onLaunch=\{\(\) => setView\("create"\)\}/);
});
