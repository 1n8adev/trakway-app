-- GPS hardware models as the tracking platform knows them (its GET /v1/device-models): model_code is what we send
-- when a device is registered there. Many products can use one model; a product has at most one.
CREATE TABLE device_models (
  id            BIGSERIAL PRIMARY KEY,
  model_code    VARCHAR(60)  NOT NULL,      -- exactly as on the platform, e.g. "A18", "AIS140_VEHICLE"
  display_name  VARCHAR(120) NOT NULL,
  manufacturer  VARCHAR(100),
  protocol      VARCHAR(50),
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,   -- inactive = can't be picked for more products
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX device_models_code_unique ON device_models (LOWER(model_code));

ALTER TABLE products
  ADD COLUMN device_model_id BIGINT REFERENCES device_models (id) ON DELETE RESTRICT;
CREATE INDEX products_device_model_idx ON products (device_model_id);
