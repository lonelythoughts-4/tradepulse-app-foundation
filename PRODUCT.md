# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Inferred from the current application and confirmed project brief: TradeMemo customers use Telegram or the signed browser handoff to review their account, wallet, bot allocations, and product activity. Administrators use a role-gated control room for operations, risk, support, and treasury tasks.

## Product Purpose

TradeMemo gives users one place to review account state, manage wallet and bot allocations, use Memecoin and Synthetic workspaces, follow Flashback activity, and manage account and support workflows. Success means a user can understand current state and complete a safe action without ambiguity.

## Positioning

The product joins Telegram-native access with a shared web operating desk and internal, auditable product allocation flows.

## Operating Context

Users may arrive from Telegram on a phone, from a desktop browser handoff, or through an authenticated Mini App session. The mobile primary navigation has Dashboard, Bots, Synthetic, Flashback, and Wallet. Desktop navigation also exposes Earn, Account, Protection, optional Live Desk, Help, and the administrator-only Control Room; the mobile More menu includes these secondary destinations plus Community. Core work includes checking balances, funding products, controlling bots, placing Synthetic orders, reviewing Flashback, and resolving support or withdrawal-security steps.

## Capabilities and Constraints

- Inferred from the project constraints: the Telegram bot and web app are two surfaces of one product. Keep shared user-facing behavior, state, safeguards, notifications, and admin controls consistent across both; differences should be platform-specific rather than accidental.
- Preserve the current routes, visual identity, illustrations, custom SVG icons, and information architecture.
- Keep Memecoin and Synthetic product flows distinct while sharing wallet/account state.
- The current web workspaces cover Dashboard summaries and activity; bot fleet, product allocation, bot detail, and strategy controls; Synthetic Auto and positions; Flashback; wallet overview, deposits, withdrawals, history, and activity; Earn; Account security, preferences, notifications, and withdrawal whitelist; Protection history; Help and submitted support cases; and the feature-gated Live Desk. Community opens an external destination. These surfaces are distinct and must not be collapsed into one generic workflow.
- The Control Room is administrator-only. Testnet data and controls remain role-gated; regular customer workspaces stay on Mainnet.
- Show realized net P&L for the previous 24 hours and all time in each product's own section; keep Memecoin and Synthetic figures separate.
- Preserve server-authenticated API behavior, Mongo-backed market state, wallet safeguards, and admin-only controls.
- Keep the web app connected to the same backend and database as the Telegram bot.
- Keep each administrator's isolated Testnet selection across web app tabs; regular users remain on Mainnet and server-side authorization continues to gate Testnet data.
- Admins can prefund signer-derived native gas reserves per network; automatic deposit top-ups cover the calculated sweep shortfall rather than using a fixed transfer amount.
- Funded Memecoin authorization and its Auto/Trench strategy controls belong inside the Memecoin product view; the general bot fleet is an entry point, not the control home.
- Improve clarity, accessibility, responsive behavior, and consistency without changing API contracts or business logic.
- Synthetic Auto starts only after a funded Synthetic bot is created with explicit live-risk acknowledgement; Auto then uses the full allocation.
- Confirmed from the current request: a user with no prior trade activity who opens Synthetic should see a "Pick a strategy" action leading directly to the existing Memecoin/Synthetic allocation flow. Suppressing that shortcut when a bot already exists is an inferred safeguard against duplicate allocation setup.

## Brand Commitments

TradeMemo's incumbent identity is a warm-light-default, theme-aware operations desk: indigo navigation in light mode, warm-gold accents in dark mode and primary actions, green/amber/red semantic states, compact data typography, custom hand-drawn illustrations, and a precise trading-console tone.

## Evidence on Hand

The repository contains the incumbent dashboard shell, wallet/deposit/withdrawal flows, bot fleet and detail screens, Memecoin, Synthetic, Flashback, Earn, Account, Protection, Help, feature-gated Live Desk, administrator controls, responsive navigation, custom icons, and illustrations under `public/`. Some older screen definitions remain in the source as historical code; the active shell and API-backed workspaces define current product behavior.

## Product Principles

- Make financial state legible before asking for action.
- Keep risky actions explicit, reviewable, and recoverable.
- Use the same meaning and state across Telegram and web.
- Prefer calm operational clarity over decoration.
- Preserve user control across mobile and desktop.

## Accessibility & Inclusion

The application should support keyboard navigation, visible focus, screen readers, touch targets of at least 44px, readable contrast, reduced-motion preferences, and narrow screens down to 360px.
