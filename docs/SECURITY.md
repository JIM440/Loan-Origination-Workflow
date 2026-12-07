# Staff identity and local security

The browser is a public OIDC client. It uses Authorization Code with **PKCE S256**, through `keycloak-js`; direct access grants, implicit flow and client service accounts are disabled for that client. It has no client secret. Keycloak access/refresh tokens remain in memory, not browser local storage. Refresh failure or an API 401 ends the application session; sign-out uses Keycloak logout.

Implementation references: [Keycloak container setup](https://www.keycloak.org/server/containers) and [Spring Security JWT resource servers](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html). The project-specific scope and role rules below are enforced by this repository's code.

Spring Security validates token signatures through the configured JWKS, issuer, expiry and `loan-origination-api` audience. Controllers derive staff identity and authorization from the validated principal. Application roles are read from realm roles or the configured frontend client roles; there is no trusted role/reviewer/branch override in browser requests.

## Reproducible local configuration

- Realm: `loan-origination`.
- Public client: `loan-origination-frontend`.
- API audience: `loan-origination-api`.
- Issuer: `http://127.0.0.1:8180/realms/loan-origination`.
- Default scopes include **basic**, roles, profile, email and web-origins. Basic is required for the access token's staff subject.
- A user-attribute mapper provides the signed `branch` claim. Its Keycloak profile field is viewable by the user but **editable only by administrators**.
- The audience mapper adds the API audience. Redirects, logout redirects, web origins and backend CORS are limited to the declared loopback frontend origins on 5173/5174.
- `infrastructure/keycloak/realm.json` contains public configuration only. `scripts/setup-keycloak.mjs` provisions the local users and branch profile metadata and preserves their existing generated passwords on rerun.

The local administrator and staff passwords are random and stored only in the Git-ignored `.local/` directory. The database password stays in the existing ignored root `.env` or process environment. These files must remain local and access-controlled by the workstation owner. Test tracing/video are off for integrated browser tests; test failures redact credentials/tokens and authorization URLs rather than retaining an authenticated trace.

## Authorization model

One primary application role is assigned per local staff account:

| Role             | Read scope         | Mutations                                                                |
| ---------------- | ------------------ | ------------------------------------------------------------------------ |
| `LOAN_OFFICER`   | Signed branch only | Submit into the same branch                                              |
| `BRANCH_MANAGER` | Signed branch only | Decide reviewable tasks in that branch, with compatible Camunda assignee |
| `AUDITOR`        | All branches       | None                                                                     |

Backend Auditor denial takes precedence if a principal unexpectedly has both Auditor and a mutation role. Accounts without a supported application role are denied. An officer/manager with no branch is denied branch access. List filters cannot widen scope; direct detail/audit/payout reads are checked independently.

An unassigned manager task is a pool task for authorized managers at its application's branch. A task assigned in Camunda to another subject/username is not eligible. The API maps task to application from server-read effective variables and validates the saved process binding, current status and version. The browser cannot substitute an application ID or manager identity to decide another record.

## Audit and duplicate prevention

Intake stores the authenticated subject/name, an intake audit and a queued start in one transaction. Same-subject intake idempotency protects browser retries. A manager decision reservation stores its task key, subject/name, outcome, reason and time before Camunda completion. A new authenticated intake cannot receive a manager outcome from unreserved or mismatched workflow variables. The worker remains responsible for the final saved decision/audit.

The application row lock/version and unique decision reservation prevent repeat decisions. The disbursement table's primary application key prevents duplicate payouts, and the worker inserts its audit only when a payout was newly inserted. Rejection does not run a payout path. Existing audit records are not rewritten to claim newly authenticated identities.

## Deployment boundaries

The provided Keycloak development server uses its own persistent volume. The fresh Camunda alternative reproduces a loopback-only developer engine with unprotected engine APIs, matching the current local worker setup. The staff browser nevertheless calls only Spring Boot for business operations. Trusted local operators still have infrastructure access; this does not replace production Camunda authentication/network isolation.

Production deployment requires HTTPS, tightly restricted infrastructure access, production identity storage/backups, account lifecycle controls and appropriate secret management. The task did not configure or verify those production services. Automatic lost-response reconciliation is disabled and deferred; no UI action retries a parked start.
