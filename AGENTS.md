# Agent Instructions

When the user asks to fix a defect, diagnose and repair its underlying cause. A fallback, placeholder, generic unavailable state, or other presentation change may help handle a genuine residual failure, but it must never replace the root-cause fix or be reported as completion.

## Web data caching and refresh

- For fetched values that refresh or poll in the background—including balances, P&Ls, activity, positions, bot status, and signals—use the shared last-good-data cache in `components/workspaces/use-resource-poller.ts`. Do not add component-local polling state that clears when a tab unmounts or a refresh starts. Reuse a cached response when another field needs data already returned by that resource.
- Keep the last successful value visible while a background request is pending or fails. Use the resource's resolved state to distinguish first load from refresh: show an empty state only after a successful initial response confirms there is no data. Retry transient initial failures silently; do not add customer-facing error, unavailable, or placeholder copy in place of fixing the data path. Never replace a real P&L or other value with zero, blank content, or a skeleton during refresh. For histories and charts, retain confirmed same-scope data when a refresh returns an empty payload; accept an empty payload on first load or after an explicit resource/scope change.
- Keep resource keys unique and rely on the workspace cache scope for account, role, and environment isolation. Do not store customer or financial cache data in an unscoped global store or browser persistence. Confirm mutations from their action responses, then reconcile cached reads; stale cached data is never proof that a financial action succeeded.
- Add focused regression coverage for tab unmount/remount, refresh failure, confirmed empty data, account/environment isolation, and retention of P&Ls and other values.

## Production web deployment

- Unless the user explicitly says otherwise, commit and deploy completed fixes using the documented production workflow; do not leave finished updates local. Preserve unrelated work, and stop before deployment if a required regression gate or verification fails.
- The canonical production domain is `https://www.tradememo.space` (including `www`). Verify the page and `/api/health` at that domain. Do not use `tradepulse.app`; it is not the user's domain. If the canonical domain is unavailable, report the failure and do not substitute another hostname without explicit direction.
- **Vercel owns the canonical production web build and serves the TradePulse web app.** Deploy web changes by committing and pushing `main`, then verify the Vercel deployment and its `/api/health` proxy.
- Do not run a server-side `next build`, and do not start, stop, pause, or restart PM2 `tradepulse-web`, for a normal Vercel deployment. The server web process is an optional fallback, not a release requirement.
- Never disrupt the bot, API, signer, deposit worker, synthetic engine, or tunnels to free resources for a web build. A server-hosted fallback build or its PM2 process may be changed only when the user explicitly requests that fallback.
- Verify the repository root, origin, and `main` branch before deploying. Do not treat a local or server-side build as the source of truth for Vercel deployment readiness.
