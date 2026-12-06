# Agent Instructions

## Production web deployment

- Unless the user explicitly says otherwise, commit and deploy completed fixes using the documented production workflow; do not leave finished updates local. Preserve unrelated work, and stop before deployment if a required regression gate or verification fails.
- The canonical production domain is `https://www.tradememo.space` (including `www`). Verify the page and `/api/health` at that domain. Do not use `tradepulse.app`; it is not the user's domain. If the canonical domain is unavailable, report the failure and do not substitute another hostname without explicit direction.
- **Vercel owns the canonical production web build and serves the TradePulse web app.** Deploy web changes by committing and pushing `main`, then verify the Vercel deployment and its `/api/health` proxy.
- Do not run a server-side `next build`, and do not start, stop, pause, or restart PM2 `tradepulse-web`, for a normal Vercel deployment. The server web process is an optional fallback, not a release requirement.
- Never disrupt the bot, API, signer, deposit worker, synthetic engine, or tunnels to free resources for a web build. A server-hosted fallback build or its PM2 process may be changed only when the user explicitly requests that fallback.
- Verify the repository root, origin, and `main` branch before deploying. Do not treat a local or server-side build as the source of truth for Vercel deployment readiness.
