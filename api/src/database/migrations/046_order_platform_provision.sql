-- Delivered orders are provisioned on the tracking platform (POST <TRACKING_API_URL>/provision with the customer +
-- the order's devices, modules/tracking-platform). Same retry flags as the user sync (migration 044).
ALTER TABLE orders
  ADD COLUMN platform_provision_needed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN platform_provisioned_at TIMESTAMPTZ,
  ADD COLUMN platform_provision_attempted_at TIMESTAMPTZ,
  ADD COLUMN platform_provision_error TEXT,
  ADD COLUMN platform_provision_response JSONB;   -- the platform's answer (e.g. the login link), admin only

CREATE INDEX orders_platform_provision_needed_idx ON orders (platform_provision_attempted_at) WHERE platform_provision_needed;
