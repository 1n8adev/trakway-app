-- SIM cards as their own records. Trakway buys SIMs in bulk, recharges them itself, and swaps them when needed.
--   sims             stock list: SIM (ICCID) number, mobile number, operator, Trakway's recharge validity
--                    (recharge_expires_on), blocked flag. Status is derived: blocked > in use > in stock.
--   sim_recharges    every recharge Trakway paid for (months, amount, reference).
--   sim_assignments  history of which SIM was in which device (put in / swapped / corrected / freed).
--   order_devices.sim_id  the device's current SIM. The customer's plan stays on the device (plan_months,
--                    activated_on, expires_on); the SIM's recharge validity is tracked separately.
CREATE TABLE sims (
  id                  BIGSERIAL PRIMARY KEY,
  sim_number          VARCHAR(20) NOT NULL CHECK (sim_number ~ '^[0-9]{19,20}$'),
  mobile_number       VARCHAR(13) CHECK (mobile_number ~ '^[0-9]{10,13}$'),
  operator            VARCHAR(30) NOT NULL,
  purchased_on        DATE,
  batch               VARCHAR(60),   -- supplier bill / batch reference
  recharge_expires_on DATE,          -- null = never recharged by us
  is_blocked          BOOLEAN NOT NULL DEFAULT FALSE,
  blocked_reason      VARCHAR(255),
  notes               VARCHAR(500),
  created_by          BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  updated_by          BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sims_number_unique UNIQUE (sim_number)
);
CREATE UNIQUE INDEX sims_mobile_unique ON sims (mobile_number) WHERE mobile_number IS NOT NULL;
CREATE INDEX idx_sims_recharge ON sims (recharge_expires_on);

CREATE TABLE sim_recharges (
  id             BIGSERIAL PRIMARY KEY,
  sim_id         BIGINT NOT NULL REFERENCES sims (id) ON DELETE CASCADE,
  months         SMALLINT NOT NULL CHECK (months BETWEEN 1 AND 60),
  recharged_on   DATE NOT NULL,
  old_expires_on DATE,
  new_expires_on DATE NOT NULL,
  amount         NUMERIC(10, 2) CHECK (amount >= 0),
  reference      VARCHAR(100),
  note           VARCHAR(500),
  admin_id       BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_sim_recharges_sim ON sim_recharges (sim_id, created_at DESC);

ALTER TABLE order_devices ADD COLUMN sim_id BIGINT REFERENCES sims (id) ON DELETE RESTRICT;
-- One current device per SIM (freed devices keep sim_id for the record).
CREATE UNIQUE INDEX order_devices_sim_id_current ON order_devices (sim_id) WHERE released_at IS NULL AND sim_id IS NOT NULL;

CREATE TABLE sim_assignments (
  id            BIGSERIAL PRIMARY KEY,
  sim_id        BIGINT NOT NULL REFERENCES sims (id) ON DELETE RESTRICT,
  -- A device removed from its order as a typo takes its (meaningless) assignment rows with it.
  device_id     BIGINT NOT NULL REFERENCES order_devices (id) ON DELETE CASCADE,
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at    TIMESTAMPTZ,
  remove_reason VARCHAR(20) CHECK (remove_reason IN ('swapped', 'corrected', 'released')),
  note          VARCHAR(500),
  assigned_by   BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  removed_by    BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  CONSTRAINT sim_assignments_removed CHECK ((removed_at IS NULL) = (remove_reason IS NULL))
);
CREATE UNIQUE INDEX sim_assignments_sim_open ON sim_assignments (sim_id) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX sim_assignments_device_open ON sim_assignments (device_id) WHERE removed_at IS NULL;
CREATE INDEX idx_sim_assignments_device ON sim_assignments (device_id, assigned_at DESC);

-- SIM numbers typed on devices so far (migration 035) become SIM records + open assignments.
INSERT INTO sims (sim_number, operator)
SELECT DISTINCT ON (sim_number) sim_number, COALESCE(NULLIF(TRIM(sim_operator), ''), 'Unknown')
FROM order_devices WHERE sim_number IS NOT NULL
ORDER BY sim_number, released_at NULLS FIRST, id DESC;

UPDATE order_devices d SET sim_id = s.id FROM sims s WHERE s.sim_number = d.sim_number;

INSERT INTO sim_assignments (sim_id, device_id, assigned_at)
SELECT sim_id, id, updated_at FROM order_devices WHERE sim_id IS NOT NULL AND released_at IS NULL;

DROP INDEX IF EXISTS order_devices_sim_current;
DROP INDEX IF EXISTS idx_order_devices_sim;
ALTER TABLE order_devices DROP COLUMN sim_number, DROP COLUMN sim_operator;

-- Customer plan in months (6 months … 5 years) instead of whole years.
ALTER TABLE order_devices ADD COLUMN plan_months SMALLINT NOT NULL DEFAULT 12 CHECK (plan_months BETWEEN 1 AND 60);
UPDATE order_devices SET plan_months = plan_years * 12;
ALTER TABLE order_devices DROP COLUMN plan_years;
