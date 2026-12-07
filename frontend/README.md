# Frontend — Loan Origination and Approval

React, TypeScript, Vite and React Router staff UI. The approved red/charcoal/gray/white layout is shared by Preview and integrated mode. Screens use one `LoanService` interface (`src/domain.ts`) with persistent Preview and Spring Boot API adapters.

See the [project README](../README.md) for infrastructure, Keycloak users, workflow deployment and the complete startup sequence, and [the API contract](../docs/API.md) for current routes and payloads.

## PowerShell commands

Run inside `frontend/`, with Node.js 22.12+:

```powershell
npm ci
npm run dev                 # Explicit local Preview, normally port 5173
npm run dev:integrated      # Real staff session and API, port 5174
npm run check              # TypeScript, ESLint and service tests
npm run build              # Production Preview bundle
npm run build:integrated   # Production integrated bundle
npm run format:check
npx playwright install chromium
npm run test:e2e            # Preview workflows, layouts and accessibility
npm run test:integrated     # Real local Keycloak/backend/Camunda/PostgreSQL
```

The last build determines the mode in `dist/`. Serve built integrated assets with a same-origin `/api` reverse proxy and register its exact origin in Keycloak/CORS before deployment. The development proxy is configured in `vite.config.ts`. A successful build does not verify production hosting or sign-in at an unregistered origin.

## Modes and configuration

**Preview** needs no services. A PREVIEW label and role switcher remain visible. Fictional records and the chosen role persist in browser local storage, including after refresh/sign-out. New Application opens with Joy Etoa's 75,000 XAF, six-month example; clear/restore controls are available. Complete, unflagged requests of at most 100,000 XAF are approved automatically; incomplete/unverified documentation goes to review. The local adapter creates one simulated payout after approval. Legacy browser records remain readable. Corrupt storage is reported and preserved rather than silently reseeded.

**Integrated** uses public settings in `.env.integrated`, Spring Boot at `/api` through the Vite proxy, and Keycloak on port 8180. Intake starts blank. The explicit income-documentation selector is required in both modes. Staff sign-in uses PKCE, not a password form implemented inside React. There is no integrated role switcher. Access tokens remain in memory and are refreshed before requests; failed refresh/401 returns to sign-in. Network failures, forbidden requests, invalid responses and stale decisions are visible. No error switches to Preview.

The backend uses persisted `LN-...` references and actual workflow statuses. `wire.ts` normalizes response fields and UI aliases while preserving `backendStatus`; detail displays that saved status. History comes from Spring Boot. A browser submission sends one intake POST; it never starts Camunda itself. Pending detail transitions refresh every two seconds for at most 30 checks, then require manual Refresh. Start-unconfirmed and legacy records have explicit notices. A manager's accepted request remains pending until the worker records the final result.

All amounts are whole XAF and displayed times/date filters use Africa/Douala. Overview branch/date filters apply to one submission-date cohort; payout totals are payouts linked to that cohort, not a separate payout-date cash ledger.

`.env.example` contains public settings only. Vite configuration is public at build time; never place database passwords, staff passwords, tokens or confidential-client secrets there. Do not copy the root `.env`. Generated local staff credentials are kept outside the frontend, under the ignored root `.local/` directory.

## Tests and visual review

Preview tests use isolated browser storage and capture the reference screens under ignored `test-results/`. The integrated test requires the real local services and `scripts/setup-keycloak.mjs`; it creates four fictional persisted loans to exercise automatic approval, flagged review, manager approval/rejection, payout uniqueness, authenticated audit identity, stale decisions, Auditor/branch restrictions and refresh persistence. Its screenshots are in `test-results-integrated/`. Tracing/video are disabled and failures redact credentials/tokens/authorization URLs.

Detailed results and limitations are in [docs/VERIFICATION.md](../docs/VERIFICATION.md). Live token expiry, fresh-volume/clean-checkout startup, production hardening and lost-response reconciliation are not claimed as verified.
