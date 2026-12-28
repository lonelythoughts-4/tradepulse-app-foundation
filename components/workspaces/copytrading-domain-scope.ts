export type CopyTradingDomain = "crypto" | "polymarket";

type DomainPosition = { id: string; targetChain?: string | null; chain?: string | null; assetId?: string | null };
type DomainEvent = {
  positionId?: string | null;
  targetChain?: string | null;
  receipt?: Record<string, unknown>;
};
type DomainChainRow = { chain: string };

type CopySelectionLike = {
  positions: DomainPosition[];
  openPositions?: DomainPosition[];
  events: DomainEvent[];
  targetEvents: DomainChainRow[];
  subscriptions: DomainChainRow[];
  traders: DomainChainRow[];
  allocationTargetCount?: number;
};

const DOMAIN_CHAINS: Record<CopyTradingDomain, ReadonlySet<string>> = {
  crypto: new Set(["SOLANA", "BASE", "ETHEREUM", "POLYGON"]),
  polymarket: new Set(["POLYMARKET"]),
};

const chainName = (value: unknown) => String(value || "").trim().toUpperCase();
const positionChain = (position: DomainPosition) => chainName(position.targetChain || position.chain
  || String(position.assetId || "").split(":", 1)[0]);

export function scopeCopySelectionToDomain<Selection extends CopySelectionLike>(
  selection: Selection,
  domain: CopyTradingDomain,
): Selection {
  const chains = DOMAIN_CHAINS[domain];
  const allPositionChains = new Map<string, string>(selection.positions.map((position) =>
    [position.id, positionChain(position)] as const));
  const positions = selection.positions.filter((position) => chains.has(positionChain(position)));
  const positionIds = new Set(positions.map((position) => position.id));
  const openPositionIds = new Set(
    (selection.openPositions || positions).filter((position) =>
      chains.has(positionChain(position)) && positionIds.has(position.id))
      .map((position) => position.id),
  );
  const subscriptions = selection.subscriptions.filter((row) => chains.has(chainName(row.chain)));

  return {
    ...selection,
    positions,
    openPositions: selection.openPositions?.filter((position) => openPositionIds.has(position.id)),
    events: selection.events.filter((event) => {
      const positionId = event.positionId || String(event.receipt?.position_id || "");
      const linkedPositionChain = positionId ? allPositionChains.get(positionId) : "";
      if (linkedPositionChain) return chains.has(linkedPositionChain);
      const eventChain = chainName(event.targetChain || event.receipt?.targetChain || event.receipt?.target_chain);
      if (eventChain) return chains.has(eventChain);
      return Boolean(positionId && positionIds.has(positionId));
    }),
    targetEvents: selection.targetEvents.filter((row) => chains.has(chainName(row.chain))),
    subscriptions,
    traders: selection.traders.filter((row) => chains.has(chainName(row.chain))),
    allocationTargetCount: subscriptions.length,
  } as Selection;
}
