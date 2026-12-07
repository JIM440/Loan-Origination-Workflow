CREATE TABLE loan_disbursements (
    application_id UUID PRIMARY KEY REFERENCES loan_applications(id),
    disbursement_reference VARCHAR(40) NOT NULL UNIQUE,
    amount_xaf BIGINT NOT NULL CHECK (amount_xaf > 0),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
