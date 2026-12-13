"use client";

import { useEffect, useRef, useState } from "react";
import { AccessibleDialog } from "./accessible-dialog";
import { DeskLocalized } from "./desk-language";
import { customerNotice, logDeskFailure } from "../lib/desk-api";

export type WebNotice = { id: string; title: string; body: string; kind?: string; created_at?: number; read?: boolean };

function normalizeNotices(items: WebNotice[]): WebNotice[] {
  return items.map((item) => ({
    ...item,
    title: customerNotice(item.title, "TradeMemo update"),
    body: customerNotice(item.body, "Your account has a new update."),
  }));
}

export function useNoticeCenter(scope: string, initial: WebNotice[], load: (signal?: AbortSignal) => Promise<WebNotice[]>, persistRead?: (id: string) => Promise<void>) {
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<WebNotice[]>([]);
  const [read, setRead] = useState<string[]>([]);
  const loadRef = useRef(load);
  const initialRef = useRef(initial);
  const refreshRef = useRef<() => void>(() => {});
  const projectionRevisionRef = useRef(0);
  loadRef.current = load;
  initialRef.current = initial;
  useEffect(() => {
    projectionRevisionRef.current += 1;
    setOpen(false);
    const scopedInitial = normalizeNotices(initialRef.current);
    setNotices(scopedInitial);
    let saved: string[] = [];
    try {
      const value: unknown = JSON.parse(localStorage.getItem(`tradepulse.notice-read:${scope}`) || "[]");
      if (Array.isArray(value)) saved = value.filter((id): id is string => typeof id === "string");
    } catch { /* Read state remains available for this session. */ }
    setRead([...new Set([...saved, ...scopedInitial.filter((item) => item.read).map((item) => item.id)])]);
    if (!scope) return;
    let cancelled = false;
    let inFlight = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (cancelled || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      const requestRevision = projectionRevisionRef.current;
      try {
        const next = await loadRef.current(controller.signal);
        if (cancelled || requestRevision !== projectionRevisionRef.current) return;
        const normalized = normalizeNotices(next);
        setNotices(normalized);
        setRead((current) => [...new Set([...current, ...normalized.filter((item) => item.read).map((item) => item.id)])].slice(-500));
      } catch (error) {
        if (!cancelled && !controller.signal.aborted) logDeskFailure("notifications.refresh", error);
      } finally { inFlight = false; }
    };
    refreshRef.current = () => { void refresh(); };
    // The full dashboard response already contains the initial notices.
    return () => {
      cancelled = true;
      controller.abort();
      refreshRef.current = () => {};
    };
  }, [scope]);
  useEffect(() => {
    if (!scope || !initial.length) return;
    projectionRevisionRef.current += 1;
    const next = normalizeNotices(initial);
    setNotices(next);
    setRead((current) => [...new Set([...current, ...next.filter((item) => item.read).map((item) => item.id)])].slice(-500));
  }, [initial, scope]);
  const markRead = (id: string) => {
    if (!scope) return;
    setRead((current) => {
      if (current.includes(id)) return current;
      const next = [...current, id].slice(-500);
      try { localStorage.setItem(`tradepulse.notice-read:${scope}`, JSON.stringify(next)); }
      catch { /* The current session can still show notices without browser storage. */ }
      return next;
    });
    if (persistRead) void persistRead(id).catch((error) => logDeskFailure("notifications.mark-read", error));
  };
  const openNotices = () => {
    setOpen(true);
    refreshRef.current();
  };
  return { open, setOpen, openNotices, notices,
    read, markRead, unread: notices.filter((item) => !read.includes(item.id)).length };
}

export function NoticeCenter({ center, onPreferences }: {
  center: ReturnType<typeof useNoticeCenter>; onPreferences: () => void;
}) {
  if (!center.open) return null;
  const unreadNotices = center.notices.filter((item) => !center.read.includes(item.id));
  // The drawer is an actionable inbox, not an activity archive. Once an item
  // is read locally or acknowledged by the server, remove it from the active
  // list so old settlements cannot crowd out current alerts.
  const visibleNotices = center.notices.filter((item) => !center.read.includes(item.id)).slice(0, 12);
  const markAllRead = () => center.notices.forEach((item) => center.markRead(item.id));
  return <DeskLocalized><AccessibleDialog className="notification-modal" label="Notifications" onClose={() => center.setOpen(false)}>
    <div className="notification-dialog">
      <div className="notification-heading">
        <div><span className="eyebrow">Updates</span><h2>Notifications</h2><p>{unreadNotices.length ? `${unreadNotices.length} unread` : "You're all caught up"}</p></div>
        {unreadNotices.length ? <button type="button" className="text-action notification-mark-all" onClick={markAllRead}>Mark all read</button> : null}
      </div>
      <div className="notification-list">
        {visibleNotices.length ? visibleNotices.map((item) => {
          const isRead = center.read.includes(item.id);
          const stamp = item.created_at ? new Date(item.created_at * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
          return <button type="button" className={`notification-item ${isRead ? "is-read" : ""}`} key={item.id} onClick={() => center.markRead(item.id)}>
          <span className={`notification-dot notification-dot-${item.kind || "info"}`} aria-hidden="true" />
          <span className="notification-copy"><strong>{item.title}</strong><span className="notification-body">{item.body}</span><small>{isRead ? "Read" : "Mark as read"}{stamp ? ` · ${stamp}` : ""}</small></span>
        </button>;
        }) : <p className="notification-empty">No recent notifications.</p>}
      </div>
    </div>
    <button type="button" className="ghost-action" onClick={onPreferences}>Telegram notification preferences</button>
    <button type="button" className="ghost-action" onClick={() => center.setOpen(false)}>Close</button>
  </AccessibleDialog></DeskLocalized>;
}
