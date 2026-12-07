# Loan Origination and Approval

An internal banking operations dashboard for recording a borrower's loan request, assessing it, recording a branch manager's decision, and tracking one **simulated** disbursement after approval. A Loan Officer registers the application on the borrower's behalf; borrowers do not sign into this application.

The React staff dashboard uses the approved red, charcoal, gray, and white theme. It supports Overview, Loan Applications, New Application, Application Detail and Audit History, Branch Manager Review, Disbursements, and staff sign-in. Amounts are whole XAF; displayed times and date filters use Africa/Douala (WAT).

See the [23 November dashboard verification](docs/VERIFICATION-2026-11-23.md) for Samuel Agbor's exact saved reference, manager approval, audit reason and single 450,000 XAF simulated payout. The [22 November record](docs/VERIFICATION.md) retains the earlier integration results and limitations.

## Portfolio presentation

### CV entry

**Loan Origination and Approval Platform**  
_Spring Boot · React · PostgreSQL · Camunda 8 · Keycloak · Docker_

- Built a role-based loan origination platform that routes applications to automatic approval or branch-manager review based on loan amount and income documentation.
- Enforced branch-level access, recorded authenticated decisions in an audit trail, and limited simulated disbursements to one per approved application. Verified the workflow through the live dashboard, with 12 backend and 41 frontend tests passing.

### How to present it to a recruiter

> I built a loan origination platform for bank staff. A loan officer submits an application, and Camunda routes it based on the amount and whether income documentation is complete. A branch manager can approve or reject referred applications, and an auditor can trace each decision and simulated payout across branches. One reliability feature I tested was Camunda going offline: the platform saved the application and started its workflow automatically once Camunda recovered.

The test counts are recorded in the [23 November verification](docs/VERIFICATION-2026-11-23.md#other-checks-rerun-on-23-november). The [outage-recovery evidence](docs/VERIFICATION.md#outage-and-uncertain-start-distinction) distinguishes the prior live recovery result from the controlled HTTP tests. A real dropped HTTP response remains untested, and automatic lost-response reconciliation remains disabled by default in this checkout.

### Two-minute recruiter demo

Start the integrated services using [Windows startup](#windows-startup) before the demo. Have the three staff accounts ready for sign-in; keep the local password file off screen.

1. **Loan Officer:** Sign in as `officer.buea` and submit a fictional **85,000 XAF** request at **Buea Branch**, with a six-month term and **Incomplete or unverified** income documentation. Copy the saved application reference.
2. **Explain the business rule:** Show the saved detail and referral reason. The request goes to manager review despite being below the **100,000 XAF** automatic approval threshold because documentation is incomplete.
3. **Branch Manager:** Sign out and confirm, then sign in as `manager.buea`. Find that exact reference in Manager Review, approve it with a reason, and confirm. For example: “Reviewed the shop's sales records and repayment capacity.” Wait for the saved approval and simulated payout.
4. **Auditor:** Sign out and confirm, then sign in as `auditor`. Open the same reference and show Audit History with the manager identity and reason. Search Disbursements for the reference and show its **single simulated payout of 85,000 XAF**, together with the Auditor's read-only access.

This one case demonstrates the documentation rule, staff permissions, authenticated audit history, and one simulated payout per approved application. All demo payouts are simulated; no real funds move.

## Business workflow

```mermaid
flowchart TD
    Officer[Authenticated Loan Officer] --> Intake[Save application, intake audit and queued start in one transaction]
    Intake --> Dispatcher[Spring Boot dispatcher waits for Camunda readiness]
    Dispatcher --> Start{Start outcome}
    Start -->|Confirmed| Assessment[Camunda Credit Assessment worker]
    Start -->|Connection not established| Queue[Keep queued for retry after recovery]
    Queue --> Dispatcher
    Start -->|Response or outcome unconfirmed| Park[Park for staff inspection; no blind restart]
    Assessment --> Eligible{Amount at most 100,000 XAF and income documentation complete?}
    Eligible -->|Yes| Auto[Persist automatic approval]
    Eligible -->|No| Review[Branch Manager Review]
    Review --> Decision{Authorized manager supplies reason}
    Decision -->|Approve| Approve[Worker persists reviewer, reason and approval]
    Decision -->|Reject| Reject[Worker persists rejection and reason]
    Auto --> Payout[One simulated payout per application]
    Approve --> Payout
    Reject --> End[End without a payout]
    Payout --> Audit[Persist payout and Audit History]
```

Incomplete **or unverified** income documentation requires manager review even below the threshold. The intake response can be `RECEIVED`; assessment and subsequent transitions run in the background. Approval and disbursement are separate saved states.

## Staff permissions

| Role           | Scope and actions                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Loan Officer   | Submit and read applications, history and payouts in the single branch in the signed `branch` claim                               |
| Branch Manager | Read their branch and decide its reviewable Camunda tasks; an explicitly assigned task must belong to that staff subject/username |
| Auditor        | Read applications, overview, history and payouts across branches; cannot submit or decide, including through direct API requests  |

Spring Boot enforces these rules independently of the UI. Reviewers and intake actors come from the validated Keycloak principal, never from a name supplied by the browser. Staff subjects are persisted alongside display identities. Unassigned Camunda reviews form a branch pool; the first accepted decision reserves the application atomically. See [security and identity](docs/SECURITY.md).

## Architecture and storage

| Component                 | Responsibility and data                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| React / TypeScript / Vite | Staff UI, accessible forms, routing and bounded refresh; bearer tokens remain in memory. Preview records alone use browser storage.                    |
| Spring Boot 4.2 / Java 21 | Validates tokens, permissions and intake; serves reads; dispatches starts; maps and completes manager tasks; runs workflow workers.                    |
| Camunda 8.9.29            | Runs `workflow/loan-origination.bpmn`, service jobs and user tasks. The dispatcher is the only application component that starts instances.            |
| PostgreSQL 17             | Authoritative applications, audit events, payouts, intake idempotency, workflow-start tracking and manager decision reservations.                      |
| Flyway                    | Applies ordered migrations V1–V5; existing migrations and business history are preserved.                                                              |
| Keycloak 26.8.2           | Staff accounts, roles, administrator-controlled branch claims and PKCE browser sign-in. Its local development database lives in its own Docker volume. |

The existing PostgreSQL data and `.env` are preserved. Existing Camunda runs from the separate `camunda-local` Compose project. A fresh-development Camunda alternative is supplied under `infrastructure/camunda/`; it uses separate broker/H2 history volumes. **Do not run both Camunda projects on the same ports.** The browser calls Spring Boot for business operations, not Camunda or PostgreSQL.

## Windows startup

Prerequisites: Docker Desktop, Java 21, Node.js 22.12 or newer, npm, and PowerShell 5.1 or newer. The Maven Wrapper is included; Maven does not need a separate installation. Run these commands from the repository root. If Windows blocks a local script, use a process-scoped execution policy appropriate to your workstation; do not disable machine-wide policy.

### 1. PostgreSQL and local identity

```powershell
.\scripts\Initialize-Local.ps1
```

This starts the existing PostgreSQL Compose project and a separate Keycloak project. On a genuinely fresh checkout, it generates the ignored root `.env` only if absent. It refuses to generate a replacement when it detects the existing project database volume without its environment file. With existing data, restore the original database credentials rather than resetting or changing the volume.

The root `.env` must contain `LOAN_DB_PASSWORD`. Keep the real value local. Scripts load it into the backend process without printing it. `Initialize-Local.ps1` and `setup-keycloak.mjs` do **not** replace existing passwords. Keycloak staff passwords are generated locally in the Git-ignored `.local/staff-accounts.json`; no fixed staff/admin password is checked in or printed.

### 2. Camunda: reuse the current service or start a fresh one

For this workstation's existing deployment, leave the separate `Desktop\PROJECTS\camunda-local` project and its volumes in place. If it is stopped, run `docker compose up -d` from that project's directory. Verify readiness:

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:9600/actuator/health/status'
```

For a checkout with **no existing Camunda installation on these ports**, the repository includes this alternative:

```powershell
docker compose -f .\infrastructure\camunda\compose.yaml up -d
# Wait until the health URL above reports UP.
```

The supplied alternative is a loopback-only developer configuration, not a production security configuration. On 23 November it was started with fresh volumes in an isolated checkout on alternate ports; the actual dashboard decision paths passed there as well. See the [startup verification and exact scope](docs/VERIFICATION-2026-11-23.md#clean-checkout-and-fresh-volumes).

### 3. Deploy BPMN and select its actual version

```powershell
node .\scripts\deploy-workflow.mjs
```

The script deploys the BPMN, reads the returned definition version, and writes that exact version to ignored `.local/workflow.env`. **The existing deployment returned version 3 in this verification.** On fresh Camunda, the same source can be version 1; `Start-Backend.ps1` imports the returned value so the dispatcher does not target a nonexistent version 3. Without a deployment file or environment override, the backend defaults to version 3 for the current project.

Restart the backend after changing its configured workflow version. Manager review is restricted to the configured definition version; older prototype instances are not automatically migrated or completed. Deployment itself never creates a loan instance.

### 4. Start Spring Boot in one PowerShell window

```powershell
.\scripts\Start-Backend.ps1
```

Stop the previous instance of this project's backend before starting a replacement on port 8091. Startup applies V5 without clearing existing data. The dispatcher waits for Camunda health; a saved request is not rejected because Camunda is offline.

### 5. Start the integrated staff dashboard in another window

```powershell
Set-Location -LiteralPath .\frontend
npm ci
npm run dev:integrated
```

Open [the integrated dashboard](http://127.0.0.1:5174). Select **Sign in with staff account**. Use one of these local accounts with its generated password from `.local/staff-accounts.json`:

| Account          | Role               | Branch       |
| ---------------- | ------------------ | ------------ |
| `officer.buea`   | Loan Officer       | Buea         |
| `manager.buea`   | Branch Manager     | Buea         |
| `auditor`        | Auditor, read-only | All branches |
| `officer.douala` | Loan Officer       | Douala       |
| `manager.douala` | Branch Manager     | Douala       |

Read the password file locally; do not paste its contents into source, chat, frontend settings, screenshots, or documentation. Keycloak receives staff credentials on its sign-in page. Sign-out uses Keycloak logout. The integrated UI has no preview role switcher.

Sign-out requires confirmation before contacting Keycloak. Clear form also requires confirmation before discarding entered details. Cancel, Escape, or the dialog's close button keeps the current session or form intact.

### Local ports and settings

| Service                      | Address                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| Preview frontend             | `http://127.0.0.1:5173`                                        |
| Integrated frontend          | `http://127.0.0.1:5174`                                        |
| Spring Boot                  | `http://127.0.0.1:8091`                                        |
| Keycloak                     | `http://127.0.0.1:8180`                                        |
| PostgreSQL                   | `127.0.0.1:5432`, database `loan_origination`, user `loan_app` |
| Camunda REST / gRPC / health | `8088` / `26500` / `9600`, all loopback                        |

Required private backend setting: `LOAN_DB_PASSWORD`. Public backend overrides include `LOAN_WORKFLOW_VERSION` (default 3), `LOAN_CAMUNDA_REST_URL`, `LOAN_CAMUNDA_GRPC_URL`, `LOAN_CAMUNDA_HEALTH_URL`, `LOAN_KEYCLOAK_ISSUER`, `LOAN_KEYCLOAK_JWKS`, `LOAN_WORKERS_ENABLED`, and `LOAN_DISPATCH_ENABLED`. Normal startup needs no overrides beyond the existing database password; the deployment script supplies the correct workflow version.

Public browser settings live in `frontend/.env.integrated`: mode, `/api` base URL, Keycloak URL, realm and client ID. Vite proxies `/api` to Spring Boot. Direct local CORS is restricted to the declared localhost/127.0.0.1 frontend origins. Never copy the root `.env` into `frontend/`.

For an isolated second local installation, Compose accepts `COMPOSE_PROJECT_NAME` plus `LOAN_POSTGRES_PORT`, `LOAN_KEYCLOAK_PORT`, `LOAN_CAMUNDA_REST_PORT`, `LOAN_CAMUNDA_GRPC_PORT`, and `LOAN_CAMUNDA_HEALTH_PORT`. Defaults remain the ports above. Match backend connection URLs and the browser's public Keycloak URL to any changed ports. `LOAN_API_PROXY_TARGET` selects the Vite development proxy target. `LOAN_FRONTEND_ORIGIN` lets the provisioning script explicitly allow an additional loopback HTTP frontend origin; it does not enable wildcard origins. Set the backend's comma-separated `LOAN_FRONTEND_ORIGINS` allowlist too, including when using the Vite proxy, which forwards the browser's Origin header. The [follow-up verification](docs/VERIFICATION-2026-11-23.md) records the isolated settings used.

## Preview mode

```powershell
Set-Location -LiteralPath .\frontend
npm ci
npm run dev
```

Preview remains explicitly labeled and uses fictional browser-persisted records with a role switcher. Its intake opens with Joy Etoa's 75,000 XAF example; clear/restore controls are available. The same documentation selector and illustrative routing rule work locally. Preview needs no backend or identity server. Integrated mode starts with a blank intake and **never** substitutes preview data on errors.

## Dashboard walkthrough

1. Sign in as `officer.buea`, select New Application, and register 75,000 XAF with **Complete and verified** documentation. Save once. Detail first shows the saved background workflow state, then automatic approval and one simulated payout.
2. Register 85,000 XAF with **Incomplete or unverified** documentation. It must go to Branch Manager Review despite being below the amount limit.
3. Register 350,000 XAF with complete documentation. Sign out, sign in as `manager.buea`, open its task, approve with a reason and confirm. The worker persists the manager identity, decision and audit, then records one payout.
4. Register another 280,000 XAF request and reject it as the manager with a reason. It must have a rejection audit and no payout. A stale or repeated request must not create a second decision or payout.
5. Sign in as `auditor` to read the same persisted records, history and payout register. Submission and decision routes remain forbidden, including direct HTTP calls. Refresh the browser to verify that the records come from the backend.

Detail refreshes pending transitions every two seconds, for at most 30 background checks, then offers manual Refresh. A queued start, an unconfirmed start, and a legacy application without a start-tracking row are explicitly different states. A parked start is not a lending rejection and has no automatic restart button. An accepted manager request is shown as pending until the worker's persisted result appears.

## Checks

```powershell
# Repository root; uses a separate PostgreSQL database, never the application database.
.\scripts\Test-Backend.ps1

Set-Location -LiteralPath .\frontend
npm run check
npm run build
npm run build:integrated
npm run format:check
npx playwright install chromium
npm run test:e2e
npm run test:integrated
```

`test:integrated` requires the real local services and generated staff accounts. It creates fictional applications in the application database so their persisted results can be inspected. It does not clear that database. Tracing is disabled for that suite to avoid retaining passwords or tokens.

See [latest verification results](docs/VERIFICATION-2026-11-23.md), [earlier verification](docs/VERIFICATION.md), [API contract](docs/API.md), [security](docs/SECURITY.md), and [frontend instructions](frontend/README.md).

## Known boundaries

- **Outage recovery was verified before this task**: a saved request advanced after Camunda recovered. This task also tests dispatcher waiting/recovery with controlled HTTP responses. A new live outage was not induced in this verification.
- **Automatic reconciliation of an accepted start with a lost response is deferred and disabled by default.** An ambiguous start stays unconfirmed and is never blindly retried. A reconciler prototype appeared during development and was explicitly guarded off; its brief activation and an existing confirmed link are recorded in the verification notes.
- Existing pre-queue records keep their original history. Missing documentation or identity values are shown as legacy/unknown rather than rewritten. Reviews on older, unconfigured BPMN prototype versions require operator follow-up.
- The supplied Docker identity/workflow setups are for local development. Production TLS, identity lifecycle/backup, Camunda authentication/network isolation, deployment hardening, and migration of legacy workflow instances remain deployment work.
- Fresh-volume startup and dashboard flows passed in a clean clone of a local source snapshot on this workstation. A remote-repository checkout, new Windows machine, production deployment and forced live session expiry were not tested. See the [precise verification scope](docs/VERIFICATION-2026-11-23.md).
