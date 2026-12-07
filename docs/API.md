# Staff API

Base URL: `http://127.0.0.1:8091/api`; the integrated Vite app uses its `/api` development proxy. Every business endpoint requires a Keycloak bearer token. `/actuator/health` is public for local readiness checks. Backend authorization applies to direct requests as well as the UI.

## Routes

| Method / route                           | Request                                                             | Response                                                                     |
| ---------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `GET /branches`                          | —                                                                   | Authorized branch labels; auditors see branches represented in records       |
| `POST /loan-applications`                | Intake below; optional `Idempotency-Key`                            | `201 Detail` for a new record, `200 Detail` for a same-key/same-body retry   |
| `GET /loan-applications`                 | `search`, `status`, `branch`, `from`, `to`, `page=1`, `pageSize=10` | `{ items: Application[], total, page, pageSize }`                            |
| `GET /loan-applications/{id}`            | UUID                                                                | `Detail`                                                                     |
| `GET /loan-applications/{id}/assessment` | UUID                                                                | `Assessment`                                                                 |
| `GET /loan-applications/{id}/audit`      | UUID                                                                | Persisted `AuditEvent[]`, chronological                                      |
| `GET /manager-tasks`                     | Identity from token                                                 | `ReviewTask[]`, only authorized reviewable tasks                             |
| `POST /manager-tasks/{taskKey}/decision` | Decision below; `If-Match: <version>`                               | `202 Detail`; the final decision is persisted asynchronously by the worker   |
| `GET /disbursements`                     | —                                                                   | Authorized saved `Disbursement[]`, newest first                              |
| `GET /overview`                          | `from`, `to`, `branch`                                              | Derived portfolio totals, statuses, volume, recent applications and activity |

Search matches reference or applicant case-insensitively. Branch filters cannot expand the principal's scope. Status filters use **persisted** values: `RECEIVED`, `ELIGIBLE_FOR_AUTO_APPROVAL`, `AWAITING_MANAGER_REVIEW`, `APPROVED`, `REJECTED`. Page sizes are 1–100. Dates are inclusive `YYYY-MM-DD` in Africa/Douala; missing bounds mean unbounded. Invalid dates, page values or statuses produce an error.

## Intake

```json
{
  "applicantName": "Joy Etoa",
  "branch": "Buea Branch",
  "amountXaf": 75000,
  "repaymentTermMonths": 6,
  "purpose": "Purchase retail stock for her shop.",
  "incomeDocumentationComplete": true
}
```

Name: 1–150 characters; purpose: 1–500; amount: a positive whole safe integer in XAF; term: a whole number from 1 to 120; documentation: explicit boolean. The loan officer's branch must match the signed claim. No submitter name is accepted as the audit identity. The browser sends one intake POST, not a second workflow-start request.

The server stores the application, authenticated intake audit and pending workflow start in one transaction. `Idempotency-Key` is scoped to the staff subject; the same key and normalized payload return the original record. A changed payload with the same key returns 409. The browser retains its key across submission retries. There is no browser workflow-start endpoint.

## Decisions

```http
POST /api/manager-tasks/2251799813690000/decision
Authorization: Bearer <staff access token>
Content-Type: application/json
If-Match: 1

{"outcome":"APPROVED","reason":"Verified trading income supports repayment."}
```

`outcome` is `APPROVED` or `REJECTED`; a nonblank reason of at most 1,000 characters is mandatory. Reviewer fields are not part of the supported payload and cannot determine the recorded identity.

Spring Boot fetches the task, verifies its state, element, process ID, configured definition version and assignee, reads its effective `applicationId`, checks the process-instance binding when recorded, and enforces branch/status/version constraints. It atomically reserves the application before sending one Camunda completion with `managerDecision` (`APPROVE`/`REJECT`), `managerReviewer` (authenticated display identity), and `managerReason`.

The worker checks those variables against the persisted staff reservation for authenticated intakes, then records the final outcome and audit. Repeated worker delivery and duplicate HTTP decisions cannot create another decision event or payout. `202` means the completion request was accepted, not that a final database approval already exists. A completion whose response is uncertain is reserved as unconfirmed and is not blindly resubmitted.

## Response types

The existing `{ application, auditHistory }` detail envelope is preserved. Fields without values can be null.

```typescript
type SavedStatus =
  | "RECEIVED"
  | "ELIGIBLE_FOR_AUTO_APPROVAL"
  | "AWAITING_MANAGER_REVIEW"
  | "APPROVED"
  | "REJECTED";
interface Detail {
  application: Application;
  auditHistory: AuditEvent[];
}
interface Application {
  id: string;
  applicationReference: string;
  applicantName: string;
  branch: string;
  amountXaf: number;
  repaymentTermMonths: number;
  purpose: string;
  status: SavedStatus;
  submittedAt: string;
  incomeDocumentationComplete: boolean | null;
  submittedBy: string;
  submittedBySubject: string | null;
  assessment: Assessment;
  decision: Decision | null;
  disbursement: Disbursement | null;
  workflowStart: WorkflowStart;
  decisionSubmission: DecisionSubmission | null;
  version: number;
}
interface Assessment {
  outcome: "PENDING" | "PASS" | "FLAGGED";
  flags: string[];
  assessedAt: string | null;
  referralReason: string | null;
}
interface Decision {
  outcome: "APPROVED" | "REJECTED";
  actor: string;
  reason: string;
  timestamp: string;
  automatic: boolean;
  reviewerSubject: string | null;
}
interface AuditEvent {
  id: string;
  eventType: string;
  actor: string;
  details: string;
  occurredAt: string;
}
interface Disbursement {
  id: string;
  payoutReference: string;
  applicationId: string;
  applicationReference: string;
  applicantName: string;
  amount: number;
  timestamp: string;
  simulated: true;
}
interface WorkflowStart {
  state:
    | "QUEUED"
    | "STARTING"
    | "STARTED"
    | "UNCONFIRMED"
    | "LEGACY_NO_START_RECORD";
  attempts: number;
  processInstanceKey: string | null;
  requestedAt: string | null;
  claimedAt: string | null;
  dispatchedAt: string | null;
  nextAttemptAt: string | null;
}
interface DecisionSubmission {
  state: "SUBMITTING" | "ACCEPTED" | "RECORDED" | "UNCONFIRMED" | "STALE";
  requestedAt: string;
  reviewerSubject: string;
}
interface ReviewTask {
  id: string; // opaque Camunda user-task key; keep as a string
  application: Application;
  assignedTo: string; // current authorized staff subject for this branch-pool task
  referralReason: string;
}
```

All timestamps include an offset. Frontend `wire.ts` normalizes field names (`amountXaf` to `amount`, etc.) and status aliases for shared Preview/UI components while preserving `backendStatus`. Detail explicitly shows the saved status. Integrated audit events come from PostgreSQL; the UI changes event labels for readability without creating history.

## Start-state interpretation

- `QUEUED`: safely saved; dispatcher waits for Camunda readiness or a known connection failure to recover.
- `STARTING`: a request was claimed and may be in flight; it is **not** safe to assume it failed. The UI describes it as awaiting/unconfirmed start confirmation.
- `UNCONFIRMED`: the start outcome could not be confirmed. There is no automatic retry/reconciliation in this milestone. It is not `REJECTED`.
- `STARTED`: a process key and confirmation were saved. Existing confirmed fields take precedence over an older tracking-state marker when projecting the response.
- `LEGACY_NO_START_RECORD`: an application predates the start queue. Existing history/outcomes are still shown; reading it never starts another instance. Current-version review tasks can be mapped through their effective variables without a queue row.

The V5 migration conservatively marks older infinity-scheduled requests unconfirmed because V4 did not distinguish a parked request from one still in flight. No application is rejected by that migration.

## Overview semantics

The selected branch and **submission-date cohort** apply to every count, status, volume bucket, recent application and activity record. Payout totals include saved payouts linked to cohort applications, independent of approval count; this is not a payout-date cash ledger. Activity is additionally filtered by its event timestamp to the selected interval. Buckets partition the submission range without overlap and sum to the corresponding totals.

The response contains `received`, `awaitingReview`, `approved`, `rejected`, `disbursements`, `requestedAmount`, `disbursedAmount`, `statuses: {status,count}[]`, `volume: {date,received,approved,rejected}[]`, up to five `recentApplications`, and up to six `activity` records with actor/action/time/reason/application reference. Empty cohorts return zero totals and empty recent/activity lists.

## Errors

Typical bodies are `{ "message": "...", "fieldErrors": { "incomeDocumentationComplete": "..." } }`. The adapter maps wire amount/term field names to form controls. Responses include 400 malformed requests, 401 invalid/missing/expired tokens, 403 role/branch/task denial, 404 missing records, 409 changed/completed/reserved decisions or reused intake keys, 422 field validation, and 503 unavailable services. No error path switches into Preview mode.
