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
  if (value.id !== undefined && value.id !== null) return `id:${String(value.id)}`;
  return [value.kind, value.asset, value.created_at, value.status, index].join(":");
}

function mergeHistory(current: unknown, incoming: unknown): unknown {
  if (!Array.isArray(current) || !Array.isArray(incoming)) return incoming;
  const rows = new Map<string, unknown>();
  current.forEach((row, index) => rows.set(historyRowKey(row, index), row));
  incoming.forEach((row, index) => rows.set(historyRowKey(row, index), row));
  return Array.from(rows.values())
    .sort((left, right) => {
      const leftTime = typeof left === "object" && left ? Number((left as Record<string, unknown>).closed_at ?? (left as Record<string, unknown>).created_at ?? 0) : 0;
      const rightTime = typeof right === "object" && right ? Number((right as Record<string, unknown>).closed_at ?? (right as Record<string, unknown>).created_at ?? 0) : 0;
      return rightTime - leftTime;
    })
    .slice(0, 32);
}

function mergeDashboardHistory(current: unknown, incoming: unknown): unknown {
  if (!current || !incoming || typeof current !== "object" || typeof incoming !== "object") return incoming;
  const previous = current as Record<string, unknown>;
  const next = incoming as Record<string, unknown>;
  if (previous.environment !== next.environment) return incoming;
  const merged = { ...next };
  for (const section of ["synthetic", "memecoin"]) {
    const previousSection = previous[section];
    const nextSection = next[section];
    if (previousSection && nextSection && typeof previousSection === "object" && typeof nextSection === "object") {
      merged[section] = {
        ...(nextSection as Record<string, unknown>),
        recent_settlements: mergeHistory(
          (previousSection as Record<string, unknown>).recent_settlements,
          (nextSection as Record<string, unknown>).recent_settlements,
        ),
      };
    }
  }
  merged.ledger = mergeHistory(previous.ledger, next.ledger);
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
