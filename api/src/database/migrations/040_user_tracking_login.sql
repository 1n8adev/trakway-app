-- Login name of each website customer on the tracking platform (its login_account): "tw-" + 10 random characters.
-- Random so nobody can guess or count customers; created once with the account and never changed.
-- Admin panel only: never return it from the website API.
CREATE FUNCTION random_tracking_login() RETURNS VARCHAR LANGUAGE SQL VOLATILE AS $$
  -- gen_random_uuid() is cryptographically random. Bytes 0-5 and 9-12 hold no fixed UUID bits; 5 bits of each pick
  -- one of 32 characters (no 0, 1, l, o, which look alike) = 32^10 possibilities.
  WITH r AS MATERIALIZED (SELECT uuid_send(gen_random_uuid()) AS b)
  SELECT 'tw-' || string_agg(SUBSTR('abcdefghijkmnpqrstuvwxyz23456789', (get_byte(r.b, i) & 31) + 1, 1), '' ORDER BY i)
  FROM r, unnest(ARRAY[0, 1, 2, 3, 4, 5, 9, 10, 11, 12]) AS i
$$;

-- The default gives every existing customer their own value too.
ALTER TABLE users
  ADD COLUMN tracking_login VARCHAR(30) NOT NULL DEFAULT random_tracking_login(),
  ADD CONSTRAINT users_tracking_login_unique UNIQUE (tracking_login);
