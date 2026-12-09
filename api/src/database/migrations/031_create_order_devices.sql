-- GPS devices sold through website orders: one row per physical unit, identified by its IMEI.
-- Admin enters IMEIs on the order detail page (at most `quantity` per order line), then activates each
-- device on the Devices page with the vehicle number + activation date. A plan runs 1 year from
-- activation; renewals push expires_on forward a year at a time (history in order_device_events).
CREATE TABLE order_devices (
  id             BIGSERIAL PRIMARY KEY,
  order_id       BIGINT NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
  order_item_id  BIGINT NOT NULL REFERENCES order_items (id) ON DELETE RESTRICT,
  imei           CHAR(15) NOT NULL CHECK (imei ~ '^[0-9]{15}$'),
  vehicle_number VARCHAR(15),
  activated_on   DATE,
  expires_on     DATE,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,   -- manual on/off switch (false = deactivated)
  notes          VARCHAR(500),
  created_by     BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  updated_by     BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT order_devices_imei_unique UNIQUE (imei),
  CONSTRAINT order_devices_activation_dates CHECK ((activated_on IS NULL) = (expires_on IS NULL)),
  CONSTRAINT order_devices_activation_vehicle CHECK (activated_on IS NULL OR vehicle_number IS NOT NULL),
  CONSTRAINT order_devices_expiry_after_activation CHECK (expires_on IS NULL OR expires_on > activated_on)
);

CREATE INDEX idx_order_devices_order ON order_devices (order_id);
CREATE INDEX idx_order_devices_item ON order_devices (order_item_id);
CREATE INDEX idx_order_devices_vehicle ON order_devices (vehicle_number);
CREATE INDEX idx_order_devices_expires ON order_devices (expires_on);

CREATE TABLE order_device_events (
  id             BIGSERIAL PRIMARY KEY,
  device_id      BIGINT NOT NULL REFERENCES order_devices (id) ON DELETE CASCADE,
  event          VARCHAR(20) NOT NULL
                   CHECK (event IN ('activated', 'renewed', 'updated', 'deactivated', 'reactivated')),
  vehicle_number VARCHAR(15),
  old_expires_on DATE,
  new_expires_on DATE,
  note           VARCHAR(500),
  admin_id       BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_order_device_events_device ON order_device_events (device_id, created_at DESC);
