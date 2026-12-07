ALTER TABLE loan_applications
    ADD COLUMN submitted_by_subject VARCHAR(160),
    ADD COLUMN submitted_by_name VARCHAR(160),
    ADD COLUMN row_version BIGINT NOT NULL DEFAULT 0;

ALTER TABLE loan_workflow_starts
    ADD COLUMN dispatch_state VARCHAR(24) NOT NULL DEFAULT 'QUEUED',
    ADD COLUMN claimed_at TIMESTAMPTZ;

-- Infinity used to mean either in-flight or parked. Do not guess which one it was.
UPDATE loan_workflow_starts
SET dispatch_state = CASE
    WHEN dispatched_at IS NOT NULL THEN 'STARTED'
    WHEN next_attempt_at = 'infinity'::timestamptz THEN 'UNCONFIRMED'
    ELSE 'QUEUED' END;

CREATE TABLE loan_intake_requests (
    staff_subject VARCHAR(160) NOT NULL,
    request_key VARCHAR(128) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    application_id UUID NOT NULL REFERENCES loan_applications(id),
    PRIMARY KEY (staff_subject, request_key)
);

-- A reservation prevents a second HTTP decision while the Camunda worker persists the first.
CREATE TABLE loan_manager_decisions (
    application_id UUID PRIMARY KEY REFERENCES loan_applications(id),
    task_key VARCHAR(32) NOT NULL UNIQUE,
    outcome VARCHAR(8) NOT NULL CHECK (outcome IN ('APPROVE', 'REJECT')),
    reviewer_subject VARCHAR(160) NOT NULL,
    reviewer_name VARCHAR(160) NOT NULL,
    reason VARCHAR(1000) NOT NULL,
    submission_state VARCHAR(24) NOT NULL DEFAULT 'SUBMITTING',
    requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    acknowledged_at TIMESTAMPTZ
);

CREATE INDEX loan_applications_branch_submitted_idx ON loan_applications(branch, submitted_at DESC, id);
