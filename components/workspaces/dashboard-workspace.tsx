"use client";

import { useRef, type ComponentProps } from "react";

import { applyResourceIfUnchanged, useDeskSelector, type DeskStore } from "../../lib/desk-store";
import type { DeskState } from "../../lib/desk-types";
import { Dashboard } from "../tradepulse-shell";
import { useResourcePoller } from "./use-resource-poller";

type DashboardWorkspaceProps<T> = ComponentProps<typeof Dashboard> & {
  onPollError: (error: unknown) => void;
  store: DeskStore;
  poll: (signal: AbortSignal) => Promise<T>;
};

const dashboardSelector = (state: DeskState) => state.resources.dashboard;

/**
 * The dashboard is the only owner of its account-projection poll.  Consumers
 * subscribe to the dashboard resource, rather than to the whole desk state.
 */
export function DashboardWorkspace<T>({ store, poll, onPollError, ...dashboardProps }: DashboardWorkspaceProps<T>) {
  const dashboard = useDeskSelector(store, dashboardSelector) as T | null;
  const pollRevision = useRef(-1);

  // The shell may hydrate this workspace from the fast local snapshot. Start
  // the authoritative detail read immediately so P&L and activity do not
  // remain placeholders until the 30-second background interval. The request
  // cache deduplicates this with any shell refresh already in flight.
  const dashboardResource = useResourcePoller(
    async (_token, signal) => {
      pollRevision.current = store.getState().revisions.dashboard ?? -1;
      return poll(signal);
    },
    (next) => applyResourceIfUnchanged(store, "dashboard", next, pollRevision.current),
    30_000,
    true,
    "dashboard",
    onPollError,
    "Dashboard",
    true,
  );

  return dashboard
    ? <Dashboard {...dashboardProps} dataLoaded={dashboardResource.hasResolved} />
    : null;
}
