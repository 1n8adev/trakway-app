-- One verified customer per mobile number (the tracking platform allows each phone on one user only).
-- Unverified sign-ups may share a number; the check runs again when the email is verified.
-- Skipped with a notice if verified customers already share a number: fix those first, then create the index by hand.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM users WHERE phone IS NOT NULL AND email_verified_at IS NOT NULL GROUP BY phone HAVING COUNT(*) > 1
  ) THEN
    RAISE NOTICE 'users_verified_phone_unique not created: verified customers share a phone number';
  ELSE
    CREATE UNIQUE INDEX users_verified_phone_unique ON users (phone)
      WHERE phone IS NOT NULL AND email_verified_at IS NOT NULL;
  END IF;
END $$;
