"use client";

import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

type WorkspacePollingContextValue = {
  activeWorkspace: string;
  cacheScope: string;
  isVisible: boolean;
};

const WorkspacePollingContext = createContext<WorkspacePollingContextValue>({
  activeWorkspace: "",
  cacheScope: "",
  isVisible: true,
});

export type ResourcePollState<T> = {
  data?: T;
  error?: unknown;
  hasResolved: boolean;
  isInitialLoading: boolean;
  isRefreshing: boolean;
  refresh: () => Promise<void>;
  setData: (value: T) => void;
  status: "idle" | "loading" | "ready" | "error";
  updatedAt?: number;
};

export type ResourcePollMerge<T> = (previous: T | undefined, incoming: T) => T;

type CachedResourceState<T> = Omit<ResourcePollState<T>, "isInitialLoading" | "isRefreshing" | "refresh" | "setData">;

const EMPTY_RESOURCE_STATE: CachedResourceState<never> = Object.freeze({
  hasResolved: false,
  status: "idle",
});
const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const RESOURCE_CACHE_MAX_ENTRIES = 128;
const resourceCache = new Map<string, CachedResourceState<unknown>>();
const resourceListeners = new Map<string, Set<() => void>>();

function resourceCacheKey(scope: string, resource: string): string {
  return `${scope}\u0000${resource}`;
}

function publishResourceState(key: string, state: CachedResourceState<unknown>): void {
  resourceCache.delete(key);
  resourceCache.set(key, state);
  while (resourceCache.size > RESOURCE_CACHE_MAX_ENTRIES) {
    const oldestKey = resourceCache.keys().next().value;
    if (oldestKey === undefined) break;
    resourceCache.delete(oldestKey);
    for (const listener of resourceListeners.get(oldestKey) || []) listener();
  }
  for (const listener of resourceListeners.get(key) || []) listener();
}

function subscribeResource(key: string, listener: () => void): () => void {
  const listeners = resourceListeners.get(key) || new Set<() => void>();
  listeners.add(listener);
  resourceListeners.set(key, listeners);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) resourceListeners.delete(key);
  };
}

function readResourceState<T>(key: string): CachedResourceState<T> {
  return (resourceCache.get(key) as CachedResourceState<T> | undefined)
    || EMPTY_RESOURCE_STATE as CachedResourceState<T>;
}

function updateResourceStatus(
  key: string,
  status: CachedResourceState<unknown>["status"],
  error?: unknown,
): void {
  const current = readResourceState(key);
  const nextError = status === "loading" && error === undefined ? current.error : error;
  if (current.status === status && current.error === nextError) return;
  publishResourceState(key, {
    ...current,
    status,
    error: nextError,
  });
}

export function clearWorkspaceResourceCache(): void {
  const keys = [...resourceCache.keys()];
  resourceCache.clear();
  for (const key of keys) {
    for (const listener of resourceListeners.get(key) || []) listener();
  }
}

export function WorkspacePollingProvider({
  activeWorkspace,
  cacheScope,
  isVisible,
  children,
}: WorkspacePollingContextValue & { children: ReactNode }) {
  const value = useMemo(
    () => ({ activeWorkspace, cacheScope, isVisible }),
    [activeWorkspace, cacheScope, isVisible],
  );
  return createElement(WorkspacePollingContext.Provider, { value }, children);
}

export function useDocumentVisibility(): boolean {
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const updateVisibility = () => setIsVisible(document.visibilityState === "visible");
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  return isVisible;
}

export function useWorkspacePollingState(workspace: string) {
  const context = useContext(WorkspacePollingContext);
  return {
    activeWorkspace: context.activeWorkspace,
    cacheScope: context.cacheScope,
    isActive: context.activeWorkspace === workspace,
    isVisible: context.isVisible,
  };
}

export function isWorkspacePollingAllowed(
  activeWorkspace: string,
  workspace: string,
  isVisible: boolean,
  enabled: boolean,
): boolean {
  return enabled && isVisible && activeWorkspace === workspace;
}

export interface ResourcePollerOptions<T> {
  apply?: (value: T) => void;
  isVisible: () => boolean;
  onError?: (error: unknown, token: number) => void;
  poll: (token: number, signal: AbortSignal) => Promise<T | void>;
}

export interface ResourcePoller<T> {
  invalidate(): void;
  setVisible(visible: boolean): Promise<void>;
  tick(): Promise<void>;
}

export function createResourcePoller<T>(options: ResourcePollerOptions<T>): ResourcePoller<T> {
  let visible = options.isVisible();
  let latestToken = 0;
  let active: { token: number; controller: AbortController } | null = null;
  let refreshWhenVisible = false;

  const tick = async () => {
    if (!visible || active) return;
    const token = ++latestToken;
    const controller = new AbortController();
    active = { token, controller };
    try {
      const value = await options.poll(token, controller.signal);
      if (token === latestToken && value !== undefined) options.apply?.(value);
    } catch (error) {
      if (token === latestToken && !controller.signal.aborted) {
        if (options.onError) options.onError(error, token);
        else throw error;
      }
    } finally {
      if (active?.token === token) active = null;
      if (refreshWhenVisible && visible) {
        refreshWhenVisible = false;
        void tick();
      }
    }
  };

  return {
    invalidate() {
      latestToken += 1;
      refreshWhenVisible = false;
      active?.controller.abort();
    },
    async setVisible(nextVisible) {
      const changed = visible !== nextVisible;
      visible = nextVisible;
      if (changed && !visible) {
        latestToken += 1;
        refreshWhenVisible = false;
        active?.controller.abort();
      }
      if (changed && visible) {
        if (active) refreshWhenVisible = true;
        else await tick();
      }
    },
    tick,
  };
}

export function useResourcePoller<T>(
  poll: (token: number, signal: AbortSignal) => Promise<T | void>,
  apply: (value: T) => void,
  intervalMs: number,
  enabled: boolean,
  resourceKey: string,
  onError: (error: unknown) => void,
  workspace: string,
  pollImmediately = true,
  merge?: ResourcePollMerge<T>,
): ResourcePollState<T> {
  const pollRef = useRef(poll);
  const applyRef = useRef(apply);
  const onErrorRef = useRef(onError);
  const mergeRef = useRef(merge);
  const pollerRef = useRef<ResourcePoller<T> | null>(null);
  const pollingState = useWorkspacePollingState(workspace);
  const scopedResourceKey = resourceCacheKey(pollingState.cacheScope, resourceKey);
  const subscribe = useMemo(() => (listener: () => void) => subscribeResource(scopedResourceKey, listener), [scopedResourceKey]);
  const getSnapshot = useMemo(() => () => readResourceState<T>(scopedResourceKey), [scopedResourceKey]);
  const setData = useMemo(() => (value: T) => {
    publishResourceState(scopedResourceKey, {
      data: value,
      hasResolved: true,
      status: "ready",
      updatedAt: Date.now(),
    });
  }, [scopedResourceKey]);
  const refresh = useMemo(() => async () => {
    await pollerRef.current?.tick();
  }, []);
  const cachedState = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  pollRef.current = poll;
  applyRef.current = apply;
  onErrorRef.current = onError;
  mergeRef.current = merge;

  useClientLayoutEffect(() => {
    if (!isWorkspacePollingAllowed(
      pollingState.activeWorkspace,
      workspace,
      pollingState.isVisible && document.visibilityState === "visible",
      enabled,
    )) return;
    const cached = readResourceState<T>(scopedResourceKey);
    if (cached.hasResolved && cached.data !== undefined) {
      applyRef.current(cached.data);
    }
    updateResourceStatus(scopedResourceKey, "loading");
    let failureNotified = false;
    const poller = createResourcePoller<T>({
      apply: (value) => {
        const previous = readResourceState<T>(scopedResourceKey);
        const next = mergeRef.current && previous.hasResolved
          ? mergeRef.current(previous.data, value)
          : value;
        applyRef.current(next);
        publishResourceState(scopedResourceKey, {
          data: next,
          hasResolved: true,
          status: "ready",
          updatedAt: Date.now(),
        });
      },
      isVisible: () => true,
      onError: (error) => {
        updateResourceStatus(scopedResourceKey, "error", error);
        if (failureNotified) return;
        failureNotified = true;
        onErrorRef.current(error);
      },
      poll: async (token, signal) => {
        if (readResourceState(scopedResourceKey).status !== "loading") {
          updateResourceStatus(scopedResourceKey, "loading");
        }
        const previous = readResourceState(scopedResourceKey);
        const value = await pollRef.current(token, signal);
        failureNotified = false;
        if (value === undefined) {
          // A no-update response keeps the last verified data without leaving
          // the shared resource stuck in its loading state.
          updateResourceStatus(
            scopedResourceKey,
            previous.hasResolved ? "ready" : "idle",
            previous.hasResolved ? undefined : previous.error,
          );
        }
        return value;
      },
    });
    pollerRef.current = poller;
    if (pollImmediately) void poller.tick();
    const timer = intervalMs > 0
      ? window.setInterval(() => void poller.tick(), intervalMs)
      : null;
    return () => {
      if (pollerRef.current === poller) pollerRef.current = null;
      void poller.setVisible(false);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [
    enabled,
    intervalMs,
    pollingState.activeWorkspace,
    pollingState.isActive,
    pollingState.isVisible,
    pollImmediately,
    resourceKey,
    scopedResourceKey,
    workspace,
  ]);

  const isPolling = isWorkspacePollingAllowed(
    pollingState.activeWorkspace,
    workspace,
    pollingState.isVisible,
    enabled,
  );
  return {
    ...cachedState,
    isInitialLoading: isPolling
      && pollImmediately
      && !cachedState.hasResolved,
    isRefreshing: cachedState.hasResolved && cachedState.status === "loading",
    refresh,
    setData,
  };
}
