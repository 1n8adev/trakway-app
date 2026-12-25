-- The customer's user id on the tracking platform (the "id" in its POST /users reply), saved on every
-- successful sync. Unique: one platform user belongs to one website customer.
ALTER TABLE users ADD COLUMN platform_user_id VARCHAR(64);
CREATE UNIQUE INDEX users_platform_user_id_unique ON users (platform_user_id) WHERE platform_user_id IS NOT NULL;
