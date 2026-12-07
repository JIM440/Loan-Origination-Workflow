# Frontend API contract

The staff API is implemented under Spring Boot, including branch-scoped reads, authenticated intake, overview, assessment/history, manager task completion and saved simulated payouts.

See [the authoritative contract](../docs/API.md) for routes, request/response types, statuses, idempotency, errors and workflow state semantics, and [security](../docs/SECURITY.md) for identity and authorization.

The client implementation is `src/services/api.ts`; wire mapping is `src/services/wire.ts`; the shared interface is `src/domain.ts`. Integrated settings are public in `.env.integrated`. The Vite development proxy sends `/api` to `127.0.0.1:8091`; Keycloak is `127.0.0.1:8180`. No database or Camunda credentials enter browser configuration.

Important mappings: `amountXaf` to `amount`, `repaymentTermMonths` to `termMonths`, `applicationReference` to `reference`; persisted `RECEIVED`, `ELIGIBLE_FOR_AUTO_APPROVAL` and `AWAITING_MANAGER_REVIEW` to shared UI stage aliases. The persisted status is retained and displayed in detail. Intake includes explicit `incomeDocumentationComplete`. Manager responses use `202` because the worker persists the decision and payout asynchronously. The UI never computes integrated outcomes or reconstructs backend history.

Automatic accepted-start reconciliation is disabled and deferred. A queued, in-flight/unconfirmed, confirmed or legacy start is represented explicitly; a parked start is never treated as a lending rejection or blindly restarted.
