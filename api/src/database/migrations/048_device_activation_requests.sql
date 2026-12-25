-- Activation requests from the tracking platform (webhook POST /api/webhooks/tracking-platform, event
-- device.activated): the customer activated a device there; an admin checks it and activates it here.
-- status: pending (waiting for an admin) → activated (admin activated the device) | rejected.
-- problems: what did not match our records when it arrived (empty = everything matched).
CREATE TABLE device_activation_requests (
  id                     BIGSERIAL PRIMARY KEY,
  event_id               VARCHAR(100) NOT NULL,       -- the platform's id; the same on retries
  event                  VARCHAR(50)  NOT NULL,
  imei                   CHAR(15)     NOT NULL,
  order_ref              VARCHAR(30),
  platform_user_id       VARCHAR(64),
  login_account          VARCHAR(30),
  vehicle_number         VARCHAR(20),
  platform_activated_at  TIMESTAMPTZ,
  occurred_at            TIMESTAMPTZ,
  payload                JSONB        NOT NULL,
  order_device_id        BIGINT REFERENCES order_devices (id) ON DELETE SET NULL,
  problems               JSONB        NOT NULL DEFAULT '[]',
  status                 VARCHAR(20)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'activated', 'rejected')),
  received_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  reviewed_by            BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  reviewed_at            TIMESTAMPTZ,
  review_note            VARCHAR(500),
  -- Telling the platform the activation went through (after an admin activates the device).
  platform_confirm_needed       BOOLEAN NOT NULL DEFAULT FALSE,
  platform_confirmed_at         TIMESTAMPTZ,
  platform_confirm_attempted_at TIMESTAMPTZ,
  platform_confirm_error        TEXT,
  CONSTRAINT device_activation_requests_event_unique UNIQUE (event_id)
);

CREATE INDEX device_activation_requests_device_idx ON device_activation_requests (order_device_id, status);
CREATE INDEX device_activation_requests_status_idx ON device_activation_requests (status, id DESC);
CREATE INDEX device_activation_requests_confirm_idx ON device_activation_requests (platform_confirm_attempted_at)
  WHERE platform_confirm_needed;
