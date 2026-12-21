export type FlashbackSessionAvailability = {
  state?: string;
  product_version?: string;
};

const DIRECTION_PRODUCT_VERSIONS = new Set([
  "market-direction-v1",
  "market-direction-customer-v2",
]);

export function isDirectionFlashbackVersion(productVersion?: string): boolean {
  return productVersion !== undefined && DIRECTION_PRODUCT_VERSIONS.has(productVersion);
}

export function shouldPollFlashbackStatus(
  flashbackViewIsActive: boolean,
  sessions: readonly FlashbackSessionAvailability[],
): boolean {
  return flashbackViewIsActive && sessions.some(
    (session) => session.state === "sealed" || session.state === "ready_to_reveal",
  );
}

export function getFlashbackStartAvailability(
  sessions: readonly FlashbackSessionAvailability[],
): { sealed: boolean; direction: boolean } {
  const active = sessions.filter(
    (session) => isDirectionFlashbackVersion(session.product_version)
      && (session.state === "sealed" || session.state === "ready_to_reveal"),
  );

  return {
    sealed: false,
    direction: active.length === 0,
  };
}

export function flashbackDirectionAvailabilityMessage(
  hasLoadedDashboard: boolean,
  hasActiveDirection: boolean,
  hasEnabledMarkets: boolean,
): string | null {
  if (hasActiveDirection) {
    return "A Flashback Direction contract is already active. It must settle before another can start.";
  }
  if (!hasLoadedDashboard) return "Checking Flashback Direction availability…";
  if (!hasEnabledMarkets) return "Flashback Direction is temporarily unavailable. Try again shortly.";
  return null;
}

export function shouldOpenDirectionOnFlashbackEntry(
  flashbackViewIsActive: boolean,
  sessions: readonly FlashbackSessionAvailability[],
  hasEnabledMarkets: boolean,
): boolean {
  return flashbackViewIsActive
    && hasEnabledMarkets
    && getFlashbackStartAvailability(sessions).direction;
}

export function parseFlashbackEntryAmount(value: string): number | null {
  const normalized = value.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : null;
}
