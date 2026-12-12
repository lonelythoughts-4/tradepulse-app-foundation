import type { ActionKey, ActionState } from "./desk-types";
import { customerSafeMessage } from "./desk-api";

export interface ActionScope {
  begin(key: ActionKey): void;
  complete(key: ActionKey): void;
  error(key: ActionKey): string | undefined;
  fail(key: ActionKey, error: unknown): void;
  pending(key: ActionKey): boolean;
}

function messageFor(error: unknown): string | undefined {
  return customerSafeMessage(error instanceof Error ? error.message : "") || undefined;
}

export function createActionScope(): ActionScope {
  const states = new Map<ActionKey, ActionState>();

  return {
    begin(key) {
      states.set(key, { pending: true });
    },
    complete(key) {
      states.set(key, { pending: false });
    },
    error(key) {
      return states.get(key)?.error;
    },
    fail(key, error) {
      const message = messageFor(error);
      states.set(key, message ? { error: message, pending: false } : { pending: false });
    },
    pending(key) {
      return Boolean(states.get(key)?.pending);
    },
  };
}
