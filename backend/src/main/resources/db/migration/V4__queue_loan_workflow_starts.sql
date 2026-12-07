CREATE TABLE loan_workflow_starts (
    application_id UUID PRIMARY KEY REFERENCES loan_applications(id),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    process_instance_key VARCHAR(32),
    dispatched_at TIMESTAMPTZ
);

CREATE INDEX loan_workflow_starts_pending_idx
    ON loan_workflow_starts (next_attempt_at, application_id)
    WHERE dispatched_at IS NULL;
