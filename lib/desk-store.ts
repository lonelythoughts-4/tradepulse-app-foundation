import { useSyncExternalStore } from "react";
import { customerSafeMessage } from "./desk-api";

import type {
  ActionKey,
  ActionState,
  DeskListener,
  DeskSelector,
  DeskSnapshot,
  DeskState,
  Unsubscribe,
} from "./desk-types";

type SelectorSubscription<T> = {
  listener: DeskListener;
  selector: DeskSelector<T>;
  value: T;
};

export interface DeskStore {
  applyResource(resource: string, value: unknown, revision?: number): boolean;
  getState(): DeskState;
  runAction<T>(key: ActionKey, request: () => Promise<T>): Promise<T>;
  subscribe(listener: DeskListener): Unsubscribe;
  subscribeSelector<T>(selector: DeskSelector<T>, listener: DeskListener): Unsubscribe;
}

function actionError(error: unknown): string | undefined {
  return customerSafeMessage(error instanceof Error ? error.message : "") || undefined;
}

function initialState(initial: DeskSnapshot): DeskState {
  return {
    actions: {},
    resources: { ...initial.resources },
    revisions: {},
  };
}

function historyRowKey(row: unknown, index: number): string {
  if (!row || typeof row !== "object") return `index:${index}`;
  const value = row as Record<string, unknown>;
  if (value.activity_id !== undefined && value.activity_id !== null && String(value.activity_id)) {
    return `activity:${String(value.activity_id)}`;
  }
  if (value.id !== undefined && value.id !== null) return `id:${String(value.id)}`;
  return [value.kind, value.asset, value.created_at, value.status, index].join(":");
}

function isConfirmedHistoryRow(row: unknown): boolean {
  if (!row || typeof row !== "object") return false;
  const value = row as Record<string, unknown>;
  return Boolean(value.closed_at) || ["closed", "settled", "completed"].includes(String(value.status ?? "").toLowerCase());
}

function mergeHistoryRow(current: unknown, incoming: unknown): unknown {
  if (!current || typeof current !== "object" || !incoming || typeof incoming !== "object") return incoming;
  const currentConfirmed = isConfirmedHistoryRow(current);
  const incomingConfirmed = isConfirmedHistoryRow(incoming);
  if (currentConfirmed && !incomingConfirmed) {
    return { ...(incoming as Record<string, unknown>), ...(current as Record<string, unknown>) };
  }
  return { ...(current as Record<string, unknown>), ...(incoming as Record<string, unknown>) };
}

function mergeHistory(current: unknown, incoming: unknown): unknown {
  if (!Array.isArray(current)) return incoming;
  if (!Array.isArray(incoming)) return current;
  if (incoming.length === 0 && current.length > 0) return current;
  const rows = new Map<string, unknown>();
  current.forEach((row, index) => rows.set(historyRowKey(row, index), row));
  incoming.forEach((row, index) => {
    const key = historyRowKey(row, index);
    rows.set(key, rows.has(key) ? mergeHistoryRow(rows.get(key), row) : row);
  });
  return Array.from(rows.values())
    .sort((left, right) => {
      const leftTime = typeof left === "object" && left ? Number((left as Record<string, unknown>).closed_at ?? (left as Record<string, unknown>).created_at ?? 0) : 0;
      const rightTime = typeof right === "object" && right ? Number((right as Record<string, unknown>).closed_at ?? (right as Record<string, unknown>).created_at ?? 0) : 0;
      return rightTime - leftTime;
    })
    .slice(0, 32);
}

function mergeActivityLedger(current: unknown, incoming: unknown): unknown {
  if (!Array.isArray(incoming)) return current;
  if (!Array.isArray(current)) return incoming;
  if (incoming.length === 0 && current.length > 0) return current;
  const previous = new Map<string, unknown>();
  current.forEach((row, index) => previous.set(historyRowKey(row, index), row));
  return incoming.map((row, index) => {
    const prior = previous.get(historyRowKey(row, index));
    if (!prior || typeof prior !== "object" || typeof row !== "object" || !prior || !row) return row;
    const previousDetail = (prior as Record<string, unknown>).trade_detail;
    const incomingDetail = (row as Record<string, unknown>).trade_detail;
    if (previousDetail && !incomingDetail) {
      return { ...(row as Record<string, unknown>), trade_detail: previousDetail };
    }
    return row;
  });
}

function mergeDashboardHistory(current: unknown, incoming: unknown): unknown {
  if (!current || !incoming || typeof current !== "object" || typeof incoming !== "object") return incoming;
  const previous = current as Record<string, unknown>;
  const next = incoming as Record<string, unknown>;
  if (previous.environment !== next.environment) return incoming;
  const previousUser = previous.user;
  const nextUser = next.user;
  if (
    previousUser && nextUser
    && typeof previousUser === "object"
    && typeof nextUser === "object"
    && "id" in previousUser
    && "id" in nextUser
    && String((previousUser as Record<string, unknown>).id) !== String((nextUser as Record<string, unknown>).id)
  ) return incoming;
  if (
    previousUser && nextUser
    && typeof previousUser === "object"
    && typeof nextUser === "object"
    && "is_admin" in previousUser
    && "is_admin" in nextUser
    && Boolean((previousUser as Record<string, unknown>).is_admin)
      !== Boolean((nextUser as Record<string, unknown>).is_admin)
  ) return incoming;
  const merged = { ...next };
  const activityResolved = previous.activity_resolved === true
    ? true
    : typeof next.activity_resolved === "boolean"
      ? next.activity_resolved
      : typeof previous.activity_resolved === "boolean"
        ? previous.activity_resolved
        : undefined;
  if (activityResolved !== undefined) merged.activity_resolved = activityResolved;
  for (const section of ["synthetic", "memecoin"]) {
    const previousSection = previous[section];
    const nextSection = next[section];
    if (previousSection && !nextSection) {
      merged[section] = previousSection;
      continue;
    }
    if (previousSection && nextSection && typeof previousSection === "object" && typeof nextSection === "object") {
      const previousRecord = previousSection as Record<string, unknown>;
      const nextRecord = nextSection as Record<string, unknown>;
      const incomingPnl = nextRecord.pnl_summary;
      const incomingPnlResolved = Boolean(
        incomingPnl
        && typeof incomingPnl === "object"
        && typeof (incomingPnl as Record<string, unknown>).last_24h_usd === "number"
        && Number.isFinite((incomingPnl as Record<string, unknown>).last_24h_usd)
        && typeof (incomingPnl as Record<string, unknown>).all_time_usd === "number"
        && Number.isFinite((incomingPnl as Record<string, unknown>).all_time_usd),
      );
      merged[section] = {
        ...nextRecord,
        pnl_summary: incomingPnlResolved
          ? incomingPnl
          : previousRecord.pnl_summary ?? incomingPnl ?? null,
        recent_settlements: mergeHistory(
          previousRecord.recent_settlements,
          nextRecord.recent_settlements,
        ),
      };
    }
  }
  if (Array.isArray(next.ledger)) {
    merged.ledger = mergeActivityLedger(previous.ledger, next.ledger);
  } else if (Array.isArray(previous.ledger)) {
    merged.ledger = previous.ledger;
  }
  if (
    Array.isArray(previous.recovery_cases)
    && previous.recovery_cases.length > 0
    && Array.isArray(next.recovery_cases)
    && next.recovery_cases.length === 0
  ) {
    merged.recovery_cases = previous.recovery_cases;
  }
  return merged;
}

export function createDeskStore(initial: DeskSnapshot): DeskStore {
  let state = initialState(initial);
  const listeners = new Set<DeskListener>();
  const selectorSubscriptions = new Set<SelectorSubscription<unknown>>();
  const inFlightActions = new Map<ActionKey, Promise<unknown>>();

  const notify = () => {
    for (const listener of listeners) listener();

    for (const subscription of selectorSubscriptions) {
      const nextValue = subscription.selector(state);
      if (!Object.is(subscription.value, nextValue)) {
        subscription.value = nextValue;
        subscription.listener();
      }
    }
  };

  const update = (next: DeskState) => {
    if (Object.is(state, next)) return;
    state = next;
    notify();
  };

  const setAction = (key: ActionKey, action: ActionState) => {
    update({
      ...state,
      actions: {
        ...state.actions,
        [key]: action,
      },
    });
  };

  return {
    applyResource(resource, value, revision) {
      const currentRevision = state.revisions[resource] ?? -1;
      const nextRevision = revision ?? currentRevision + 1;
      if (nextRevision < currentRevision) return false;

      const nextValue = resource === "dashboard"
        ? mergeDashboardHistory(state.resources[resource], value)
        : value;
      update({
        ...state,
        resources: {
          ...state.resources,
          [resource]: nextValue,
        },
        revisions: {
          ...state.revisions,
          [resource]: nextRevision,
        },
      });
      return true;
    },

    getState() {
      return state;
    },

    runAction<T>(key: ActionKey, request: () => Promise<T>): Promise<T> {
      const duplicate = inFlightActions.get(key) as Promise<T> | undefined;
      if (duplicate) return duplicate;

      setAction(key, { pending: true });
      const action = Promise.resolve().then(request);
      inFlightActions.set(key, action);

      void action.then(
        () => setAction(key, { pending: false }),
        (error) => {
          const message = actionError(error);
          setAction(key, message ? { error: message, pending: false } : { pending: false });
        },
      ).finally(() => {
        inFlightActions.delete(key);
      });

      return action;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    subscribeSelector<T>(selector: DeskSelector<T>, listener: DeskListener) {
      const subscription: SelectorSubscription<T> = {
        listener,
        selector,
        value: selector(state),
      };
      selectorSubscriptions.add(subscription as SelectorSubscription<unknown>);
      return () => selectorSubscriptions.delete(subscription as SelectorSubscription<unknown>);
    },
  };
}

export function applyResourceIfUnchanged(
  store: DeskStore,
  resource: string,
  value: unknown,
  expectedRevision: number,
): boolean {
  if ((store.getState().revisions[resource] ?? -1) !== expectedRevision) return false;
  return store.applyResource(resource, value);
}

export function useDeskSelector<T>(store: DeskStore, selector: DeskSelector<T>): T {
  return useSyncExternalStore(
    (listener) => store.subscribeSelector(selector, listener),
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}
