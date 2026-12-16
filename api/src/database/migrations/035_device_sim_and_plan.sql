-- SIM card + recharge plan per device (order detail page → SIM Info tab).
--   sim_number   ICCID printed on the SIM card (19–20 digits); one current device per SIM.
--   sim_operator e.g. Airtel / Vodafone (pre-filled from the order line's "Sim" attribute).
--   plan_years   recharge plan bought (pre-filled from the order line's "N Year(s)" value). Activation sets
--                expires_on = activated_on + plan_years; it can't change after activation (renewals choose
--                their own length).
ALTER TABLE order_devices
  ADD COLUMN sim_number   VARCHAR(20) CHECK (sim_number ~ '^[0-9]{19,20}$'),
  ADD COLUMN sim_operator VARCHAR(30),
  ADD COLUMN plan_years   SMALLINT NOT NULL DEFAULT 1 CHECK (plan_years BETWEEN 1 AND 5);

CREATE UNIQUE INDEX order_devices_sim_current ON order_devices (sim_number)
  WHERE released_at IS NULL AND sim_number IS NOT NULL;
CREATE INDEX idx_order_devices_sim ON order_devices (sim_number);

-- 'sim_changed': SIM number / operator changed (e.g. SIM swap after activation).
ALTER TABLE order_device_events DROP CONSTRAINT order_device_events_event_check;
ALTER TABLE order_device_events ADD CONSTRAINT order_device_events_event_check
  CHECK (event IN ('activated', 'renewed', 'updated', 'deactivated', 'reactivated', 'released', 'sim_changed'));

-- Existing devices: plan and operator from their order line's variant label snapshot ("Airtel + 2 Years"),
-- which is what the customer bought (the combination may have been edited or deleted since).
UPDATE order_devices d SET plan_years = sub.years
FROM (
  SELECT oi.id AS order_item_id, MAX(substring(part FROM '^\s*(\d+)\s*[Yy]ears?\s*$')::SMALLINT) AS years
  FROM order_items oi CROSS JOIN LATERAL unnest(string_to_array(oi.variant_label, '+')) AS part
  WHERE part ~ '^\s*\d+\s*[Yy]ears?\s*$'
  GROUP BY oi.id
) sub
WHERE sub.order_item_id = d.order_item_id AND sub.years BETWEEN 1 AND 5;

UPDATE order_devices d SET sim_operator = sub.operator
FROM (
  SELECT oi.id AS order_item_id, MIN(av.value) AS operator
  FROM order_items oi CROSS JOIN LATERAL unnest(string_to_array(oi.variant_label, '+')) AS part
  JOIN attribute_values av ON LOWER(av.value) = LOWER(TRIM(part))
  JOIN attributes a ON a.id = av.attribute_id AND a.name ILIKE 'sim%'
  GROUP BY oi.id
) sub
WHERE sub.order_item_id = d.order_item_id;
