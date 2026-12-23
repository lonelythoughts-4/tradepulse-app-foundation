"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibleDialog } from "../accessible-dialog";
import { logDeskFailure } from "../../lib/desk-api";
import { translateDesk, translateDeskPhrase, type LanguageCode } from "../../lib/desk-i18n";
import { DeskLocalized, useDeskLanguage } from "../desk-language";
import type { LiveDashboard } from "../tradepulse-shell";
import { useResourcePoller } from "./use-resource-poller";
import {
  avatarOptions,
  ChevronRight,
  GradientPanel,
  NavIcon,
  PulseAvatar,
  Settings,
  ShieldCheck,
  StateIcon,
  StateSwapIcon,
  Wallet,
  X,
  money,
  type AvatarId,
} from "./shared-ui";

type DailyCheckinState = {
  utc_date: string;
  claimed: boolean;
  streak: number;
  claim: null | {
    streak: number;
    cash_usd: number;
    cash_credited?: number;
    boost_product?: string | null;
    boost_percent?: number;
    boost_status?: "none" | "pending" | "applied" | "expired";
    target_bot_id?: number | null;
  };
};

export type AccountDashboard = Pick<LiveDashboard, "user" | "notifications" | "whitelist">;

const languages: Array<{ code: LanguageCode; label: string; flag: string }> = [
  { code: "en", label: "English", flag: "locale-en.svg" },
  { code: "ru", label: "Русский", flag: "locale-ru.svg" },
  { code: "hi", label: "हिन्दी", flag: "locale-hi.svg" },
  { code: "es", label: "Español", flag: "locale-es.svg" },
  { code: "it", label: "Italiano", flag: "locale-it.svg" },
  { code: "zh", label: "简体中文", flag: "locale-zh.svg" },
  { code: "ja", label: "日本語", flag: "locale-ja.svg" },
  { code: "ro", label: "Română", flag: "locale-ro.svg" },
];

export function AccountWorkspace({
  data,
  hasLoadedData,
  request,
  onNotice,
  avatarId = "orbit",
  onAvatarClick,
  onIdentityUtility,
  openNotificationsRequest = false,
  onNotificationsRequestHandled,
  onOpenHelp,
  onOpenProtection,
  children,
  onLanguageChange,
  onNotificationsChange,
  onWhitelistChange,
  onSecurityCodeSetChange,
  onDashboardRefresh,
  onLogout,
  isAdmin = false,
}: {
  data: AccountDashboard;
  hasLoadedData: boolean;
  request: (path: string, options?: RequestInit, environment?: "mainnet" | "testnet") => Promise<any>;
  onNotice: (message: string) => void;
  avatarId?: AvatarId;
  onAvatarClick?: () => void;
  onIdentityUtility?: () => void;
  openNotificationsRequest?: boolean;
  onNotificationsRequestHandled?: () => void;
  onOpenHelp?: () => void;
  onOpenProtection?: () => void;
  children?: ReactNode;
  onLanguageChange: (language: LanguageCode) => Promise<void>;
  onNotificationsChange?: (notifications: Record<string, boolean>) => void;
  onWhitelistChange?: (routes: AccountDashboard["whitelist"]) => void;
  onSecurityCodeSetChange?: (enabled: boolean) => void;
  onDashboardRefresh?: () => void;
  onLogout: () => Promise<void>;
  isAdmin?: boolean;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modal, setModal] = useState<
    "" | "code" | "recovery" | "language" | "notifications" | "whitelist" | "reset" | "logout"
  >("");
  const [code, setCode] = useState("");
  const [currentCode, setCurrentCode] = useState("");
  const [confirmCode, setConfirmCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [chain, setChain] = useState("ERC20");
  const [nickname, setNickname] = useState("");
  const [address, setAddress] = useState("");
  const [recoveryToken, setRecoveryToken] = useState("");
  const [recoveryBotUrl, setRecoveryBotUrl] = useState("");
  const [recoveryStatus, setRecoveryStatus] = useState<"" | "pending" | "confirmed" | "expired">("");
  const [removingRoute, setRemovingRoute] = useState<string | number | null>(null);
  const [notificationState, setNotificationState] = useState(data.notifications);
  const [whitelistState, setWhitelistState] = useState(data.whitelist);
  const [securityCodeSet, setSecurityCodeSet] = useState(Boolean(data.user.security_code_set));
  const language = useDeskLanguage();
  const enabledNotificationCount = ["fills", "fees", "deposits", "hwm_breaks"].filter((key) => Boolean(notificationState[key])).length;
  const [notificationPending, setNotificationPending] = useState<Record<string, boolean>>({});
  const notificationRequestPending = useRef(new Set<string>());
  const [accountPending, setAccountPending] = useState(false);
  const [modalFeedback, setModalFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [dailyCheckin, setDailyCheckin] = useState<DailyCheckinState | null>(null);
  const [dailyCheckinPending, setDailyCheckinPending] = useState(false);
  const [dailyCheckinFeedback, setDailyCheckinFeedback] = useState("");
  const modalPending = accountPending;
  useEffect(() => {
    setModalFeedback(null);
    if (modal === "code") {
      setCode("");
      setCurrentCode("");
      setConfirmCode("");
      setShowCode(false);
    }
  }, [modal]);
  useEffect(() => {
    if (modal !== "recovery" || !recoveryToken || recoveryStatus === "confirmed" || recoveryStatus === "expired") return;
    let cancelled = false;
    const poll = async () => {
      try {
        const result = await request(`/v1/account/security-code/recovery/status?token=${encodeURIComponent(recoveryToken)}`);
        if (!cancelled) setRecoveryStatus(result.status === "confirmed" ? "confirmed" : result.status === "expired" ? "expired" : "pending");
      } catch { if (!cancelled) setRecoveryStatus("pending"); }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 2500);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [modal, recoveryToken, recoveryStatus, request]);
  useEffect(() => {
    setNotificationState(data.notifications);
  }, [data.notifications]);
  useEffect(() => {
    setSecurityCodeSet(Boolean(data.user.security_code_set));
  }, [data.user.security_code_set]);
  useEffect(() => { setWhitelistState(data.whitelist); }, [data.whitelist]);
  const dailyCheckinResource = useResourcePoller<DailyCheckinState>(
    async (_token, signal) => await request("/v1/admin/checkin", { signal, cache: "no-store" }, "mainnet") as DailyCheckinState,
    (next) => {
      setDailyCheckin(next);
      if (next.claim?.cash_credited) {
        setDailyCheckinFeedback(`Added ${money(next.claim.cash_usd)} in trading credit.`);
      }
    },
    5_000,
    isAdmin,
    "admin-checkin:mainnet",
    (error) => logDeskFailure("account.checkin-refresh", error),
    "Account",
  );
  useEffect(() => {
    if (!isAdmin) setDailyCheckin(null);
  }, [isAdmin]);
  useEffect(() => {
    if (!openNotificationsRequest || !hasLoadedData) return;
    setSettingsOpen(true);
    setModal("notifications");
    onNotificationsRequestHandled?.();
  }, [hasLoadedData, openNotificationsRequest, onNotificationsRequestHandled]);
  const updateNotification = async (key: string, label: string, enabled: boolean) => {
    if (!hasLoadedData || notificationRequestPending.current.has(key)) return;
    notificationRequestPending.current.add(key);
    setModalFeedback(null);
    const next = !enabled;
    setNotificationState((current) => ({ ...current, [key]: next }));
    setNotificationPending((current) => ({ ...current, [key]: true }));
    try {
      const result = await request("/v1/account/notifications", {
        method: "POST",
        body: JSON.stringify({ name: key, enabled: next }),
      });
      if (!result.notifications || typeof result.notifications !== "object") {
        throw new TypeError("Notification preferences were not returned.");
      }
      const notifications = result.notifications as Record<string, boolean>;
      setNotificationState(notifications);
      onNotificationsChange?.(notifications);
      const message = translateDeskPhrase(language, "{label} notification {state}.", {
        label: translateDeskPhrase(language, label),
        state: translateDeskPhrase(language, next ? "enabled" : "disabled"),
      });
      setModalFeedback({ message, error: false });
      onNotice(message);
    } catch {
      setNotificationState((current) => ({ ...current, [key]: enabled }));
      setModalFeedback(null);
      onNotice("");
      onDashboardRefresh?.();
    } finally {
      notificationRequestPending.current.delete(key);
      setNotificationPending((current) => {
        const remaining = { ...current };
        delete remaining[key];
        return remaining;
      });
    }
  };
  const chooseLanguage = (next: LanguageCode) => {
    if (next === language) return;
    void onLanguageChange(next).catch(() => {
      setModalFeedback(null);
      onNotice("");
    });
  };
  const initials = (data.user.first_name || data.user.username || "U")
    .slice(0, 1)
    .toUpperCase();
  const post = async (
    path: string,
    body: object,
    message: string,
    closeModal = true,
    onSuccess?: (result: any) => void,
  ): Promise<boolean> => {
    if (accountPending) return false;
    setAccountPending(true);
    setModalFeedback(null);
    try {
      const result = await request(path, { method: "POST", body: JSON.stringify(body) });
      onSuccess?.(result);
      if (path === "/v1/account/reset") onDashboardRefresh?.();
      const localizedMessage = translateDeskPhrase(language, message);
      setModalFeedback({ message: localizedMessage, error: false });
      onNotice(localizedMessage);
      // Account controls confirm their own result in this modal. Do not make
      // a security or preference save trigger a full desk refresh and delay
      // the next interaction.
      if (closeModal) setModal("");
      return true;
    } catch {
      setModalFeedback(null);
      onNotice("TradeMemo could not save this change. Please try again.");
      onDashboardRefresh?.();
      return false;
    } finally {
      setAccountPending(false);
    }
  };
  return (
    <DeskLocalized>
    <>
    <div className={`account-screen ${settingsOpen ? "account-settings-screen" : "account-overview-screen"}`}>
      <div className="screen-title">
        <div>
          {settingsOpen && (
            <button type="button" className="back-action account-settings-back" onClick={() => setSettingsOpen(false)}>
              <StateIcon name="arrow-left" /> {translateDesk(language, "nav.account")}
            </button>
          )}
          <h2>{translateDesk(language, settingsOpen ? "account.settings" : "nav.account")}</h2>
        </div>
        {settingsOpen && <div className="security-chip"><StateIcon name="lock" /> {hasLoadedData ? securityCodeSet ? "CODE SET" : "SET CODE" : "SECURITY"}</div>}
      </div>
      {!settingsOpen && (
        <>
      <GradientPanel className="profile-card">
        <div className="profile-avatar-display" aria-hidden="true">
          <PulseAvatar id={avatarId} initials={initials} />
        </div>
        <div>
          <strong>{data.user.first_name || "Telegram user"}</strong>
          <small>{data.user.username ? `@${data.user.username} · ${data.user.tier}` : data.user.tier}</small>
        </div>
      </GradientPanel>
      {isAdmin && (
        <GradientPanel className={`account-checkin-card daily-checkin-card${dailyCheckin?.claimed ? " is-claimed" : ""}`}>
          <div className="daily-checkin-topline">
            <div className="daily-checkin-art" aria-hidden="true">
              <img className="daily-checkin-gift" src="/icons/check-in-gift.svg" alt="" width="64" height="64" />
              <img className="daily-checkin-calendar" src="/icons/check-in-calendar.svg" alt="" width="28" height="28" />
            </div>
            <div className="daily-checkin-heading">
              <div className="daily-checkin-heading-row">
                <h2>Daily check-in</h2>
                <span className={`daily-checkin-state${dailyCheckin?.claimed ? " is-claimed" : ""}`}>
                  {dailyCheckin?.claimed ? "Claimed" : "Ready"}
                </span>
              </div>
              <p>Reveal one reward per UTC day.</p>
            </div>
          </div>
          <div className="daily-checkin-divider" />
          <div className="daily-checkin-action-row">
            <div className="daily-checkin-streak">
              <div className="daily-checkin-streak-heading">
                <span>Streak</span>
                <strong>{dailyCheckin?.streak ?? 0} days</strong>
              </div>
              <div className="daily-checkin-steps" role="img" aria-label={`${dailyCheckin?.streak ?? 0} day check-in streak`}>
                {Array.from({ length: 7 }, (_, index) => (
                  <span
                    key={index}
                    className={`daily-checkin-step${index < Math.min(7, Math.max(0, dailyCheckin?.streak ?? 0)) ? " is-complete" : ""}`}
                  />
                ))}
              </div>
            </div>
            <button
              className="primary-action daily-checkin-button"
              type="button"
              disabled={!dailyCheckin || dailyCheckin.claimed || dailyCheckinPending}
              aria-busy={dailyCheckinPending}
              aria-label={dailyCheckinPending ? "Revealing..." : dailyCheckin?.claimed ? "Claimed today" : "Reveal reward"}
              data-claimed={dailyCheckin?.claimed ? "true" : "false"}
              onClick={() => {
                if (!dailyCheckin || dailyCheckinPending || dailyCheckin.claimed) return;
                setDailyCheckinPending(true);
                setDailyCheckinFeedback("");
                request("/v1/admin/checkin", { method: "POST", body: "{}" }, "mainnet")
                  .then((value) => {
                    const next = value as { claim?: DailyCheckinState["claim"]; already_claimed?: boolean };
                    if (next.claim) {
                      const claim = next.claim;
                      const updated = {
                        ...dailyCheckin,
                        claimed: true,
                        streak: claim.streak ?? dailyCheckin.streak,
                        claim,
                      };
                      setDailyCheckin(updated);
                      dailyCheckinResource.setData(updated);
                      setDailyCheckinFeedback(claim.cash_credited
                        ? `Added ${money(claim.cash_usd)} to today's trading credit.`
                        : `${money(claim.cash_usd)} is held until your first deposit.`);
                    }
                    if (next.already_claimed) setDailyCheckinFeedback("Today’s reward has already been claimed.");
                  })
                  .catch(() => setDailyCheckinFeedback(""))
                  .finally(() => setDailyCheckinPending(false));
              }}
            >
              {dailyCheckinPending ? "Revealing..." : dailyCheckin?.claimed ? "Claimed today" : "Reveal reward"}
            </button>
          </div>
          {dailyCheckin?.claimed && dailyCheckin.claim && (
            <div className="daily-checkin-result" role="status" aria-live="polite">
              <img src="/icons/check-in-trophy.svg" alt="" width="48" height="48" />
              <div>
                <strong>{dailyCheckin.claim.cash_credited ? "Reward added" : "Reward held"}</strong>
                <p>{dailyCheckinFeedback || (dailyCheckin.claim.cash_credited
                  ? `Added ${money(dailyCheckin.claim.cash_usd)} to today's trading credit.`
                  : `${money(dailyCheckin.claim.cash_usd)} is held until your first deposit.`)}</p>
                {dailyCheckin.claim.boost_product && dailyCheckin.claim.boost_status === "applied" && (
                  <span className="daily-checkin-boost">
                    {dailyCheckin.claim.boost_product === "memecoin" ? "Memecoin Auto" : "Synthetic"} · +{dailyCheckin.claim.boost_percent}% today
                  </span>
                )}
                {dailyCheckin.claim.boost_product && dailyCheckin.claim.boost_status === "pending" && !dailyCheckin.claim.target_bot_id && (
                  <span className="daily-checkin-boost">
                    Fund {dailyCheckin.claim.boost_product === "memecoin" ? "Memecoin Auto" : "Synthetic"} before midnight UTC to apply today's boost.
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="daily-checkin-note" aria-label="Reward rules">
            <span>Trading credit only</span>
            <span>Expires at midnight UTC</span>
          </div>
        </GradientPanel>
      )}
      {children}
      <div className="account-hub-actions" role="group" aria-label={translateDesk(language, "nav.account")}>
        <button type="button" className="account-action" onClick={onOpenProtection}>
          <span><ShieldCheck /></span>
          <div>
            <strong>{translateDesk(language, "nav.protection")}</strong>
            <small>Review strategy protection</small>
          </div>
          <ChevronRight />
        </button>
        <button type="button" className="account-action" onClick={() => setSettingsOpen(true)}>
          <span><Settings /></span>
          <div>
            <strong>{translateDesk(language, "account.settings")}</strong>
            <small>Manage identity, security, and preferences</small>
          </div>
          <ChevronRight />
        </button>
      </div>
        </>
      )}
      {settingsOpen && (
      <div className="account-actions">
        <button className="account-action" onClick={onIdentityUtility || onAvatarClick}>
          <span><PulseAvatar id={avatarId} initials={initials} /></span>
          <div>
            <strong>Desk identity · {avatarOptions.find((option) => option.id === avatarId)?.name}</strong>
            <small>{avatarOptions.find((option) => option.id === avatarId)?.utility} · identity treatment only</small>
          </div>
          <ChevronRight />
        </button>
        <button className="account-action" disabled={!hasLoadedData} onClick={() => setModal("code")}>
          <span>
            <ShieldCheck />
          </span>
          <div>
            <strong>Withdrawal security code</strong>
            <small>{hasLoadedData ? securityCodeSet ? "Change code" : "Set code before withdrawing" : "—"}</small>
          </div>
          <ChevronRight />
        </button>
        <button className="account-action" onClick={() => setModal("language")}>
          <span><Settings /></span>
          <div>
            <strong>{translateDesk(language, "account.language")}</strong>
            <small>{languages.find((item) => item.code === language)?.label || "English"}</small>
          </div>
          <ChevronRight />
        </button>
        <button
          className="account-action"
          disabled={!hasLoadedData}
          onClick={() => setModal("notifications")}
        >
          <span>
            <StateSwapIcon
              name={
                enabledNotificationCount > 0
                  ? "bell"
                  : "bell-off"
              }
              swapKey={
                enabledNotificationCount > 0
                  ? "notifications-on"
                  : "notifications-off"
              }
            />
          </span>
          <div>
            <strong>Notifications</strong>
            <small>
              {translateDeskPhrase(language, "{count} of 4 preferences enabled", {
                count: hasLoadedData ? enabledNotificationCount : "—",
              })}
            </small>
          </div>
          <ChevronRight />
        </button>
        <button
          className="account-action"
          onClick={() => setModal("whitelist")}
        >
          <span>
            <Wallet />
          </span>
          <div>
            <strong>Withdrawal whitelist</strong>
            <small>Manage trusted withdrawal addresses</small>
          </div>
          <ChevronRight />
        </button>
        <button className="account-action" onClick={onOpenHelp}>
          <span>
            <NavIcon name="help" />
          </span>
          <div>
            <strong>Help & support</strong>
            <small>Get account help</small>
          </div>
          <ChevronRight />
        </button>
        <button
          className="account-action danger-row"
          onClick={() => setModal("reset")}
        >
          <span>
            <Settings />
          </span>
          <div>
            <strong>Reset desk preferences</strong>
            <small>Personal settings only</small>
          </div>
          <ChevronRight />
        </button>
        <button
          className="account-action danger-row"
          onClick={() => setModal("logout")}
        >
          <span>
            <X />
          </span>
          <div>
            <strong>Log out</strong>
            <small>Remove this browser’s TradeMemo session</small>
          </div>
          <ChevronRight />
        </button>
      </div>
      )}
    </div>
      {modal && (
        <AccessibleDialog
          className="account-modal"
          label={{ code: securityCodeSet ? "Change security code" : "Set security code", recovery: "Recover security code", language: "Language preference", notifications: "Notification preferences", whitelist: "Withdrawal whitelist", reset: "Reset desk preferences", logout: "Log out" }[modal]}
          onClose={() => setModal("")}
          dismissible={!modalPending}
        >
            <button
              className="modal-close"
              aria-label="Close"
              disabled={modalPending}
              onClick={() => setModal("")}
            >
              <X />
            </button>
            {modalFeedback && (
              <p className={modalFeedback.error ? "security-feedback" : undefined} role={modalFeedback.error ? "alert" : "status"}>
                {modalFeedback.message}
              </p>
            )}
            {modal === "code" && (
              <>
                <img
                  src="/illustrations/security-key.png"
                  alt="Security key"
                  className="security-key-art"
                  decoding="async"
                />
                <span className="eyebrow">SECURITY / WITHDRAWALS</span>
                <h2>{securityCodeSet ? "Change security code" : "Set security code"}</h2>
                <p>
                  {securityCodeSet
                    ? "Confirm your current code, then choose and confirm a new one. Never share either code with support or an administrator."
                    : "Create and confirm a six-digit code required to request a withdrawal. Never share it with support or an administrator."}
                </p>
                {securityCodeSet && (
                  <label className="amount-field">
                    <span>1 · CURRENT CODE</span>
                    <div className="secure-code-field">
                      <input
                        type={showCode ? "text" : "password"}
                        value={currentCode}
                        onChange={(event) => setCurrentCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                        inputMode="numeric"
                        autoComplete="current-password"
                        placeholder="••••••"
                      />
                    </div>
                  </label>
                )}
                <label className="amount-field">
                  <span>{securityCodeSet ? "2 · NEW CODE" : "1 · SIX-DIGIT CODE"}</span>
                  <div className="secure-code-field">
                    <input
                      type={showCode ? "text" : "password"}
                      value={code}
                      onChange={(event) =>
                        setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      inputMode="numeric"
                      autoComplete="new-password"
                      placeholder="••••••"
                    />
                    <button
                      type="button"
                      className="code-visibility"
                      aria-label={showCode ? "Hide security code" : "Show security code"}
                      onClick={() => setShowCode((value) => !value)}
                    >
                      <StateSwapIcon
                        name={showCode ? "eye-off" : "eye"}
                        swapKey={showCode ? "code-visible" : "code-hidden"}
                      />
                    </button>
                  </div>
                </label>
                <label className="amount-field">
                  <span>{securityCodeSet ? "3 · CONFIRM NEW CODE" : "2 · CONFIRM CODE"}</span>
                  <div className="secure-code-field">
                    <input
                      type={showCode ? "text" : "password"}
                      value={confirmCode}
                      onChange={(event) => setConfirmCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      inputMode="numeric"
                      autoComplete="new-password"
                      placeholder="••••••"
                    />
                  </div>
                </label>
                <button
                  className="primary-action"
                  disabled={code.length !== 6 || confirmCode !== code || (securityCodeSet && currentCode.length !== 6) || accountPending}
                  aria-busy={accountPending}
                  onClick={async () => {
                    if (code !== confirmCode) {
                      setModalFeedback({ message: "New code and confirmation must match.", error: true });
                      return;
                    }
                    const saved = await post(
                      "/v1/account/security-code",
                      securityCodeSet ? { code, current_code: currentCode } : { code },
                      securityCodeSet ? "Withdrawal security code changed." : "Withdrawal security code saved.",
                    );
                    if (saved) {
                      setSecurityCodeSet(true);
                      onSecurityCodeSetChange?.(true);
                    }
                  }}
                >
                  {accountPending ? "Saving…" : securityCodeSet ? "Confirm code change" : "Save security code"} <ShieldCheck />
                </button>
                {securityCodeSet && (
                  <button className="ghost-action" disabled={accountPending} onClick={async () => {
                    setAccountPending(true); setModalFeedback(null);
                    try {
                      const result = await request("/v1/account/security-code/recovery/start", { method: "POST", body: "{}" });
                      setRecoveryToken(String(result.token || "")); setRecoveryBotUrl(String(result.bot_url || "")); setRecoveryStatus("pending"); setModal("recovery");
                    } catch { setModalFeedback({ message: "Recovery is not available right now. Try again later.", error: true }); }
                    finally { setAccountPending(false); }
                  }}>Forgot your code?</button>
                )}
              </>
            )}
            {modal === "recovery" && (
              <>
                <span className="eyebrow">ACCOUNT / SECURITY</span>
                <h2>Recover security code</h2>
                {recoveryStatus !== "confirmed" ? (
                  <>
                    <p>Open the secure TradeMemo link in Telegram to confirm this account. This request expires in five minutes.</p>
                    <a className="primary-action" href={recoveryBotUrl || undefined} target="_blank" rel="noreferrer">Confirm in Telegram</a>
                    <p role="status">{recoveryStatus === "expired" ? "This request expired. Start again from Account." : "Waiting for confirmation…"}</p>
                  </>
                ) : (
                  <>
                    <p>Confirmation received. Choose a new six-digit security code.</p>
                    <label className="amount-field"><span>NEW CODE</span><input inputMode="numeric" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>
                    <label className="amount-field"><span>CONFIRM CODE</span><input inputMode="numeric" value={confirmCode} onChange={(event) => setConfirmCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>
                    <button className="primary-action" disabled={code.length !== 6 || code !== confirmCode || accountPending} onClick={async () => {
                      if (code !== confirmCode) return setModalFeedback({ message: "New code and confirmation must match.", error: true });
                      const saved = await post("/v1/account/security-code/recovery/complete", { token: recoveryToken, code }, "Security code saved.");
                      if (saved) {
                        setSecurityCodeSet(true);
                        onSecurityCodeSetChange?.(true);
                      }
                    }}>{accountPending ? "Saving…" : "Save security code"} <ShieldCheck /></button>
                  </>
                )}
              </>
            )}
            {modal === "language" && (
              <>
                <h2>{translateDesk(language, "account.language")}</h2>
                <p>{translateDesk(language, "account.languageIntro")}</p>
                <fieldset className="activation-languages account-language-options" aria-label="Choose language">
                  <div className="language-options">
                    {languages.map((item) => (
                      <button
                        key={item.code}
                        type="button"
                        className={`language-option ${language === item.code ? "selected" : ""}`}
                        aria-pressed={language === item.code}
                        onClick={() => chooseLanguage(item.code)}
                      >
                        <img className="language-flag" src={`/icons/${item.flag}`} alt="" aria-hidden="true" />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
            {modal === "notifications" && (
              <>
                <span className="eyebrow">ACCOUNT / NOTIFICATIONS</span>
                <h2>Telegram notification preferences</h2>
                <p>These preferences control the account alerts TradeMemo sends through Telegram. Required service notices may still be sent.</p>
                  {[
                  ["fills", "Order executions"],
                  ["fees", "Fees charged"],
                  ["deposits", "Deposits"],
                  ["hwm_breaks", "New profit high (high-water mark)"],
                ].map(([key, label]) => {
                  const enabled = Boolean(notificationState[key]);
                  return (
                  <label className="toggle-row" key={key}>
                    <span>
                      {label}
                      <small>{notificationPending[key] ? "Updating…" : "Telegram delivery"}</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={Boolean(notificationPending[key])}
                      aria-busy={Boolean(notificationPending[key])}
                      onChange={() => void updateNotification(key, label, enabled)}
                    />
                    <StateSwapIcon
                      name={enabled ? "bell" : "bell-off"}
                      swapKey={`${key}-${notificationPending[key] ? "saving" : enabled ? "on" : "off"}`}
                      className="notification-toggle-icon"
                    />
                  </label>
                  );
                })}
              </>
            )}
            {modal === "whitelist" && (
              <>
                <span className="eyebrow">WALLET / DESTINATIONS</span>
                <h2>Withdrawal whitelist</h2>
                <p>
                  Save a trusted destination. Always verify the entire address
                  before a withdrawal.
                </p>
                {whitelistState.length ? (
                  whitelistState.map((route) => {
                    const cooling =
                      Number(route.cooling_until || 0) * 1000 > Date.now();
                    return (
                      <div className="whitelist-item" key={route.id}>
                        <ShieldCheck />
                        <div>
                          <strong>{route.nickname}</strong>
                          <small>
                            {route.chain} · {route.address}
                          </small>
                        </div>
                        <span
                          className={`status-chip ${cooling ? "paused" : "running"}`}
                        >
                          {cooling ? "cooling" : "ready"}
                        </span>
                        <button className="ghost-action" disabled={removingRoute === route.id || accountPending} onClick={async () => {
                          if (!window.confirm("Remove this saved destination?")) return;
                          setRemovingRoute(route.id);
                          try {
                            const result = await request(`/v1/account/whitelist/${encodeURIComponent(String(route.id))}`, { method: "DELETE" });
                            if (!Array.isArray(result.routes)) throw new TypeError("Saved destinations were not returned.");
                            setWhitelistState(result.routes);
                            onWhitelistChange?.(result.routes);
                            onNotice(translateDeskPhrase(language, "Saved destination removed."));
                          } catch { onNotice(""); onDashboardRefresh?.(); }
                          finally { setRemovingRoute(null); }
                        }}>{removingRoute === route.id ? "Removing…" : "Remove"}</button>
                      </div>
                    );
                  })
                ) : hasLoadedData ? (
                  <div className="empty-wallet-state">
                    <strong>No saved destinations</strong>
                    <small>Add a trusted withdrawal destination below.</small>
                  </div>
                ) : (
                  <div className="empty-wallet-state" role="status">
                    <strong>Checking saved destinations…</strong>
                  </div>
                )}
                <label className="amount-field">
                  <span>NETWORK</span>
                  <select
                    value={chain}
                    onChange={(event) => setChain(event.target.value)}
                  >
                    <option value="ERC20">Ethereum</option>
                    <option value="BEP20">BNB Chain</option>
                    <option value="BASE">Base</option>
                    <option value="ARBITRUM">Arbitrum</option>
                    <option value="POLYGON">Polygon</option>
                  </select>
                </label>
                <label className="amount-field">
                  <span>DESTINATION ADDRESS</span>
                  <input
                    value={address}
                    onChange={(event) =>
                      setAddress(event.target.value.replace(/\s/g, ""))
                    }
                    placeholder="Full wallet address"
                  />
                </label>
                <label className="amount-field">
                  <span>ADDRESS LABEL</span>
                  <input
                    value={nickname}
                    onChange={(event) => setNickname(event.target.value)}
                    placeholder="e.g. Personal wallet"
                  />
                </label>
                <button
                  className="primary-action"
                  disabled={!address || !nickname.trim() || accountPending}
                  aria-busy={accountPending}
                  onClick={() =>
                    post(
                      "/v1/account/whitelist",
                      { chain, nickname, address },
                      "Destination saved. It becomes available after the security delay.",
                      true,
                      (result) => {
                        if (!Array.isArray(result.routes)) throw new TypeError("Saved destinations were not returned.");
                        setWhitelistState(result.routes);
                        onWhitelistChange?.(result.routes);
                      },
                    )
                  }
                >
                  {accountPending ? "Saving…" : "Save destination"} <ShieldCheck />
                </button>
              </>
            )}
            {modal === "reset" && (
              <>
                <span className="eyebrow">DESK RESET</span>
                <h2>Reset desk preferences?</h2>
                <p>
                  This clears personal desk preferences and alerts only. It
                  cannot change your balance, bots, deposits, withdrawals,
                  security code, or financial activity.
                </p>
                <button
                  className="danger-action"
                  disabled={accountPending}
                  aria-busy={accountPending}
                  onClick={() =>
                    post(
                      "/v1/account/reset",
                      {},
                      "Desk preferences reset. Financial records remain intact.",
                    )
                  }
                >
                  {accountPending ? "Resetting…" : "Reset preferences"} <X />
                </button>
                <button className="ghost-action" disabled={accountPending} onClick={() => setModal("")}>
                  Keep my settings
                </button>
              </>
            )}
            {modal === "logout" && (
              <>
                <span className="eyebrow">ACCOUNT / SESSION</span>
                <h2>Log out?</h2>
                <p>
                  This removes the secure session from this browser. Your
                  balances, positions, deposits, and Telegram account stay unchanged.
                </p>
                <button
                  className="danger-action"
                  disabled={accountPending}
                  aria-busy={accountPending}
                  onClick={async () => {
                    if (accountPending) return;
                    setAccountPending(true);
                    setModalFeedback(null);
                    try {
                      await onLogout();
                    } catch {
                      setModalFeedback(null);
                      onNotice("");
                      setAccountPending(false);
                    }
                  }}
                >
                  {accountPending ? "Logging out…" : "Log out"} <X />
                </button>
                <button className="ghost-action" disabled={accountPending} onClick={() => setModal("")}>
                  Stay signed in
                </button>
              </>
            )}
        </AccessibleDialog>
      )}
    </>
    </DeskLocalized>
  );
}
