-- Role-based access for the admin panel.
-- A role holds per-module permissions: { "<module>": ["view", "create", "edit", "delete"], ... }
-- (module keys / actions are listed in src/constants/adminPermissions.js). The system role
-- "Super Admin" has every permission (permissions column ignored) and can't be edited or deleted.
CREATE TABLE admin_roles (
  id          BIGSERIAL PRIMARY KEY,
  name        VARCHAR(60) NOT NULL,
  description VARCHAR(255),
  permissions JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_system   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX admin_roles_name_unique ON admin_roles (LOWER(name));

INSERT INTO admin_roles (name, description, is_system)
VALUES ('Super Admin', 'Full access to everything, including admin users and roles', TRUE);

ALTER TABLE admin_users
  ADD COLUMN role_id             BIGINT REFERENCES admin_roles (id) ON DELETE RESTRICT,
  -- Bumped on password change / reset / deactivation: tokens carrying an older version stop working.
  ADD COLUMN token_version       INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN password_changed_at TIMESTAMPTZ,
  -- Lockout after repeated wrong passwords.
  ADD COLUMN failed_login_count  INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN locked_until        TIMESTAMPTZ,
  ADD COLUMN created_by          BIGINT REFERENCES admin_users (id) ON DELETE SET NULL;

-- Everyone who could sign in before keeps full access.
UPDATE admin_users SET role_id = (SELECT id FROM admin_roles WHERE is_system);
ALTER TABLE admin_users ALTER COLUMN role_id SET NOT NULL;
CREATE INDEX idx_admin_users_role ON admin_users (role_id);
