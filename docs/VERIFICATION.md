# Verification record — 22 November 2026

This is the historical 22 November record. See [23 November follow-up verification](VERIFICATION-2026-11-23.md) for Samuel Agbor's exact case and subsequent startup checks.

Checks were run on the existing Windows workstation with Java 21, Node 22, Docker Desktop, PostgreSQL 17 and Camunda 8.9.29. This is **not** a claim that a clean checkout was started on a new machine or with fresh data volumes.

## Checks run

| Check                                               | Result                                                                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Backend Maven compilation/package                   | Passed                                                                                                                       |
| Backend integration tests                           | 12 passed against the separate `loan_origination_integration_test` database                                                  |
| Frontend TypeScript and ESLint                      | Passed                                                                                                                       |
| Frontend service tests                              | 41 passed                                                                                                                    |
| Preview browser regression suite                    | 9 passed, including keyboard dialogs, responsive layouts and automated accessibility                                         |
| Production Preview/integrated builds and formatting | Both builds passed; Prettier check passed                                                                                    |
| Actual integrated Chromium dashboard flow           | Passed: one end-to-end test exercising the real Keycloak, Spring Boot, PostgreSQL and Camunda services                       |
| Compose configuration                               | Existing PostgreSQL and supplied Keycloak/fresh-Camunda configurations validated with `config --quiet`                       |
| Windows PowerShell compatibility                    | All four startup/test scripts parsed successfully under Windows PowerShell 5.1.26100.9818                                    |
| Credential-value scan                               | No actual generated staff/admin or database password values found in the 72 source/configuration/documentation files scanned |

The backend tests cover atomic/idempotent authenticated intake; threshold/documentation routing; worker retries and unique payouts; required reasons; branch and role denial; task/process/version binding; authenticated decision reservations; rejection without payout; list/overview reads; legacy/unconfirmed states; controlled dispatcher outage/recovery; and no blind retry after an unconfirmed accepted response. They also assert that the deferred reconciler is not an active bean.

## Actual dashboard and service verification

The integrated browser test signed in and out through Keycloak as an officer, manager and auditor. It used generated local-only credentials; no shared test password is stored in source. All four submissions were made through the dashboard, with **exactly one intake POST per submission**.

| Fictional verification application | Documentation | Saved result                                                                                                                        |
| ---------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Nathalie Ekane, 75,000 XAF         | Complete      | Approved automatically; exactly one saved simulated payout and one payout audit                                                     |
| Caroline Tanyi, 85,000 XAF         | Incomplete    | Awaiting manager review despite being below 100,000 XAF; no payout                                                                  |
| Patrick Enow, 350,000 XAF          | Complete      | Approved through the manager dashboard with reason, authenticated Emmanuel Nfor identity/subject, one decision audit and one payout |
| Estelle Ngono, 280,000 XAF         | Complete      | Rejected through the manager dashboard with reason and authenticated identity; no payout                                            |

Names have a per-run suffix so the saved verification records can be distinguished. Their IDs and verification metadata are recorded locally in ignored `.local/integration-verification.json`; that file contains no password or bearer token.

The actual-service test also verified:

- A repeated/stale approval returns 409 without another decision audit or payout.
- Auditor intake and decision API requests return 403, and the UI's intake route is restricted.
- An officer cannot submit to another branch through a direct API call.
- An unauthenticated application-list call returns 401.
- Browser refresh retains real saved records and payout data.
- Overview totals and its Buea filter match the live API; records use real backend `LN-...` references and persisted statuses.
- Integrated mode exposes a staff session and no Preview role switcher.

SQL inspection independently confirmed the four resulting application statuses, confirmed starts, recorded manager submissions, and payout presence/absence. The PostgreSQL Flyway history shows V1–V5 applied successfully. The deployed BPMN source returned **version 3**; the backend and task gateway used that version.

Screenshots from the actual service run are in ignored `frontend/test-results-integrated/`, including `live-overview.png` and `rejected-record.png`. Preview visual captures are separate and must not be presented as live-service proof.

## Outage and uncertain-start distinction

The task supplied prior live verification that an application saved while Camunda was offline advanced automatically after Camunda recovered. That historical result is preserved; this task did not induce a new live engine outage. The backend suite independently exercised the dispatcher against a controlled HTTP server: no start while health is down; one confirmed start after health recovers; a response without a confirmable instance key parks the request and is not retried.

During this task, a `LoanWorkflowStartReconciler` source appeared after the initial repository inspection. It ran once on an early backend restart and linked one previously unconfirmed application to an existing Camunda instance. The record link was preserved rather than guessed away. The component was then explicitly guarded off by default, and the final test context verifies it is inactive. Its brief activation is **not** evidence that automatic reconciliation is delivered or validated for this milestone. No new start was sent to replace that existing instance.

## Not verified / limitations

- Clean-checkout startup with new PostgreSQL/Keycloak/Camunda volumes was not run. The fresh Camunda Compose alternative is provided and configuration-validated, but runtime verification used the already-running external Camunda project.
- Production HTTPS, production Keycloak/Camunda authorization/networking, secret rotation, backup/restore and deployment hardening were not configured or tested.
- Live access-token/session expiry was not forced. The HTTP adapter tests cover 401 handling and token acquisition failure; real browser sign-in/sign-out were exercised.
- Lost-response reconciliation remains disabled and deferred; unconfirmed starts require operator inspection. A crashed in-flight start cannot safely be reissued solely from an `infinity` scheduling marker.
- Older prototype BPMN definition versions are not automatically migrated. Current-version tasks on pre-queue applications can be mapped through their effective application variable; unmatched/older tasks are read-only follow-up work.
- Manager completion with a lost response remains conservatively reserved/unconfirmed. The worker may still persist the outcome; the UI reads and refreshes the saved result rather than sending a second decision.
