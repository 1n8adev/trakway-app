-- Edit history for purchases and vendor invoices: who did what, when, as short "what changed" lines
-- (not a copy of the document, so it stays small). Kept even if the admin is deleted (admin_name snapshot).
CREATE TABLE document_history (
  id         BIGSERIAL PRIMARY KEY,
  doc_type   VARCHAR(20) NOT NULL CHECK (doc_type IN ('purchase', 'vendor_invoice')),
  doc_id     BIGINT NOT NULL,
  action     VARCHAR(20) NOT NULL CHECK (action IN ('created', 'updated', 'cancelled')),
  changes    JSONB NOT NULL DEFAULT '[]'::JSONB,   -- ["Total ₹29,500 → ₹31,000", "Added GPS Relay × 2"]
  admin_id   BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  admin_name VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_document_history_doc ON document_history (doc_type, doc_id, created_at DESC);
