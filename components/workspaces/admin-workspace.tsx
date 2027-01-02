"use client";

import { Children, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import { DeskLocalized } from "../desk-language";
import { GradientPanel, Send, ShieldCheck, X } from "./shared-ui";
import { customerNotice, customerSafeMessage, DeskApiError, logDeskFailure } from "../../lib/desk-api";
import { fundingFeedback, type FundingOutcome } from "../../lib/admin-funding-feedback";
import { getIdempotencyKeyForPayload } from "../../lib/idempotency-key";
import { useResourcePoller } from "./use-resource-poller";
import { TelegramAuthPageV2 } from "../auth-entry-v2";
import type { DeskTheme } from "../../lib/theme-preference";
import previewStyles from "./handoff-preview.module.css";

const AUTOUSER_DISPLAY_TIMEZONE = "Africa/Lagos";
const AUTOUSER_INPUT_TIMEZONE = "Africa/Lagos";
const ADMIN_LIST_PAGE_SIZE = 10;

function AdminScrollableList({
  label,
  children,
  emptyMessage,
  className = "",
}: {
  label: string;
  children: ReactNode;
  emptyMessage?: string;
  className?: string;
}) {
  const rows = Children.toArray(children);
  const [page, setPage] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const pageCount = Math.max(1, Math.ceil(rows.length / ADMIN_LIST_PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount - 1);
  const firstRow = visiblePage * ADMIN_LIST_PAGE_SIZE;

  useEffect(() => {
    setPage((current) => Math.min(current, pageCount - 1));
  }, [pageCount]);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [visiblePage]);

  return (
    <>
      <div
        ref={listRef}
        className={`admin-list-scroll${className ? ` ${className}` : ""}`}
        role="region"
        tabIndex={0}
        aria-label={label}
      >
        {rows.length
          ? rows.slice(firstRow, firstRow + ADMIN_LIST_PAGE_SIZE)
          : emptyMessage && <p role="status">{emptyMessage}</p>}
      </div>
      {rows.length > ADMIN_LIST_PAGE_SIZE && (
        <nav className="admin-list-pagination" aria-label={`${label} pagination`}>
          <span aria-live="polite" aria-atomic="true">
            Showing {firstRow + 1}–{Math.min(firstRow + ADMIN_LIST_PAGE_SIZE, rows.length)} of {rows.length}
          </span>
          <div>
            <button
              className="small-action"
              type="button"
              disabled={visiblePage === 0}
              onClick={() => setPage(visiblePage - 1)}
              aria-label={`Previous ${label} page`}
            >
              Previous
            </button>
            <button
              className="small-action"
              type="button"
              disabled={visiblePage >= pageCount - 1}
              onClick={() => setPage(visiblePage + 1)}
              aria-label={`Next ${label} page`}
            >
              Next
            </button>
          </div>
        </nav>
      )}
    </>
  );
}

function money(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Number(value || 0));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isAdminReadStatus(value: unknown): value is { state: "fresh" | "stale" | "unavailable"; updated_at: number | null } {
  return isRecord(value)
    && (value.state === "fresh" || value.state === "stale" || value.state === "unavailable")
    && (value.updated_at === null || isFiniteNumber(value.updated_at));
}

function isInvestorDirectoryRow(value: unknown): value is InvestorDirectoryRow {
  if (!isRecord(value) || !isRecord(value.balance)) return false;
  return Number.isSafeInteger(value.user_id)
    && typeof value.name === "string"
    && typeof value.username === "string"
    && isFiniteNumber(value.balance.available_usd)
    && isFiniteNumber(value.balance.locked_usd)
    && isFiniteNumber(value.balance.equity_usd)
    && isFiniteNumber(value.total_deposited_usd)
    && Number.isSafeInteger(value.deposit_count)
    && Number.isSafeInteger(value.withdrawal_count);
}

function isInvestorProfile(value: unknown): value is InvestorProfile {
  return isRecord(value)
    && Array.isArray(value.deposits)
    && value.deposits.every((item: unknown) => isRecord(item)
      && Number.isSafeInteger(item.id)
      && isFiniteNumber(item.amount_usd)
      && typeof item.status === "string"
      && isFiniteNumber(item.created_at))
    && Array.isArray(value.withdrawals)
    && value.withdrawals.every((item: unknown) => isRecord(item)
      && typeof item.id === "string"
      && isFiniteNumber(item.amount_usd)
      && typeof item.status === "string"
      && isFiniteNumber(item.created_at))
    && isInvestorDirectoryRow(value);
}

function isFundingActivityItem(value: unknown): value is FundingActivityItem {
  return isRecord(value)
    && typeof value.id === "string"
    && (value.kind === "deposit" || value.kind === "withdrawal")
    && Number.isSafeInteger(value.user_id)
    && typeof value.name === "string"
    && typeof value.username === "string"
    && isFiniteNumber(value.amount_usd)
    && typeof value.asset === "string"
    && typeof value.chain === "string"
    && typeof value.status === "string"
    && isFiniteNumber(value.created_at);
}

function fundingActivityTime(timestamp: number) {
  const date = new Date(Number(timestamp) * 1000);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  return date.toLocaleString(undefined, {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function parseAutoUserAmount(value: string) {
  const normalized = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount >= 0.01 && amount <= 100_000 ? amount : null;
}

type AutouserScheduleItem = {
  id: string;
  run_id: string;
  source: "event" | "action";
  kind: string;
  status: string;
  scheduled_at: number;
  local_time: string;
  operator_date: string;
  operator_time: string;
  amount_usd: number | null;
  amount_label: string;
  detail: string;
  editable: boolean;
};

type AutouserSchedule = {
  date: string;
  timezone: string;
  operator_timezone: string;
  items: AutouserScheduleItem[];
};

type InvestorDirectoryRow = {
  user_id: number;
  name: string;
  username: string;
  balance: { available_usd: number; locked_usd: number; equity_usd: number };
  total_deposited_usd: number;
  deposit_count: number;
  withdrawal_count: number;
};

type InvestorProfile = InvestorDirectoryRow & {
  deposits: Array<{ id: number; asset?: string; chain?: string; amount_usd: number; status: string; created_at: number }>;
  withdrawals: Array<{ id: string; asset?: string; chain?: string; amount_usd: number; status: string; created_at: number; updated_at?: number }>;
};

type FundingActivityItem = {
  id: string;
  kind: "deposit" | "withdrawal";
  user_id: number;
  name: string;
  username: string;
  amount_usd: number;
  asset: string;
  chain: string;
  status: string;
  created_at: number;
};

type FundingActivityCursor = {
  created_at: number;
  kind: "deposit" | "withdrawal";
  id: string;
};

type DailyRollTargetSettings = {
  target_percent: number;
  allocation_threshold_usd: number;
  min_percent: number;
  max_percent: number;
};

function autouserScheduleLabel(item: AutouserScheduleItem) {
  const labels: Record<string, string> = {
    deposit: "Simulated Testnet deposit",
    withdrawal: "Simulated Testnet withdrawal",
    topup: "Simulated Testnet top-up",
    flashback_start: "Flashback Direction entry",
    flashback_reveal: "Flashback Direction reveal",
  };
  return labels[item.kind] || item.kind.replace(/_/g, " ");
}

export type AdminOverview = {
  environment: string;
  stale?: boolean;
  flashback_customer_net_losses_usd?: number;
  members: Array<{
    user_id: number;
    first_name?: string;
    username?: string;
    new_user_alerts_enabled?: number | boolean;
    new_user_alerts_mute_reason?: string;
  }>;
  engine: Array<{
    event_key: string;
    bot_name: string;
    net_realized: number;
    status: string;
  }>;
  settings: Array<{ key: string; value: string }>;
  withdrawals: Array<{
    id: string;
    user_id: number;
    amount_usd: number;
    asset: string;
    chain: string;
    address?: string;
    status: string;
  }>;
  recovery_cases: Array<{
    id: string;
    status: string;
    asset: string;
    network: string;
    user_id: number;
  }>;
  tickets: Array<{
    id: string;
    user_id: number;
    topic?: string;
    body: string;
    status: string;
    username?: string;
    first_name?: string;
    updated_at?: number;
  }>;
  sweep_queue: Array<{
    id: string;
    asset: string;
    chain: string;
    status: string;
  }>;
  deposit_detections?: Array<{
    id: string;
    asset: string;
    chain: string;
    status: string;
  }>;
  chains: Array<{ id: string; name: string; watcher_ready: boolean }>;
  autousers: {
    totals: { total_events?: number; scheduled_events?: number; completed_events?: number; blocked_events?: number; credited_usd?: number; total_actions?: number; scheduled_actions?: number; completed_actions?: number; blocked_actions?: number; completed_flashback_actions?: number; failed_imports?: number };
    runs: Array<{
      id: string;
      status: "scheduled" | "paused" | "cancelled" | "completed";
      import_complete?: number;
      min_amount_usd: number;
      max_amount_usd: number;
      imported_users: number;
      completed_events: number;
      scheduled_events: number;
      blocked_events?: number;
      imported_accounts?: number;
      pending_imports?: number;
      failed_imports?: number;
      next_scheduled_at?: number | null;
      completed_actions?: number;
      scheduled_actions?: number;
      blocked_actions?: number;
      completed_flashback_actions?: number;
      next_action_at?: number | null;
    }>;
    forecast: Array<{ date: string; day?: string; deposits: number; withdrawals?: number; topups?: number; flashbacks?: number; total: number }>;
    issues?: Array<{ issue_type: "event" | "action" | "import"; issue_id: string; run_id: string; kind: string; attempts: number; last_error: string; status: string; user_id: number; created_at: number; retryable: number; issue_count: number }>;
    run_count?: number;
    run_limit?: number;
    run_offset?: number;
    timezone?: string;
  };
  community_cards: {
    config: { group: string; enabled: boolean; stress_test_presentation?: boolean };
    renderer: { ready: boolean; reason: string; version?: string };
    counts: Record<string, number>;
    events: Array<{
      id: string;
      kind: string;
      status: "queued" | "rendering" | "sending" | "sent" | "retry" | "needs_review";
      attempts: number;
      render_error?: string | null;
      telegram_message_id?: number | null;
      created_at: number;
      sent_at?: number | null;
    }>;
  };
  broadcasts: Array<{
    id: string;
    scope: "all" | "user" | "channel" | "group";
    target?: string;
    total_recipients: number;
    sent_count: number;
    failed_count: number;
    status: "queued" | "delivering" | "completed";
    created_at: number;
  }>;
  user_metrics: {
    bot_started: number;
    web_started: number;
    deposits_settled: { count: number; amount_usd: number };
    withdrawals_completed: { count: number; amount_usd: number };
    investors: { users: number; amount_usd: number };
    memecoin: { users: number; amount_usd: number };
    synthetic: { users: number; amount_usd: number };
  } | null;
  user_metrics_status: {
    state: "fresh" | "stale" | "unavailable";
    updated_at: number | null;
    message: string;
  };
  operations_status?: {
    state: "fresh" | "stale" | "unavailable";
    updated_at: number | null;
  };
};

export function AdminWorkspace({
  admin,
  environment,
  request,
  reload,
  onEnvironment,
  onNotice,
  onLiveDeskEnabledChange,
  handoffV2Content,
  handoffV2Theme,
  onHandoffV2ThemeChange,
}: {
  admin: NonNullable<AdminOverview>;
  environment: "mainnet" | "testnet";
  request: (
    path: string,
    options?: RequestInit,
    environment?: "mainnet" | "testnet",
    timeoutMs?: number,
  ) => Promise<any>;
  reload: () => Promise<void>;
  onEnvironment: (environment: "mainnet" | "testnet") => Promise<void>;
  onNotice: (message: string) => void;
  onLiveDeskEnabledChange: (enabled: boolean) => void;
  handoffV2Content: ReactNode;
  handoffV2Theme: DeskTheme;
  onHandoffV2ThemeChange: () => void;
}) {
  const environmentRef = useRef(environment);
  environmentRef.current = environment;
  const [target, setTarget] = useState("");
  const [onboardingTarget, setOnboardingTarget] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const fundingIdempotencyKeys = useRef(new Map<string, string>());
  const fundingFormRevision = useRef(0);
  const [settingKey, setSettingKey] = useState("deposit_min_usd");
  const [settingValue, setSettingValue] = useState("");
  const [depositBonusDraft, setDepositBonusDraft] = useState("0");
  const activeDepositBonus = admin.settings.find((setting) => setting.key === "deposit_bonus_percentage")?.value || "0";
  const configuredWebPaymentProvider = admin.settings.find((setting) => setting.key === "web_payment_provider")?.value === "liamfi" ? "liamfi" : "2328";
  const [webPaymentProviderOverride, setWebPaymentProviderOverride] = useState<"2328" | "liamfi" | null>(null);
  const [webPaymentProviderPendingTarget, setWebPaymentProviderPendingTarget] = useState<"2328" | "liamfi" | null>(null);
  const activeWebPaymentProvider = webPaymentProviderOverride || configuredWebPaymentProvider;
  const [broadcast, setBroadcast] = useState("");
  const [confirm, setConfirm] = useState("");
  const [broadcastScope, setBroadcastScope] = useState<"all" | "user" | "channel" | "group">("all");
  const [broadcastTarget, setBroadcastTarget] = useState("");
  const [broadcastPending, setBroadcastPending] = useState(false);
  const [adminMember, setAdminMember] = useState("");
  const [syntheticConfig, setSyntheticConfig] = useState<Record<string, string>>({});
  const [syntheticConfigLoaded, setSyntheticConfigLoaded] = useState(false);
  const syntheticConfigLoadRef = useRef<(isActive: () => boolean) => Promise<void>>(async () => {});
  const [dailyRollTarget, setDailyRollTarget] = useState<DailyRollTargetSettings | null>(null);
  const [dailyRollTargetDraft, setDailyRollTargetDraft] = useState("2");
  const [pendingAdminActions, setPendingAdminActions] = useState<Record<string, boolean>>({});
  const [pendingRecovery, setPendingRecovery] = useState<string | null>(null);
  const [recoveryReview, setRecoveryReview] = useState<{
    row: AdminOverview["recovery_cases"][number];
    status: "verified" | "treasury_review" | "rejected";
    note: string;
    message: string;
  } | null>(null);
  const [pendingAccountActions, setPendingAccountActions] = useState<Record<"fund" | "onboarding" | "pilot", boolean>>({ fund: false, onboarding: false, pilot: false });
  const accountActionSubmitting = useRef<Record<"fund" | "onboarding" | "pilot", boolean>>({ fund: false, onboarding: false, pilot: false });
  const [fundingOutcome, setFundingOutcome] = useState<FundingOutcome>(null);
  const [autouserFile, setAutouserFile] = useState<File | null>(null);
  const [autouserMinimum, setAutouserMinimum] = useState("");
  const [autouserMaximum, setAutouserMaximum] = useState("");
  const [autouserConfirmed, setAutouserConfirmed] = useState(false);
  const [autouserPending, setAutouserPending] = useState(false);
  const [autouserError, setAutouserError] = useState("");
  const [autouserRunPending, setAutouserRunPending] = useState<Record<string, boolean>>({});
  const [autouserCancelRun, setAutouserCancelRun] = useState<AdminOverview["autousers"]["runs"][number] | null>(null);
  const [autouserPage, setAutouserPage] = useState<AdminOverview["autousers"] | null>(null);
  const [autouserPagePending, setAutouserPagePending] = useState<Record<string, boolean>>({});
  const [autouserScheduleDate, setAutouserScheduleDate] = useState<string | null>(null);
  const [autouserSchedule, setAutouserSchedule] = useState<AutouserSchedule | null>(null);
  const [autouserScheduleLoadPending, setAutouserScheduleLoadPending] = useState<Record<string, boolean>>({});
  const [autouserScheduleLoadError, setAutouserScheduleLoadError] = useState("");
  const [autouserScheduleTimes, setAutouserScheduleTimes] = useState<Record<string, string>>({});
  const [autouserScheduleSavePending, setAutouserScheduleSavePending] = useState<Record<string, boolean>>({});
  const [autouserManualKind, setAutouserManualKind] = useState<"deposit" | "withdrawal" | "topup">("deposit");
  const [autouserManualAmount, setAutouserManualAmount] = useState("");
  const [autouserManualTime, setAutouserManualTime] = useState("12:00");
  const [autouserManualPending, setAutouserManualPending] = useState(false);
  const [autouserManualError, setAutouserManualError] = useState("");
  const autouserScheduleRef = useRef<AutouserSchedule | null>(null);
  const autouserScheduleRefreshRef = useRef<(date: string, force?: boolean) => Promise<void>>(async () => {});
  const autouserScheduleRequest = useRef(0);
  const autouserScheduleLoads = useRef(new Map<string, number>());
  const autouserScheduleSaving = useRef(new Set<string>());
  const autouserScheduleRefreshQueued = useRef(new Set<string>());
  const autouserScheduleForceServerTimes = useRef(new Set<string>());
  const [adminHelpOpen, setAdminHelpOpen] = useState(false);
  const [systemControlsOpen, setSystemControlsOpen] = useState(false);
  const [handoffV2Open, setHandoffV2Open] = useState(false);
  const [investorDirectoryOpen, setInvestorDirectoryOpen] = useState(false);
  const investorDirectoryResource = useResourcePoller<{
    investors: InvestorDirectoryRow[];
    status: { state: "fresh" | "stale" | "unavailable"; updated_at: number | null } | null;
  }>(
    async (_token, signal) => {
      const response = await request("/v1/admin/investors", { signal }, environment, 15_000);
      if (
        !Array.isArray(response.investors)
        || !response.investors.every(isInvestorDirectoryRow)
        || !isAdminReadStatus(response.status)
      ) {
        throw new TypeError("Investor directory response was incomplete.");
      }
      return {
        investors: response.investors,
        status: response.status,
      };
    },
    () => {},
    30_000,
    investorDirectoryOpen,
    `admin-investor-directory:${environment}`,
    (error) => logDeskFailure("admin.investors", error),
    "Admin",
  );
  const syntheticAutoRejectionsResource = useResourcePoller<{
    auto_rejections: Array<{ timestamp: number; user_id: number; signal_id: string; reason: string }>;
  }>(
    async (_token, signal) => {
      const response = await request("/v1/admin/synthetic-auto-rejections", { signal }, environment);
      if (
        !Array.isArray(response.auto_rejections)
        || !response.auto_rejections.every((item: unknown) => isRecord(item)
          && isFiniteNumber(item.timestamp)
          && Number.isSafeInteger(item.user_id)
          && typeof item.signal_id === "string"
          && typeof item.reason === "string")
      ) {
        throw new TypeError("Synthetic Auto rejection response was incomplete.");
      }
      return { auto_rejections: response.auto_rejections };
    },
    () => {},
    30_000,
    systemControlsOpen,
    `admin-synthetic-auto-rejections:${environment}`,
    (error) => logDeskFailure("admin.synthetic-rejections", error),
    "Admin",
  );
  const syntheticAutoRejections = syntheticAutoRejectionsResource.data?.auto_rejections ?? [];
  const syntheticAutoRejectionsLoaded = syntheticAutoRejectionsResource.hasResolved;
  const investorDirectory = investorDirectoryResource.data?.investors ?? null;
  const investorDirectoryStatus = investorDirectoryResource.data?.status ?? null;
  const investorDirectoryPending = investorDirectoryResource.isInitialLoading;
  const investorDirectoryReadFailed = investorDirectoryResource.status === "error";
  const [investorFilter, setInvestorFilter] = useState("");
  const [investorProfile, setInvestorProfile] = useState<InvestorProfile | null>(null);
  const [investorProfileEnvironment, setInvestorProfileEnvironment] = useState<string | null>(null);
  const [investorProfileStatus, setInvestorProfileStatus] = useState<{ state: "fresh" | "stale" | "unavailable"; updated_at: number | null } | null>(null);
  const [investorProfilePending, setInvestorProfilePending] = useState(false);
  const [investorProfileReady, setInvestorProfileReady] = useState(false);
  const investorProfileRequest = useRef(0);
  const [fundingActivity, setFundingActivity] = useState<FundingActivityItem[]>([]);
  const [fundingActivityStatus, setFundingActivityStatus] = useState<{ state: "fresh" | "stale"; updated_at: number } | null>(null);
  const [fundingActivityHasMore, setFundingActivityHasMore] = useState(false);
  const [fundingActivityNextCursor, setFundingActivityNextCursor] = useState<FundingActivityCursor | null>(null);
  const [fundingActivityReadFailed, setFundingActivityReadFailed] = useState(false);
  const [fundingActivityErrorEnvironment, setFundingActivityErrorEnvironment] = useState<string | null>(null);
  const [fundingActivityDataEnvironment, setFundingActivityDataEnvironment] = useState<string | null>(null);
  const [fundingActivityPending, setFundingActivityPending] = useState({ refresh: false, older: false });
  const [fundingActivityOpen, setFundingActivityOpen] = useState(false);
  const fundingActivityRequestId = useRef(0);
  const fundingActivitySubmitting = useRef({ refresh: false, older: false });
  const fundingActivityLoadRef = useRef<(mode: "refresh" | "older") => Promise<void>>(async () => {});
  const [adminTicket, setAdminTicket] = useState<(AdminOverview["tickets"][number] & { messages?: Array<{ id: number; author_role: "user" | "admin"; body: string; created_at: number }> }) | null>(null);
  const [adminTicketReadFailed, setAdminTicketReadFailed] = useState(false);
  const [adminTicketReply, setAdminTicketReply] = useState("");
  const [ticketStatusOverrides, setTicketStatusOverrides] = useState<Record<string, string>>({});
  const ticketStatusQueues = useRef(new Map<string, Promise<void>>());
  const ticketStatusVersions = useRef(new Map<string, number>());
  const ticketStatusPending = useRef(new Set<string>());
  const adminTicketRequest = useRef(0);
  const adminReconcileRunning = useRef(false);
  const adminReconcileQueued = useRef(false);
  const fundingFieldId = useId();
  const autouserFileId = useId();
  const autouserMinimumId = useId();
  const autouserMaximumId = useId();
  const autouserErrorId = useId();
  const autouserFileRef = useRef<HTMLInputElement>(null);
  const [withdrawalReview, setWithdrawalReview] = useState<{
    row: AdminOverview["withdrawals"][number];
    action: "approve" | "reject" | "mark_paid";
    environment: "mainnet" | "testnet";
  } | null>(null);
  const [withdrawalPendingKey, setWithdrawalPendingKey] = useState<string | null>(null);
  const withdrawalSubmitting = useRef(false);
  const [withdrawalError, setWithdrawalError] = useState("");
  const scheduleReconcile = () => {
    if (adminReconcileRunning.current) {
      adminReconcileQueued.current = true;
      return;
    }
    adminReconcileRunning.current = true;
    void (async () => {
      do {
        adminReconcileQueued.current = false;
        try {
          await reload();
        } catch {
          onNotice("");
        }
      } while (adminReconcileQueued.current);
      adminReconcileRunning.current = false;
    })();
  };
  useEffect(() => {
    setAutouserPage(null);
  }, [admin.autousers]);
  useEffect(() => {
    setTicketStatusOverrides((current) => {
      let changed = false;
      const next = { ...current };
      for (const ticket of admin.tickets) {
        if (next[ticket.id] === ticket.status) {
          delete next[ticket.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [admin.tickets]);
  useEffect(() => {
    setTicketStatusOverrides({});
  }, [environment]);
  useEffect(() => {
    setWithdrawalReview(null);
    setWithdrawalError("");
    setInvestorFilter("");
    investorProfileRequest.current += 1;
    setInvestorProfile(null);
    setInvestorProfileEnvironment(null);
    setInvestorProfileStatus(null);
    setInvestorProfileReady(false);
    setInvestorProfilePending(false);
  }, [environment]);
  useEffect(() => {
    setDepositBonusDraft(activeDepositBonus);
  }, [activeDepositBonus]);
  useEffect(() => {
    if (webPaymentProviderOverride === configuredWebPaymentProvider) {
      setWebPaymentProviderOverride(null);
    }
  }, [configuredWebPaymentProvider, webPaymentProviderOverride]);
  const reviewWithdrawal = (row: AdminOverview["withdrawals"][number], action: "approve" | "reject" | "mark_paid") => {
    if (withdrawalSubmitting.current) return;
    setWithdrawalError("");
    setWithdrawalReview({ row: { ...row }, action, environment });
  };
  const reviewedWithdrawal = withdrawalReview && admin.withdrawals.find((row) => row.id === withdrawalReview.row.id);
  const canReviewWithdrawal = (status: string, action: "approve" | "reject" | "mark_paid") =>
    action === "approve"
      ? status === "pending_admin_release" || status === "failed_manual_review"
      : action === "reject"
        ? status === "pending_admin_release" || status === "approved"
        : environment === "mainnet" && (
            status === "pending_admin_release" ||
            status === "approved" ||
            status === "failed_manual_review"
          );
  const withdrawalReviewCurrent = Boolean(withdrawalReview && reviewedWithdrawal &&
    withdrawalReview.environment === environment && canReviewWithdrawal(reviewedWithdrawal.status, withdrawalReview.action) &&
    (["user_id", "amount_usd", "asset", "chain", "address"] as const).every((key) => reviewedWithdrawal[key] === withdrawalReview.row[key]));
  const confirmWithdrawalReview = async () => {
    if (!withdrawalReview || withdrawalSubmitting.current || !withdrawalReviewCurrent ||
      (withdrawalReview.action === "approve" && !withdrawalReview.row.address?.trim())) return;
    withdrawalSubmitting.current = true;
    setWithdrawalPendingKey(`${withdrawalReview.row.id}:${withdrawalReview.action}`);
    setWithdrawalError("");
    try {
      await request(`/v1/admin/withdrawals/${withdrawalReview.row.id}`, {
        method: "POST",
        body: JSON.stringify({ action: withdrawalReview.action }),
      }, environment);
      onNotice(
        withdrawalReview.action === "approve"
          ? "Withdrawal accepted. The automatic payout will send its card after network confirmation."
          : withdrawalReview.action === "reject"
            ? "Withdrawal rejected."
            : "Withdrawal marked paid; the card was queued if community cards are enabled.",
      );
      setWithdrawalReview(null);
      scheduleReconcile();
    } catch (error) {
      logDeskFailure("admin.withdrawal-review", error);
      setWithdrawalError(
        error instanceof DeskApiError && customerSafeMessage(error.responseMessage)
          ? customerSafeMessage(error.responseMessage)
          : "The withdrawal could not be updated. Check its current status before trying again.",
      );
      scheduleReconcile();
    } finally {
      withdrawalSubmitting.current = false;
      setWithdrawalPendingKey(null);
    }
  };
  const loadSyntheticConfig = async (isActive: () => boolean) => {
    try {
      const response = await request("/v1/admin/synthetic-config", {}, "mainnet");
      if (!isRecord(response.settings) || response.stale === true) {
        throw new TypeError("Synthetic settings could not be confirmed.");
      }
      const settings = Object.fromEntries(
        Object.entries(response.settings).map(([key, value]) => [key, String(value ?? "")]),
      );
      const requiredKeys = [
        "global_trading_pause",
        "per_user_exposure_cap_usd",
        "per_market_exposure_cap_usd",
        "global_exposure_cap_usd",
        "principal_liquidity_usd",
        "fee_bps_explorer",
        "fee_bps_dedicated",
        "fee_bps_whale",
      ];
      if (
        requiredKeys.some((key) => !settings[key])
        || !["true", "false"].includes(settings.global_trading_pause)
      ) {
        throw new TypeError("Synthetic settings were missing required controls.");
      }
      if (isActive()) {
        setSyntheticConfig(settings);
        setSyntheticConfigLoaded(true);
      }
    } catch (error) {
      if (isActive()) {
        logDeskFailure("admin.synthetic-config", error);
      }
    }
  };
  syntheticConfigLoadRef.current = loadSyntheticConfig;
  useEffect(() => {
    if (!systemControlsOpen) return;
    let active = true;
    void syntheticConfigLoadRef.current(() => active);
    if (environment === "mainnet") {
      request("/v1/admin/daily-roll-target", {}, "mainnet")
        .then((response) => {
          if (!active) return;
          const next = {
            target_percent: Number(response.target_percent),
            allocation_threshold_usd: Number(response.allocation_threshold_usd),
            min_percent: Number(response.min_percent),
            max_percent: Number(response.max_percent),
          };
          if (
            !Object.values(next).every(Number.isFinite)
            || next.allocation_threshold_usd <= 0
            || next.min_percent > next.target_percent
            || next.target_percent > next.max_percent
          ) {
            throw new TypeError("Daily target settings response was incomplete.");
          }
          setDailyRollTarget(next);
          setDailyRollTargetDraft(String(next.target_percent));
        })
        .catch((error) => {
          if (active) logDeskFailure("admin.daily-roll-target", error);
        });
    }
    return () => {
      active = false;
    };
  }, [environment, systemControlsOpen]);
  const validTarget = /^@?[A-Za-z0-9_]{5,32}$/.test(adminMember) || /^\d+$/.test(adminMember);
  const validFunding = /^\d+$/.test(target) && Number(amount) > 0 && Boolean(reason.trim());
  const normalizedOnboardingTarget = onboardingTarget.trim();
  const validOnboardingTarget =
    /^\d+$/.test(normalizedOnboardingTarget) ||
    /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(normalizedOnboardingTarget);
  const fundingState = fundingFeedback(pendingAccountActions.fund, fundingOutcome);
  const adminTicketOpenKey = adminTicket ? `support:${adminTicket.id}:open` : "";
  const adminTicketReplyKey = adminTicket ? `support:${adminTicket.id}:reply` : "";
  const adminTicketLoading = Boolean(adminTicket && pendingAdminActions[adminTicketOpenKey]);
  const broadcastNeedsTarget = broadcastScope !== "all";
  const validBroadcastTarget = broadcastScope === "user"
    ? (/^\d+$/.test(broadcastTarget) || /^@[A-Za-z0-9_]{5,32}$/.test(broadcastTarget))
    : (/^@[A-Za-z0-9_]{5,32}$/.test(broadcastTarget) || /^-?\d{5,20}$/.test(broadcastTarget));
  const broadcastConfirmed = confirm.trim().toUpperCase() === "SEND ALL";
  const canSendBroadcast = Boolean(broadcast.trim()) && !broadcastPending && (!broadcastNeedsTarget || validBroadcastTarget) && (broadcastScope !== "all" || broadcastConfirmed);
  const isAdminActionPending = (key: string) => Boolean(pendingAdminActions[key]);
  const liveDeskEnabled = admin.settings.find((setting) => setting.key === "live_desk_enabled")?.value !== "false";
  const flashbackDirectionRoute = admin.settings.find((setting) => setting.key === "flashback_direction_settlement_version")?.value === "v2" ? "v2" : "v1";
  const nextFlashbackDirectionRoute = flashbackDirectionRoute === "v1" ? "v2" : "v1";
  const validDepositBonus = /^(?:0|[1-9]\d?)(?:\.\d{1,2})?|100(?:\.0{1,2})?$/.test(depositBonusDraft.trim());
  const parsedDailyRollTarget = Number(dailyRollTargetDraft);
  const validDailyRollTarget = Number.isFinite(parsedDailyRollTarget)
    && dailyRollTarget !== null
    && parsedDailyRollTarget >= (dailyRollTarget?.min_percent ?? 2)
    && parsedDailyRollTarget <= (dailyRollTarget?.max_percent ?? 4);
  const post = async (
    path: string,
    body: object,
    message: string,
    actionKey = path,
    onSuccess?: (response: Record<string, unknown>) => void,
    useResponseMessage = false,
  ) => {
    if (isAdminActionPending(actionKey)) return false;
    setPendingAdminActions((current) => ({ ...current, [actionKey]: true }));
    try {
      const timeoutMs = actionKey.startsWith("sweep:") ? 58_000 : 15_000;
      const response = await request(path, { method: "POST", body: JSON.stringify(body) }, environment, timeoutMs);
      onSuccess?.(response);
      scheduleReconcile();
      onNotice(
        useResponseMessage && typeof response.message === "string"
          ? customerNotice(response.message, message)
          : message,
      );
      return true;
    } catch (error) {
      logDeskFailure("admin.action", error);
      onNotice(
        error instanceof DeskApiError && customerSafeMessage(error.responseMessage)
          ? customerSafeMessage(error.responseMessage)
          : "TradeMemo could not complete this request. Please try again.",
      );
      return false;
    } finally {
      setPendingAdminActions((current) => {
        const next = { ...current };
        delete next[actionKey];
        return next;
      });
    }
  };
  const switchWebPaymentProvider = async () => {
    const actionKey = "payment-provider:webapp";
    if (isAdminActionPending(actionKey)) return;
    const nextProvider = activeWebPaymentProvider === "2328" ? "liamfi" : "2328";
    setPendingAdminActions((current) => ({ ...current, [actionKey]: true }));
    setWebPaymentProviderPendingTarget(nextProvider);
    try {
      const response = await request(
        "/v1/admin/settings",
        {
          method: "POST",
          body: JSON.stringify({
            key: "web_payment_provider",
            value: nextProvider,
            expected_provider: activeWebPaymentProvider,
          }),
        },
        "mainnet",
      );
      if (response.provider !== nextProvider) {
        throw new TypeError("The payment provider response did not confirm the requested change.");
      }
      setWebPaymentProviderOverride(nextProvider);
      scheduleReconcile();
      onNotice(`New web deposits and withdrawals now use ${nextProvider}.`);
    } catch (error) {
      logDeskFailure("admin.payment-provider", error);
      scheduleReconcile();
      const body = error instanceof DeskApiError ? error.responseBody : null;
      if (
        error instanceof DeskApiError
        && error.status === 409
        && isRecord(body)
        && body.provider_changed === true
        && (body.provider === "2328" || body.provider === "liamfi")
      ) {
        setWebPaymentProviderOverride(body.provider);
        scheduleReconcile();
        onNotice(`Payment provider is now ${body.provider}.`);
      } else {
        onNotice(
          error instanceof DeskApiError && customerSafeMessage(error.responseMessage)
            ? customerSafeMessage(error.responseMessage)
            : "TradeMemo could not change the payment provider.",
        );
      }
    } finally {
      setWebPaymentProviderPendingTarget(null);
      setPendingAdminActions((current) => {
        const next = { ...current };
        delete next[actionKey];
        return next;
      });
    }
  };
  const saveDailyRollTarget = async () => {
    const actionKey = "daily-roll-target:save";
    if (!validDailyRollTarget || isAdminActionPending(actionKey)) return;
    setPendingAdminActions((current) => ({ ...current, [actionKey]: true }));
    try {
      const response = await request(
        "/v1/admin/daily-roll-target",
        { method: "PUT", body: JSON.stringify({ target_percent: parsedDailyRollTarget }) },
        "mainnet",
      );
      const nextValue = Number(response.target_percent);
      if (
        !dailyRollTarget
        || !Number.isFinite(nextValue)
        || nextValue < dailyRollTarget.min_percent
        || nextValue > dailyRollTarget.max_percent
      ) {
        throw new TypeError("Daily target save response was incomplete.");
      }
      setDailyRollTarget((current) => current ? { ...current, target_percent: nextValue } : current);
      setDailyRollTargetDraft(String(nextValue));
      onNotice("Daily target saved.");
    } catch (error) {
      logDeskFailure("admin.daily-roll-target", error);
      onNotice(
        error instanceof DeskApiError && customerSafeMessage(error.responseMessage)
          ? customerSafeMessage(error.responseMessage)
          : "TradeMemo could not save the daily target.",
      );
    } finally {
      setPendingAdminActions((current) => {
        const next = { ...current };
        delete next[actionKey];
        return next;
      });
    }
  };
  const loadFundingActivity = async (mode: "refresh" | "older") => {
    const cursor = mode === "older" ? fundingActivityNextCursor : null;
    if (
      fundingActivitySubmitting.current[mode]
      || (mode === "older" && (
        fundingActivitySubmitting.current.refresh
        || fundingActivityDataEnvironment !== environment
        || !fundingActivityHasMore
        || !cursor
      ))
    ) return;

    let requestId = fundingActivityRequestId.current;
    if (mode === "refresh") {
      requestId = ++fundingActivityRequestId.current;
      fundingActivitySubmitting.current = { refresh: true, older: false };
      setFundingActivityPending({ refresh: true, older: false });
    } else {
      fundingActivitySubmitting.current = {
        ...fundingActivitySubmitting.current,
        older: true,
      };
      setFundingActivityPending((current) => ({ ...current, older: true }));
    }
    setFundingActivityReadFailed(false);
    setFundingActivityErrorEnvironment(null);

    const query = new URLSearchParams({ limit: "50" });
    if (cursor) {
      query.set("before_created_at", String(cursor.created_at));
      query.set("before_kind", cursor.kind);
      query.set("before_id", cursor.id);
    }

    try {
      const response = await request(
        `/v1/admin/funding-activity?${query.toString()}`,
        {},
        environment,
        15_000,
      );
      if (requestId !== fundingActivityRequestId.current) return;
      if (
        !Array.isArray(response.items)
        || !response.items.every(isFundingActivityItem)
        || typeof response.has_more !== "boolean"
        || (response.has_more && (!isRecord(response.next_cursor)
          || !isFiniteNumber(response.next_cursor.created_at)
          || (response.next_cursor.kind !== "deposit" && response.next_cursor.kind !== "withdrawal")
          || typeof response.next_cursor.id !== "string"))
        || !isRecord(response.status)
        || (response.status.state !== "fresh" && response.status.state !== "stale")
        || !isFiniteNumber(response.status.updated_at)
      ) {
        throw new TypeError("Funding activity response was incomplete.");
      }
      const items = response.items as FundingActivityItem[];
      setFundingActivity((current) => mode === "refresh" ? items : [...current, ...items]);
      setFundingActivityDataEnvironment(environment);
      setFundingActivityHasMore(response.has_more === true);
      setFundingActivityNextCursor(response.has_more ? response.next_cursor as FundingActivityCursor : null);
      setFundingActivityStatus(response.status as { state: "fresh" | "stale"; updated_at: number });
      setFundingActivityReadFailed(false);
      setFundingActivityErrorEnvironment(null);
    } catch (error) {
      if (requestId !== fundingActivityRequestId.current) return;
      logDeskFailure("admin.funding-activity", error);
      setFundingActivityErrorEnvironment(environment);
      setFundingActivityReadFailed(true);
      if (fundingActivityStatus) {
        if (fundingActivityDataEnvironment === environment) {
          setFundingActivityStatus({ ...fundingActivityStatus, state: "stale" });
        }
      }
    } finally {
      if (requestId === fundingActivityRequestId.current) {
        fundingActivitySubmitting.current = {
          ...fundingActivitySubmitting.current,
          [mode]: false,
        };
        setFundingActivityPending((current) => ({ ...current, [mode]: false }));
      }
    }
  };
  fundingActivityLoadRef.current = loadFundingActivity;
  useEffect(() => {
    if (!fundingActivityOpen) return;
    void fundingActivityLoadRef.current("refresh");
    return () => {
      fundingActivityRequestId.current += 1;
      fundingActivitySubmitting.current = { refresh: false, older: false };
      setFundingActivityPending({ refresh: false, older: false });
    };
  }, [environment, fundingActivityOpen]);
  const openInvestorProfile = async (row: InvestorDirectoryRow) => {
    if (investorProfilePending) return;
    const requestId = ++investorProfileRequest.current;
    const requestEnvironment = environment;
    setInvestorProfile({ ...row, deposits: [], withdrawals: [] });
    setInvestorProfileEnvironment(requestEnvironment);
    setInvestorProfileStatus(null);
    setInvestorProfileReady(false);
    setInvestorProfilePending(true);
    try {
      const response = await request(`/v1/admin/investors/${row.user_id}`, {}, requestEnvironment, 15_000);
      if (requestId !== investorProfileRequest.current || environmentRef.current !== requestEnvironment) return;
      if (
        !isInvestorProfile(response.investor)
        || response.investor.user_id !== row.user_id
        || !isAdminReadStatus(response.status)
      ) {
        throw new TypeError("Investor profile response was incomplete.");
      }
      setInvestorProfile(response.investor);
      setInvestorProfileStatus(response.status);
      setInvestorProfileReady(true);
    } catch (error) {
      if (requestId !== investorProfileRequest.current || environmentRef.current !== requestEnvironment) return;
      logDeskFailure("admin.investor-profile", error);
    } finally {
      if (requestId === investorProfileRequest.current && environmentRef.current === requestEnvironment) {
        setInvestorProfilePending(false);
      }
    }
  };
  const closeAdminTicket = () => {
    adminTicketRequest.current += 1;
    setAdminTicket(null);
    setAdminTicketReadFailed(false);
  };
  const openAdminTicket = async (ticket: AdminOverview["tickets"][number]) => {
    const actionKey = `support:${ticket.id}:open`;
    if (isAdminActionPending(actionKey)) return;
    const requestId = ++adminTicketRequest.current;
    setAdminTicket({ ...ticket, messages: [] });
    setAdminTicketReadFailed(false);
    setAdminTicketReply("");
    setPendingAdminActions((current) => ({ ...current, [actionKey]: true }));
    try {
      const response = await request(`/v1/admin/tickets/${ticket.id}`);
      if (requestId !== adminTicketRequest.current) return;
      if (!Array.isArray(response.messages)) throw new TypeError("Support conversation response was incomplete.");
      setAdminTicket({ ...(response.ticket || ticket), messages: response.messages });
    } catch (error) {
      if (requestId === adminTicketRequest.current) {
        setAdminTicketReadFailed(true);
        logDeskFailure("admin.support-ticket", error);
      }
    } finally {
      setPendingAdminActions((current) => {
        const next = { ...current };
        delete next[actionKey];
        return next;
      });
    }
  };
  const refreshAdminTicket = async (ticketId: string, requestId: number) => {
    try {
      const response = await request(`/v1/admin/tickets/${ticketId}`);
      if (requestId === adminTicketRequest.current && adminTicket?.id === ticketId) {
        if (!Array.isArray(response.messages)) throw new TypeError("Support conversation response was incomplete.");
        setAdminTicket({
          ...(response.ticket || adminTicket),
          messages: response.messages,
        });
        setAdminTicketReadFailed(false);
      }
    } catch (error) {
      if (requestId === adminTicketRequest.current && adminTicket?.id === ticketId) {
        logDeskFailure("admin.support-ticket-refresh", error);
      }
    }
  };
  const updateTicketStatus = (
    ticket: AdminOverview["tickets"][number],
    status: "in_progress" | "closed",
  ) => {
    const action = status === "closed" ? "close" : "take";
    const actionKey = `support:${ticket.id}:${action}`;
    if (ticketStatusPending.current.has(actionKey)) return;
    ticketStatusPending.current.add(actionKey);
    const version = (ticketStatusVersions.current.get(ticket.id) || 0) + 1;
    ticketStatusVersions.current.set(ticket.id, version);
    setTicketStatusOverrides((current) => ({ ...current, [ticket.id]: status }));
    setAdminTicket((current) => current?.id === ticket.id ? { ...current, status } : current);
    setPendingAdminActions((current) => ({ ...current, [actionKey]: true }));
    const message = status === "closed"
      ? `Ticket TP-${ticket.id} closed.`
      : `Ticket TP-${ticket.id} moved to in progress.`;
    const previous = ticketStatusQueues.current.get(ticket.id) || Promise.resolve();
    const operation = previous.then(async () => {
      try {
        const response = await request(`/v1/admin/tickets/${ticket.id}`, {
          method: "POST",
          body: JSON.stringify({ status }),
        });
        const savedTicket = response.ticket;
        const savedStatus = typeof savedTicket === "object"
          && savedTicket !== null
          && "status" in savedTicket
          && typeof savedTicket.status === "string"
          ? savedTicket.status
          : status;
        if (ticketStatusVersions.current.get(ticket.id) === version) {
          setTicketStatusOverrides((current) => ({ ...current, [ticket.id]: savedStatus }));
          setAdminTicket((current) => current?.id === ticket.id
            ? { ...current, status: savedStatus }
            : current);
        }
        scheduleReconcile();
        onNotice(message);
      } catch (error) {
        logDeskFailure("admin.support-ticket-status", error);
        if (ticketStatusVersions.current.get(ticket.id) === version) {
          setTicketStatusOverrides((current) => {
            const next = { ...current };
            delete next[ticket.id];
            return next;
          });
          setAdminTicket((current) => current?.id === ticket.id
            ? { ...current, status: ticket.status }
            : current);
        }
        scheduleReconcile();
      } finally {
        ticketStatusPending.current.delete(actionKey);
        setPendingAdminActions((current) => {
          const next = { ...current };
          delete next[actionKey];
          return next;
        });
      }
    });
    ticketStatusQueues.current.set(ticket.id, operation);
    void operation.then(() => {
      if (ticketStatusQueues.current.get(ticket.id) === operation) {
        ticketStatusQueues.current.delete(ticket.id);
      }
    });
  };
  const runAccountAction = async (
    action: "fund" | "onboarding" | "pilot",
    path: string,
    body: object,
    message: string,
    useResponseMessage = false,
  ) => {
    if (accountActionSubmitting.current[action]) return;
    accountActionSubmitting.current[action] = true;
    setPendingAccountActions((current) => ({ ...current, [action]: true }));
    try {
      await post(path, body, message, path, undefined, useResponseMessage);
    } finally {
      accountActionSubmitting.current[action] = false;
      setPendingAccountActions((current) => ({ ...current, [action]: false }));
    }
  };
  const fundUser = async () => {
    if (accountActionSubmitting.current.fund) return;
    accountActionSubmitting.current.fund = true;
    setPendingAccountActions((current) => ({ ...current, fund: true }));
    const fundingPayload = {
      user_id: Number(target),
      amount: Number(amount),
      reason: reason.trim(),
    };
    const fingerprint = JSON.stringify([
      environment,
      fundingPayload.user_id,
      fundingPayload.amount,
      fundingPayload.reason,
    ]);
    const idempotencyKey = getIdempotencyKeyForPayload(
      fundingIdempotencyKeys.current,
      `admin-fund:${environment}`,
      fingerprint,
    );
    const formRevision = fundingFormRevision.current;
    try {
      const response = await request("/v1/admin/fund", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(fundingPayload),
      }, environment);
      const outcome: FundingOutcome = response.applied ? "applied" : "already-recorded";
      if (formRevision === fundingFormRevision.current) setFundingOutcome(outcome);
      fundingIdempotencyKeys.current.delete(fingerprint);
      scheduleReconcile();
      onNotice(customerNotice(response.message, outcome === "applied" ? "Funding applied." : "An equivalent funding action was already recorded."));
    } catch (error) {
      logDeskFailure("admin.funding", error);
      onNotice("");
      scheduleReconcile();
    } finally {
      accountActionSubmitting.current.fund = false;
      setPendingAccountActions((current) => ({ ...current, fund: false }));
    }
  };
  const saveSyntheticConfig = async (settings: Record<string, string>) => {
    const actionKey = `synthetic-config:${Object.keys(settings).sort().join(",")}`;
    if (!syntheticConfigLoaded || isAdminActionPending(actionKey)) return;
    setPendingAdminActions((current) => ({ ...current, [actionKey]: true }));
    try {
      const response = await request("/v1/admin/synthetic-config", {
        method: "PUT",
        body: JSON.stringify({ settings }),
      }, "mainnet");
      if (!isRecord(response.settings) || Object.keys(settings).some((key) => response.settings[key] === undefined)) {
        throw new TypeError("Synthetic settings save was not confirmed.");
      }
      setSyntheticConfig((current) => ({
        ...current,
        ...Object.fromEntries(Object.entries(response.settings).map(([key, value]) => [key, String(value)])),
      }));
      onNotice("Synthetic configuration saved and audit logged.");
    } catch (error) {
      logDeskFailure("admin.synthetic-config", error);
    } finally {
      setPendingAdminActions((current) => {
        const next = { ...current };
        delete next[actionKey];
        return next;
      });
    }
  };
  const reviewRecovery = (row: AdminOverview["recovery_cases"][number], status: "verified" | "treasury_review" | "rejected", note: string, message: string) => {
    setRecoveryReview({ row: { ...row }, status, note, message });
  };
  const updateRecovery = async (caseId: string, status: string, note: string, message: string) => {
    if (pendingRecovery !== null) return;
    setPendingRecovery(caseId);
    try {
      return await post(`/v1/admin/recovery/${caseId}`, { status, note }, message, `recovery:${caseId}:${status}`);
    } finally {
      setPendingRecovery(null);
    }
  };
  const confirmRecoveryReview = async () => {
    if (!recoveryReview || pendingRecovery) return;
    const saved = await updateRecovery(
      recoveryReview.row.id,
      recoveryReview.status,
      recoveryReview.note,
      recoveryReview.message,
    );
    if (saved) setRecoveryReview(null);
  };
  const submitAutouserRun = async () => {
    if (autouserPending) return;
    const minimum = parseAutoUserAmount(autouserMinimum);
    const maximum = parseAutoUserAmount(autouserMaximum);
    if (!autouserFile) {
      setAutouserError("Choose a CSV, TSV, TXT, or JSON file no larger than 5 MB.");
      return;
    }
    if (!minimum || !maximum) {
      setAutouserError("Enter deposit amounts from $0.01 to $100,000.00, using no more than two decimal places.");
      return;
    }
    if (maximum < minimum) {
      setAutouserError("The maximum deposit must be at least the minimum deposit.");
      return;
    }
    if (!autouserConfirmed) {
      setAutouserError("Confirm that this run creates testnet-only simulated activity.");
      return;
    }
    setAutouserError("");
    setAutouserPending(true);
    try {
      const form = new FormData();
      form.append("file", autouserFile);
      form.append("min_amount", String(minimum));
      form.append("max_amount", String(maximum));
      form.append("confirmed", "true");
      // The API accepts only the durable import queue here. Account setup and
      // activity expansion happen independently on the server, so a large
      // upload never leaves this browser control stuck on a long request.
      const result = await request("/v1/admin/autousers/runs", { method: "POST", body: form }, "testnet", 60_000);
      setAutouserFile(null);
      if (autouserFileRef.current) autouserFileRef.current.value = "";
      onNotice(customerNotice(result.message, "Activity run scheduled."));
      scheduleReconcile();
    } catch (error) {
      logDeskFailure("admin.autouser-run-create", error);
      setAutouserError("");
      scheduleReconcile();
    } finally {
      setAutouserPending(false);
    }
  };
  const updateAutouserRun = async (runId: string, action: "pause" | "resume" | "cancel") => {
    const actionKey = `${runId}:${action}`;
    if (autouserRunPending[actionKey]) return;
    setAutouserRunPending((current) => ({ ...current, [actionKey]: true }));
    try {
      const result = await request(`/v1/admin/autousers/runs/${runId}/actions`, { method: "POST", body: JSON.stringify({ action }) }, "testnet");
      onNotice(customerNotice(result.message, `Activity run ${action}d.`));
      scheduleReconcile();
      return true;
    } catch (error) {
      logDeskFailure("admin.autouser-run-update", error);
      scheduleReconcile();
      return false;
    } finally {
      setAutouserRunPending((current) => {
        const next = { ...current };
        delete next[actionKey];
        return next;
      });
    }
  };
  const retryAutouserIssue = async (issue: NonNullable<AdminOverview["autousers"]["issues"]>[number]) => {
    const issueKey = `retry:${issue.issue_type}:${issue.issue_id}`;
    if (autouserRunPending[issueKey]) return;
    setAutouserRunPending((current) => ({ ...current, [issueKey]: true }));
    try {
      const path = issue.issue_type === "import"
        ? `/v1/admin/autousers/runs/${encodeURIComponent(issue.run_id)}/retry-import`
        : `/v1/admin/autousers/issues/${issue.issue_type}/${encodeURIComponent(issue.issue_id)}/retry`;
      const result = await request(path, { method: "POST", body: JSON.stringify({}) }, "testnet");
      onNotice(customerNotice(result.message, "Issue queued for review."));
      scheduleReconcile();
    } catch (error) {
      logDeskFailure("admin.autouser-retry", error);
      scheduleReconcile();
    } finally {
      setAutouserRunPending((current) => {
        const next = { ...current };
        delete next[issueKey];
        return next;
      });
    }
  };
  const loadAutouserPage = async (offset: number, direction: "previous" | "next") => {
    const pageKey = `page:${direction}`;
    if (autouserPagePending[pageKey]) return;
    setAutouserPagePending((current) => ({ ...current, [pageKey]: true }));
    try {
      const limit = Math.max(1, Number(admin.autousers?.run_limit || 12));
      const page = await request(`/v1/admin/autousers/runs?limit=${limit}&offset=${Math.max(0, offset)}`, {}, "testnet");
      setAutouserPage(page);
    } catch (error) {
      logDeskFailure("admin.autouser-run-history", error);
    } finally {
      setAutouserPagePending((current) => {
        const next = { ...current };
        delete next[pageKey];
        return next;
      });
    }
  };
  const applyAutouserSchedule = (response: AutouserSchedule, preserveUnsavedTimes: boolean) => {
    if (preserveUnsavedTimes) {
      const previousTimes = new Map<string, string>();
      const forceServerTimeKeys = new Set<string>();
      for (const item of autouserScheduleRef.current?.items || []) {
        previousTimes.set(`${item.source}:${item.id}`, item.operator_time);
      }
      for (const item of response.items) {
        const itemKey = `${item.source}:${item.id}`;
        if (autouserScheduleForceServerTimes.current.delete(itemKey)) {
          forceServerTimeKeys.add(itemKey);
        }
      }
      setAutouserScheduleTimes((current) => {
        const next: Record<string, string> = {};
        for (const item of response.items) {
          const itemKey = `${item.source}:${item.id}`;
          const currentTime = current[itemKey];
          const previousTime = previousTimes.get(itemKey);
          const forceServerTime = forceServerTimeKeys.has(itemKey);
          next[itemKey] = item.editable && !forceServerTime && currentTime !== undefined && currentTime !== previousTime
            ? currentTime
            : item.operator_time;
        }
        return next;
      });
    } else {
      const times: Record<string, string> = {};
      for (const item of response.items) {
        times[`${item.source}:${item.id}`] = item.operator_time;
      }
      setAutouserScheduleTimes(times);
    }
    autouserScheduleRef.current = response;
    setAutouserSchedule(response);
  };
  const closeAutouserSchedule = () => {
    const date = autouserScheduleDate;
    autouserScheduleRequest.current += 1;
    autouserScheduleRef.current = null;
    autouserScheduleForceServerTimes.current.clear();
    if (date) {
      autouserScheduleLoads.current.delete(date);
      autouserScheduleRefreshQueued.current.delete(date);
      setAutouserScheduleLoadPending((current) => {
        const next = { ...current };
        delete next[date];
        return next;
      });
    }
    setAutouserScheduleDate(null);
    setAutouserSchedule(null);
    setAutouserScheduleLoadError("");
  };
  const openAutouserSchedule = async (date: string) => {
    if (autouserScheduleLoads.current.has(date)) return;
    autouserScheduleRefreshQueued.current.delete(date);
    autouserScheduleForceServerTimes.current.clear();
    const requestId = ++autouserScheduleRequest.current;
    autouserScheduleLoads.current.set(date, requestId);
    setAutouserScheduleDate(date);
    autouserScheduleRef.current = null;
    setAutouserSchedule(null);
    setAutouserScheduleLoadError("");
    setAutouserScheduleTimes({});
    setAutouserScheduleLoadPending((current) => ({ ...current, [date]: true }));
    try {
      const response = await request(
        `/v1/admin/autousers/schedule?date=${encodeURIComponent(date)}`,
        {},
        "testnet",
      ) as AutouserSchedule;
      if (
        response.date !== date ||
        response.timezone !== AUTOUSER_DISPLAY_TIMEZONE ||
        response.operator_timezone !== AUTOUSER_INPUT_TIMEZONE ||
        !Array.isArray(response.items)
      ) {
        throw new Error("The server returned an invalid schedule.");
      }
      if (requestId !== autouserScheduleRequest.current) return;
      applyAutouserSchedule(response, false);
    } catch (error) {
      if (requestId === autouserScheduleRequest.current) {
        logDeskFailure("admin.autouser-schedule-load", error);
        setAutouserScheduleLoadError("unavailable");
      }
    } finally {
      if (autouserScheduleLoads.current.get(date) === requestId) {
        autouserScheduleLoads.current.delete(date);
        if (requestId === autouserScheduleRequest.current) {
          setAutouserScheduleLoadPending((current) => {
            const next = { ...current };
            delete next[date];
            return next;
          });
        }
      }
    }
  };
  const refreshAutouserSchedule = async (date: string, force = false) => {
    const requestId = autouserScheduleRequest.current;
    if (
      autouserScheduleDate !== date ||
      autouserScheduleRef.current?.date !== date
    ) return;
    if (autouserScheduleLoads.current.has(date) || autouserScheduleSaving.current.size > 0) {
      if (force) autouserScheduleRefreshQueued.current.add(date);
      return;
    }
    autouserScheduleRefreshQueued.current.delete(date);
    autouserScheduleLoads.current.set(date, requestId);
    try {
      const response = await request(
        `/v1/admin/autousers/schedule?date=${encodeURIComponent(date)}`,
        {},
        "testnet",
      ) as AutouserSchedule;
      if (
        response.date !== date ||
        response.timezone !== AUTOUSER_DISPLAY_TIMEZONE ||
        response.operator_timezone !== AUTOUSER_INPUT_TIMEZONE ||
        !Array.isArray(response.items)
      ) {
        throw new Error("The server returned an invalid schedule.");
      }
      if (requestId !== autouserScheduleRequest.current || autouserScheduleDate !== date) return;
      if (autouserScheduleSaving.current.size > 0) {
        autouserScheduleRefreshQueued.current.add(date);
        return;
      }
      applyAutouserSchedule(response, true);
    } catch (error) {
      if (requestId === autouserScheduleRequest.current && autouserScheduleDate === date) {
        logDeskFailure("admin.autouser-schedule-refresh", error);
        setAutouserScheduleLoadError("unavailable");
      }
    } finally {
      if (autouserScheduleLoads.current.get(date) === requestId) {
        autouserScheduleLoads.current.delete(date);
        if (autouserScheduleRefreshQueued.current.delete(date)) {
          void autouserScheduleRefreshRef.current(date, true);
        }
      }
    }
  };
  autouserScheduleRefreshRef.current = refreshAutouserSchedule;
  const saveAutouserScheduleTime = async (item: AutouserScheduleItem, nigeriaTime: string) => {
    const date = autouserScheduleDate;
    const schedule = autouserSchedule;
    const itemKey = `${item.source}:${item.id}`;
    if (!date || !schedule || !item.editable || autouserScheduleSaving.current.has(itemKey)) return;
    autouserScheduleSaving.current.add(itemKey);
    let refreshAfterSave = false;
    const requestId = autouserScheduleRequest.current;
    setAutouserScheduleSavePending((current) => ({ ...current, [itemKey]: true }));
    try {
      await request(
        `/v1/admin/autousers/schedule/${item.source}/${encodeURIComponent(item.id)}/time`,
        {
          method: "POST",
          body: JSON.stringify({
            run_id: item.run_id,
            date,
            input_date: item.operator_date,
            time: nigeriaTime,
            input_timezone: AUTOUSER_INPUT_TIMEZONE,
          }),
        },
        "testnet",
      );
      refreshAfterSave = true;
      if (requestId === autouserScheduleRequest.current) {
        const currentSchedule = autouserScheduleRef.current;
        if (currentSchedule?.date === date) {
          applyAutouserSchedule({
            ...currentSchedule,
            items: currentSchedule.items.map((scheduledItem) =>
              scheduledItem.source === item.source && scheduledItem.id === item.id
                ? { ...scheduledItem, operator_time: nigeriaTime }
                : scheduledItem,
            ),
          }, true);
        }
        setAutouserScheduleTimes((current) => ({ ...current, [itemKey]: nigeriaTime }));
      }
      scheduleReconcile();
      onNotice("Scheduled time updated.");
    } catch (error) {
      logDeskFailure("admin.autouser-schedule-save", error);
      const conflict = error instanceof DeskApiError && error.status === 409;
      refreshAfterSave = true;
      if (conflict) {
        autouserScheduleForceServerTimes.current.add(itemKey);
      }
      setAutouserScheduleTimes((current) => ({ ...current, [itemKey]: item.operator_time }));
    } finally {
      autouserScheduleSaving.current.delete(itemKey);
      setAutouserScheduleSavePending((current) => {
        const next = { ...current };
        delete next[itemKey];
        return next;
      });
      if (date && requestId === autouserScheduleRequest.current) {
        void refreshAutouserSchedule(date, refreshAfterSave);
      }
    }
  };
  const createManualAutouserEvent = async () => {
    const date = autouserScheduleDate;
    const amount = parseAutoUserAmount(autouserManualAmount);
    if (!date || amount === null || autouserManualPending) {
      setAutouserManualError("Enter a valid amount from $0.01 to $100,000.00.");
      return;
    }
    setAutouserManualPending(true);
    setAutouserManualError("");
    try {
      const result = await request("/v1/admin/autousers/schedule/events", {
        method: "POST",
        body: JSON.stringify({
          kind: autouserManualKind,
          amount,
          date,
          input_date: date,
          time: autouserManualTime,
          input_timezone: AUTOUSER_INPUT_TIMEZONE,
        }),
      }, "testnet");
      setAutouserManualAmount("");
      onNotice(customerNotice(result.message, "Activity scheduled."));
      scheduleReconcile();
      void refreshAutouserSchedule(date, true);
    } catch (error) {
      logDeskFailure("admin.autouser-schedule-create", error);
      setAutouserManualError("");
      if (date) void refreshAutouserSchedule(date, true);
    } finally {
      setAutouserManualPending(false);
    }
  };
  const deleteAutouserScheduleItem = async (item: AutouserScheduleItem) => {
    const date = autouserScheduleDate;
    const itemKey = `${item.source}:${item.id}`;
    if (!date || !item.editable || autouserScheduleSaving.current.has(itemKey)) return;
    autouserScheduleSaving.current.add(itemKey);
    setAutouserScheduleSavePending((current) => ({ ...current, [itemKey]: true }));
    try {
      const result = await request(`/v1/admin/autousers/schedule/${item.source}/${encodeURIComponent(item.id)}/delete`, {
        method: "POST",
        body: JSON.stringify({ run_id: item.run_id }),
      }, "testnet");
      onNotice(customerNotice(result.message, "Scheduled item removed."));
      scheduleReconcile();
      void refreshAutouserSchedule(date, true);
    } catch (error) {
      logDeskFailure("admin.autouser-schedule-delete", error);
      if (date) void refreshAutouserSchedule(date, true);
    } finally {
      autouserScheduleSaving.current.delete(itemKey);
      setAutouserScheduleSavePending((current) => {
        const next = { ...current };
        delete next[itemKey];
        return next;
      });
    }
  };
  const confirmAutouserCancel = async () => {
    if (!autouserCancelRun || autouserRunPending[`${autouserCancelRun.id}:cancel`]) return;
    if (await updateAutouserRun(autouserCancelRun.id, "cancel")) setAutouserCancelRun(null);
  };
  const sendBroadcast = async () => {
    if (!canSendBroadcast) return;
    setBroadcastPending(true);
    try {
      const result = await request("/v1/admin/broadcast", {
        method: "POST",
        body: JSON.stringify({
          scope: broadcastScope,
          target: broadcastScope === "all" ? "" : broadcastTarget,
          message: broadcast,
          confirmation: confirm,
        }),
      }, environment, 30_000);
      setBroadcast("");
      setConfirm("");
      setBroadcastTarget("");
      onNotice(customerNotice(result.message, "Broadcast queued for delivery."));
      scheduleReconcile();
    } catch (error) {
      logDeskFailure("admin.broadcast", error);
      onNotice("");
      scheduleReconcile();
    } finally {
      setBroadcastPending(false);
    }
  };
  const autouserData = autouserPage || admin.autousers;
  const autouserRunOffset = Number(autouserData?.run_offset || 0);
  const autouserRunLimit = Math.max(1, Number(autouserData?.run_limit || 12));
  const autouserRunCount = Number(autouserData?.run_count ?? autouserData?.runs?.length ?? 0);
  const autouserRuns = autouserData?.runs || [];
  const autouserMinimumValue = parseAutoUserAmount(autouserMinimum);
  const autouserMaximumValue = parseAutoUserAmount(autouserMaximum);
  const autouserInputHint = autouserMinimum && autouserMaximum
    ? autouserMinimumValue === null || autouserMaximumValue === null
      ? "Use amounts from $0.01 to $100,000.00 with whole cents."
      : autouserMaximumValue < autouserMinimumValue
        ? "The maximum deposit must be at least the minimum deposit."
        : "Deposit amounts are valid. Upload a UTF-8 names file no larger than 5 MB."
    : "Deposit amounts must be $0.01–$100,000.00 with whole cents; names files must be UTF-8 and no larger than 5 MB.";
  const canQueueAutouserRun = Boolean(autouserFile) && !autouserPending && autouserConfirmed
    && autouserMinimumValue !== null && autouserMaximumValue !== null
    && autouserMaximumValue >= autouserMinimumValue;
  const currentFundingActivityResolved = fundingActivityDataEnvironment === environment;
  const currentFundingActivity = currentFundingActivityResolved ? fundingActivity : [];
  const currentFundingActivityStatus = currentFundingActivityResolved ? fundingActivityStatus : null;
  const currentFundingActivityHasMore = currentFundingActivityResolved && fundingActivityHasMore;
  const currentFundingActivityError = fundingActivityErrorEnvironment === environment && fundingActivityReadFailed;
  if (handoffV2Open) {
    return (
      <DeskLocalized>
        <TelegramAuthPageV2
          theme={handoffV2Theme}
          onThemeChange={onHandoffV2ThemeChange}
          onBack={() => setHandoffV2Open(false)}
        >
          {handoffV2Content}
        </TelegramAuthPageV2>
      </DeskLocalized>
    );
  }
  return (
    <DeskLocalized>
    <div className="admin-screen">
      {autouserScheduleDate && <AccessibleDialog
        className="autouser-schedule-dialog"
        label={`Scheduled testnet activity for ${autouserScheduleDate}`}
        onClose={closeAutouserSchedule}
      >
        <div className="autouser-schedule-header">
          <div className="autouser-schedule-title">
            <h2>Scheduled activity · {autouserScheduleDate}</h2>
            <p>These are testnet-only entries. Times use Nigeria time. Items already processing or due within one minute are locked.</p>
          </div>
          <div className="autouser-schedule-header-actions">
            <span className="status-chip">TIME · NIGERIA</span>
            <button className="small-action" onClick={closeAutouserSchedule}>Close</button>
          </div>
        </div>
        {autouserSchedule && <div className="admin-row">
          <div>
            <strong>Add planned activity</strong>
            <small>Server selects an eligible active Auto User and enforces funding age, balance, and event order.</small>
          </div>
          <div className="admin-actions">
            <select aria-label="Activity type" value={autouserManualKind} disabled={autouserManualPending} onChange={(event) => setAutouserManualKind(event.target.value as "deposit" | "withdrawal" | "topup")}>
              <option value="deposit">Deposit</option><option value="withdrawal">Withdrawal</option><option value="topup">Top-up</option>
            </select>
            <input aria-label="Activity amount in USD" inputMode="decimal" value={autouserManualAmount} placeholder="Amount / USD" disabled={autouserManualPending} onChange={(event) => setAutouserManualAmount(event.target.value)} />
            <label className="autouser-schedule-time">Nigeria time · Africa/Lagos
              <input aria-label="Activity time in Nigeria time" type="time" step={60} value={autouserManualTime} disabled={autouserManualPending} onChange={(event) => setAutouserManualTime(event.target.value)} />
            </label>
            <button className="small-action" disabled={autouserManualPending} aria-busy={autouserManualPending} onClick={() => void createManualAutouserEvent()}>{autouserManualPending ? "Adding…" : "+ Add"}</button>
          </div>
          {autouserManualError && <small className="security-feedback" role="alert">{autouserManualError}</small>}
        </div>}
        {autouserScheduleLoadPending[autouserScheduleDate] ? (
          <p role="status" aria-live="polite">Loading exact schedule…</p>
        ) : autouserScheduleLoadError ? (
          <div role="status">
            <button className="small-action" onClick={() => void openAutouserSchedule(autouserScheduleDate)}>Reload schedule</button>
          </div>
        ) : !autouserSchedule ? (
          <div role="status">
            <button className="small-action" onClick={() => void openAutouserSchedule(autouserScheduleDate)}>Load schedule</button>
          </div>
        ) : autouserSchedule.items.length === 0 ? (
          <p role="status">No pending testnet activity remains on this day.</p>
        ) : (
          autouserSchedule.items.map((item) => {
            const itemKey = `${item.source}:${item.id}`;
            const label = autouserScheduleLabel(item);
            const timeValue = autouserScheduleTimes[itemKey] ?? item.operator_time;
            const savePending = Boolean(autouserScheduleSavePending[itemKey]);
            return (
              <div className="autouser-schedule-item" key={itemKey}>
                <div className="admin-row autouser-schedule-row">
                  <div className="autouser-schedule-details">
                    <strong>
                      {label}
                      {item.amount_usd !== null && ` · ${item.amount_label} ${money(item.amount_usd)}`}
                    </strong>
                    <small className="mono">
                      {item.status === "processing"
                        ? "PROCESSING · TIME LOCKED"
                        : item.editable
                          ? "QUEUED · TIME EDITABLE"
                          : "QUEUED · LESS THAN ONE MINUTE TO RUN"}
                      {" / RUN "}{item.run_id.slice(0, 8)}
                      {customerSafeMessage(item.detail) && ` / ${customerSafeMessage(item.detail)}`}
                    </small>
                  </div>
                  <div className="autouser-schedule-edit">
                    <label className="autouser-schedule-time">
                      Nigeria time · {autouserSchedule.timezone}
                      <input
                        type="time"
                        step={60}
                        value={timeValue}
                        disabled={!item.editable || savePending}
                        aria-label={`Time in ${autouserSchedule.timezone} for ${label}`}
                        onChange={(event) => setAutouserScheduleTimes((current) => ({
                          ...current,
                          [itemKey]: event.target.value,
                        }))}
                      />
                    </label>
                    <button
                      className="small-action"
                      disabled={!item.editable || savePending || !timeValue || timeValue === item.operator_time}
                      aria-busy={savePending}
                      onClick={() => void saveAutouserScheduleTime(item, timeValue)}
                    >
                      {savePending ? "Saving…" : "Save time"}
                    </button>
                    <button className="small-action" disabled={!item.editable || savePending} onClick={() => void deleteAutouserScheduleItem(item)}>
                      {savePending ? "Working…" : "Delete"}
                    </button>
                  </div>
                </div>
                <small className="security-feedback" role="status">
                  Scheduled time · {item.local_time} {autouserSchedule.timezone}
                </small>
              </div>
            );
          })
        )}
      </AccessibleDialog>}
      {autouserCancelRun && <AccessibleDialog label="Confirm auto-user run cancellation" onClose={() => setAutouserCancelRun(null)} dismissible={!autouserRunPending[`${autouserCancelRun.id}:cancel`]}>
        <span className="eyebrow">TESTNET RUN / DESTRUCTIVE ACTION</span>
        <h2>Cancel this auto-user run?</h2>
        <p>Run {autouserCancelRun.id.slice(0, 8)} will stop scheduling activity. Any open event positions will be handled by the existing safe-close process; already completed history remains unchanged.</p>
        <div className="admin-actions">
          <button className="danger-action" disabled={Boolean(autouserRunPending[`${autouserCancelRun.id}:cancel`])} aria-busy={Boolean(autouserRunPending[`${autouserCancelRun.id}:cancel`])} onClick={() => void confirmAutouserCancel()}>
            {autouserRunPending[`${autouserCancelRun.id}:cancel`] ? "Cancelling…" : "Confirm cancellation"}
          </button>
          <button className="ghost-action" disabled={Boolean(autouserRunPending[`${autouserCancelRun.id}:cancel`])} onClick={() => setAutouserCancelRun(null)}>Keep run</button>
        </div>
      </AccessibleDialog>}
      {adminHelpOpen && <AccessibleDialog label="Admin control room guide" onClose={() => setAdminHelpOpen(false)}>
        <h2>Control room guide</h2>
        <p>Use this workspace to review and act on the selected environment. Mainnet changes affect live operations; testnet changes affect isolated testing only.</p>
        <div className="admin-help-list">
          <div><strong>Movement queues</strong><span>Review confirmed deposits, withdrawal approvals, recovery cases, and their audit trail before acting.</span></div>
          <div><strong>Account operations</strong><span>Reset onboarding by Telegram ID or @username. Funding still requires a numeric ID; all actions apply only to the named account.</span></div>
          <div><strong>Runtime controls</strong><span>Settings update shared product rules. Save one value at a time and recheck the result before making another change.</span></div>
          <div><strong>Channel gate</strong><span>Onboarding requires membership in the fixed @TradememoLab official channel. The gate cannot be disabled or redirected.</span></div>
        </div>
        <button className="primary-action" onClick={() => setAdminHelpOpen(false)}>Close guide</button>
      </AccessibleDialog>}
      {adminTicket && <AccessibleDialog className="admin-ticket-dialog" label={`Support ticket TP-${adminTicket.id}`} onClose={closeAdminTicket}>
        <button className="modal-close" aria-label="Close" onClick={closeAdminTicket}><X /></button>
        <span className="eyebrow">SUPPORT CONVERSATION</span>
        <h2>TP-{adminTicket.id} · {adminTicket.topic || "General"}</h2>
        <p className="mono">USER {adminTicket.user_id} · {adminTicket.status.replace("_", " ")}</p>
        {adminTicketLoading ? (
          <p role="status" aria-live="polite">Loading conversation…</p>
        ) : adminTicketReadFailed ? null : (
          <AdminScrollableList className="support-thread-messages" label={`Messages for support ticket ${adminTicket.id}`} emptyMessage="No messages in this conversation yet.">
            {(adminTicket.messages || []).map((message) => <div className={`support-message ${message.author_role}`} key={message.id}>
              <strong>{message.author_role === "admin" ? "Admin" : "User"}</strong><p>{message.body}</p>
            </div>)}
          </AdminScrollableList>
        )}
        {!adminTicketLoading && !adminTicketReadFailed && adminTicket.status !== "closed" && <>
          <label className="amount-field">Reply to user
            <textarea maxLength={1500} value={adminTicketReply} onChange={(event) => setAdminTicketReply(event.target.value)} placeholder="Write a clear, account-safe reply." rows={4} />
          </label>
          <button className="primary-action" disabled={adminTicketReply.trim().length < 2 || isAdminActionPending(adminTicketReplyKey)} aria-busy={isAdminActionPending(adminTicketReplyKey)} onClick={async () => {
            const ticketId = adminTicket.id;
            const actionKey = `support:${ticketId}:reply`;
            const reply = adminTicketReply.trim();
            if (isAdminActionPending(actionKey)) return;
            const requestId = adminTicketRequest.current;
            setPendingAdminActions((current) => ({ ...current, [actionKey]: true }));
            try {
              const response = await request(`/v1/admin/tickets/${ticketId}/messages`, {
                method: "POST",
                body: JSON.stringify({ message: reply }),
              });
              const savedTicket = response.ticket;
              const savedStatus = typeof savedTicket === "object"
                && savedTicket !== null
                && "status" in savedTicket
                && typeof savedTicket.status === "string"
                ? savedTicket.status
                : "in_progress";
              setAdminTicket((current) => requestId === adminTicketRequest.current && current?.id === ticketId
                ? {
                    ...current,
                    status: savedStatus,
                    messages: [
                      ...(current.messages || []),
                      { id: -Date.now(), author_role: "admin", body: reply, created_at: Math.floor(Date.now() / 1000) },
                    ],
                  }
                : current);
              if (requestId === adminTicketRequest.current) setAdminTicketReply("");
              onNotice(`Reply sent on TP-${ticketId}.`);
              scheduleReconcile();
              void refreshAdminTicket(ticketId, requestId);
            } catch (error) {
              logDeskFailure("admin.support-reply", error);
              onNotice(
                error instanceof DeskApiError && customerSafeMessage(error.responseMessage)
                  ? customerSafeMessage(error.responseMessage)
                  : "TradeMemo could not send the reply. Please try again.",
              );
              scheduleReconcile();
              void refreshAdminTicket(ticketId, requestId);
            } finally {
              setPendingAdminActions((current) => {
                const next = { ...current };
                delete next[actionKey];
                return next;
              });
            }
          }}>{isAdminActionPending(adminTicketReplyKey) ? "Sending…" : "Send reply"} <Send /></button>
        </>}
      </AccessibleDialog>}
      {investorProfile && investorProfileEnvironment === environment && <AccessibleDialog
        className="admin-investor-dialog"
        label={`Investor history for ${investorProfile.name}`}
        onClose={() => {
          if (!investorProfilePending) {
            investorProfileRequest.current += 1;
            setInvestorProfile(null);
            setInvestorProfileEnvironment(null);
            setInvestorProfileStatus(null);
            setInvestorProfileReady(false);
          }
        }}
        dismissible={!investorProfilePending}
      >
        <div className="admin-investor-dialog-head">
          <div><h3>{investorProfile.name}</h3><p>{investorProfile.username ? `@${investorProfile.username.replace(/^@/, "")}` : `Telegram ID ${investorProfile.user_id}`}</p></div>
          <span>{investorProfileStatus?.updated_at ? `${investorProfileStatus.state === "stale" ? "Stale" : "Verified"} snapshot` : investorProfilePending ? "Loading…" : "Snapshot"}</span>
        </div>
        <div className="admin-investor-balance-grid">
          <div><small>Available</small><strong>{money(investorProfile.balance.available_usd)}</strong></div>
          <div><small>Locked</small><strong>{money(investorProfile.balance.locked_usd)}</strong></div>
          <div><small>Balance</small><strong>{money(investorProfile.balance.equity_usd)}</strong></div>
          <div><small>Total deposited</small><strong>{money(investorProfile.total_deposited_usd)}</strong></div>
        </div>
        {investorProfilePending ? <p role="status">Loading verified deposit and withdrawal history…</p> : investorProfileReady ? <div className="admin-investor-history">
          <section>
            <h4>Deposit history</h4>
            <AdminScrollableList label="Investor deposit history" emptyMessage="No settled deposits in this environment.">
              {investorProfile.deposits.map((item) => (
                <div className="admin-investor-history-row" key={`deposit:${item.id}`}>
                  <div>
                    <strong>{money(item.amount_usd)}</strong>
                    <small>{item.asset || "USD"}{item.chain ? ` · ${item.chain}` : ""}</small>
                  </div>
                  <div>
                    <small>{new Date(item.created_at * 1000).toLocaleString()}</small>
                    <span>{item.status}</span>
                  </div>
                </div>
              ))}
            </AdminScrollableList>
          </section>
          <section>
            <h4>Withdrawal history</h4>
            <AdminScrollableList label="Investor withdrawal history" emptyMessage="No withdrawals in this environment.">
              {investorProfile.withdrawals.map((item) => (
                <div className="admin-investor-history-row" key={`withdrawal:${item.id}`}>
                  <div>
                    <strong>{money(item.amount_usd)}</strong>
                    <small>{item.asset || "USD"}{item.chain ? ` · ${item.chain}` : ""}</small>
                  </div>
                  <div>
                    <small>{new Date(item.created_at * 1000).toLocaleString()}</small>
                    <span>{item.status}</span>
                  </div>
                </div>
              ))}
            </AdminScrollableList>
          </section>
        </div> : null}
      </AccessibleDialog>}
      <div className="admin-head">
        <div>
          <h2>Operations desk</h2>
        </div>
        <div className="admin-head-actions"><button className="text-action admin-help-trigger" onClick={() => setAdminHelpOpen(true)}>Admin help</button><div className="env-toggle">
          {(["mainnet", "testnet"] as const).map((item) => (
            <button
              className={environment === item ? "active" : ""}
              aria-pressed={environment === item}
              key={item}
              onClick={() => onEnvironment(item)}
            >
              {item}
            </button>
          ))}
        </div></div>
      </div>
      <GradientPanel className={"admin-table " + previewStyles.previewCard}>
        <div className={previewStyles.previewCardHeading}>
          <div>
            <span className="eyebrow">SIGN-IN PAGE PREVIEW</span>
            <h2>Handoff page V2</h2>
            <p>Review the TradeMemo copy and try the Telegram browser handoff. The current sign-in page remains the customer entry.</p>
          </div>
          <div className={previewStyles.previewCardActions}>
            <button className="small-action" type="button" onClick={() => setHandoffV2Open(true)}>View V2</button>
          </div>
        </div>
      </GradientPanel>
      <details className="admin-table admin-statistics" aria-labelledby="admin-statistics-title">
        <summary className="signer-control-reserve-summary">
          <div className="signer-control-header">
            <div className="signer-control-title">
              <h3 id="admin-statistics-title">Adoption &amp; funding statistics</h3>
              <p>Customer adoption and verified {environment} totals; auto-users excluded.</p>
            </div>
            <span className="signer-control-status">Expand</span>
          </div>
        </summary>
        <p className="mono" role="status" aria-live="polite">
          {admin.user_metrics_status?.updated_at
            ? `${admin.user_metrics_status.state === "stale" ? "Stale snapshot" : "Verified snapshot"} · ${new Date(admin.user_metrics_status.updated_at * 1000).toLocaleString()}${customerSafeMessage(admin.user_metrics_status.message) ? ` · ${customerSafeMessage(admin.user_metrics_status.message)}` : ""}`
            : admin.user_metrics_status?.message || "Statistics are unavailable until a verified snapshot is ready."}
        </p>
        <p className="mono" role="status" aria-live="polite">
          {admin.operations_status?.updated_at
            ? `Admin operations read model · ${admin.operations_status.state === "stale" ? "stale" : "fresh"} · ${new Date(admin.operations_status.updated_at * 1000).toLocaleString()}`
            : "Admin operations read model is preparing its first verified snapshot."}
        </p>
        {typeof admin.flashback_customer_net_losses_usd === "number" && (
          <div className="admin-statistics-grid">
            <div className="admin-statistic">
              <span>Flashback customer losses</span>
              <strong>{money(admin.flashback_customer_net_losses_usd)}</strong>
              <small>Settled mainnet losses · admin accounts excluded</small>
            </div>
          </div>
        )}
        {admin.user_metrics_status?.state === "unavailable" || !admin.user_metrics ? (
          <p role="status">No verified statistics are available; totals are not being shown as zero.</p>
        ) : (
          <div className="admin-statistics-grid">
            <div className="admin-statistic"><span>Bot started</span><strong>{admin.user_metrics.bot_started}</strong><small>unique customers since reset</small></div>
            <div className="admin-statistic"><span>Web App started</span><strong>{admin.user_metrics.web_started}</strong><small>unique customers since reset</small></div>
            <div className="admin-statistic"><span>Settled deposits</span><strong>{admin.user_metrics.deposits_settled.count}</strong><small>{money(admin.user_metrics.deposits_settled.amount_usd)}</small></div>
            <div className="admin-statistic"><span>Completed withdrawals</span><strong>{admin.user_metrics.withdrawals_completed.count}</strong><small>{money(admin.user_metrics.withdrawals_completed.amount_usd)}</small></div>
            <div className="admin-statistic"><span>Investors</span><strong>{admin.user_metrics.investors.users}</strong><small>{money(admin.user_metrics.investors.amount_usd)} deposited</small></div>
            <div className="admin-statistic"><span>Memecoin users</span><strong>{admin.user_metrics.memecoin.users}</strong><small>{money(admin.user_metrics.memecoin.amount_usd)} allocated</small></div>
            <div className="admin-statistic"><span>Synthetic users</span><strong>{admin.user_metrics.synthetic.users}</strong><small>{money(admin.user_metrics.synthetic.amount_usd)} allocated</small></div>
          </div>
        )}
      </details>
      <details
        className="admin-table admin-investor-directory"
        aria-labelledby="admin-investor-directory-title"
        onToggle={(event) => {
          setInvestorDirectoryOpen(event.currentTarget.open);
        }}
      >
        <summary className="signer-control-reserve-summary">
          <div className="signer-control-header">
            <div className="signer-control-title">
              <h3 id="admin-investor-directory-title">Investor directory</h3>
              <p>Read-only customer balances and settlement history from the Admin read model.</p>
            </div>
            <span className="signer-control-status">Expand</span>
          </div>
        </summary>
        {investorDirectoryPending && !investorDirectory ? <p role="status">Loading the verified investor directory…</p> : investorDirectory ? <>
          <div className="admin-investor-directory-meta" role="status" aria-live="polite">
            <span>{investorDirectory.length} investors</span>
            <span>{investorDirectoryStatus?.updated_at ? `${investorDirectoryStatus.state === "stale" ? "Stale" : "Verified"} · ${new Date(investorDirectoryStatus.updated_at * 1000).toLocaleString()}` : "Snapshot time unavailable"}</span>
          </div>
          <label className="admin-investor-filter">
            Find an investor
            <input value={investorFilter} onChange={(event) => setInvestorFilter(event.target.value)} placeholder="Name, @username, or Telegram ID" />
          </label>
          <AdminScrollableList key={investorFilter} label="Investor directory" className="admin-investor-list" emptyMessage="No investor matches that search.">
            {investorDirectory.filter((row) => {
              const query = investorFilter.trim().toLowerCase();
              return !query || `${row.name} ${row.username} ${row.user_id}`.toLowerCase().includes(query);
            }).map((row) => <button className="admin-investor-row" key={row.user_id} onClick={() => void openInvestorProfile(row)} disabled={investorProfilePending}>
              <span className="admin-investor-identity"><strong>{row.name}</strong><small>{row.username ? `@${row.username.replace(/^@/, "")}` : `ID ${row.user_id}`}</small></span>
              <span className="admin-investor-value"><small>Balance</small><strong>{money(row.balance.equity_usd)}</strong></span>
              <span className="admin-investor-value"><small>Deposited</small><strong>{money(row.total_deposited_usd)}</strong></span>
              <span className="admin-investor-open">View history</span>
            </button>)}
          </AdminScrollableList>
        </> : investorDirectoryReadFailed ? null : <p role="status">Open this section to load the verified investor directory.</p>}
      </details>
      <details
        className="admin-table admin-funding-activity"
        aria-labelledby="funding-activity-title"
        onToggle={(event) => setFundingActivityOpen(event.currentTarget.open)}
      >
        <summary className="signer-control-reserve-summary">
          <div className="signer-control-header">
            <div className="signer-control-title">
              <h3 id="funding-activity-title">Verified deposits &amp; withdrawals</h3>
              <p>Settled deposits and completed withdrawals</p>
            </div>
            <span className="signer-control-status">Expand</span>
          </div>
        </summary>
        <div className="signer-control-header admin-funding-activity-toolbar">
          <div className="signer-control-title">
            <p>Refreshes when opened. Use Refresh history to check again; times use your local timezone.</p>
          </div>
          <button
            className="small-action"
            type="button"
            disabled={fundingActivityPending.refresh}
            aria-busy={fundingActivityPending.refresh}
            onClick={() => void loadFundingActivity("refresh")}
          >
            {fundingActivityPending.refresh ? "Refreshing…" : "Refresh history"}
          </button>
        </div>
        {currentFundingActivityResolved && <div className="admin-investor-directory-meta" role="status" aria-live="polite">
          <span>{currentFundingActivity.length} records loaded{currentFundingActivityHasMore ? " · older records available" : ""}</span>
          {currentFundingActivityStatus && <span>{`${currentFundingActivityStatus.state === "stale" ? "Stale" : "Updated"} · ${fundingActivityTime(currentFundingActivityStatus.updated_at)}`}</span>}
        </div>}
        {currentFundingActivity.length > 0 && (
          <AdminScrollableList label="Verified deposits and withdrawals" className="admin-funding-activity-list">
            {currentFundingActivity.map((item) => (
              <div className="admin-investor-history-row admin-funding-activity-row" key={`${item.kind}:${item.id}`}>
                <div className="admin-funding-activity-user">
                  <strong>{item.kind === "deposit" ? "Deposit" : "Wallet withdrawal"} · {item.name}</strong>
                  <small>
                    {item.username
                      ? `@${item.username.replace(/^@/, "")}`
                      : `Telegram ID ${item.user_id}`}
                    {" · "}{item.asset || "USD"}{item.chain ? ` · ${item.chain}` : ""}
                  </small>
                </div>
                <div className="admin-funding-activity-meta">
                  <strong>{item.amount_usd > 0 ? `+${money(item.amount_usd)}` : money(item.amount_usd)}</strong>
                  <small>{fundingActivityTime(item.created_at)}</small>
                  <span>{item.status.replace(/_/g, " ")}</span>
                </div>
              </div>
            ))}
          </AdminScrollableList>
        )}
        {currentFundingActivityResolved && !fundingActivityPending.refresh && !currentFundingActivity.length && !currentFundingActivityError && (
          <p role="status">No verified deposits or completed withdrawals yet.</p>
        )}
        {currentFundingActivityHasMore && (
          <button
            className="small-action"
            type="button"
            disabled={fundingActivityPending.older}
            aria-busy={fundingActivityPending.older}
            onClick={() => void loadFundingActivity("older")}
          >
            {fundingActivityPending.older ? "Loading older records…" : "Load older records"}
          </button>
        )}
      </details>
      {withdrawalReview && (
        <AccessibleDialog
          label={withdrawalReview.action === "approve" ? "Review withdrawal acceptance" : withdrawalReview.action === "reject" ? "Review withdrawal rejection" : "Record withdrawal payment"}
          onClose={() => setWithdrawalReview(null)} dismissible={!withdrawalPendingKey}>
          <span className="eyebrow">ADMIN / FINAL CROSS-CHECK</span>
          <h2>
            {withdrawalReview.action === "approve"
              ? "Accept this withdrawal?"
              : withdrawalReview.action === "reject"
                ? "Reject this withdrawal?"
                : "Has this payout already been sent?"}
          </h2>
          <div className="fact-block">
            <span>ENVIRONMENT <b>{withdrawalReview.environment.toUpperCase()}</b></span>
            <span>USER <b>{withdrawalReview.row.user_id}</b></span>
            <span>AMOUNT <b>{money(withdrawalReview.row.amount_usd)}</b></span>
            <span>ASSET / NETWORK <b>{withdrawalReview.row.asset} / {withdrawalReview.row.chain}</b></span>
            <span>STATUS <b>{reviewedWithdrawal?.status || "No longer in queue"}</b></span>
          </div>
          <div className="mono-review">
            <span>DESTINATION</span><code>{withdrawalReview.row.address || "Destination unavailable — approval is blocked."}</code>
            <span>REQUEST ID</span><code>{withdrawalReview.row.id}</code>
          </div>
          {!withdrawalReviewCurrent && <p role="status">Checking the latest withdrawal queue before confirming this request.</p>}
          {withdrawalReview.action === "approve" && (
            <p>The automatic payout starts after acceptance. No admin transaction reference is needed; its card is queued after network confirmation.</p>
          )}
          {withdrawalReview.action === "mark_paid" && (
            <p>Only use this after you have sent the payout yourself. This records payment and queues the withdrawal card; it does not send funds.</p>
          )}
          {withdrawalError && <p role="alert">{withdrawalError}</p>}
          <button className={withdrawalReview.action === "reject" ? "danger-action" : "primary-action"}
            disabled={Boolean(withdrawalPendingKey) || !withdrawalReviewCurrent ||
              (withdrawalReview.action === "approve" && !withdrawalReview.row.address?.trim())}
            aria-busy={Boolean(withdrawalPendingKey)}
            onClick={() => void confirmWithdrawalReview()}>
            {withdrawalPendingKey
              ? "Submitting…"
              : withdrawalReview.action === "approve"
                ? "Accept & start payout"
                : withdrawalReview.action === "reject"
                  ? "Confirm rejection"
                  : "Mark paid & queue card"}
          </button>
          <button className="ghost-action" disabled={Boolean(withdrawalPendingKey)} onClick={() => setWithdrawalReview(null)}>Go back</button>
        </AccessibleDialog>
      )}
      {recoveryReview && (
        <AccessibleDialog label="Review recovery update" onClose={() => setRecoveryReview(null)} dismissible={!pendingRecovery}>
          <span className="eyebrow">ADMIN / RECOVERY REVIEW</span>
          <h2>{recoveryReview.status === "verified" ? "Mark recovery verified?" : recoveryReview.status === "treasury_review" ? "Send recovery to Treasury Review?" : "Reject recovery case?"}</h2>
          <div className="fact-block">
            <span>ENVIRONMENT <b>{environment.toUpperCase()}</b></span>
            <span>USER <b>{recoveryReview.row.user_id}</b></span>
            <span>ASSET / NETWORK <b>{recoveryReview.row.asset} / {recoveryReview.row.network}</b></span>
            <span>STATUS <b>{recoveryReview.row.status.replace("_", " ")}</b></span>
          </div>
          <p>{recoveryReview.status === "verified" ? "Confirm that the supporting evidence has been manually checked. This does not move funds." : recoveryReview.status === "treasury_review" ? "This changes the case routing to Treasury Review. It does not move funds." : "This records the rejection and closes this recovery path. Review the evidence before continuing."}</p>
          <button className={recoveryReview.status === "rejected" ? "danger-action" : "primary-action"} disabled={Boolean(pendingRecovery)} aria-busy={Boolean(pendingRecovery)} onClick={() => void confirmRecoveryReview()}>
            {pendingRecovery ? "Updating…" : recoveryReview.status === "verified" ? "Confirm verification" : recoveryReview.status === "treasury_review" ? "Confirm Treasury Review" : "Confirm rejection"}
          </button>
          <button className="ghost-action" disabled={Boolean(pendingRecovery)} onClick={() => setRecoveryReview(null)}>Go back</button>
        </AccessibleDialog>
      )}
      <div className="admin-grid">
        <details className="admin-category" open>
          <summary><strong>Review queues</strong><span>Sweeps, withdrawals, recovery, and support</span></summary>
          <div className="admin-category-grid">
        <GradientPanel className="admin-table">
          <div className="section-heading">
            <div>
              <span className="eyebrow">TREASURY SWEEP QUEUE</span>
              <h2>Pending movement</h2>
            </div>
            <span className="mono">{admin.sweep_queue.length} ROWS</span>
          </div>
          {admin.sweep_queue.length ? (
            <AdminScrollableList label="Pending movement">
              {admin.sweep_queue.map((row) => (
              <div className="admin-row" key={row.id}>
                <div>
                  <strong>
                    {row.asset} / {row.chain}
                  </strong>
                  <small className="mono">
                    {row.id.slice(0, 8)} / {row.status}
                  </small>
                </div>
                <button
                  className="small-action"
                  disabled={isAdminActionPending(`sweep:${row.id}:retry`)}
                  aria-busy={isAdminActionPending(`sweep:${row.id}:retry`)}
                  onClick={() =>
                    void post(
                      `/v1/admin/sweeps/${row.id}`,
                      { action: "retry" },
                      "Sweep retry requested.",
                      `sweep:${row.id}:retry`,
                    )
                  }
                >
                  {isAdminActionPending(`sweep:${row.id}:retry`) ? "Retrying…" : "Retry"}
                </button>
                <button
                  className="small-action"
                  disabled={isAdminActionPending(`sweep:${row.id}:manual`)}
                  aria-busy={isAdminActionPending(`sweep:${row.id}:manual`)}
                  onClick={() =>
                    void post(
                      `/v1/admin/sweeps/${row.id}`,
                      { action: "manual" },
                      "Manual sweep requested.",
                      `sweep:${row.id}:manual`,
                    )
                  }
                >
                  {isAdminActionPending(`sweep:${row.id}:manual`) ? "Requesting…" : "Manual"}
                </button>
              </div>
              ))}
            </AdminScrollableList>
          ) : (
            <p>No queued deposits.</p>
          )}
        </GradientPanel>
        <GradientPanel className="admin-table">
          <div className="section-heading">
            <div>
              <span className="eyebrow">DETECTED BELOW MINIMUM</span>
              <h2>Awaiting customer remainder</h2>
            </div>
            <span className="mono">{admin.deposit_detections?.length ?? 0} ROWS</span>
          </div>
          {admin.deposit_detections?.length ? (
            <AdminScrollableList label="Awaiting customer remainder">
              {admin.deposit_detections.map((row) => (
              <div className="admin-row" key={row.id}>
                <div>
                  <strong>{row.asset} / {row.chain}</strong>
                  <small className="mono">{row.id.slice(0, 8)} / awaiting remainder</small>
                </div>
              </div>
              ))}
            </AdminScrollableList>
          ) : (
            <p>No below-minimum deposits detected.</p>
          )}
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">WITHDRAWAL APPROVALS</span>
          <h2>High-friction review</h2>
          {admin.withdrawals.length ? (
            <AdminScrollableList label="Withdrawal approvals">
              {admin.withdrawals.map((row) => (
              <div className="admin-row withdrawal-review-row" key={row.id}>
                <div>
                  <strong>
                    {money(row.amount_usd)} {row.asset} / {row.chain}
                  </strong>
                  <small className="mono">
                    USER {row.user_id} / {row.status}
                  </small>
                </div>
                <div className="withdrawal-review-actions">
                  <button
                    className="small-action"
                    disabled={!canReviewWithdrawal(row.status, "approve") || withdrawalPendingKey === `${row.id}:approve`}
                    aria-busy={withdrawalPendingKey === `${row.id}:approve`}
                    onClick={() => reviewWithdrawal(row, "approve")}
                  >
                    {withdrawalPendingKey === `${row.id}:approve` ? "Accepting…" : "Accept"}
                  </button>
                  <button
                    className="small-action"
                    disabled={!canReviewWithdrawal(row.status, "reject") || withdrawalPendingKey === `${row.id}:reject`}
                    aria-busy={withdrawalPendingKey === `${row.id}:reject`}
                    onClick={() => reviewWithdrawal(row, "reject")}
                  >
                    {withdrawalPendingKey === `${row.id}:reject` ? "Rejecting…" : "Reject"}
                  </button>
                  {environment === "mainnet" && canReviewWithdrawal(row.status, "mark_paid") && (
                    <button
                      className="small-action"
                      disabled={withdrawalPendingKey === `${row.id}:mark_paid`}
                      aria-busy={withdrawalPendingKey === `${row.id}:mark_paid`}
                      onClick={() => reviewWithdrawal(row, "mark_paid")}
                    >
                      {withdrawalPendingKey === `${row.id}:mark_paid` ? "Recording…" : "Mark paid"}
                    </button>
                  )}
                </div>
              </div>
              ))}
            </AdminScrollableList>
          ) : (
            <p>No pending withdrawals.</p>
          )}
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">RECOVERY CASES</span>
          <h2>Manual recovery</h2>
          {admin.recovery_cases.length ? (
            <AdminScrollableList label="Recovery cases">
              {admin.recovery_cases.map((row) => (
              <div className="admin-row" key={row.id}>
                <div>
                  <strong>
                    RC-{row.id} / {row.asset} / {row.network}
                  </strong>
                  <small className="mono">
                    USER {row.user_id} / {row.status}
                  </small>
                </div>
                {row.status === "submitted" ? (
                  <>
                    <button
                      className="small-action"
                      disabled={pendingRecovery !== null}
                      onClick={() => reviewRecovery(row, "verified", "Marked verified after manual evidence review.", "Recovery marked verified. No funds were moved.")}
                    >
                      Review verification
                    </button>
                    <button
                      className="small-action"
                      disabled={pendingRecovery !== null}
                      onClick={() => reviewRecovery(row, "treasury_review", "Escalated for custody review.", "Recovery sent to Treasury Review.")}
                    >
                      Review for Treasury
                    </button>
                    <button
                      className="small-action"
                      disabled={pendingRecovery !== null}
                      onClick={() => reviewRecovery(row, "rejected", "Rejected after manual evidence review.", "Recovery rejected.")}
                    >
                      Review rejection
                    </button>
                  </>
                ) : row.status === "verified" ? (
                  <>
                    <button
                      className="small-action"
                      disabled={pendingRecovery !== null}
                      onClick={() => reviewRecovery(row, "treasury_review", "Escalated for custody review after evidence verification.", "Recovery sent to Treasury Review.")}
                    >
                      Review for Treasury
                    </button>
                    <button
                      className="small-action"
                      disabled={pendingRecovery !== null}
                      onClick={() => reviewRecovery(row, "rejected", "Rejected after verification review.", "Recovery rejected.")}
                    >
                      Review rejection
                    </button>
                  </>
                ) : row.status === "treasury_review" ? (
                  <button
                    className="small-action"
                    disabled={pendingRecovery !== null}
                    onClick={() => reviewRecovery(row, "rejected", "Rejected during treasury review.", "Recovery rejected.")}
                  >
                    Review rejection
                  </button>
                ) : (
                  <span className="status-chip review">{row.status.replace("_", " ")}</span>
                )}
              </div>
              ))}
            </AdminScrollableList>
          ) : (
            <p>No recovery cases.</p>
          )}
        </GradientPanel>
        <GradientPanel className="admin-table">
          <div className="section-heading">
            <div>
              <span className="eyebrow">SUPPORT QUEUE</span>
              <h2>Tracked user requests</h2>
            </div>
            <span className="mono">{admin.tickets.length} ROWS</span>
          </div>
          {admin.tickets.length ? (
            <AdminScrollableList label="Support queue">
              {admin.tickets.map((ticket) => {
              const status = ticketStatusOverrides[ticket.id] || ticket.status;
              const openKey = `support:${ticket.id}:open`;
              const takeKey = `support:${ticket.id}:take`;
              const closeKey = `support:${ticket.id}:close`;
              return (
              <div className="admin-row" key={ticket.id}>
                <div>
                  <strong>TP-{ticket.id} / {ticket.topic || "General"}</strong>
                  <small className="mono">
                    USER {ticket.user_id} / {ticket.first_name || ticket.username || "Telegram user"} / {status}
                  </small>
                  <small>{ticket.body}</small>
                </div>
                <button
                  className="small-action"
                  onClick={() => void openAdminTicket(ticket)}
                  disabled={isAdminActionPending(openKey)}
                  aria-busy={isAdminActionPending(openKey)}
                >
                  {isAdminActionPending(openKey) ? "Opening…" : "Open conversation"}
                </button>
                {(status === "open" || isAdminActionPending(takeKey)) && (
                  <button
                    className="small-action"
                    disabled={isAdminActionPending(takeKey)}
                    aria-busy={isAdminActionPending(takeKey)}
                    onClick={() => updateTicketStatus(ticket, "in_progress")}
                  >
                    {isAdminActionPending(takeKey) ? "Taking…" : "Take"}
                  </button>
                )}
                {(status !== "closed" || isAdminActionPending(closeKey)) && (
                  <button
                    className="small-action"
                    disabled={isAdminActionPending(closeKey)}
                    aria-busy={isAdminActionPending(closeKey)}
                    onClick={() => updateTicketStatus(ticket, "closed")}
                  >
                    {isAdminActionPending(closeKey) ? "Closing…" : "Close"}
                  </button>
                )}
              </div>
              );
              })}
            </AdminScrollableList>
          ) : (
            <p>No support tickets.</p>
          )}
        </GradientPanel>
          </div>
        </details>
        <details className="admin-category">
          <summary><strong>Accounts and community</strong><span>Account actions, event cards, and testnet activity</span></summary>
          <div className="admin-category-grid">
        <GradientPanel className="admin-table">
          <span className="eyebrow">ACCOUNT OPERATIONS</span>
          <h2>Fund or reset onboarding</h2>
          <label className="amount-field" htmlFor={`${fundingFieldId}-user`}>Telegram user ID</label>
          <input
            id={`${fundingFieldId}-user`}
            value={target}
            aria-label="Telegram user ID"
            onChange={(e) => { fundingFormRevision.current += 1; setTarget(e.target.value.replace(/\D/g, "")); setFundingOutcome(null); }}
            placeholder="Telegram user ID"
            inputMode="numeric"
          />
          <label className="amount-field" htmlFor={`${fundingFieldId}-amount`}>Credit amount in USD</label>
          <input
            id={`${fundingFieldId}-amount`}
            value={amount}
            aria-label="Credit amount in USD"
            onChange={(e) => { fundingFormRevision.current += 1; setAmount(e.target.value); setFundingOutcome(null); }}
            placeholder="Credit amount / USD"
            inputMode="decimal"
          />
          <label className="amount-field" htmlFor={`${fundingFieldId}-reason`}>Funding reason</label>
          <input
            id={`${fundingFieldId}-reason`}
            value={reason}
            aria-label="Funding reason"
            onChange={(e) => { fundingFormRevision.current += 1; setReason(e.target.value); setFundingOutcome(null); }}
            placeholder="Funding reason"
          />
          <p className="security-feedback" role="status">
            {!/^[0-9]+$/.test(target)
              ? "Funding requires a numeric Telegram user ID."
              : !validFunding
                ? "Funding also needs a positive USD amount and a clear reason."
                : fundingState.status}
          </p>
          <label className="amount-field" htmlFor={`${fundingFieldId}-onboarding-user`}>User to reset · Telegram ID or @username</label>
          <input
            id={`${fundingFieldId}-onboarding-user`}
            value={onboardingTarget}
            aria-label="User to reset onboarding by Telegram ID or username"
            aria-describedby={`${fundingFieldId}-onboarding-help`}
            onChange={(event) => setOnboardingTarget(event.target.value)}
            placeholder="@username or numeric Telegram ID"
            autoCapitalize="none"
            autoComplete="off"
            maxLength={33}
          />
          <p className="security-feedback" id={`${fundingFieldId}-onboarding-help`} role="status">
            Resets channel verification, onboarding progress, and Terms acceptance, and invalidates existing browser sessions and sign-in links. Admin access, balances, security, and account history are retained.
          </p>
          <div className="admin-actions">
            <button
              className="small-action"
              disabled={!validFunding || pendingAccountActions.fund}
              aria-busy={pendingAccountActions.fund}
              onClick={() => void fundUser()}
            >
              {fundingState.buttonLabel}
            </button>
            <button
              className="danger-action"
              disabled={!validOnboardingTarget || pendingAccountActions.onboarding}
              aria-busy={pendingAccountActions.onboarding}
              onClick={() =>
                void runAccountAction(
                  "onboarding",
                  "/v1/admin/onboarding/reset",
                  { target: normalizedOnboardingTarget },
                  "Onboarding reset; existing browser sessions and sign-in links revoked.",
                  true,
                )
              }
            >
              {pendingAccountActions.onboarding ? "Resetting…" : "Reset onboarding"}
            </button>
          </div>
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">COMMUNITY EVENT CARDS</span>
          <h2>Dedicated activity feed</h2>
          <p>Posts confirmed activity to <strong>@TradememoLab</strong>. Deposits, top-ups, withdrawals, Flashback, and big-win cards all use topic 2.</p>
          <p className="mono">
            {admin.community_cards?.renderer?.ready ? "RENDERER READY" : "RENDERER UNAVAILABLE"} / {admin.community_cards?.config?.enabled ? "PUBLICATION ON" : "PUBLICATION OFF"} / {admin.community_cards?.config?.stress_test_presentation ? "DEMO STRESS FORMAT" : "TEST LABELS"}
          </p>
          <small>{customerSafeMessage(admin.community_cards?.renderer?.reason) || "Renderer status unavailable."}</small>
          <small className="mono">FIXED CHANNEL  @TradememoLab / FINANCIAL + FLASHBACK TOPIC 2</small>
          <div className="admin-actions">
            <button
              className="small-action"
              disabled={!admin.community_cards?.config?.group || isAdminActionPending("community:verify")}
              aria-busy={isAdminActionPending("community:verify")}
              onClick={() => void post("/v1/admin/community-cards/verify", {}, "Telegram posting permission confirmed.", "community:verify")}
            >
              {isAdminActionPending("community:verify") ? "Checking…" : "Check permission"}
            </button>
            <button
              className={admin.community_cards?.config?.enabled ? "danger-action" : "primary-action"}
              disabled={isAdminActionPending("community:publication") || (!admin.community_cards?.config?.enabled && (!admin.community_cards?.config?.group || !admin.community_cards?.renderer?.ready))}
              aria-busy={isAdminActionPending("community:publication")}
              onClick={() => void post("/v1/admin/community-cards/enabled", { enabled: !admin.community_cards?.config?.enabled }, admin.community_cards?.config?.enabled ? "Community cards disabled." : "Community cards enabled.", "community:publication")}
            >
              {isAdminActionPending("community:publication") ? "Updating…" : admin.community_cards?.config?.enabled ? "Disable publication" : "Enable publication"}
            </button>
            <button
              className="small-action"
              disabled={!admin.community_cards?.config?.group || isAdminActionPending("community:presentation")}
              aria-busy={isAdminActionPending("community:presentation")}
              onClick={() => void post("/v1/admin/community-cards/stress-test-presentation", { enabled: !admin.community_cards?.config?.stress_test_presentation }, admin.community_cards?.config?.stress_test_presentation ? "Testnet cards will show their test label." : "Testnet cards will use the customer card presentation.", "community:presentation")}
            >
              {isAdminActionPending("community:presentation") ? "Updating…" : admin.community_cards?.config?.stress_test_presentation ? "Use test labels" : "Match customer cards"}
            </button>
            <button
              className="small-action"
              disabled={!admin.community_cards?.config?.group || !admin.community_cards?.renderer?.ready || isAdminActionPending("community:test")}
              aria-busy={isAdminActionPending("community:test")}
              onClick={() => void post("/v1/admin/community-cards/test", {}, "Simulated Testnet deposit card queued for topic 2.", "community:test")}
            >
              {isAdminActionPending("community:test") ? "Queuing…" : "Send simulated deposit test"}
            </button>
          </div>
          <small>One $1 simulated Testnet deposit-style card goes to topic 2. It creates no deposit intent, balance, or ledger change, and does not enable activity publication.</small>
          {!admin.community_cards?.config?.enabled && (
            <small className="mono">LIVE CUSTOMER ACTIVITY REMAINS OFF UNTIL PUBLICATION IS ENABLED</small>
          )}
          <div className="admin-row">
            <div>
              <strong>{Number(admin.community_cards?.counts?.queued || 0) + Number(admin.community_cards?.counts?.retry || 0)} waiting / {Number(admin.community_cards?.counts?.sent || 0)} sent</strong>
              <small className="mono">{Number(admin.community_cards?.counts?.needs_review || 0)} NEED MANUAL REVIEW / DELIVERY IS SERIALIZED</small>
            </div>
          </div>
          <AdminScrollableList label="Community card events needing review" emptyMessage="No community card events need review.">
            {(admin.community_cards?.events || []).filter((event) => event.status === "needs_review").map((event) => (
            <div className="admin-row" key={event.id}>
              <div>
                <strong>{event.kind.replace(/_/g, " ")} / {event.id.slice(0, 8)}</strong>
                <small className="mono">ATTEMPTS {event.attempts} / {customerSafeMessage(event.render_error) || "delivery outcome needs review"}</small>
              </div>
              <button className="small-action" disabled={isAdminActionPending(`community:${event.id}:retry`)} aria-busy={isAdminActionPending(`community:${event.id}:retry`)} onClick={() => void post(`/v1/admin/community-cards/${event.id}/retry`, {}, "Card queued for an explicit retry.", `community:${event.id}:retry`)}>{isAdminActionPending(`community:${event.id}:retry`) ? "Retrying…" : "Retry"}</button>
            </div>
            ))}
          </AdminScrollableList>
          <small>Retry only after checking Telegram: an unknown send outcome can create a duplicate post. Group membership is managed through Telegram’s invite or community flow.</small>
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">AUTO-USER LOAD ACTIVITY</span>
          <h2>Simulated deposits + Flashback Direction</h2>
          <p>
            Import a UTF-8 <span className="mono">.csv</span>, <span className="mono">.tsv</span>, <span className="mono">.txt</span>, or <span className="mono">.json</span> name list. Every account and event in this section is synthetic Testnet data only; it cannot fund or message real customer accounts.
          </p>
          <div className="admin-row">
            <div>
              <strong>Duplicates stay protected</strong>
              <small>Names already in an active run are skipped. Cancelled or completed history stays intact; a fresh run creates new synthetic accounts.</small>
            </div>
          </div>
          <div className="admin-row">
            <div>
              <strong>Deposits fund Flashback Direction</strong>
              <small>Each account receives simulated Testnet deposits and eligible accounts run Flashback Direction. No real wallet funding or customer notification is created.</small>
            </div>
          </div>
          <p className="mono">TESTNET LEDGER ONLY / NO MAINNET FUNDING / NO REAL CUSTOMER MESSAGES / AUTO-USER ACTIVITY CARDS ONLY</p>
          <label className="amount-field" htmlFor={autouserFileId}>Auto-user names file</label>
          <input
            ref={autouserFileRef}
            id={autouserFileId}
            type="file"
            accept=".csv,.tsv,.txt,.json,text/csv,text/tab-separated-values,text/plain,application/json"
            aria-describedby={autouserError ? autouserErrorId : undefined}
            onChange={(event) => {
              const file = event.target.files?.[0] || null;
              if (!file) {
                setAutouserFile(null);
                return;
              }
              const extension = file.name.toLowerCase().split(".").pop();
              if (!extension || !["csv", "tsv", "txt", "json"].includes(extension)) {
                setAutouserFile(null);
                event.currentTarget.value = "";
                setAutouserError("Choose a CSV, TSV, TXT, or JSON file.");
                return;
              }
              if (file.size > 5 * 1024 * 1024) {
                setAutouserFile(null);
                event.currentTarget.value = "";
                setAutouserError("The names file is larger than 5 MB. Split it into smaller uploads.");
                return;
              }
              setAutouserFile(file);
              setAutouserError("");
            }}
          />
          <label className="amount-field" htmlFor={autouserMinimumId}>Minimum testnet deposit in USD
            <input id={autouserMinimumId} value={autouserMinimum} inputMode="decimal" aria-describedby={autouserError ? autouserErrorId : undefined} onChange={(event) => { setAutouserMinimum(event.target.value); setAutouserError(""); }} placeholder="Minimum / USD" />
          </label>
          <label className="amount-field" htmlFor={autouserMaximumId}>Maximum testnet deposit in USD
            <input id={autouserMaximumId} value={autouserMaximum} inputMode="decimal" aria-describedby={autouserError ? autouserErrorId : undefined} onChange={(event) => { setAutouserMaximum(event.target.value); setAutouserError(""); }} placeholder="Maximum / USD" />
          </label>
          <small>{autouserInputHint}</small>
          <label className="check-confirm">
            <input type="checkbox" checked={autouserConfirmed} onChange={(event) => { setAutouserConfirmed(event.target.checked); setAutouserError(""); }} />
            I understand this schedules simulated Testnet deposits and Flashback Direction only—not real transfers.
          </label>
          <button className="primary-action" disabled={!canQueueAutouserRun} aria-busy={autouserPending} onClick={() => void submitAutouserRun()}>
            {autouserPending ? "Queuing Testnet run…" : "Queue Testnet run"}
          </button>
          {autouserError && <small id={autouserErrorId} className="security-feedback" role="alert">{autouserError}</small>}
          <div className="admin-row">
            <div>
              <strong>{Number(autouserData?.totals?.scheduled_events || 0).toLocaleString()} simulated deposits queued</strong>
              <small className="mono">{Number(autouserData?.totals?.completed_events || 0).toLocaleString()} simulated funding events complete / {Number(autouserData?.totals?.completed_flashback_actions || 0).toLocaleString()} Flashback steps complete / {Number(autouserData?.totals?.blocked_events || 0).toLocaleString() + Number(autouserData?.totals?.blocked_actions || 0).toLocaleString()} waiting safely / {Number(autouserData?.totals?.failed_imports || 0).toLocaleString()} import rows needing retry</small>
              {(autouserData?.forecast || []).length > 0 && <small className="mono">UPCOMING ACTIVITY ({autouserData?.timezone || "Africa/Lagos"}): {autouserData?.forecast?.[0]?.date} → {autouserData?.forecast?.[Math.min((autouserData?.forecast?.length || 1) - 1, 13)]?.date} / {Math.min((autouserData?.forecast || []).length, 14)} ACTIVE DAYS SHOWN</small>}
            </div>
          </div>
          {autouserData && <AdminScrollableList label="Upcoming auto-user activity" emptyMessage="No upcoming activity is scheduled.">
            {(autouserData.forecast || []).slice(0, 14).map((day) => (
            <div className="admin-row" key={day.date}>
              <div>
                <strong>{day.date} / {Number(day.total || 0).toLocaleString()} planned steps</strong>
                <small className="mono">{Number(day.deposits || 0).toLocaleString()} deposits / {Number(day.withdrawals || 0).toLocaleString()} withdrawals / {Number(day.topups || 0).toLocaleString()} top-ups / {Number(day.flashbacks || 0).toLocaleString()} Flashback steps</small>
              </div>
              <div className="admin-actions">
                {environment === "testnet" ? (
                  <button
                    className="small-action"
                    disabled={Boolean(autouserScheduleLoadPending[day.date])}
                    aria-busy={Boolean(autouserScheduleLoadPending[day.date])}
                    onClick={() => void openAutouserSchedule(day.date)}
                  >
                    {autouserScheduleLoadPending[day.date] ? "Loading times…" : "View exact times"}
                  </button>
                ) : (
                  <small className="mono">Switch to Testnet to view times</small>
                )}
              </div>
            </div>
            ))}
          </AdminScrollableList>}
          <h3>Run history</h3>
          <AdminScrollableList label="Auto-user run history">
            {autouserRuns.map((run) => (
            <div className="admin-row" key={run.id}>
              <div>
                <strong>{run.status === "paused" && !run.import_complete ? "importing" : run.status.replace("_", " ")} / {run.id.slice(0, 8)}</strong>
                <small className="mono">{run.status === "paused" && !run.import_complete ? `${Number(run.imported_accounts || 0).toLocaleString()}/${Number(run.imported_users || 0).toLocaleString()} accounts prepared / ${Number(run.pending_imports || 0).toLocaleString()} remaining / ${Number(run.failed_imports || 0).toLocaleString()} rows need retry` : `${Number(run.completed_events || 0).toLocaleString()} simulated funding events complete / ${Number(run.completed_flashback_actions || 0).toLocaleString()} Flashback steps complete / ${Number(run.scheduled_actions || 0).toLocaleString()} actions queued`}</small>
              </div>
              <div className="admin-actions">
                {run.status === "scheduled" && <button className="small-action" disabled={Boolean(autouserRunPending[`${run.id}:pause`])} aria-busy={Boolean(autouserRunPending[`${run.id}:pause`])} onClick={() => void updateAutouserRun(run.id, "pause")}>{autouserRunPending[`${run.id}:pause`] ? "Pausing…" : "Pause"}</button>}
                {run.status === "paused" && Boolean(run.import_complete) && <button className="small-action" disabled={Boolean(autouserRunPending[`${run.id}:resume`])} aria-busy={Boolean(autouserRunPending[`${run.id}:resume`])} onClick={() => void updateAutouserRun(run.id, "resume")}>{autouserRunPending[`${run.id}:resume`] ? "Resuming…" : "Resume"}</button>}
                {(run.status === "scheduled" || run.status === "paused") && <button className="small-action" disabled={Boolean(autouserRunPending[`${run.id}:cancel`])} onClick={() => setAutouserCancelRun(run)}>{autouserRunPending[`${run.id}:cancel`] ? "Cancelling…" : "Review cancel"}</button>}
              </div>
            </div>
            ))}
          </AdminScrollableList>
          <div className="admin-row">
            <small className="mono">{autouserRunCount === 0 ? "No auto-user runs yet." : `Showing ${autouserRunOffset + 1}–${Math.min(autouserRunOffset + autouserRuns.length, autouserRunCount)} of ${autouserRunCount} runs`}</small>
            <div className="admin-actions">
              <button className="small-action" disabled={autouserRunOffset <= 0 || Boolean(autouserPagePending["page:previous"])} aria-busy={Boolean(autouserPagePending["page:previous"])} onClick={() => void loadAutouserPage(Math.max(0, autouserRunOffset - autouserRunLimit), "previous")}>{autouserPagePending["page:previous"] ? "Loading…" : "Previous runs"}</button>
              <button className="small-action" disabled={autouserRunOffset + autouserRuns.length >= autouserRunCount || Boolean(autouserPagePending["page:next"])} aria-busy={Boolean(autouserPagePending["page:next"])} onClick={() => void loadAutouserPage(autouserRunOffset + autouserRunLimit, "next")}>{autouserPagePending["page:next"] ? "Loading…" : "More runs"}</button>
            </div>
          </div>
          {(autouserData?.issues || []).length > 0 && <>
            <h3>Auto-retry and blocked issues</h3>
            <AdminScrollableList label="Auto-user retry and blocked issues">
              {(autouserData.issues || []).map((issue) => {
              const issueKey = `retry:${issue.issue_type}:${issue.issue_id}`;
              const issueDetail = customerSafeMessage(issue.last_error) || "Action requires attention.";
              return <div className="admin-row" key={`${issue.issue_type}:${issue.issue_id}`}>
                <div>
                  <strong>{issue.kind.replace(/_/g, " ")} / run {issue.run_id.slice(0, 8)}{issue.issue_count > 1 ? ` / ${issue.issue_count} rows` : ""}</strong>
                  <small className="mono">{issue.retryable ? "READY FOR MANUAL RETRY" : "AUTOMATIC RETRY OR OPERATOR REVIEW"} / ATTEMPT {issue.attempts} / {issueDetail}</small>
                </div>
                {Boolean(issue.retryable) && <button className="small-action" disabled={Boolean(autouserRunPending[issueKey])} aria-busy={Boolean(autouserRunPending[issueKey])} onClick={() => void retryAutouserIssue(issue)}>{autouserRunPending[issueKey] ? "Retrying…" : "Retry issue"}</button>}
              </div>;
              })}
            </AdminScrollableList>
          </>}
        </GradientPanel>
          </div>
        </details>
        <details className="admin-category" onToggle={(event) => setSystemControlsOpen(event.currentTarget.open)}>
          <summary><strong>System controls and activity</strong><span>Runtime settings, markets, notices, treasury, and settlements</span></summary>
          <div className="admin-category-grid">
        <GradientPanel className="admin-table">
          <span className="eyebrow">CUSTOMER NAVIGATION</span>
          <h2>Live Desk tab</h2>
          <p>Hide the Live Desk tab from desktop and mobile navigation while the feature is being updated. Existing alerts and saved data are unchanged.</p>
          <div className="admin-row">
            <div>
              <strong>Current visibility</strong>
              <small className="mono">{liveDeskEnabled ? "VISIBLE" : "HIDDEN"}</small>
            </div>
            <button
              className="small-action"
              disabled={isAdminActionPending("feature:live_desk_enabled")}
              aria-busy={isAdminActionPending("feature:live_desk_enabled")}
              onClick={() => {
                const nextEnabled = !liveDeskEnabled;
                void post(
                  "/v1/admin/settings",
                  { key: "live_desk_enabled", value: nextEnabled ? "true" : "false" },
                  `Live Desk tab ${nextEnabled ? "shown" : "hidden"}.`,
                  "feature:live_desk_enabled",
                  () => onLiveDeskEnabledChange(nextEnabled),
                );
              }}
            >
              {isAdminActionPending("feature:live_desk_enabled")
                ? liveDeskEnabled ? "Hiding Live Desk…" : "Showing Live Desk…"
                : liveDeskEnabled ? "Hide Live Desk tab" : "Show Live Desk tab"}
            </button>
          </div>
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">NEW CUSTOMER CONTRACTS</span>
          <h2>Flashback Direction route</h2>
          <p>Choose which settlement route new web and Telegram Direction contracts use. Open contracts keep their saved route and terms. Auto-user contracts always stay on V1.</p>
          <div className="admin-row">
            <div>
              <strong>Current route</strong>
              <small className="mono">{flashbackDirectionRoute.toUpperCase()} · {flashbackDirectionRoute === "v1" ? "KRAKEN MARKET SETTLEMENT" : "COMMITTED CUSTOMER SETTLEMENT"}</small>
            </div>
            <button
              className="small-action"
              disabled={isAdminActionPending("feature:flashback-direction-route")}
              aria-busy={isAdminActionPending("feature:flashback-direction-route")}
              onClick={() => void post(
                "/v1/admin/settings",
                { key: "flashback_direction_settlement_version", value: nextFlashbackDirectionRoute },
                `New Flashback Direction contracts now use ${nextFlashbackDirectionRoute.toUpperCase()}.`,
                "feature:flashback-direction-route",
              )}
            >
              {isAdminActionPending("feature:flashback-direction-route")
                ? "Changing route…"
                : `Switch new contracts to ${nextFlashbackDirectionRoute.toUpperCase()}`}
            </button>
          </div>
        </GradientPanel>
        <GradientPanel className="admin-table">
          <h2>Payment provider</h2>
          <p>Choose the provider for new web app deposits and withdrawals for every customer. Existing routes and requests keep their saved provider. LiamFi invoices expire after 24 hours.</p>
          <div className="admin-row">
            <div>
              <strong>Active provider</strong>
              <small className="mono">{activeWebPaymentProvider.toUpperCase()}</small>
            </div>
          </div>
          <div className="admin-actions">
            <button
              type="button"
              className="small-action"
              disabled={isAdminActionPending("payment-provider:webapp")}
              aria-busy={isAdminActionPending("payment-provider:webapp")}
              aria-pressed={activeWebPaymentProvider === "liamfi"}
              onClick={() => void switchWebPaymentProvider()}
            >
              {isAdminActionPending("payment-provider:webapp")
                ? `Switching to ${webPaymentProviderPendingTarget === "liamfi" ? "LiamFi" : "2328"}…`
                : `Switch to ${activeWebPaymentProvider === "2328" ? "LiamFi" : "2328"}`}
            </button>
          </div>
        </GradientPanel>
        <GradientPanel className="admin-table deposit-bonus-control">
          <span className="eyebrow">MAINNET DEPOSITS</span>
          <h2>Deposit bonus</h2>
          <p>Applies to future confirmed mainnet deposits. It increases the available balance only; the customer’s deposit card and history continue to show the amount paid.</p>
          <div className="admin-row">
            <div>
              <strong>Active bonus</strong>
              <small className="mono">{activeDepositBonus}%</small>
            </div>
          </div>
          <label className="amount-field" htmlFor="deposit-bonus-percentage">Deposit bonus percentage</label>
          <div className="deposit-bonus-fields">
            <input
              id="deposit-bonus-percentage"
              value={depositBonusDraft}
              inputMode="decimal"
              min="0"
              max="100"
              step="0.01"
              aria-describedby="deposit-bonus-help"
              onChange={(event) => setDepositBonusDraft(event.target.value)}
            />
            <span aria-hidden="true">%</span>
          </div>
          <input
            className="deposit-bonus-slider"
            type="range"
            min="0"
            max="100"
            step="0.01"
            value={Number.isFinite(Number(depositBonusDraft)) ? Math.min(100, Math.max(0, Number(depositBonusDraft))) : 0}
            aria-label="Deposit bonus percentage slider"
            onChange={(event) => setDepositBonusDraft(event.target.value)}
          />
          <small id="deposit-bonus-help" className="form-help">0–100%, with up to two decimal places. Existing deposits never change.</small>
          <button
            className="primary-action"
            disabled={!validDepositBonus || isAdminActionPending("deposit-bonus:save")}
            aria-busy={isAdminActionPending("deposit-bonus:save")}
            onClick={() => void post(
              "/v1/admin/settings",
              { key: "deposit_bonus_percentage", value: depositBonusDraft.trim() },
              "Deposit bonus saved.",
              "deposit-bonus:save",
              (response) => {
                if (typeof response.value === "string") setDepositBonusDraft(response.value);
              },
              true,
            )}
          >
            {isAdminActionPending("deposit-bonus:save") ? "Saving bonus…" : "Save deposit bonus"}
          </button>
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">GAME ROLL</span>
          <h2>Daily target</h2>
          <p>Sets the normal target for $35+ allocations across Synthetic, Memecoin, and Arbitrage. Smaller allocations keep their existing 2–4% roll.</p>
          <div className="admin-row">
            <div>
              <strong>Active target</strong>
              <small className="mono">{dailyRollTarget ? `${dailyRollTarget.target_percent}%` : "—"}</small>
            </div>
            <small className="mono">$35+ allocations</small>
          </div>
          <label className="amount-field" htmlFor="daily-roll-target-percent">Normal daily target</label>
          <div className="deposit-bonus-fields">
            <input
              id="daily-roll-target-percent"
              value={dailyRollTargetDraft}
              inputMode="decimal"
              min={dailyRollTarget?.min_percent ?? 2}
              max={dailyRollTarget?.max_percent ?? 4}
              step="0.01"
              aria-describedby="daily-roll-target-help"
              onChange={(event) => setDailyRollTargetDraft(event.target.value)}
            />
            <span aria-hidden="true">%</span>
          </div>
          <input
            className="deposit-bonus-slider"
            type="range"
            min={dailyRollTarget?.min_percent ?? 2}
            max={dailyRollTarget?.max_percent ?? 4}
            step="0.01"
            value={validDailyRollTarget ? parsedDailyRollTarget : dailyRollTarget?.target_percent ?? 2}
            aria-label="Normal daily target percentage slider"
            onChange={(event) => setDailyRollTargetDraft(event.target.value)}
          />
          <small id="daily-roll-target-help" className="form-help">Choose 2–4%. The active UTC-day roll stays unchanged.</small>
          <button
            className="primary-action"
            disabled={!validDailyRollTarget || isAdminActionPending("daily-roll-target:save")}
            aria-busy={isAdminActionPending("daily-roll-target:save")}
            onClick={() => void saveDailyRollTarget()}
          >
            {isAdminActionPending("daily-roll-target:save") ? "Saving target…" : "Save daily target"}
          </button>
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">SETTINGS EDITOR</span>
          <h2>Runtime controls</h2>
          <select
            value={settingKey}
            aria-label="Runtime setting"
            onChange={(e) => setSettingKey(e.target.value)}
          >
            <option value="min_bot_investment_usd">Bot minimum</option>
            <option value="deposit_min_usd">Deposit minimum</option>
            <option value="withdraw_min_usd">Withdrawal minimum</option>
            <option value="community_url">Community link</option>
            <option value="popup_ttl_seconds">Popup cleanup seconds</option>
          </select>
          <input
            value={settingValue}
            aria-label="New runtime setting value"
            onChange={(e) => setSettingValue(e.target.value)}
            placeholder="New value"
          />
          <button
            className="primary-action"
            disabled={!settingValue.trim() || isAdminActionPending(`settings:${settingKey}`)}
            aria-busy={isAdminActionPending(`settings:${settingKey}`)}
            onClick={() =>
              void post(
                "/v1/admin/settings",
                { key: settingKey, value: settingValue },
                "Runtime setting saved.",
                `settings:${settingKey}`,
              )
            }
          >
            {isAdminActionPending(`settings:${settingKey}`) ? "Saving…" : "Save rule"}
          </button>
          {admin.settings.slice(0, 5).map((row) => (
            <div className="admin-row" key={row.key}>
              <strong>{row.key}</strong>
              <small className="mono">{row.value}</small>
            </div>
          ))}
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">BROADCAST COMPOSER</span>
          <h2>Send a desk notice</h2>
          <p>Broadcasts reach real customer accounts only. Imported Testnet/auto-user accounts are excluded from “All bot users.”</p>
          <label className="amount-field">Audience
            <select
              value={broadcastScope}
              aria-label="Broadcast audience"
              onChange={(event) => {
                setBroadcastScope(event.target.value as "all" | "user" | "channel" | "group");
                setBroadcastTarget("");
              }}
            >
              <option value="all">All bot users</option>
              <option value="user">One bot user</option>
              <option value="channel">Telegram channel</option>
              <option value="group">Telegram group</option>
            </select>
          </label>
          {broadcastNeedsTarget && (
            <label className="amount-field">
              {broadcastScope === "user" ? "Telegram user ID or @username" : `${broadcastScope === "channel" ? "Channel" : "Group"} @username or chat ID`}
              <input
                value={broadcastTarget}
                aria-label="Broadcast destination"
                onChange={(event) => setBroadcastTarget(event.target.value.trim())}
                placeholder={broadcastScope === "user" ? "Telegram user ID or @username" : "@destination or -100…"}
              />
            </label>
          )}
          <textarea
            value={broadcast}
            aria-label="Operational broadcast message"
            onChange={(e) => setBroadcast(e.target.value)}
            placeholder="Operational message"
            maxLength={4000}
          />
          {broadcastScope === "all" ? (
            <label className="amount-field">Confirm all-user delivery
              <input
                value={confirm}
                aria-label="Broadcast confirmation: type SEND ALL"
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Type SEND ALL to queue all users"
              />
            </label>
          ) : (
            <small className="mono">ONE DESTINATION / DELIVERY IS QUEUED AND RECORDED</small>
          )}
          <button
            className="primary-action"
            disabled={!canSendBroadcast}
            aria-busy={broadcastPending}
            onClick={() => void sendBroadcast()}
          >
            {broadcastPending ? "Queuing broadcast…" : "Queue broadcast"} <Send />
          </button>
          {(admin.broadcasts || []).slice(0, 3).map((row) => (
            <div className="admin-row" key={row.id}>
              <div>
                <strong>{row.scope === "all" ? "All bot users" : row.target || row.scope} / {row.status}</strong>
                <small className="mono">{Number(row.sent_count).toLocaleString()}/{Number(row.total_recipients).toLocaleString()} DELIVERED / {Number(row.failed_count).toLocaleString()} FAILED</small>
              </div>
            </div>
          ))}
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">ADMIN MEMBERS</span>
          <h2>Current access</h2>
          <p>New-user alerts are muted automatically if Telegram reports that an admin blocked the bot. This does not change admin access.</p>
          <AdminScrollableList label="Admin members" emptyMessage="No administrators are configured.">
            {admin.members.map((member) => (
            <div className="admin-row admin-member-row" key={member.user_id}>
              <div>
                <strong>{member.first_name || "Telegram user"}</strong>
                <small className="mono">
                  {member.username ? `@${member.username}` : member.user_id}
                  {" · New-user alerts "}
                  {member.new_user_alerts_enabled === false || member.new_user_alerts_enabled === 0 ? "muted" : "on"}
                </small>
              </div>
              <button
                className="small-action"
                disabled={isAdminActionPending(`admin:member:${member.user_id}:new-user-alerts`)}
                aria-busy={isAdminActionPending(`admin:member:${member.user_id}:new-user-alerts`)}
                onClick={() => {
                  const enabled = member.new_user_alerts_enabled === false || member.new_user_alerts_enabled === 0;
                  void post(
                    `/v1/admin/members/${member.user_id}/new-user-alerts`,
                    { enabled },
                    enabled ? "New-user alerts enabled." : "New-user alerts muted.",
                    `admin:member:${member.user_id}:new-user-alerts`,
                  );
                }}
              >
                {isAdminActionPending(`admin:member:${member.user_id}:new-user-alerts`)
                  ? "Saving…"
                  : member.new_user_alerts_enabled === false || member.new_user_alerts_enabled === 0
                    ? "Enable alerts"
                    : "Mute alerts"}
              </button>
            </div>
            ))}
          </AdminScrollableList>
          <input
            value={adminMember}
            aria-label="Administrator Telegram user ID or username"
            onChange={(event) => setAdminMember(event.target.value.trim())}
            placeholder="Telegram user ID or @username"
          />
          <small>
            A username must belong to someone who has already started the bot.
          </small>
          <button
            className="primary-action"
            disabled={!validTarget || isAdminActionPending("admin:member:add")}
            aria-busy={isAdminActionPending("admin:member:add")}
            onClick={() =>
              void post(
                "/v1/admin/members",
                { user_id: adminMember },
                "Administrator access updated.",
                "admin:member:add",
              ).then((saved) => {
                if (saved) setAdminMember("");
              })
            }
          >
            {isAdminActionPending("admin:member:add") ? "Adding…" : "Add administrator"} <ShieldCheck />
          </button>
        </GradientPanel>
        <GradientPanel className="admin-table">
          <span className="eyebrow">SYNTHETIC CONTROLS</span>
          <h2>Live settlement and exposure</h2>
          <p>These controls apply to the shared engine. Mainnet and testnet balances remain isolated.</p>
          <div className="admin-row">
            <div><strong>Live settlement</strong><small className="mono">RESERVE REQUIRED</small></div>
            <button className="small-action" disabled>Unavailable</button>
          </div>
          {!syntheticConfigLoaded ? null : <>
          <div className="admin-row">
            <div><strong>Global entry pause</strong><small className="mono">{syntheticConfig.global_trading_pause === "true" ? "PAUSED" : "OPEN"}</small></div>
            <button className={syntheticConfig.global_trading_pause === "true" ? "small-action" : "danger-action"} disabled={!syntheticConfigLoaded || isAdminActionPending("synthetic-config:global_trading_pause")} aria-busy={isAdminActionPending("synthetic-config:global_trading_pause")} onClick={() => void saveSyntheticConfig({ global_trading_pause: syntheticConfig.global_trading_pause === "true" ? "false" : "true" })}>{isAdminActionPending("synthetic-config:global_trading_pause") ? "Updating…" : syntheticConfig.global_trading_pause === "true" ? "Resume" : "Pause"}</button>
          </div>
          <select value="PRINCIPAL" disabled>
            <option value="PRINCIPAL">Principal clearing</option>
          </select>
          {[
            ["per_user_exposure_cap_usd", "User exposure cap"],
            ["per_market_exposure_cap_usd", "Per-market cap"],
            ["global_exposure_cap_usd", "Global cap"],
            ["principal_liquidity_usd", "Principal liquidity"],
            ["fee_bps_explorer", "Explorer fee bps"],
            ["fee_bps_dedicated", "Dedicated fee bps"],
            ["fee_bps_whale", "Whale fee bps"],
          ].map(([key, label]) => (
            <div className="admin-row" key={key}>
              <strong>{label}</strong>
              <input value={syntheticConfig[key] || ""} disabled={!syntheticConfigLoaded} inputMode="decimal" onChange={(event) => setSyntheticConfig((current) => ({ ...current, [key]: event.target.value }))} onBlur={() => syntheticConfig[key] && saveSyntheticConfig({ [key]: syntheticConfig[key] })} aria-label={label} />
            </div>
          ))}
          </>}
          <div className="admin-row">
            <div><strong>Recent Auto rejections</strong><small>Mainnet Auto scheduler · last 24 hours</small></div>
            {syntheticAutoRejectionsLoaded && <span className="mono">{syntheticAutoRejections.length}</span>}
          </div>
          {syntheticAutoRejectionsLoaded && syntheticAutoRejections.length ? <AdminScrollableList label="Recent Auto rejections">
            {syntheticAutoRejections.map((event) => (
            <div className="admin-row" key={`${event.timestamp}:${event.user_id}:${event.signal_id}`}>
              <div>
                <strong>User {event.user_id} · {event.signal_id || "signal unavailable"}</strong>
                <small>{new Date(event.timestamp * 1000).toLocaleString()} · {customerSafeMessage(event.reason) || "Auto signal was not eligible."}</small>
              </div>
            </div>
            ))}
          </AdminScrollableList> : syntheticAutoRejectionsLoaded ? <p role="status">No recent Auto rejections.</p> : null}
        </GradientPanel>
          </div>
        </details>
      </div>
    </div>
    </DeskLocalized>
  );
}
