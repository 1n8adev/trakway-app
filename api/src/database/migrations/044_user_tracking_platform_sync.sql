-- Sync of website customers to the tracking platform (modules/tracking-platform).
-- The platform needs the customer's real password, so an AES-256-GCM copy (key TRACKING_PASSWORD_KEY, never in
-- the DB) is kept next to the bcrypt hash; it is saved at register, password reset and login.
-- platform_sync_needed = send the account (first purchase) or the changed password; cleared on success.
ALTER TABLE users
  ADD COLUMN platform_password_enc TEXT,
  ADD COLUMN platform_synced_at TIMESTAMPTZ,
  ADD COLUMN platform_sync_needed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN platform_sync_attempted_at TIMESTAMPTZ,
  ADD COLUMN platform_sync_error TEXT;

CREATE INDEX users_platform_sync_needed_idx ON users (platform_sync_attempted_at) WHERE platform_sync_needed;
