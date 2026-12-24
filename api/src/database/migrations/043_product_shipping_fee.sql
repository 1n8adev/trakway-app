-- Shipping fee per product (admin "Shipping fee" Yes / No). One or more "Yes" products in the cart add a single
-- flat fee to the order (utils/shipping.js); otherwise shipping is free. Existing products stay free.
ALTER TABLE products ADD COLUMN has_shipping_fee BOOLEAN NOT NULL DEFAULT FALSE;
