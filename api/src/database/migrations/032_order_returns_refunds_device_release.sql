-- Returns (within 7 days of delivery), manual refunds, and freeing IMEIs without losing their history.

-- Return flow on the order: requested (customer or admin) -> received (device back) -> refunded, or rejected.
ALTER TABLE orders
  ADD COLUMN return_status        VARCHAR(20) CHECK (return_status IN ('requested', 'received', 'rejected', 'refunded')),
  ADD COLUMN return_reason        VARCHAR(500),
  ADD COLUMN return_requested_by  VARCHAR(10) CHECK (return_requested_by IN ('customer', 'admin')),
  ADD COLUMN return_requested_at  TIMESTAMPTZ,
  ADD COLUMN return_received_at   TIMESTAMPTZ,
  ADD COLUMN return_rejected_at   TIMESTAMPTZ,
  ADD COLUMN return_reject_reason VARCHAR(255),
  -- Manual refund record (cancelled paid orders and received returns). Sets payment_status = 'refunded'.
  ADD COLUMN refund_amount        NUMERIC(12, 2) CHECK (refund_amount > 0),
  ADD COLUMN refund_method        VARCHAR(20) CHECK (refund_method IN ('bank_transfer', 'upi', 'cash', 'cheque', 'razorpay', 'other')),
  ADD COLUMN refund_reference     VARCHAR(100),
  ADD COLUMN refunded_on          DATE,
  ADD COLUMN refund_note          VARCHAR(500),
  ADD COLUMN refund_recorded_by   BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  ADD COLUMN refund_recorded_at   TIMESTAMPTZ;

CREATE INDEX idx_orders_return_status ON orders (return_status) WHERE return_status IS NOT NULL;

-- A freed IMEI keeps its row (and history); only one current (not released) row per IMEI.
ALTER TABLE order_devices
  ADD COLUMN released_at    TIMESTAMPTZ,
  ADD COLUMN release_reason VARCHAR(20) CHECK (release_reason IN ('cancelled', 'returned'));
ALTER TABLE order_devices DROP CONSTRAINT order_devices_imei_unique;
CREATE UNIQUE INDEX order_devices_imei_current ON order_devices (imei) WHERE released_at IS NULL;
CREATE INDEX idx_order_devices_imei ON order_devices (imei);

ALTER TABLE order_device_events DROP CONSTRAINT order_device_events_event_check;
ALTER TABLE order_device_events ADD CONSTRAINT order_device_events_event_check
  CHECK (event IN ('activated', 'renewed', 'updated', 'deactivated', 'reactivated', 'released'));
