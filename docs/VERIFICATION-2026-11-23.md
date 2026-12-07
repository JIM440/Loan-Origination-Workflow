# Dashboard verification — 23 November 2026

## Existing workstation services

The actual Chromium dashboard test passed on 23 November 2026 at approximately 03:19 WAT (Africa/Douala). It entered generated local credentials directly into Keycloak's sign-in form. No passwords, authorization codes, or bearer tokens are included in this record.

The Loan Officer was `officer.buea` / Nadia Mbarga. After submission, the browser returned to each saved application and read its real backend status. Four submissions produced exactly four intake POST requests. No PowerShell workflow-start or task-completion command was used.

### Samuel Agbor's requested case

| Field                       | Verified value                                           |
| --------------------------- | -------------------------------------------------------- |
| Saved application reference | `LN-15abc12eca0746129751b262b35ec9f0`                    |
| Applicant                   | Samuel Agbor                                             |
| Branch                      | Buea Branch                                              |
| Request                     | 450,000 XAF; 12 months                                   |
| Purpose                     | Purchase a freezer for his shop.                         |
| Income documentation        | Complete and verified                                    |
| Background routing          | `AWAITING_MANAGER_REVIEW`                                |
| Signed-in manager           | `manager.buea` / Emmanuel Nfor                           |
| Manager reason              | Verified business income supports the monthly repayment. |
| Final persisted status      | `APPROVED`                                               |
| Simulated payout            | Exactly one, 450,000 XAF                                 |
| Payout reference            | `SIM-15abc12eca0746129751b262b35ec9f0`                   |

After officer sign-out and manager sign-in, the test searched the review queue using that exact reference. The manager approved it through the dashboard. Detail displayed the manager identity, reason, approved status, payout and Audit History. Searching Disbursements for the same reference returned exactly one simulated payout row. SQL independently confirmed the applicant, branch, amount, term, approved status and payout count of one.

The same actual-service run also passed:

- 75,000 XAF with complete documentation: automatic approval and one payout; persisted UI after browser refresh.
- 85,000 XAF with incomplete documentation: manager review and no payout.
- 280,000 XAF: manager rejection, one authenticated rejection audit and no payout.
- Repeated/stale approval: HTTP 409; still one decision audit and one payout.
- Auditor: read access to saved history/payouts, no intake UI, restricted intake route, and HTTP 403 for direct intake and decision requests.
- Cross-branch officer submission: HTTP 403; unauthenticated application read: HTTP 401.
- Live overview totals and branch filter agree with the backend.

Evidence is retained locally in ignored `.local/dashboard-verification-2026-11-23.json` and `.local/dashboard-verification-2026-11-23.log`. Screenshots are in `frontend/test-results-integrated/samuel-approved.png` and `samuel-payout.png`. These screenshots were inspected; they show the saved backend reference, manager identity/reason and single matching payout.

## Clean checkout and fresh volumes

An isolated startup verification is recorded separately below. The original workspace has uncommitted source, so a local Git snapshot containing only non-ignored source was created and cloned into `.local/clean-start-20261123/checkout`. This is a fresh checkout of the working source, not a claim about an upstream remote repository or a new Windows machine. Its initial Git status was clean. No `.env`, `.local` credentials, `node_modules`, backend `target`, or test output was copied. Existing workstation tool installations and dependency/image caches are reused.

The isolated project used separate newly created Docker volumes and alternate loopback ports. It did not replace the existing services, credentials or volumes. The source snapshot commit was `f04a999`; its checkout remained clean after the run.

| Fresh-start check                                   | Actual result                                                                                                                    |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `Initialize-Local.ps1` under Windows PowerShell 5.1 | Passed; generated fresh ignored database/staff/admin credentials and provisioned all five staff accounts                         |
| Supplied Camunda Compose alternative                | Started from new broker/history volumes; health `UP`                                                                             |
| `deploy-workflow.mjs`                               | Deployed **version 1** and saved `LOAN_WORKFLOW_VERSION=1` in this checkout's `.local/workflow.env`                              |
| `Start-Backend.ps1` under Windows PowerShell 5.1    | Started on port 18091 against fresh PostgreSQL; Flyway applied V1–V5 from an empty schema; initial application count zero        |
| Backend package                                     | Passed from the fresh source/build directory                                                                                     |
| `npm ci`                                            | Passed from no `node_modules`; audit reported zero vulnerabilities                                                               |
| Integrated production build                         | Passed                                                                                                                           |
| Actual integrated Chromium dashboard suite          | **Passed**, 54.3 seconds; officer/manager/auditor sign-in, all four intake cases and direct API permission/stale-decision checks |

The first isolated browser attempt correctly received HTTP 403 because the nondefault frontend origin 5175 was missing from Spring Boot's CORS allowlist. An initial restart left the old Maven-forked Spring process alive and produced the same rejection. That process was stopped; the backend was restarted with the explicit allowlist below. Preflight then returned HTTP 200 with the exact allowed origin, and the complete browser suite passed. Neither failed attempt saved an application. Authorization rules were not relaxed.

Fresh-installation Samuel reference: `LN-a7f34b4fd04b403da6725785028af04a`. This reference belongs only to the isolated database; use the reference at the top of this document in the original dashboard. Fresh SQL inspection confirmed these four final records:

| Case                                 | Saved status              | Payout count |
| ------------------------------------ | ------------------------- | ------------ |
| 75,000 XAF, complete documentation   | `APPROVED`                | 1            |
| 85,000 XAF, incomplete documentation | `AWAITING_MANAGER_REVIEW` | 0            |
| Samuel Agbor, 450,000 XAF            | `APPROVED`                | 1            |
| 280,000 XAF, rejected by manager     | `REJECTED`                | 0            |

Fresh evidence is retained in ignored `.local/clean-start-20261123/`: `initialize.log`, `package.log`, `frontend-build.log`, `dashboard-final.log`, backend logs, and the checkout's `.local/integration-verification.json`. Temporary services are stopped after verification; their volumes are retained for inspection. No original container or volume is removed.

Isolation settings were supplied as process environment variables before running the documented scripts:

```powershell
$env:COMPOSE_PROJECT_NAME = 'loan-clean-20261123'
$env:LOAN_POSTGRES_PORT = '15432'
$env:LOAN_KEYCLOAK_PORT = '18180'
$env:LOAN_CAMUNDA_REST_PORT = '18088'
$env:LOAN_CAMUNDA_GRPC_PORT = '27500'
$env:LOAN_CAMUNDA_HEALTH_PORT = '19600'
$env:LOAN_FRONTEND_ORIGIN = 'http://127.0.0.1:5175'
$env:LOAN_FRONTEND_ORIGINS = 'http://127.0.0.1:5175'
$env:SERVER_PORT = '18091'
$env:SPRING_DATASOURCE_URL = 'jdbc:postgresql://127.0.0.1:15432/loan_origination'
$env:LOAN_KEYCLOAK_ISSUER = 'http://127.0.0.1:18180/realms/loan-origination'
$env:LOAN_KEYCLOAK_JWKS = 'http://127.0.0.1:18180/realms/loan-origination/protocol/openid-connect/certs'
$env:LOAN_CAMUNDA_REST_URL = 'http://127.0.0.1:18088'
$env:LOAN_CAMUNDA_GRPC_URL = 'http://127.0.0.1:27500'
$env:LOAN_CAMUNDA_HEALTH_URL = 'http://127.0.0.1:19600/actuator/health/status'
$env:LOAN_TEST_BASE_URL = 'http://127.0.0.1:5175'
$env:VITE_KEYCLOAK_URL = 'http://127.0.0.1:18180'
$env:LOAN_API_PROXY_TARGET = 'http://127.0.0.1:18091'
```

These are public local addresses, not credentials. Environment variables must be set in each terminal that starts a service/test. Normal single-installation startup uses the README defaults without these overrides. The database-volume guard now checks the selected Compose project's data volume, so an unrelated existing installation does not prevent an isolated fresh initialization.

## Other checks rerun on 23 November

- Backend integration suite: **12 passed**, using its separate integration-test database, invoked under Windows PowerShell 5.1.
- Frontend TypeScript and ESLint: passed; service suite: **41 passed**.
- Production Preview build and integrated build: passed; formatting: passed.
- All four PowerShell scripts parsed under Windows PowerShell **5.1.26100.9818**.
- All three Compose configurations passed `config --quiet`.
- Credential-value scan: passed across **83** non-ignored source/configuration/documentation files, comparing against both installations' actual local passwords in memory without printing them.

The nine Preview browser regressions in the 22 November record were not rerun on 23 November; no dashboard layout changes were made. Forced live token/session expiry, production hardening and a new live Camunda outage were not tested in this follow-up.

## Reconciliation evidence boundary

The user reports that Milestone 7's **simulated** lost-response reconciliation passed. That report is retained as supplied evidence; this dashboard verification did not rerun or independently validate that simulation. A real accepted start followed by a dropped HTTP response remains untested.

In this checkout, `LoanWorkflowStartReconciler` remains disabled by default (`loan.workflow.reconciliation-enabled=false`). Neither dashboard test enables it or retries an unconfirmed start. The prior brief activation and preserved link are described in [the 22 November record](VERIFICATION.md#outage-and-uncertain-start-distinction). The user's milestone report does not by itself establish that reconciliation is enabled or production-ready in this checkout.
