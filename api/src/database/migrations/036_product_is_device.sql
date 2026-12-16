-- Products that are tracking devices: each unit sold needs an IMEI (and a SIM + recharge plan) on the order.
-- Accessories (cables, mounts, relays, ...) are sold with is_device = false and skip the IMEI / SIM steps.
-- Every existing product is a tracker, so the default is true.
ALTER TABLE products ADD COLUMN is_device BOOLEAN NOT NULL DEFAULT TRUE;

-- Snapshot on the order line, so editing the product later doesn't change what past orders need.
ALTER TABLE order_items ADD COLUMN is_device BOOLEAN NOT NULL DEFAULT TRUE;
