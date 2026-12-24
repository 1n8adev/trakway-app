// Shipping charge: one flat fee per order when any product in it has "Shipping fee: Yes", else free (0).
const SHIPPING_FEE = 100; // rupees, GST included

const shippingFeeFor = (items) => (items.some((item) => item.has_shipping_fee) ? SHIPPING_FEE : 0);

module.exports = { SHIPPING_FEE, shippingFeeFor };
