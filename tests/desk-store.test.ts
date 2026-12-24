import assert from "node:assert/strict";
import test from "node:test";

import { applyResourceIfUnchanged, createDeskStore, type DeskSnapshot } from "../lib/desk-store.ts";

function snapshot(): DeskSnapshot {
  return {
    resources: {
      wallet: { availableUsd: 100 },
      synthetic: { availableUsd: 20 },
    },
  };
}

test("does not notify a wallet selector when only Synthetic changes", () => {
  const store = createDeskStore(snapshot());
  let walletNotifications = 0;
  const unsubscribe = store.subscribeSelector(
    (state) => state.resources.wallet,
    () => {
      walletNotifications += 1;
    },
  );

  store.applyResource("synthetic", { availableUsd: 25 }, 1);

  assert.equal(walletNotifications, 0);
  unsubscribe();
});

test("keeps bot action pending state separate by exact action key", async () => {
  const store = createDeskStore(snapshot());
  let releaseFirstAction!: () => void;
  const firstAction = store.runAction("bot:42:pause", () => new Promise<void>((resolve) => {
    releaseFirstAction = resolve;
  }));

  await Promise.resolve();

  assert.equal(store.getState().actions["bot:42:pause"]?.pending, true);
  assert.equal(store.getState().actions["bot:43:pause"], undefined);

  releaseFirstAction();
  await firstAction;

  assert.equal(store.getState().actions["bot:42:pause"]?.pending, false);
  assert.equal(store.getState().actions["bot:43:pause"], undefined);
});

test("rejects an older resource response after a newer revision is applied", () => {
  const store = createDeskStore(snapshot());

  assert.equal(store.applyResource("wallet", { availableUsd: 140 }, 2), true);
  assert.equal(store.applyResource("wallet", { availableUsd: 90 }, 1), false);
  assert.deepEqual(store.getState().resources.wallet, { availableUsd: 140 });
});

test("unversioned dashboard writes share a monotonic revision with explicit writers", () => {
  const store = createDeskStore(snapshot());

  assert.equal(store.applyResource("dashboard", { source: "poll" }), true);
  assert.equal(store.applyResource("dashboard", { source: "action" }), true);
  assert.equal(store.getState().revisions.dashboard, 1);
  assert.deepEqual(store.getState().resources.dashboard, { source: "action" });
  assert.equal(store.applyResource("dashboard", { source: "stale" }, 0), false);
});

test("a dashboard poll cannot overwrite a local update made after the request began", () => {
  const store = createDeskStore(snapshot());
  const requestRevision = store.getState().revisions.dashboard ?? -1;
  store.applyResource("dashboard", { source: "action" });

  assert.equal(applyResourceIfUnchanged(store, "dashboard", { source: "stale-poll" }, requestRevision), false);
  assert.deepEqual(store.getState().resources.dashboard, { source: "action" });
});

test("a partial stale settlement cannot regress a confirmed history row", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        synthetic: {
          recent_settlements: [
            { id: "settlement-1", status: "closed", closed_at: 20, pnl: 4.25, outcome: "profit" },
          ],
        },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    synthetic: {
      recent_settlements: [{ id: "settlement-1", status: "open", created_at: 19 }],
    },
  }, 1), true);

  assert.deepEqual(
    (store.getState().resources.dashboard as any).synthetic.recent_settlements,
    [{ id: "settlement-1", status: "closed", closed_at: 20, pnl: 4.25, outcome: "profit", created_at: 19 }],
  );
});

test("an incomplete dashboard response cannot erase confirmed history", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        ledger: [{ id: "ledger-1", created_at: 20, amount: 4.25 }],
        synthetic: { recent_settlements: [{ id: "settlement-1", status: "closed", closed_at: 20 }] },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    synthetic: {},
  }, 1), true);

  const dashboard = store.getState().resources.dashboard as any;
  assert.deepEqual(dashboard.ledger, [{ id: "ledger-1", created_at: 20, amount: 4.25 }]);
  assert.deepEqual(dashboard.synthetic.recent_settlements, [{ id: "settlement-1", status: "closed", closed_at: 20 }]);
});

test("protection snapshots and cached history contain credited rows only", () => {
  const store = createDeskStore({ resources: { dashboard: { environment: "mainnet", user: { id: 41 } } } });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    protection: { settlements: [
      { source_event_key: "credit-1", status: "credited", credit_usd: 9, credited_at: 30 },
      { source_event_key: "recorded-1", status: "recorded", credit_usd: 0, created_at: 31 },
      { source_event_key: "zero-1", status: "credited", credit_usd: 0, created_at: 32 },
    ] },
  }, 1), true);
  assert.deepEqual((store.getState().resources.dashboard as any).protection.settlements, [
    { source_event_key: "credit-1", status: "credited", credit_usd: 9, credited_at: 30 },
  ]);

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    protection: { settlements: [] },
  }, 2), true);
  assert.deepEqual((store.getState().resources.dashboard as any).protection.settlements, [
    { source_event_key: "credit-1", status: "credited", credit_usd: 9, credited_at: 30 },
  ]);
});

test("a compact dashboard refresh keeps the last confirmed product P&L", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        synthetic: { pnl_summary: { last_24h_usd: 18.42, all_time_usd: 81.16 } },
        memecoin: { pnl_summary: { last_24h_usd: -4.25, all_time_usd: 22.8 } },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    synthetic: { pnl_summary: null },
    memecoin: { pnl_summary: null },
  }, 1), true);

  const dashboard = store.getState().resources.dashboard as any;
  assert.deepEqual(dashboard.synthetic.pnl_summary, { last_24h_usd: 18.42, all_time_usd: 81.16 });
  assert.deepEqual(dashboard.memecoin.pnl_summary, { last_24h_usd: -4.25, all_time_usd: 22.8 });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    synthetic: { pnl_summary: { last_24h_usd: 0, all_time_usd: 0 } },
  }, 2), true);
  assert.deepEqual(
    (store.getState().resources.dashboard as any).synthetic.pnl_summary,
    { last_24h_usd: 0, all_time_usd: 0 },
  );
});

test("product P&L history does not cross account or environment scopes", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        synthetic: { pnl_summary: { last_24h_usd: 18.42, all_time_usd: 81.16 } },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 42 },
    synthetic: { pnl_summary: null },
  }, 1), true);
  assert.deepEqual((store.getState().resources.dashboard as any).synthetic, { pnl_summary: null });

  assert.equal(store.applyResource("dashboard", {
    environment: "testnet",
    user: { id: 42 },
    synthetic: { pnl_summary: null },
  }, 2), true);
  assert.deepEqual((store.getState().resources.dashboard as any).synthetic, { pnl_summary: null });
});

test("dashboard history does not cross a role scope change", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41, is_admin: true },
        ledger: [{ activity_id: "admin-scope-row", amount_usd: 41 }],
        memecoin: {
          pnl_summary: { last_24h_usd: 5, all_time_usd: 41 },
          recent_settlements: [{ id: "admin-scope-settlement", status: "closed", closed_at: 20 }],
        },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41, is_admin: false },
    ledger: [],
    memecoin: { pnl_summary: null, recent_settlements: [] },
  }, 1), true);

  assert.deepEqual(store.getState().resources.dashboard, {
    environment: "mainnet",
    user: { id: 41, is_admin: false },
    ledger: [],
    memecoin: { pnl_summary: null, recent_settlements: [] },
  });
});

test("an authoritative ledger response replaces legacy activity rows", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        ledger: [{
          id: 7,
          activity_id: "legacy:settlement-7",
          kind: "trading_profit",
          created_at: 20,
        }],
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    ledger: [{
      id: 9,
      activity_id: "settle:position-9:pnl",
      kind: "trading_profit",
      created_at: 21,
    }],
  }, 1), true);

  assert.deepEqual(
    (store.getState().resources.dashboard as any).ledger,
    [{
      id: 9,
      activity_id: "settle:position-9:pnl",
      kind: "trading_profit",
      created_at: 21,
    }],
  );
});

test("a fast activity refresh cannot downgrade an existing canonical detail", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        ledger: [{
          activity_id: "settle:position-10:pnl",
          kind: "trading_profit",
          trade_detail: { position: { symbol: "SYN-25" } },
        }],
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    ledger: [{
      activity_id: "settle:position-10:pnl",
      kind: "trading_profit",
    }],
  }, 1), true);

  assert.deepEqual(
    (store.getState().resources.dashboard as any).ledger,
    [{
      activity_id: "settle:position-10:pnl",
      kind: "trading_profit",
      trade_detail: { position: { symbol: "SYN-25" } },
    }],
  );
});

test("an unresolved empty activity refresh keeps confirmed rows and resolution", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        activity_resolved: true,
        ledger: [{ activity_id: "settle:position-11:pnl", kind: "trading_profit", created_at: 20 }],
        memecoin: {
          recent_settlements: [{ id: "memecoin-11", status: "closed", closed_at: 20 }],
        },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    activity_resolved: false,
    ledger: [],
    memecoin: { recent_settlements: null },
  }, 1), true);

  const dashboard = store.getState().resources.dashboard as any;
  assert.equal(dashboard.activity_resolved, true);
  assert.deepEqual(
    dashboard.ledger,
    [{ activity_id: "settle:position-11:pnl", kind: "trading_profit", created_at: 20 }],
  );
  assert.deepEqual(
    dashboard.memecoin.recent_settlements,
    [{ id: "memecoin-11", status: "closed", closed_at: 20 }],
  );
});

test("an empty same-scope settlement refresh retains confirmed product history", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        synthetic: {
          recent_settlements: [{ id: "synthetic-history-1", status: "closed", closed_at: 20, realized_pnl: 4.25 }],
        },
        memecoin: {
          recent_settlements: [{ id: "memecoin-history-1", status: "closed", closed_at: 21, realized_pnl: -1.5 }],
        },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    synthetic: { recent_settlements: [] },
    memecoin: { recent_settlements: [] },
  }, 1), true);

  const dashboard = store.getState().resources.dashboard as any;
  assert.deepEqual(dashboard.synthetic.recent_settlements, [
    { id: "synthetic-history-1", status: "closed", closed_at: 20, realized_pnl: 4.25 },
  ]);
  assert.deepEqual(dashboard.memecoin.recent_settlements, [
    { id: "memecoin-history-1", status: "closed", closed_at: 21, realized_pnl: -1.5 },
  ]);
});

test("an empty same-scope Help refresh retains confirmed recovery cases", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        recovery_cases: [{ id: "recovery-1", status: "under_review", updated_at: 20 }],
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    recovery_cases: [],
  }, 1), true);

  assert.deepEqual(
    (store.getState().resources.dashboard as any).recovery_cases,
    [{ id: "recovery-1", status: "under_review", updated_at: 20 }],
  );
});

test("empty same-scope Bots, Flashback, Protection, and market-label refreshes retain history", () => {
  const protection = {
    coverage_rate: 0.75,
    protected_loss_usd: 12.5,
    credits_issued_usd: 9.375,
    settlements: [{ source_event_key: "protection:position-1", status: "credited", credit_usd: 9.375, created_at: 25 }],
  };
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        engine: [{ event_key: "memecoin-close:position-1", status: "settled", created_at: 25, fee_usd: 0.4 }],
        flashback_sessions: [{ id: "flashback-1", state: "revealed", settled_at: 25, user_net_usd: 2.5 }],
        memecoin: { market_labels: { "solana:mint-1": "Verified Market" } },
        protection,
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    engine: [],
    flashback_sessions: [],
    memecoin: { market_labels: { DOGE: "Dogecoin" } },
    protection: { coverage_rate: 0.75, protected_loss_usd: 0, credits_issued_usd: 0, settlements: [] },
  }, 1), true);

  const dashboard = store.getState().resources.dashboard as any;
  assert.deepEqual(dashboard.engine, [{ event_key: "memecoin-close:position-1", status: "settled", created_at: 25, fee_usd: 0.4 }]);
  assert.deepEqual(dashboard.flashback_sessions, [{ id: "flashback-1", state: "revealed", settled_at: 25, user_net_usd: 2.5 }]);
  assert.equal(dashboard.memecoin.market_labels["solana:mint-1"], "Verified Market");
  assert.equal(dashboard.memecoin.market_labels.DOGE, "Dogecoin");
  assert.deepEqual(dashboard.protection, {
    ...protection,
    settlements: [{ source_event_key: "protection:position-1", status: "credited", credit_usd: 9.375, created_at: 25 }],
  });
});

test("history merging keeps only credited Protection rows and does not downgrade a credit", () => {
  const settlements = Array.from({ length: 50 }, (_, index) => ({
    source_event_key: `protection:${index}`,
    status: index === 0 ? "credited" : "no_loss",
    credit_usd: index === 0 ? 9.375 : 0,
    created_at: 100 - index,
  }));
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        protection: { coverage_rate: 0.75, protected_loss_usd: 12.5, credits_issued_usd: 9.375, settlements },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    protection: {
      coverage_rate: 0.75,
      protected_loss_usd: 12.5,
      credits_issued_usd: 9.375,
      settlements: [
        { ...settlements[0], status: "pending", credit_usd: 0 },
        ...settlements.slice(1),
      ],
    },
  }, 1), true);

  const rows = (store.getState().resources.dashboard as any).protection.settlements;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "credited");
  assert.equal(rows[0].credit_usd, 9.375);
});

test("an empty activity list is accepted after a completed initial read", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        activity_resolved: false,
        ledger: [],
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 41 },
    activity_resolved: true,
    ledger: [],
  }, 1), true);

  const dashboard = store.getState().resources.dashboard as any;
  assert.equal(dashboard.activity_resolved, true);
  assert.deepEqual(dashboard.ledger, []);
});

test("a partial dashboard response cannot erase the other product section", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        synthetic: { recent_settlements: [{ id: "synthetic-1", status: "closed", closed_at: 20 }] },
        memecoin: { recent_settlements: [{ id: "memecoin-1", status: "closed", closed_at: 19 }] },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    synthetic: { recent_settlements: [{ id: "synthetic-2", status: "closed", closed_at: 21 }] },
  }, 1), true);

  const dashboard = store.getState().resources.dashboard as any;
  assert.deepEqual(dashboard.memecoin.recent_settlements, [{ id: "memecoin-1", status: "closed", closed_at: 19 }]);
  assert.deepEqual(dashboard.synthetic.recent_settlements, [
    { id: "synthetic-2", status: "closed", closed_at: 21 },
    { id: "synthetic-1", status: "closed", closed_at: 20 },
  ]);
});

test("history preservation is scoped to the signed-in account", () => {
  const store = createDeskStore({
    resources: {
      dashboard: {
        environment: "mainnet",
        user: { id: 41 },
        synthetic: { recent_settlements: [{ id: "account-a", status: "closed", closed_at: 20 }] },
        engine: [{ event_key: "account-a-engine", status: "settled", created_at: 20 }],
        flashback_sessions: [{ id: "account-a-flashback", state: "revealed", settled_at: 20 }],
        memecoin: { market_labels: { "solana:mint-a": "Account A Market" } },
        protection: { settlements: [{ source_event_key: "account-a-protection", credit_usd: 2 }] },
      },
    },
  });

  assert.equal(store.applyResource("dashboard", {
    environment: "mainnet",
    user: { id: 42 },
    synthetic: {},
    engine: [],
    flashback_sessions: [],
    memecoin: { market_labels: {} },
    protection: { settlements: [] },
  }, 1), true);

  assert.deepEqual(store.getState().resources.dashboard, {
    environment: "mainnet",
    user: { id: 42 },
    synthetic: {},
    engine: [],
    flashback_sessions: [],
    memecoin: { market_labels: {} },
    protection: { settlements: [] },
  });
});
