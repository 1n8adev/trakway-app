-- Trakway's own running costs noted by admins (hosting, domains, ads, travel, ...). Stock bought from
-- suppliers is in purchases, not here. Amounts stay in the currency they were paid in; totals are per currency.
CREATE TABLE expenses (
  id          BIGSERIAL PRIMARY KEY,
  spent_on    DATE           NOT NULL,
  title       VARCHAR(150)   NOT NULL,      -- what it was for, e.g. "Railway account"
  category    VARCHAR(30)    NOT NULL,      -- keys in modules/admin/expense/expense.validation.js
  amount      NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  currency    CHAR(3)        NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  method      VARCHAR(20)    NOT NULL CHECK (method IN ('card', 'upi', 'bank_transfer', 'cash', 'other')),
  notes       TEXT,
  created_by  BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX expenses_date_idx ON expenses (spent_on DESC, id DESC);
