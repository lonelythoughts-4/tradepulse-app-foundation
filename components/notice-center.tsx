"use client";

import { useEffect, useRef, useState } from "react";
import { AccessibleDialog } from "./accessible-dialog";
import { DeskLocalized } from "./desk-language";
import { customerNotice, logDeskFailure } from "../lib/desk-api";

export type WebNotice = { id: string; title: string; body: string; kind?: string; created_at?: number };
export type NoticeProjection = { notices: WebNotice[]; unread_count: number };

const MAX_VISIBLE_NOTICES = 12;

function normalizeNotices(items: WebNotice[]): WebNotice[] {
  const unique = new Map<string, WebNotice>();
  for (const item of items) {
    const normalized = {
      ...item,
      title: customerNotice(item.title, "TradeMemo update"),
      body: customerNotice(item.body, "Your account has a new update."),
    };
    const prior = unique.get(normalized.id);
    if (!prior || Number(normalized.created_at || 0) >= Number(prior.created_at || 0)) {
      unique.set(normalized.id, normalized);
    }
  }
  return [...unique.values()];
}

function normalizeProjection(value: NoticeProjection | WebNotice[]): NoticeProjection {
  if (Array.isArray(value)) {
    const notices = normalizeNotices(value).slice(0, MAX_VISIBLE_NOTICES);
    return { notices, unread_count: notices.length };
  }
  const notices = normalizeNotices(Array.isArray(value?.notices) ? value.notices : []).slice(0, MAX_VISIBLE_NOTICES);
  return {
    notices,
    unread_count: Math.max(0, Number(value?.unread_count ?? notices.length)),
  };
}

function sortNotices(items: WebNotice[]): WebNotice[] {
  return [...items].sort((left, right) => (
    Number(right.created_at || 0) - Number(left.created_at || 0)
    || right.id.localeCompare(left.id)
  ));
}

export function useNoticeCenter(
  scope: string,
  initial: NoticeProjection,
  load: (signal?: AbortSignal) => Promise<NoticeProjection>,
  persistRead?: (ids: string[], markAll?: boolean) => Promise<void>,
) {
  const [open, setOpen] = useState(false);
  const [projection, setProjection] = useState<NoticeProjection>({ notices: [], unread_count: 0 });
  const [selectedNotice, setSelectedNotice] = useState<WebNotice | null>(null);
  const loadRef = useRef(load);
  const initialRef = useRef(initial);
  const persistReadRef = useRef(persistRead);
  const refreshRef = useRef<() => void>(() => {});
  const projectionRevisionRef = useRef(0);
  const acknowledgedRef = useRef(new Set<string>());
  const pendingRef = useRef(new Map<string, WebNotice>());
  const awaitingMarkAllRefreshRef = useRef(false);
  loadRef.current = load;
  initialRef.current = initial;
  persistReadRef.current = persistRead;

  const applyProjection = (value: NoticeProjection, authoritative = false) => {
    if (awaitingMarkAllRefreshRef.current && !authoritative) return;
    if (authoritative) awaitingMarkAllRefreshRef.current = false;
    const next = normalizeProjection(value);
    const acknowledged = acknowledgedRef.current;
    const notices = next.notices.filter((item) => !acknowledged.has(item.id));
    const acknowledgedFromResponse = next.notices.filter((item) => acknowledged.has(item.id)).length;
    setProjection({
      notices,
      unread_count: Math.max(0, next.unread_count - acknowledgedFromResponse),
    });
  };

  useEffect(() => {
    projectionRevisionRef.current += 1;
    setOpen(false);
    setSelectedNotice(null);
    acknowledgedRef.current = new Set();
    pendingRef.current = new Map();
    awaitingMarkAllRefreshRef.current = false;
    applyProjection(initialRef.current);
    if (!scope) return;
    let cancelled = false;
    let inFlight = false;
    let refreshQueued = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (inFlight) {
        refreshQueued = true;
        return;
      }
      inFlight = true;
      const requestRevision = projectionRevisionRef.current;
      try {
        const next = await loadRef.current(controller.signal);
        if (cancelled || requestRevision !== projectionRevisionRef.current) return;
        applyProjection(next, true);
      } catch (error) {
        if (!cancelled && !controller.signal.aborted) logDeskFailure("notifications.refresh", error);
      } finally {
        inFlight = false;
        if (refreshQueued && !cancelled) {
          refreshQueued = false;
          void refresh();
        }
      }
    };
    refreshRef.current = () => { void refresh(); };
    // Import the former browser-only acknowledgements once. They are not used
    // to hide anything locally; the server confirms them, then becomes the
    // only read-state authority for every later projection.
    const migrateLegacyReadState = async () => {
      if (typeof window === "undefined" || !persistReadRef.current) return;
      const storageKey = `tradepulse.notice-read:${scope}`;
      let legacyIds: string[] = [];
      try {
        const saved = JSON.parse(window.localStorage.getItem(storageKey) || "[]");
        if (Array.isArray(saved)) legacyIds = [...new Set(saved.filter((id): id is string => typeof id === "string" && id.trim().length > 0))];
      } catch { return; }
      if (!legacyIds.length) return;
      try {
        for (let index = 0; index < legacyIds.length; index += 50) {
          await persistReadRef.current(legacyIds.slice(index, index + 50));
        }
        window.localStorage.removeItem(storageKey);
        if (!cancelled) refreshRef.current();
      } catch (error) {
        logDeskFailure("notifications.legacy-read-state-migration", error);
      }
    };
    void migrateLegacyReadState();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(() => void refresh(), 15_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      refreshRef.current = () => {};
    };
  }, [scope]);

  useEffect(() => {
    if (!scope) return;
    projectionRevisionRef.current += 1;
    applyProjection(initial);
  }, [initial, scope]);

  const restoreNotice = (item: WebNotice) => {
    acknowledgedRef.current.delete(item.id);
    pendingRef.current.delete(item.id);
    setProjection((current) => ({
      notices: sortNotices([...current.notices, item]).slice(0, MAX_VISIBLE_NOTICES),
      unread_count: current.unread_count + 1,
    }));
  };

  const persistAcknowledgement = (ids: string[], markAll = false) => {
    if (!persistRead || !ids.length) return;
    void persistRead(ids, markAll).then(() => {
      ids.forEach((id) => pendingRef.current.delete(id));
    }).catch((error) => {
      ids.forEach((id) => {
        const item = pendingRef.current.get(id);
        if (item) restoreNotice(item);
      });
      logDeskFailure("notifications.mark-read", error);
    });
  };

  const markRead = (id: string) => {
    if (!scope) return;
    const item = projection.notices.find((notice) => notice.id === id);
    if (!item || acknowledgedRef.current.has(id)) return;
    acknowledgedRef.current.add(id);
    pendingRef.current.set(id, item);
    setProjection((current) => ({
      notices: current.notices.filter((notice) => notice.id !== id),
      unread_count: Math.max(0, current.unread_count - 1),
    }));
    persistAcknowledgement([id]);
  };

  const openDetail = (item: WebNotice) => {
    setSelectedNotice(item);
    markRead(item.id);
  };

  const markAllRead = () => {
    if (!scope || !projection.notices.length || !persistRead) return;
    const previous = projection;
    const items = [...projection.notices];
    const ids = items.map((item) => item.id);
    ids.forEach((id, index) => {
      acknowledgedRef.current.add(id);
      pendingRef.current.set(id, items[index]);
    });
    setProjection((current) => ({ notices: [], unread_count: 0 }));
    setSelectedNotice(null);
    awaitingMarkAllRefreshRef.current = true;
    void persistRead(ids, true).then(() => {
      pendingRef.current.clear();
      refreshRef.current();
    }).catch((error) => {
      awaitingMarkAllRefreshRef.current = false;
      ids.forEach((id) => acknowledgedRef.current.delete(id));
      pendingRef.current.clear();
      setProjection(previous);
      logDeskFailure("notifications.mark-all-read", error);
      refreshRef.current();
    });
  };

  const openNotices = () => {
    setOpen(true);
    refreshRef.current();
  };

  return {
    open,
    setOpen,
    openNotices,
    notices: projection.notices,
    unread: projection.unread_count,
    markRead,
    markAllRead,
    openDetail,
    selectedNotice,
    closeDetail: () => setSelectedNotice(null),
  };
}

export function NoticeCenter({ center, onPreferences }: {
  center: ReturnType<typeof useNoticeCenter>; onPreferences: () => void;
}) {
  if (!center.open) return null;
  const visibleNotices = center.notices.slice(0, MAX_VISIBLE_NOTICES);
  const stamp = (item: WebNotice) => item.created_at
    ? new Date(item.created_at * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "";
  const closeNotifications = () => {
    center.closeDetail();
    center.setOpen(false);
  };
  const closeDetailOrNotifications = center.selectedNotice
    ? center.closeDetail
    : closeNotifications;
  return <DeskLocalized><AccessibleDialog className="notification-modal" label="Notifications" onClose={closeNotifications}>
    {center.selectedNotice ? <div className="notification-detail">
      <button type="button" className="text-action notification-detail-back" onClick={center.closeDetail}>Back to notifications</button>
      <span className="eyebrow">UPDATE</span>
      <h2>{center.selectedNotice.title}</h2>
      <p>{center.selectedNotice.body}</p>
      {stamp(center.selectedNotice) ? <small>{stamp(center.selectedNotice)}</small> : null}
    </div> : <>
      <div className="notification-dialog">
        <div className="notification-heading">
          <div><span className="eyebrow">Updates</span><h2>Notifications</h2><p>{center.unread ? `${center.unread} unread` : "You're all caught up"}</p></div>
          {center.unread ? <button type="button" className="text-action notification-mark-all" onClick={center.markAllRead}>Mark all read</button> : null}
        </div>
        <div className="notification-list">
          {visibleNotices.length ? visibleNotices.map((item) => (
            <button type="button" className="notification-item" key={item.id} onClick={() => center.openDetail(item)} aria-label={`Open ${item.title}`}>
              <span className={`notification-dot notification-dot-${item.kind || "info"}`} aria-hidden="true" />
              <span className="notification-copy"><strong>{item.title}</strong><small>Open update{stamp(item) ? ` · ${stamp(item)}` : ""}</small></span>
            </button>
          )) : <p className="notification-empty">No recent notifications.</p>}
        </div>
      </div>
      <button type="button" className="ghost-action" onClick={onPreferences}>Telegram notification preferences</button>
    </>}
    <button type="button" className="ghost-action" onClick={closeDetailOrNotifications}>{center.selectedNotice ? "Back to notifications" : "Close"}</button>
  </AccessibleDialog></DeskLocalized>;
}
