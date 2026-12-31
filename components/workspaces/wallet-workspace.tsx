"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { AccessibleDialog } from "../accessible-dialog";
import { applyResourceIfUnchanged, useDeskSelector, type DeskStore } from "../../lib/desk-store";
import { customerSafeMessage, DeskApiError, logDeskFailure } from "../../lib/desk-api";
import type { DeskState } from "../../lib/desk-types";
import { getIdempotencyKeyForPayload } from "../../lib/idempotency-key";
import { translateDeskPhrase } from "../../lib/desk-i18n";
import {
  describeActivity,
  isBotActivity,
  isDepositOrWithdrawal,
} from "../../lib/activity-presentation";
import { useDeskLanguage } from "../desk-language";
import { useResourcePoller } from "./use-resource-poller";
import {
  ActivityDetailDialog,
  activityAmountDisplay,
  activityTone,
  ChevronRight,
  Download,
  GradientPanel,
  History,
  isNonFinancialActivity,
  money,
  PaymentMark,
  Send,
  ShieldCheck,
  StateIcon,
  StateSwapIcon,
  StepRail,
  type LiveDashboard,
  Zap,
} from "../tradepulse-shell";

type DepositRouteOption = {
  asset: string;
  chain: string;
  network: string;
  confirmations: number;
  available: boolean;
  provider?: string;
  deposit_available?: boolean;
  withdrawal_available?: boolean;
};

const depositStatusLabel = (
  t: (phrase: string) => string,
  status: string,
) => {
  const labels: Record<string, string> = {
    watching: "Monitoring",
    pending: "Pending",
    confirming: "Confirming deposit",
    pending_dust: "Below minimum",
    confirmed_pending_sweep: "Processing deposit",
    sweeping: "Processing deposit",
    sweep_confirming: "Processing deposit",
    processing: "Processing deposit",
    failed_manual_review: "Processing deposit",
    under_review: "Under review",
    quarantined: "Under review",
    credited_and_closed: "Credited",
    failed: "Failed",
    expired: "Expired",
  };
  const normalized = status.toLowerCase();
  return t(labels[normalized] || normalized.replaceAll("_", " "));
};

const depositAssetNames: Record<string, string> = {
  USDT: "Tether USD",
  USDC: "USD Coin",
  ETH: "Ether",
  BNB: "BNB",
  MATIC: "Polygon",
  SOL: "Solana",
  TRX: "TRON",
  POL: "Polygon",
  TON: "TON",
  GRAM: "TON",
  BTC: "Bitcoin",
  LTC: "Litecoin",
  DASH: "Dash",
  DOGE: "Dogecoin",
  XMR: "Monero",
  AVAX: "Avalanche",
};

const depositNetworkNames: Record<string, string> = {
  ERC20: "Ethereum",
  BEP20: "BNB Chain",
  BASE: "Base",
  ARBITRUM: "Arbitrum",
  POLYGON: "Polygon",
  SPL: "Solana",
  TON: "TON",
  TRX: "TRON",
  AVAX: "Avalanche",
  BTC: "Bitcoin",
  LTC: "Litecoin",
  DASH: "Dash",
  DOGE: "Dogecoin",
  XMR: "Monero",
  ETH_SEPOLIA: "Ethereum Sepolia",
  BNB_TESTNET: "BNB Smart Chain Testnet",
  BASE_SEPOLIA: "Base Sepolia",
  ARB_SEPOLIA: "Arbitrum Sepolia",
  POLYGON_AMOY: "Polygon Amoy",
  SOL_DEVNET: "Solana Devnet",
};

const terminalDepositStatuses = new Set([
  "credited_and_closed",
  "quarantined",
  "under_review",
  "failed",
  "expired",
]);
const depositProcessingStatuses = new Set([
  "confirmed_pending_sweep",
  "sweeping",
  "sweep_confirming",
  "processing",
  "failed_manual_review",
]);
const watchableDepositStatuses = new Set([
  "watching",
  "confirming",
  "pending_dust",
]);
const liamFiInvoiceExpired = (
  route: Pick<LiveDashboard["deposits"][number], "provider" | "expires_at"> | null | undefined,
  now: number,
) => {
  if (route?.provider !== "liamfi" || !route.expires_at) return false;
  const expiresAt = Date.parse(route.expires_at);
  return Number.isFinite(expiresAt) && expiresAt <= now;
};
const WALLET_ACTIVITY_PAGE_SIZE = 8;
const retryableDepositWatchStatuses = new Set([408, 429, 500, 502, 503, 504]);

async function requestDepositWatch(
  request: (
    path: string,
    options?: RequestInit,
    environment?: "mainnet" | "testnet",
  ) => Promise<any>,
  intentId: string,
  environment: "mainnet" | "testnet",
) {
  const path = `/v1/deposits/${intentId}/watch`;
  const options = { method: "POST", body: "{}" };
  try {
    return await request(path, options, environment);
  } catch (error) {
    if (
      (error instanceof DeskApiError &&
        !retryableDepositWatchStatuses.has(error.status)) ||
      (error instanceof DOMException && error.name === "AbortError")
    ) {
      throw error;
    }

    await new Promise<void>((resolve) => window.setTimeout(resolve, 750));
    return request(path, options, environment);
  }
}

const depositStatusTone = (status: string) => {
  const normalized = status.toLowerCase();
  return terminalDepositStatuses.has(normalized) && normalized !== "credited_and_closed"
    ? "review"
    : "complete";
};

export function WalletWorkspace({
  store,
  poll,
  request,
  environment,
  onWalletUpdate,
  onNotice,
  initialView = "overview",
}: {
  store: DeskStore;
  poll: (signal: AbortSignal) => Promise<LiveDashboard>;
  request: (path: string, options?: RequestInit, environment?: "mainnet" | "testnet") => Promise<any>;
  environment: "mainnet" | "testnet";
  onWalletUpdate: (update: {
    wallet?: Partial<LiveDashboard["wallet"]>;
    withdrawal?: LiveDashboard["withdrawals"][number];
    deposits?: LiveDashboard["deposits"];
    bots?: LiveDashboard["bots"];
  }) => void;
  onNotice: (message: string) => void;
  initialView?: "overview" | "deposit" | "withdraw" | "history" | "activity" | "gas";
}) {
  const data = useDeskSelector(
    store,
    (state: DeskState) => state.resources.dashboard as LiveDashboard | null,
  );
  const dashboardPollRevision = useRef(-1);
  const dashboardResource = useResourcePoller(
    async (_token, signal) => {
      dashboardPollRevision.current = store.getState().revisions.dashboard ?? -1;
      return poll(signal);
    },
    (next) => {
      const applied = applyResourceIfUnchanged(store, "dashboard", next, dashboardPollRevision.current);
      if (applied && environment === "mainnet") {
        onWalletUpdate({ wallet: next.wallet, deposits: next.deposits, bots: next.bots });
      }
    },
    30_000,
    true,
    "dashboard",
    () => onNotice(""),
    "Wallet",
  );
  if (!data) return null;
  return (
    <WalletWorkspaceBody
      data={data}
      hasLoadedData={dashboardResource.hasResolved}
      request={request}
      environment={environment}
      onWalletUpdate={onWalletUpdate}
      onNotice={onNotice}
      initialView={initialView}
    />
  );
}

function WalletWorkspaceBody({
  data,
  hasLoadedData,
  request,
  environment,
  onWalletUpdate,
  onNotice,
  initialView = "overview",
}: {
  data: LiveDashboard;
  hasLoadedData: boolean;
  request: (path: string, options?: RequestInit, environment?: "mainnet" | "testnet") => Promise<any>;
  environment: "mainnet" | "testnet";
  onWalletUpdate: (update: {
    wallet?: Partial<LiveDashboard["wallet"]>;
    withdrawal?: LiveDashboard["withdrawals"][number];
    deposits?: LiveDashboard["deposits"];
    bots?: LiveDashboard["bots"];
  }) => void;
  onNotice: (message: string) => void;
  initialView?: "overview" | "deposit" | "withdraw" | "history" | "activity" | "gas";
}) {
  const language = useDeskLanguage();
  const t = useCallback(
    (phrase: string, replacements?: Record<string, string | number>) =>
      translateDeskPhrase(language, phrase, replacements),
    [language],
  );
  const [view, setView] = useState<
    "overview" | "deposit" | "withdraw" | "history" | "activity" | "gas"
  >("overview");
  useEffect(() => {
    setView(initialView);
  }, [initialView]);
  const [step, setStep] = useState(0);
  const [asset, setAsset] = useState("");
  const [chain, setChain] = useState("");
  const [expectedAmount, setExpectedAmount] = useState("");
  const [depositRoutes, setDepositRoutes] = useState<DepositRouteOption[]>([]);
  const [depositRoutesLoading, setDepositRoutesLoading] = useState(false);
  const [depositRoutesError, setDepositRoutesError] = useState("");
  const depositRoutesController = useRef<AbortController | null>(null);
  const [copiedAddress, setCopiedAddress] = useState(false);
  const [qrData, setQrData] = useState<{ intentId: string; dataUrl: string } | null>(null);
  const [qrState, setQrState] = useState<{
    intentId: string;
    status: "loading" | "error";
  } | null>(null);
  const [qrRetryKey, setQrRetryKey] = useState(0);
  const [intent, setIntent] = useState<
    LiveDashboard["deposits"][number] | null
  >(null);
  const [depositExpiryNow, setDepositExpiryNow] = useState(() => Date.now());
  const [routeConflict, setRouteConflict] = useState<
    LiveDashboard["deposits"][number] | null
  >(null);
  const [routeCreatePending, setRouteCreatePending] = useState(false);
  const [depositCheckPending, setDepositCheckPending] = useState(false);
  const [depositActionFeedback, setDepositActionFeedback] = useState<{
    intentId: string;
    kind: "status" | "error";
    message: string;
  } | null>(null);
  const [withdrawAsset, setWithdrawAsset] = useState("USDT");
  const [withdrawChain, setWithdrawChain] = useState("ERC20");
  const [withdrawAddress, setWithdrawAddress] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawFeeSource, setWithdrawFeeSource] = useState<"deduct_from_withdrawal" | "charge_from_available" | "">("");
  const [withdrawCode, setWithdrawCode] = useState("");
  const [reviewWithdrawal, setReviewWithdrawal] = useState(false);
  const [withdrawalError, setWithdrawalError] = useState("");
  const [submittedWithdrawal, setSubmittedWithdrawal] = useState<{
    asset: string;
    chain: string;
    amount: number;
    provider: "2328" | "liamfi" | "local_signer";
  } | null>(null);
  const [balancesVisible, setBalancesVisible] = useState(true);
  const [walletPending, setWalletPending] = useState(false);
  const withdrawalIdempotencyKeys = useRef(new Map<string, string>());
  const depositIdempotencyKeys = useRef(new Map<string, string>());
  const withdrawalSubmitting = useRef(false);
  const routeCreateInFlight = useRef(false);
  const routeChoiceVersion = useRef(0);
  const webPaymentProvider = environment === "mainnet"
    ? data.features?.web_payment_provider || "2328"
    : "local_signer";
  const webPaymentProviderSeen = useRef(webPaymentProvider);
  const depositCheckInFlight = useRef(false);
  const [historyFilter, setHistoryFilter] = useState<
    "all" | "deposit" | "withdraw"
  >("all");
  const [activityPageIndex, setActivityPageIndex] = useState(0);
  const [selectedActivityEntry, setSelectedActivityEntry] =
    useState<LiveDashboard["ledger"][number] | null>(null);
  const rawDepositStatus = intent?.status.toLowerCase() || "";
  const depositInvoiceExpired = liamFiInvoiceExpired(intent, depositExpiryNow);
  const depositStatus = depositInvoiceExpired && rawDepositStatus === "confirming"
    ? "processing"
    : depositInvoiceExpired && watchableDepositStatuses.has(rawDepositStatus)
      ? "expired"
      : rawDepositStatus;
  const depositClosed = Boolean(intent && !watchableDepositStatuses.has(depositStatus));
  const depositTerminalMessage = depositProcessingStatuses.has(depositStatus)
    ? t("Your transfer was detected and is being processed. Do not send more funds to this address. Your balance updates after processing is complete.")
    : depositStatus === "expired"
      ? t("This deposit address expired. Create a new deposit address before sending funds.")
      : depositStatus === "failed"
        ? t("Deposit processing failed. Contact support before sending funds or creating another route.")
        : t("This address is closed to new transfers. Your deposit has not been credited while review is pending. Do not send more funds to this address.");
  const depositTerminalTitle = depositProcessingStatuses.has(depositStatus)
    ? t("Processing deposit")
    : depositStatus === "expired"
      ? t("Deposit address expired")
      : depositStatus === "failed"
        ? t("Deposit processing failed")
        : t("Deposit under review");
  useEffect(() => {
    if (!intent || depositClosed) {
      setQrData(null);
      setQrState(null);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const intentId = intent.id;
    setQrData(null);
    setQrState({ intentId, status: "loading" });
    void request(`/v1/deposits/${intentId}/qr`, { signal: controller.signal }, environment)
      .then((result) => {
        const dataUrl = typeof result?.data_url === "string" ? result.data_url : "";
        if (!dataUrl.startsWith("data:image/png;base64,")) {
          throw new Error("Deposit QR response did not contain a PNG image.");
        }
        if (!cancelled) {
          setQrData({ intentId, dataUrl });
          setQrState(null);
        }
      })
      .catch((error) => {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        logDeskFailure("wallet.deposit-qr", error);
        setQrData(null);
        setQrState({ intentId, status: "error" });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [depositClosed, environment, intent?.id, qrRetryKey, request]);
  useEffect(() => {
    if (!intent) return;
    const latestIntent = data.deposits.find((row) => row.id === intent.id);
    if (latestIntent) setIntent(latestIntent);
  }, [data.deposits, intent?.id]);
  useEffect(() => {
    const candidates = intent ? [...data.deposits, intent] : data.deposits;
    const nextExpiry = candidates
      .filter((route) => route.provider === "liamfi")
      .map((route) => Date.parse(route.expires_at || ""))
      .filter((expiresAt) => Number.isFinite(expiresAt) && expiresAt > depositExpiryNow)
      .sort((left, right) => left - right)[0];
    if (!nextExpiry) return;
    const timer = window.setTimeout(
      () => setDepositExpiryNow(Date.now()),
      Math.max(0, nextExpiry - depositExpiryNow + 25),
    );
    return () => window.clearTimeout(timer);
  }, [data.deposits, depositExpiryNow, intent?.expires_at, intent?.id]);
  const withdrawRoutes = depositRoutes.filter((route) =>
    route.provider
      ? route.withdrawal_available === true
      : route.withdrawal_available !== false && route.available !== false,
  );
  const withdrawAssets = Array.from(new Set(withdrawRoutes.map((route) => route.asset)));
  const withdrawNetworks = Array.from(new Map(withdrawRoutes.filter((route) => route.asset === withdrawAsset).map((route) => [route.chain, route.network])).entries());
  const selectedWithdrawalRoute = withdrawRoutes.find((route) => route.asset === withdrawAsset && route.chain === withdrawChain);
  useEffect(() => {
    if (withdrawAssets.length && !withdrawAssets.includes(withdrawAsset)) setWithdrawAsset(withdrawAssets[0]);
    if (withdrawNetworks.length && !withdrawNetworks.some(([value]) => value === withdrawChain)) setWithdrawChain(withdrawNetworks[0][0]);
  }, [depositRoutes, withdrawAsset, withdrawChain, withdrawAssets.length, withdrawNetworks.length]);
  const reconcileDashboard = useCallback(async (operation: string) => {
    try {
      const latest = await request("/v1/dashboard", {}, environment);
      if (latest?.wallet && Array.isArray(latest.deposits)) {
        onWalletUpdate({ wallet: latest.wallet, deposits: latest.deposits });
      }
    } catch (error) {
      logDeskFailure(operation, error);
    }
  }, [environment, onWalletUpdate, request]);
  const loadDepositRoutes = useCallback(async () => {
    depositRoutesController.current?.abort();
    const controller = new AbortController();
    const targetEnvironment = environment;
    depositRoutesController.current = controller;
    setDepositRoutesLoading(true);
    setDepositRoutesError("");
    try {
      const result = await request(
        "/v1/deposits/routes",
        { signal: controller.signal },
        targetEnvironment,
      );
      if (depositRoutesController.current !== controller) return;
      if (
        result.environment !== targetEnvironment ||
        !Array.isArray(result.routes) ||
        result.routes.some(
          (route: DepositRouteOption) =>
            !route ||
            typeof route.asset !== "string" ||
            typeof route.chain !== "string" ||
            typeof route.network !== "string" ||
            typeof route.confirmations !== "number" ||
            typeof route.available !== "boolean",
        )
      ) {
        throw new Error(t("Deposit network options did not match {environment}. Try again.", { environment: targetEnvironment }));
      }
      setDepositRoutes(result.routes);
    } catch (error) {
      if (depositRoutesController.current !== controller) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      setDepositRoutes([]);
      logDeskFailure("wallet.deposit-routes", error);
      setDepositRoutesError("unavailable");
    } finally {
      if (depositRoutesController.current === controller) {
        depositRoutesController.current = null;
        setDepositRoutesLoading(false);
      }
    }
  }, [environment, request, t]);
  useEffect(() => {
    if (view !== "deposit" && view !== "withdraw") return;
    if (view === "deposit") {
      setAsset("");
      setChain("");
      setExpectedAmount("");
      setIntent(null);
      setRouteConflict(null);
      setStep(0);
    }
    setDepositRoutes([]);
    setDepositRoutesError("");
    void loadDepositRoutes();
    return () => {
      const controller = depositRoutesController.current;
      depositRoutesController.current = null;
      controller?.abort();
    };
  }, [environment, loadDepositRoutes, view]);
  useEffect(() => {
    if (webPaymentProviderSeen.current === webPaymentProvider) return;
    webPaymentProviderSeen.current = webPaymentProvider;
    routeChoiceVersion.current += 1;
    setDepositRoutes([]);
    setDepositRoutesError("");
    setAsset("");
    setChain("");
    setExpectedAmount("");
    setIntent(null);
    setRouteConflict(null);
    setDepositActionFeedback(null);
    setCopiedAddress(false);
    setStep(0);
    if (!withdrawalSubmitting.current) {
      setWithdrawAsset("");
      setWithdrawChain("");
      setWithdrawAddress("");
      setWithdrawAmount("");
      setWithdrawFeeSource("");
      setWithdrawCode("");
      setReviewWithdrawal(false);
      setWithdrawalError("");
    }
    if (view === "deposit" || view === "withdraw") void loadDepositRoutes();
  }, [intent, loadDepositRoutes, view, webPaymentProvider]);
  const listedDepositAssets = [...new Set(depositRoutes.filter((route) => route.deposit_available !== false && route.available !== false).map((route) => route.asset))];
  const preferredDepositAssets =
    environment === "testnet"
      ? ["ETH", "BNB", "SOL", "MATIC"]
      : ["USDT", "USDC"];
  const depositAssets = [
    ...preferredDepositAssets.filter((item) => listedDepositAssets.includes(item)),
    ...listedDepositAssets.filter((item) => !preferredDepositAssets.includes(item)),
  ];
  const depositNetworks = depositRoutes.filter((route) => route.asset === asset && route.deposit_available !== false && route.available !== false);
  const selectedDepositRoute = depositRoutes.find(
    (route) => route.asset === asset && route.chain === chain && route.deposit_available !== false && route.available !== false,
  );
  const isLiamFiDepositRoute = selectedDepositRoute?.provider === "liamfi";
  const invoiceAmountValid = Number.isFinite(Number(expectedAmount)) && Number(expectedAmount) > 0;
  const isLiamFiInvoice = intent?.provider === "liamfi";
  const intentProviderLabel = intent?.provider === "liamfi"
    ? "LiamFi"
    : intent?.provider === "2328"
      ? "2328"
      : "";
  const invoiceExpiryTimestamp = intent?.expires_at ? Date.parse(intent.expires_at) : NaN;
  const invoiceExpiryLabel =
    isLiamFiInvoice && Number.isFinite(invoiceExpiryTimestamp)
      ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(invoiceExpiryTimestamp)
      : "";
  const activeDeposits = data.deposits.filter(
    (route) =>
      route.status.toLowerCase() !== "credited_and_closed" &&
      !(route.provider === "liamfi" && liamFiInvoiceExpired(route, depositExpiryNow)),
  );
  const depositNetworkName = (network: string) => {
    const name =
      depositRoutes.find((route) => route.chain === network)?.network ||
      depositNetworkNames[network] ||
      network;
    return t(name);
  };
  const showOverview = () => {
    routeChoiceVersion.current += 1;
    setView("overview");
    setStep(0);
    setIntent(null);
    setReviewWithdrawal(false);
    setSubmittedWithdrawal(null);
    setWithdrawFeeSource("");
  };
  const isEvmAddress = (value: string) => /^0x[a-fA-F0-9]{40}$/.test(value);
  const isSolanaAddress = (value: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
  const isWithdrawalAddress = (value: string) =>
    ["SPL"].includes(withdrawChain) ? isSolanaAddress(value) : ["ERC20", "BEP20", "BASE", "ARBITRUM", "POLYGON", "AVAX"].includes(withdrawChain) ? isEvmAddress(value) : value.trim().length >= 10;
  const filteredLedger = data.ledger.filter((entry) => {
    if (!isDepositOrWithdrawal(entry.kind)) return false;
    if (historyFilter === "all") return true;
    const kind = entry.kind.toLowerCase();
    if (historyFilter === "deposit") return kind === "deposit_credit";
    return kind === "withdraw";
  });
  const sortedBotActivity = data.ledger
    .filter(isBotActivity)
    .sort((a, b) => b.created_at - a.created_at);
  const activityPageCount = Math.max(1, Math.ceil(sortedBotActivity.length / WALLET_ACTIVITY_PAGE_SIZE));
  const activityPage = Math.min(activityPageIndex, activityPageCount - 1);
  const activityStart = activityPage * WALLET_ACTIVITY_PAGE_SIZE;
  const activityPageRows = sortedBotActivity.slice(activityStart, activityStart + WALLET_ACTIVITY_PAGE_SIZE);
  const createRoute = async (allowParallel = false) => {
    if (routeCreateInFlight.current || !asset || !chain) return;
    const selectedRoute = selectedDepositRoute;
    if (!selectedRoute?.available) {
      void loadDepositRoutes();
      setStep(1);
      onNotice(t("That asset/network route is not currently available. The route list has been refreshed."));
      return;
    }
    routeCreateInFlight.current = true;
    const choiceVersion = ++routeChoiceVersion.current;
    setRouteCreatePending(true);
    const isLiamFiInvoiceRequest = selectedRoute.provider === "liamfi";
    const invoiceFingerprint = JSON.stringify([
      environment,
      selectedRoute.provider || "local_signer",
      asset,
      chain,
      expectedAmount.trim(),
    ]);
    const idempotencyKey = isLiamFiInvoiceRequest
      ? getIdempotencyKeyForPayload(
          depositIdempotencyKeys.current,
          `deposit-invoice:${environment}:${selectedRoute.provider || "local_signer"}`,
          invoiceFingerprint,
        )
      : "";
    try {
      const requestOptions: RequestInit = {
        method: "POST",
        body: JSON.stringify({
          asset,
          chain,
          provider: selectedRoute.provider || "local_signer",
          expected_amount: expectedAmount || null,
          allow_parallel: allowParallel,
        }),
      };
      if (isLiamFiInvoiceRequest) {
        requestOptions.headers = { "Idempotency-Key": idempotencyKey };
      }
      const result = await request("/v1/deposits/routes", requestOptions, environment);
      const createdIntent = result.intent as LiveDashboard["deposits"][number];
      if (isLiamFiInvoiceRequest) {
        depositIdempotencyKeys.current.delete(invoiceFingerprint);
      }
      onWalletUpdate({
        deposits: [
          ...data.deposits.filter((route) => route.id !== createdIntent.id),
          createdIntent,
        ],
      });
      const choiceIsCurrent = choiceVersion === routeChoiceVersion.current;
      if (choiceIsCurrent) {
        setIntent(createdIntent);
        setRouteConflict(null);
        setStep(2);
      }
      onNotice(
        choiceIsCurrent
          ? isLiamFiInvoiceRequest
            ? t("Invoice created. Send the selected asset on the selected network before it expires.")
            : t("Deposit address created. Send only the selected asset on the selected network.")
          : t("A separate deposit route was created. It is listed under My Deposits."),
      );
    } catch (error) {
      const responseBody = error instanceof DeskApiError ? error.responseBody : null;
      if (
        error instanceof DeskApiError
        && error.status === 409
        && responseBody !== null
        && typeof responseBody === "object"
        && "provider_changed" in responseBody
        && responseBody.provider_changed === true
      ) {
        routeChoiceVersion.current += 1;
        setDepositRoutes([]);
        setAsset("");
        setChain("");
        setExpectedAmount("");
        setIntent(null);
        setRouteConflict(null);
        setDepositActionFeedback(null);
        setCopiedAddress(false);
        setStep(0);
        setDepositRoutesError("");
        void loadDepositRoutes();
        onNotice(t("Payment provider changed. Choose a route from the refreshed list."));
        return;
      }
      if (error instanceof DeskApiError && error.status === 409) {
        const body = error.responseBody;
        if (body && typeof body === "object" && "open_route" in body) {
          const route = body.open_route;
          if (
            route &&
            typeof route === "object" &&
            "id" in route &&
            typeof route.id === "string" &&
            "asset" in route &&
            typeof route.asset === "string" &&
            "chain" in route &&
            typeof route.chain === "string" &&
            "address" in route &&
            typeof route.address === "string" &&
            "status" in route &&
            typeof route.status === "string"
          ) {
            if (choiceVersion === routeChoiceVersion.current) {
              setRouteConflict({
                id: route.id,
                asset: route.asset,
                chain: route.chain,
                address: route.address,
                status: route.status,
                expected_amount:
                  "expected_amount" in route && typeof route.expected_amount === "string"
                    ? route.expected_amount
                    : undefined,
                watch_enabled:
                  "watch_enabled" in route && Boolean(route.watch_enabled),
              });
            } else {
              void reconcileDashboard("wallet.deposit-route-reconcile");
            }
            return;
          }
        }
      }
      logDeskFailure("wallet.deposit-route-create", error);
      const responseMessage = error instanceof DeskApiError ? error.responseMessage.trim() : "";
      const safeResponseMessage = customerSafeMessage(responseMessage);
      if (safeResponseMessage) onNotice(t(safeResponseMessage));
      void reconcileDashboard("wallet.deposit-route-reconcile");
    } finally {
      routeCreateInFlight.current = false;
      setRouteCreatePending(false);
    }
  };
  const submitWithdrawal = async () => {
    if (walletPending || withdrawalSubmitting.current) return;
    withdrawalSubmitting.current = true;
    setWithdrawalError("");
    setWalletPending(true);
    const withdrawalPayload = {
      asset: withdrawAsset,
      chain: withdrawChain,
      address: withdrawAddress,
      amount: Number(withdrawAmount),
      security_code: withdrawCode,
      fee_source: withdrawFeeSource,
    };
    const fingerprint = JSON.stringify([
      environment,
      selectedWithdrawalRoute?.provider || "local_signer",
      withdrawalPayload.asset,
      withdrawalPayload.chain,
      withdrawalPayload.address,
      withdrawalPayload.amount,
      withdrawalPayload.fee_source,
    ]);
    const idempotencyKey = getIdempotencyKeyForPayload(
      withdrawalIdempotencyKeys.current,
      `withdrawal:${environment}:${selectedWithdrawalRoute?.provider || "local_signer"}`,
      fingerprint,
    );
    try {
      const result = await request("/v1/withdrawals", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ ...withdrawalPayload, provider: selectedWithdrawalRoute?.provider || "local_signer" }),
      }, environment);
      onWalletUpdate({
        wallet: result.wallet || {
          available: Math.max(0, data.wallet.available - Number(result.withdrawal?.total_debit_usd || withdrawalPayload.amount)),
          locked: data.wallet.locked + Number(result.withdrawal?.total_debit_usd || withdrawalPayload.amount),
        },
        withdrawal: result.withdrawal || {
          id: String(result.withdrawal_id || `pending-${Date.now()}`),
          asset: withdrawalPayload.asset,
          chain: withdrawalPayload.chain,
          address: withdrawalPayload.address,
          amount_usd: withdrawalPayload.amount,
          status: "pending_admin_release",
        },
      });
      onNotice(
        t("Withdrawal {id} is queued for review.", {
          id: String(result.withdrawal_id || "request").slice(0, 8),
        }),
      );
      setSubmittedWithdrawal({
        asset: withdrawalPayload.asset,
        chain: withdrawalPayload.chain,
        amount: Number(result.withdrawal?.payout_amount_usd || result.withdrawal?.amount_usd || withdrawalPayload.amount),
        provider: selectedWithdrawalRoute?.provider === "liamfi"
          ? "liamfi"
          : selectedWithdrawalRoute?.provider === "2328"
            ? "2328"
            : "local_signer",
      });
      setWithdrawAddress("");
      setWithdrawAmount("");
      setWithdrawFeeSource("");
      setWithdrawCode("");
      withdrawalIdempotencyKeys.current.delete(fingerprint);
      setReviewWithdrawal(false);
    } catch (error) {
      logDeskFailure("wallet.withdrawal-create", error);
      const responseBody = error instanceof DeskApiError ? error.responseBody : null;
      if (
        error instanceof DeskApiError
        && error.status === 409
        && responseBody !== null
        && typeof responseBody === "object"
        && "provider_changed" in responseBody
        && responseBody.provider_changed === true
      ) {
        setReviewWithdrawal(false);
        setDepositRoutes([]);
        setDepositRoutesError("");
        setWithdrawAsset("");
        setWithdrawChain("");
        setWithdrawAddress("");
        setWithdrawAmount("");
        setWithdrawFeeSource("");
        setWithdrawCode("");
        void loadDepositRoutes();
        setWithdrawalError(t("Payment routes changed. Choose a network and enter the withdrawal details again."));
        return;
      }
      const responseMessage = error instanceof DeskApiError ? error.responseMessage.trim() : "";
      const safeResponseMessage = customerSafeMessage(responseMessage);
      const message = safeResponseMessage
        ? t(safeResponseMessage)
        : t("The withdrawal request could not be created. Check the details and try again.");
      setWithdrawalError(message);
      onNotice(message);
      void reconcileDashboard("wallet.withdrawal-reconcile");
    } finally {
      withdrawalSubmitting.current = false;
      setWalletPending(false);
    }
  };
  if (view === "deposit")
    return (
      <div className="wallet-flow">
        <button className="back-action" onClick={showOverview}>
          <StateIcon name="arrow-left" /> {t("Wallet overview")}
        </button>
        <StepRail current={step} />
        <GradientPanel className="flow-card">
          <div className="flow-title">
            <div>
              <span className="eyebrow">
                {t(isLiamFiDepositRoute || isLiamFiInvoice ? "DEPOSIT / INVOICE" : "DEPOSIT / ONE-TIME ADDRESS")}
              </span>
              <h2>
                {step === 0
                  ? t("Choose an asset")
                  : step === 1
                    ? t("Choose a network")
                    : t("Send {asset} to TradeMemo", { asset })}
              </h2>
            </div>
            <span className="secure-chip">
              <StateIcon name="lock" /> {t("PROTECTED")}
            </span>
          </div>
          {step === 0 && (
            <div className="choice-grid">
              {depositRoutesLoading && <p role="status">{t("Loading {environment} deposit assets…", { environment })}</p>}
              {depositRoutesError && (
                <div role="status">
                  <button type="button" className="small-action" onClick={() => void loadDepositRoutes()}>
                    {t("Reload network options")}
                  </button>
                </div>
              )}
              {!depositRoutesLoading && !depositRoutesError && depositAssets.length === 0 && (
                <p role="status">{t("No deposit routes are currently available in {environment}.", { environment })}</p>
              )}
              {!depositRoutesLoading && !depositRoutesError && depositAssets.map((item) => (
                <button
                  type="button"
                  key={item}
                  className={asset === item ? "selected" : ""}
                  onClick={() => {
                    routeChoiceVersion.current += 1;
                    setAsset(item);
                    setChain("");
                    setStep(1);
                  }}
                >
                  <PaymentMark asset={item} />
                  <strong>{item}</strong>
                  <small>{depositAssetNames[item] || item}</small>
                  <ChevronRight />
                </button>
              ))}
            </div>
          )}
          {step === 1 && (
            <>
              <div className="choice-grid">
                {depositNetworks.map((route) => (
                  <button
                    type="button"
                    key={`${route.asset}:${route.chain}`}
                    className={chain === route.chain ? "selected" : ""}
                    disabled={!route.available}
                    onClick={() => {
                      routeChoiceVersion.current += 1;
                      setChain(route.chain);
                      setIntent(null);
                      setStep(2);
                    }}
                  >
                    <PaymentMark asset={route.chain} />
                    <strong>{route.network}</strong>
                    <small>
                      {route.available
                        ? t("{confirmations} confirmations · {asset} only", {
                            confirmations: route.confirmations,
                            asset: route.asset,
                          })
                        : t("Temporarily unavailable · {asset} only", { asset: route.asset })}
                    </small>
                    <ChevronRight />
                  </button>
                ))}
                {depositNetworks.length === 0 && (
                  <p role="status">{t("No {asset} deposit networks are currently available in {environment}.", { asset, environment })}</p>
                )}
              </div>
            </>
          )}
          {step === 2 && !intent && (
            <>
              <div className="minimum-warning">
                <span>✓</span>
                <div>
                  <strong>
                    {asset} on {depositNetworkName(chain)}
                  </strong>
                  <p>{t("Use this network only for the deposit address shown next.")}</p>
                  <button
                    type="button"
                    className="small-action"
                    onClick={() => {
                      routeChoiceVersion.current += 1;
                      setStep(1);
                    }}
                  >
                    {t("Change network")}
                  </button>
                </div>
              </div>
              <label className="amount-field">
                <span>{t(isLiamFiDepositRoute ? "INVOICE AMOUNT / USD" : "EXPECTED AMOUNT / OPTIONAL")}</span>
                <input
                  value={expectedAmount}
                  onChange={(event) => {
                    routeChoiceVersion.current += 1;
                    setExpectedAmount(event.target.value);
                  }}
                  inputMode="decimal"
                  placeholder="0.00"
                />
                {isLiamFiDepositRoute && (
                  <small>{t("Each request creates one payment address for this amount. It expires after 24 hours.")}</small>
                )}
                {environment === "mainnet" && selectedDepositRoute?.provider && (
                  <small>{t("Payment provider · {provider}", { provider: selectedDepositRoute.provider === "liamfi" ? "LiamFi" : "2328" })}</small>
                )}
              </label>
              <button
                type="button"
                className="primary-action"
                disabled={routeCreatePending || !asset || !chain || (isLiamFiDepositRoute && !invoiceAmountValid)}
                aria-busy={routeCreatePending}
                onClick={() => void createRoute()}
              >
                {routeCreatePending
                  ? t(isLiamFiDepositRoute ? "Creating invoice…" : "Preparing address…")
                  : t(isLiamFiDepositRoute ? "Create invoice" : "Create deposit address")}{" "}
                {!routeCreatePending && <ChevronRight />}
              </button>
            </>
          )}
          {step === 2 && intent && (
            <>
              {intent.status.toLowerCase() === "credited_and_closed" && (
                <div className="success-state">
                  <img
                    src="/illustrations/deposit-credited.png"
                    alt="Deposit credited into TradeMemo"
                    className="deposit-credited-art"
                    decoding="async"
                  />
                  <strong>{t("Deposit credited")}</strong>
                  <small>{t("Your verified transfer is now in your available wallet balance.")}</small>
                </div>
              )}
              {depositClosed && depositStatus !== "credited_and_closed" && (
                <div className="below-minimum-card" role={depositStatus === "failed" ? "alert" : "status"}>
                  <div>
                    <strong>{depositTerminalTitle}</strong>
                    <small>{depositTerminalMessage}</small>
                  </div>
                </div>
              )}
              {!depositClosed && (
                <>
              {intent.status.toLowerCase() === "pending_dust" && (
                <div className="below-minimum-card">
                  <img
                    src="/illustrations/below-minimum.png"
                    alt="Deposit below the required minimum"
                    className="below-minimum-art"
                    decoding="async"
                  />
                  <div>
                    <strong>{t("Deposit below minimum")}</strong>
                    <small>{t("Send the remaining amount to this same address on the same network.")}</small>
                  </div>
                </div>
              )}
              <div className="qr-placeholder">
                {qrData?.intentId === intent.id ? (
                  <img
                    src={qrData.dataUrl}
                    alt={`Scan ${intent.asset} deposit address`}
                    width={128}
                    height={128}
                    onError={() => {
                      setQrData(null);
                      setQrState({ intentId: intent.id, status: "error" });
                    }}
                  />
                ) : qrState?.intentId === intent.id && qrState.status === "loading" ? (
                  <span role="status">{t("Loading deposit QR code…")}</span>
                ) : qrState?.intentId === intent.id && qrState.status === "error" ? (
                  <div role="alert">
                    <small>{t("QR code could not be loaded. Copy the address below or try again.")}</small>
                    <button
                      type="button"
                      className="small-action"
                      onClick={() => setQrRetryKey((current) => current + 1)}
                    >
                      {t("Retry QR code")}
                    </button>
                  </div>
                ) : (
                  <span role="status">{t("Loading deposit QR code…")}</span>
                )}
                <small>
                  {t("SCAN TO DEPOSIT {asset} ON {network}", {
                    asset: intent.asset,
                    network: depositNetworkName(intent.chain),
                  })}
                </small>
              </div>
              <div className="copy-field">
                <code>{intent.address}</code>
                <button
                  type="button"
                  aria-label={t("Copy deposit address")}
                  onClick={async () => {
                    setCopiedAddress(false);
                    try {
                      if (!navigator.clipboard?.writeText) {
                        throw new Error("Clipboard access is unavailable.");
                      }
                      await navigator.clipboard.writeText(intent.address);
                      setCopiedAddress(true);
                      window.setTimeout(() => setCopiedAddress(false), 1200);
                    } catch (error) {
                      logDeskFailure("wallet.deposit-address-copy", error);
                      onNotice(t("Could not copy the deposit address. Select it to copy manually."));
                    }
                  }}
                >
                  <StateSwapIcon
                    name={copiedAddress ? "check" : "copy"}
                    swapKey={copiedAddress ? "address-copied" : "address-copy"}
                  />
                </button>
              </div>
              <div className="warning-block">
                <strong>
                  <PaymentMark asset={intent.asset} compact />{" "}
                  {t("Send {asset} on {network} only", {
                    asset: intent.asset,
                    network: depositNetworkName(intent.chain),
                  })}
                </strong>
                <span>
                  {t("This is a one-time deposit address. Another asset or network cannot be credited automatically.")}
                </span>
                {invoiceExpiryLabel && (
                  <span>
                    {t("This invoice address expires {date}. Payments received after expiry are still credited.", {
                      date: invoiceExpiryLabel,
                    })}
                  </span>
                )}
                {environment === "mainnet" && intentProviderLabel && (
                  <span>{t("Payment provider · {provider}", { provider: intentProviderLabel })}</span>
                )}
              </div>
              {!isLiamFiInvoice ? <button
                type="button"
                className="primary-action"
                disabled={depositCheckPending}
                aria-busy={depositCheckPending}
                onClick={async () => {
                  if (depositCheckInFlight.current) return;
                  depositCheckInFlight.current = true;
                  setDepositActionFeedback(null);
                  setDepositCheckPending(true);
                  try {
                    const result = await requestDepositWatch(
                      request,
                      intent.id,
                      environment,
                    );
                    const resultStatus = String(result.status || intent.status).toLowerCase();
                    const updatedIntent = {
                      ...intent,
                      status: resultStatus,
                      watch_enabled: Boolean(result.watch_enabled),
                    };
                    setIntent(updatedIntent);
                    onWalletUpdate({
                      deposits: [
                        ...data.deposits.filter((route) => route.id !== intent.id),
                        updatedIntent,
                      ],
                    });
                    if (resultStatus === "pending_dust") {
                      setDepositActionFeedback({
                        intentId: intent.id,
                        kind: "status",
                        message: t("Deposit found below the minimum. Send the remaining amount to this same address on the same network."),
                      });
                    } else if ([
                      "confirming",
                      "processing",
                      "confirmed_pending_sweep",
                      "sweeping",
                      "sweep_confirming",
                    ].includes(resultStatus)) {
                      setDepositActionFeedback({
                        intentId: intent.id,
                        kind: "status",
                        message: t("Deposit detected. On-chain confirmation and processing are in progress; your balance updates after completion."),
                      });
                    } else if ([
                      "under_review",
                      "expired",
                      "failed",
                      "credited_and_closed",
                    ].includes(resultStatus)) {
                      setDepositActionFeedback({
                        intentId: intent.id,
                        kind: "status",
                        message: t("The deposit route state changed. Review the status shown below; no further monitoring action is needed."),
                      });
                    } else if (result.scan_scheduled) {
                      setDepositActionFeedback({
                        intentId: intent.id,
                        kind: "status",
                        message: t("The {network} watcher is starting for this address. It will check automatically; your balance updates after confirmation and processing.", {
                          network: depositNetworkName(intent.chain),
                        }),
                      });
                    } else {
                      setDepositActionFeedback({
                        intentId: intent.id,
                        kind: "status",
                        message: t("The {network} watcher is already active for this address. It will keep checking automatically; your balance updates after confirmation and processing.", {
                          network: depositNetworkName(intent.chain),
                        }),
                      });
                    }
                  } catch (error) {
                    logDeskFailure("wallet.deposit-monitor", error);
                    setDepositActionFeedback({
                      intentId: intent.id,
                      kind: "error",
                      message: t("We couldn't confirm monitoring is active yet. Your address is unchanged. If you already sent funds, don't send them again; please try again shortly."),
                    });
                    void reconcileDashboard("wallet.deposit-monitor-reconcile");
                  } finally {
                    depositCheckInFlight.current = false;
                    setDepositCheckPending(false);
                  }
                }}
              >
                {depositCheckPending
                  ? t("Checking deposit…")
                  : intent.watch_enabled
                    ? t("Check deposit now")
                    : t("I made this deposit")} <ChevronRight />
              </button> : (
                <p role="status">{t("Payment status updates when the invoice payment is confirmed.")}</p>
              )}
              {depositActionFeedback?.intentId === intent.id && (
                <div
                  className="below-minimum-card"
                  role={depositActionFeedback.kind === "error" ? "alert" : "status"}
                  aria-live={depositActionFeedback.kind === "error" ? "assertive" : "polite"}
                >
                  <div><small>{depositActionFeedback.message}</small></div>
                </div>
              )}
              <div className="timeline">
                <span className="eyebrow">{t("DEPOSIT STATUS")}</span>
                {["Detected", "Verified", "Credited"].map((label, index) => {
                  const status = intent.status.toLowerCase();
                  const complete =
                    index === 0
                      ? !["watching", "pending"].includes(status)
                      : index === 1
                        ? [
                            "confirmed_pending_sweep",
                            "sweeping",
                            "sweep_confirming",
                            "processing",
                            "credited_and_closed",
                          ].includes(status)
                        : status === "credited_and_closed";
                  return (
                    <div className="timeline-row" key={label}>
                      <i className={complete ? "active" : ""}>
                        {complete ? "✓" : index + 1}
                      </i>
                      <div>
                        <strong>{t(label)}</strong>
                        <small>
                          {index === 0
                              ? t("Waiting to detect your transfer to this address.")
                            : index === 1
                                ? t("On-chain confirmation is required before a balance credit.")
                                : t("Your available balance updates after the deposit is confirmed.")}
                        </small>
                      </div>
                      <span
                        className={`status-chip ${complete ? "running" : "review"}`}
                      >
                        {t(complete ? "complete" : "pending")}
                      </span>
                    </div>
                  );
                })}
              </div>
                </>
              )}
            </>
          )}
        </GradientPanel>
        {routeConflict && (
          <AccessibleDialog
            label={t("Choose a deposit route")}
            onClose={() => {
              routeChoiceVersion.current += 1;
              setRouteConflict(null);
            }}
          >
            <span className="eyebrow">{t("DEPOSIT ROUTE CHOICE")}</span>
            <h2>{t("Choose a deposit route")}</h2>
            <p>
              {t("Your {asset} route on {network} is already open. Continue using that address, or create a separate route on {selectedNetwork}. The existing address stays open, so a transfer already sent can still be credited. Both routes will appear in My Deposits.", {
                asset: routeConflict.asset,
                network: depositNetworkName(routeConflict.chain),
                selectedNetwork: depositNetworkName(chain),
              })}
            </p>
            <div className="route-choice-actions">
              <button
                type="button"
                className="primary-action"
                onClick={() => {
                  routeChoiceVersion.current += 1;
                  setAsset(routeConflict.asset);
                  setChain(routeConflict.chain);
                  setExpectedAmount(routeConflict.expected_amount || "");
                  setIntent(routeConflict);
                  onWalletUpdate({
                    deposits: [
                      ...data.deposits.filter((route) => route.id !== routeConflict.id),
                      routeConflict,
                    ],
                  });
                  setStep(2);
                  setRouteConflict(null);
                }}
              >
                {t("Use existing address on {network}", { network: depositNetworkName(routeConflict.chain) })}
              </button>
              <button
                type="button"
                className="small-action route-choice-secondary"
                disabled={routeCreatePending}
                aria-busy={routeCreatePending}
                onClick={() => void createRoute(true)}
              >
                {routeCreatePending
                  ? t("Preparing address…")
                  : t("Create separate route on {network}", { network: depositNetworkName(chain) })}
              </button>
            </div>
            <button
              type="button"
              className="ghost-action route-choice-back"
              onClick={() => {
                routeChoiceVersion.current += 1;
                setRouteConflict(null);
              }}
            >
              {t("Back to network selection")}
            </button>
          </AccessibleDialog>
        )}
        {activeDeposits.length > 0 && (
          <GradientPanel className="ledger-card">
            <span className="eyebrow">{t("MY DEPOSITS")}</span>
            {activeDeposits.map((route) => (
              <div className="ledger-row" key={route.id}>
                <div>
                  <strong>
                    <PaymentMark asset={route.asset} compact /> {route.asset} /{" "}
                    {depositNetworkName(route.chain)}
                  </strong>
                  <small>
                    <PaymentMark asset={route.asset} compact />{" "}
                    {depositNetworkName(route.chain)} · {route.address}
                  </small>
                  {(route.provider === "liamfi" || route.provider === "2328") && (
                    <small>{t("Payment provider · {provider}", { provider: route.provider === "liamfi" ? "LiamFi" : "2328" })}</small>
                  )}
                </div>
                <span
                  className={`activity-status ${depositStatusTone(route.status)}`}
                >
                  {depositStatusLabel(t, route.status)}
                </span>
                <button
                  className="small-action"
                  onClick={() => {
                    setIntent(route);
                    setAsset(route.asset);
                    setChain(route.chain);
                    setStep(2);
                  }}
                >
                  {t("Open")}
                </button>
              </div>
            ))}
          </GradientPanel>
        )}
      </div>
    );
  if (view === "withdraw" && submittedWithdrawal)
    return (
      <div className="wallet-flow">
        <button className="back-action" onClick={showOverview}>
          <StateIcon name="arrow-left" /> {t("Wallet overview")}
        </button>
        <StepRail current={2} />
        <GradientPanel className="flow-card">
          <div className="success-state">
            <img
              src="/illustrations/withdrawal-sent.png"
              alt={t("Withdrawal queued")}
              className="withdrawal-sent-art"
              decoding="async"
            />
            <strong>{t("Withdrawal queued")}</strong>
            <small>
              {t("{amount} {asset} on {network} is reserved for review.", {
                amount: money(submittedWithdrawal.amount),
                asset: submittedWithdrawal.asset,
                network: submittedWithdrawal.chain,
              })}
            </small>
            {submittedWithdrawal.provider !== "local_signer" && (
              <small>
                {t("Payout provider · {provider}", { provider: submittedWithdrawal.provider === "liamfi" ? "LiamFi" : "2328" })}
              </small>
            )}
          </div>
          <button className="primary-action" onClick={showOverview}>
            {t("Back to wallet")} <ChevronRight />
          </button>
          <button className="ghost-action" onClick={() => setView("history")}>
            {t("View withdrawal history")}
          </button>
        </GradientPanel>
      </div>
    );
  if (view === "withdraw")
    return (
      <div className="wallet-flow">
        <button className="back-action" onClick={showOverview}>
          <StateIcon name="arrow-left" /> {t("Wallet overview")}
        </button>
        <StepRail current={2} />
        <GradientPanel className="flow-card">
          <div className="flow-title">
            <div>
              <span className="eyebrow">{t("Withdraw")}</span>
              <h2>{t("Send funds safely")}</h2>
            </div>
            <span className="secure-chip">
              <ShieldCheck /> {t("SECURE")}
            </span>
          </div>
          <div className="withdrawable-summary">
            <div>
              <span>{t("Withdrawable now")}</span>
              <strong>{money(data.wallet.available)}</strong>
            </div>
            <div>
              <span>{t("Locked in bots")}</span>
              <strong>{money(data.wallet.locked)}</strong>
            </div>
            <small>
              {t("Only available wallet balance can be withdrawn. Check every destination character before continuing.")}
            </small>
            {environment === "mainnet" && selectedWithdrawalRoute?.provider && (
              <small>{t("Payout provider · {provider}", { provider: selectedWithdrawalRoute.provider === "liamfi" ? "LiamFi" : "2328" })}</small>
            )}
          </div>
          {depositRoutesLoading && <p role="status">{t("Loading withdrawal routes…")}</p>}
          {depositRoutesError && (
            <div role="status">
              <button type="button" className="small-action" onClick={() => void loadDepositRoutes()}>
                {t("Reload network options")}
              </button>
            </div>
          )}
          {!depositRoutesLoading && !depositRoutesError && withdrawRoutes.length === 0 && (
            <p role="status">{t("No withdrawal routes are currently available in {environment}.", { environment })}</p>
          )}
          {(withdrawalError || (!withdrawFeeSource && withdrawAmount) || (withdrawFeeSource === "deduct_from_withdrawal" && Number(withdrawAmount) > 0 && Number(withdrawAmount) - Math.round(Number(withdrawAmount) * 10) / 100 < 20) || (withdrawFeeSource === "charge_from_available" && Number(withdrawAmount) >= 20 && Number(withdrawAmount) * 1.1 > data.wallet.available)) && (
            <p className="security-feedback" role="alert">
              {withdrawalError || (!withdrawFeeSource
                ? t("Choose how the 10% withdrawal fee will be charged before reviewing this request.")
                : withdrawFeeSource === "deduct_from_withdrawal" && Number(withdrawAmount) - Math.round(Number(withdrawAmount) * 10) / 100 < 20
                  ? t("After the 10% fee, the recipient must receive at least $20.00. Enter at least $22.22.")
                  : t("This payout plus its 10% fee needs {amount} available.", { amount: money(Number(withdrawAmount) * 1.1) }))}
            </p>
          )}
          <label className="amount-field">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <PaymentMark asset={withdrawAsset} compact />{" "}
              {t("ASSET · {asset}", { asset: withdrawAsset })}
            </span>
            <select
              value={withdrawAsset}
              onChange={(event) => setWithdrawAsset(event.target.value)}
            >
              {withdrawAssets.map((value) => (
                <option value={value} key={value}>{depositAssetNames[value] || value}</option>
              ))}
            </select>
          </label>
          <label className="amount-field">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <PaymentMark asset={withdrawChain} compact />{" "}
              {t("NETWORK · {network}", {
                network: withdrawNetworks.find(([value]) => value === withdrawChain)?.[1] || withdrawChain,
              })}
            </span>
            <select
              value={withdrawChain}
              onChange={(event) => setWithdrawChain(event.target.value)}
            >
              {withdrawNetworks.map(([value, label]) => (
                <option value={value} key={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
          <label className="amount-field">
            <span>{t("DESTINATION ADDRESS")}</span>
            <input
              value={withdrawAddress}
              onChange={(event) => setWithdrawAddress(event.target.value.replace(/\s/g, ""))}
              placeholder={t("Paste the full destination address")}
              autoComplete="off"
            />
          </label>
          <div className="compound-panel" role="group" aria-label={t("Withdrawal fee source")}>
            <span className="field-caption">{t("10% WITHDRAWAL FEE · CHOOSE FOR THIS REQUEST")}</span>
            <div className="withdrawal-fee-options" role="group" aria-label={t("How to charge the withdrawal fee")}>
              <button type="button" className={withdrawFeeSource === "deduct_from_withdrawal" ? "active" : ""} aria-pressed={withdrawFeeSource === "deduct_from_withdrawal"} onClick={() => { setWithdrawFeeSource("deduct_from_withdrawal"); setWithdrawalError(""); }}>
                {t("Deduct from withdrawal")}
              </button>
              <button type="button" className={withdrawFeeSource === "charge_from_available" ? "active" : ""} aria-pressed={withdrawFeeSource === "charge_from_available"} onClick={() => { setWithdrawFeeSource("charge_from_available"); setWithdrawalError(""); }}>
                {t("Charge from available balance")}
              </button>
            </div>
          </div>
          {data.whitelist.filter((route) => route.chain === withdrawChain)
            .length > 0 && (
            <div className="saved-destinations">
              <span className="field-caption">{t("SAVED DESTINATIONS")}</span>
              {data.whitelist
                .filter((route) => route.chain === withdrawChain)
                .map((route) => {
                  const cooling =
                    Number(route.cooling_until || 0) * 1000 > Date.now();
                  return (
                    <button
                      type="button"
                      className="saved-destination"
                      key={route.id}
                      disabled={cooling}
                      onClick={() => setWithdrawAddress(route.address)}
                    >
                      <span>{route.nickname}</span>
                      <small>
                        {route.address.slice(0, 8)}…{route.address.slice(-6)}{" "}
                        {cooling ? `· ${t("cooling")}` : ""}
                      </small>
                      <ChevronRight />
                    </button>
                  );
                })}
            </div>
          )}
          <label className="amount-field">
            <span>{t("AMOUNT / USD")}</span>
            <input
              value={withdrawAmount}
              onChange={(event) => setWithdrawAmount(event.target.value.replace(/[^0-9.]/g, ""))}
              inputMode="decimal"
              placeholder="0.00"
            />
          </label>
          <label className="amount-field">
            <span>{t("SIX-DIGIT SECURITY CODE")}</span>
            <input
              type="password"
              value={withdrawCode}
              onChange={(event) => setWithdrawCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              placeholder="••••••"
            />
          </label>
          <button
            className="primary-action"
            disabled={
              walletPending ||
              depositRoutesLoading ||
              !selectedWithdrawalRoute ||
              !withdrawAddress ||
              !isWithdrawalAddress(withdrawAddress) ||
              Number(withdrawAmount) <= 0 ||
              Number(withdrawAmount) > data.wallet.available ||
              !withdrawFeeSource ||
              (withdrawFeeSource === "deduct_from_withdrawal" && Number(withdrawAmount) - Math.round(Number(withdrawAmount) * 10) / 100 < 20) ||
              (withdrawFeeSource === "charge_from_available" && (Number(withdrawAmount) < 20 || Number(withdrawAmount) * 1.1 > data.wallet.available)) ||
              withdrawCode.length !== 6
            }
            onClick={() => { setWithdrawalError(""); setReviewWithdrawal(true); }}
          >
            {t("Review withdrawal")} <ChevronRight />
          </button>
        </GradientPanel>
        {reviewWithdrawal && (
          <AccessibleDialog label={t("Verify before sending")} onClose={() => setReviewWithdrawal(false)} dismissible={!walletPending}>
                <span className="eyebrow">{t("Withdrawal review")}</span>
                <h2>{t("Verify before sending")}</h2>
              <div className="mono-review">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <PaymentMark asset={withdrawAsset} compact />
                  <PaymentMark asset={withdrawChain} compact />
                  {withdrawAsset} / {withdrawChain}
                </span>
                <code>{withdrawAddress}</code>
                <span>{t("AMOUNT / {amount}", { amount: money(Number(withdrawAmount)) })}</span>
                {withdrawFeeSource === "deduct_from_withdrawal"
                  ? <span>{t("FEE / {fee} · RECIPIENT / {payout}", { fee: money(Math.round(Number(withdrawAmount) * 10) / 100), payout: money(Number(withdrawAmount) - Math.round(Number(withdrawAmount) * 10) / 100) })}</span>
                  : <span>{t("FEE / {fee} · TOTAL WALLET DEBIT / {total}", { fee: money(Math.round(Number(withdrawAmount) * 10) / 100), total: money(Number(withdrawAmount) + Math.round(Number(withdrawAmount) * 10) / 100) })}</span>}
              </div>
              <p>
                {t("Withdrawal requests are reviewed before release. Confirm only when the address and network are correct.")}
              </p>
              {withdrawalError && <p className="security-feedback" role="alert">{withdrawalError}</p>}
              <button className="primary-action" disabled={walletPending} aria-busy={walletPending} onClick={submitWithdrawal}>
                {walletPending ? t("Submitting…") : t("Confirm withdrawal")} <Send />
              </button>
              <button
                className="ghost-action"
                disabled={walletPending}
                onClick={() => setReviewWithdrawal(false)}
              >
                {t("Go back")}
              </button>
          </AccessibleDialog>
        )}
      </div>
    );
  if (view === "history")
    return (
      <div className="ledger-screen">
        <button className="back-action" onClick={showOverview}>
          <StateIcon name="arrow-left" /> {t("Wallet overview")}
        </button>
        <div className="ledger-header">
          <div>
            <span className="eyebrow">{t("History")}</span>
            <h2 id="wallet-history-title">{t("History")}</h2>
          </div>
        </div>
        <div
          className="filter-chips"
          role="group"
          aria-labelledby="wallet-history-title"
        >
          {(["all", "deposit", "withdraw"] as const).map((filter) => (
            <button
              key={filter}
              className={historyFilter === filter ? "active" : ""}
              aria-pressed={historyFilter === filter}
              onClick={() => setHistoryFilter(filter)}
            >
              {filter === "all"
                ? t("All")
                : filter === "deposit"
                  ? t("Deposits")
                  : t("Withdrawals")}
            </button>
          ))}
        </div>
        <div
          className="ledger-scroll"
          role="region"
          aria-labelledby="wallet-history-title"
          tabIndex={0}
        >
          <GradientPanel className="ledger-card">
            {filteredLedger.length ? (
              filteredLedger.map((entry, index) => {
                const amount = entry.amount_usd;
                const isNonFinancial = isNonFinancialActivity(entry.kind);
                const presentation = describeActivity(entry);
                return (
                  <div className="ledger-row wallet-ledger-row" key={String(entry.activity_id ?? entry.id ?? `${entry.created_at}-${index}`)}>
                    <div className="wallet-ledger-copy">
                      <strong title={t(presentation.title)}>{t(presentation.title)}</strong>
                      <span
                        className={`activity-status ${activityTone(entry.kind, entry.status, amount)}`}
                      >
                        {t(presentation.status)}
                      </span>
                      <small title={t(presentation.summary)}>{t(presentation.summary)}</small>
                    </div>
                    <code className={isNonFinancial ? undefined : amount > 0 ? "mint" : amount < 0 ? "down" : undefined}>
                      {isNonFinancial ? "—" : activityAmountDisplay(amount)}
                    </code>
                  </div>
                );
              })
            ) : hasLoadedData ? (
              <div className="empty-wallet-state">
                <img src="/illustrations/empty-wallet.png" alt={t("No deposit or withdrawal history yet.")} />
                <strong>{t("No deposit or withdrawal history yet.")}</strong>
                <small>{t("Only deposits and withdrawals appear here.")}</small>
              </div>
            ) : (
              <div className="empty-wallet-state" role="status"><strong>{t("Checking wallet history…")}</strong></div>
            )}
          </GradientPanel>
        </div>
      </div>
    );
  if (view === "activity")
    return (
      <div className="ledger-screen">
        <button className="back-action" onClick={showOverview}>
          <StateIcon name="arrow-left" /> {t("Wallet overview")}
        </button>
        <div className="ledger-header">
          <div>
            <span className="eyebrow">{t("WALLET / ACTIVITY")}</span>
            <h2 id="wallet-activity-title">{t("Activity")}</h2>
          </div>
        </div>
        <div
          className="ledger-scroll"
          role="region"
          aria-labelledby="wallet-activity-title"
          tabIndex={0}
        >
          <GradientPanel className="ledger-card">
            {sortedBotActivity.length ? (
              activityPageRows.map((entry, index) => {
                  const amount = entry.amount_usd;
                  const isNonFinancial = isNonFinancialActivity(entry.kind);
                  const presentation = describeActivity(entry);
                  return (
                    <div className="ledger-row wallet-ledger-row" key={String(entry.activity_id ?? entry.id ?? `${entry.created_at}-${index}`)}>
                      <div className="wallet-ledger-copy">
                        <strong title={t(presentation.title)}>{t(presentation.title)}</strong>
                        <span
                          className={`activity-status ${activityTone(entry.kind, entry.status, amount)}`}
                        >
                          {t(presentation.status)}
                        </span>
                        <small title={t(presentation.summary)}>{t(presentation.summary)}</small>
                      </div>
                      <code className={isNonFinancial ? undefined : amount > 0 ? "mint" : amount < 0 ? "down" : undefined}>
                        {isNonFinancial ? "—" : activityAmountDisplay(amount)}
                      </code>
                      <button
                        type="button"
                        className="small-action wallet-event-action"
                        aria-label={`${t(entry.trade_detail ? "View settlement" : "View event")}: ${t(presentation.title)}`}
                        onClick={() => setSelectedActivityEntry(entry)}
                      >
                        {t(entry.trade_detail ? "View settlement" : "View event")}
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  );
                })
            ) : hasLoadedData ? (
              <div className="empty-wallet-state">
                <img
                  src="/illustrations/empty-wallet.png"
                  alt={t("No bot activity yet.")}
                />
                <strong>{t("No bot activity yet.")}</strong>
                <small>{t("Bot trades and strategy events will appear here.")}</small>
              </div>
            ) : (
              <div className="empty-wallet-state" role="status"><strong>{t("Checking activity…")}</strong></div>
            )}
          </GradientPanel>
        </div>
        {activityPageCount > 1 && (
          <nav className="wallet-activity-pagination" aria-label={t("Activity")}>
            <span>{t("Showing {start}–{end} of {count} recent events", {
              start: activityStart + 1,
              end: Math.min(activityStart + WALLET_ACTIVITY_PAGE_SIZE, sortedBotActivity.length),
              count: sortedBotActivity.length,
            })}</span>
            <div>
              <button
                type="button"
                className="small-action"
                disabled={activityPage === 0}
                onClick={() => setActivityPageIndex((current) => Math.max(0, Math.min(current, activityPageCount - 1) - 1))}
              >
                {t("Previous page")}
              </button>
              <span aria-current="page">{t("Page {current} of {total}", {
                current: activityPage + 1,
                total: activityPageCount,
              })}</span>
              <button
                type="button"
                className="small-action"
                disabled={activityPage >= activityPageCount - 1}
                onClick={() => setActivityPageIndex((current) => Math.min(activityPageCount - 1, current + 1))}
              >
                {t("Next page")}
              </button>
            </div>
          </nav>
        )}
        {selectedActivityEntry && (
          <ActivityDetailDialog
            entry={selectedActivityEntry}
            onClose={() => setSelectedActivityEntry(null)}
          />
        )}
      </div>
    );
  return (
    <div className="wallet-grid">
      <GradientPanel className="wallet-balance-overview">
        <div className="wallet-balance-primary">
          <div className="wallet-balance-heading">
            <h2>{t("Available balance")}</h2>
            <button
              type="button"
              className="visibility"
              aria-label={t(balancesVisible ? "Hide wallet balances" : "Show wallet balances")}
              aria-pressed={balancesVisible}
              onClick={() => setBalancesVisible((visible) => !visible)}
            >
              <StateIcon name={balancesVisible ? "eye" : "eye-off"} size={17} />
            </button>
          </div>
          <strong className="mint">{balancesVisible ? money(data.wallet.available) : "••••••"}</strong>
          <small>{t("Available now")}</small>
        </div>
        <div className="wallet-balance-facts" aria-label={t("Wallet balances")}>
          <div>
            <span>{t("LOCKED")}</span>
            <strong>{balancesVisible ? money(data.wallet.locked) : "••••••"}</strong>
            <small>{t("Active bots")}</small>
          </div>
          <div>
            <span>{t("TOTAL EQUITY")}</span>
            <strong className="mint">{balancesVisible ? money(data.wallet.equity) : "••••••"}</strong>
            <small>{t("Account value")}</small>
          </div>
          <div>
            <span>{t("HIGH-WATER MARK")}</span>
            <strong>{balancesVisible ? money(data.wallet.hwm) : "••••••"}</strong>
            <small>{t("Fee baseline")}</small>
          </div>
          <div>
            <span>{t("BOT BONUS")}</span>
            <strong>{balancesVisible ? money(data.wallet.bot_bonus_available || 0) : "••••••"}</strong>
            <small>{t("Bot allocation only")}</small>
          </div>
        </div>
      </GradientPanel>
      <div className="wallet-actions" role="group" aria-label={t("Wallet actions")}>
        <button onClick={() => setView("deposit")}>
          <span>
            <Download />
          </span>
          <strong>{t("Deposits")}</strong>
          <ChevronRight />
        </button>
        <button onClick={() => { setWithdrawFeeSource(""); setWithdrawalError(""); setView("withdraw"); }}>
          <span>
            <Send />
          </span>
          <strong>{t("Withdraw")}</strong>
          <ChevronRight />
        </button>
        <button onClick={() => setView("history")}>
          <span>
            <History />
          </span>
          <strong>{t("History")}</strong>
          <ChevronRight />
        </button>
        <button onClick={() => setView("activity")}>
          <span>
            <Zap />
          </span>
          <strong>{t("Activity")}</strong>
          <ChevronRight />
        </button>
      </div>
    </div>
  );
}
