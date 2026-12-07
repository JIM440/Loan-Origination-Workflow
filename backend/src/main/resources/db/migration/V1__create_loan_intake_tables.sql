CREATE TABLE loan_applications (
    id UUID PRIMARY KEY,
    application_reference VARCHAR(40) NOT NULL UNIQUE,
    applicant_name VARCHAR(160) NOT NULL,
    branch VARCHAR(100) NOT NULL,
    amount_xaf BIGINT NOT NULL CHECK (amount_xaf > 0),
    repayment_term_months INTEGER NOT NULL CHECK (repayment_term_months > 0),
    purpose VARCHAR(500) NOT NULL,
    status VARCHAR(40) NOT NULL DEFAULT 'RECEIVED',
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE loan_audit_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    application_id UUID NOT NULL REFERENCES loan_applications(id),
    event_type VARCHAR(60) NOT NULL,
    actor VARCHAR(160) NOT NULL,
    details VARCHAR(1000),
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX loan_audit_events_application_idx
    ON loan_audit_events (application_id, occurred_at, id);
