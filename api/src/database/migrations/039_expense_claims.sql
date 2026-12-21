-- Expense bills and staff claims. paid_from 'personal' = an admin paid with their own money and Trakway owes it
-- back: pending -> approved -> reimbursed, or rejected (Super Admin decides and pays). 'company' = paid by
-- Trakway directly, nothing to approve (claim_status NULL).
ALTER TABLE expenses
  ADD COLUMN paid_from             VARCHAR(10) NOT NULL DEFAULT 'company' CHECK (paid_from IN ('company', 'personal')),
  ADD COLUMN claim_status          VARCHAR(12) CHECK (claim_status IN ('pending', 'approved', 'rejected', 'reimbursed')),
  ADD COLUMN created_by_name       VARCHAR(100),           -- kept if the admin account is deleted
  ADD COLUMN attachment            VARCHAR(255),           -- private storage key, never sent to the client
  ADD COLUMN attachment_name       VARCHAR(255),
  ADD COLUMN decided_by            BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  ADD COLUMN decided_at            TIMESTAMPTZ,
  ADD COLUMN reject_reason         VARCHAR(500),
  ADD COLUMN reimbursed_on         DATE,
  ADD COLUMN reimbursed_method     VARCHAR(20) CHECK (reimbursed_method IN ('upi', 'bank_transfer', 'cash', 'other')),
  ADD COLUMN reimbursed_reference  VARCHAR(100),
  ADD COLUMN reimbursed_by         BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  ADD CONSTRAINT expenses_claim_check CHECK ((paid_from = 'personal') = (claim_status IS NOT NULL)),
  ADD CONSTRAINT expenses_reimbursed_check CHECK (
    claim_status IS DISTINCT FROM 'reimbursed' OR (reimbursed_on IS NOT NULL AND reimbursed_method IS NOT NULL)
  );

UPDATE expenses e SET created_by_name = LEFT(a.name, 100) FROM admin_users a WHERE a.id = e.created_by;

CREATE INDEX expenses_created_by_idx ON expenses (created_by);
CREATE INDEX expenses_open_claims_idx ON expenses (claim_status) WHERE claim_status IN ('pending', 'approved');
