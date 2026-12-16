import { OrderDevice } from './device.model';

// pending_payment = online (Razorpay) order not paid yet; it becomes placed when the payment is verified.
export type OrderStatus = 'pending_payment' | 'placed' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
export type PaymentMethod = 'cod' | 'razorpay';

// One Razorpay payment attempt (failed ones too), as last reported by Razorpay.
export interface OrderPayment {
  id: number;
  razorpay_payment_id: string;
  razorpay_order_id: string;
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded' | string;
  method: string | null;
  details: {
    email?: string;
    contact?: string;
    vpa?: string;
    bank?: string;
    wallet?: string;
    card_network?: string;
    card_last4?: string;
    card_type?: string;
    acquirer_rrn?: string;
    upi_transaction_id?: string;
  };
  error_code: string | null;
  error_description: string | null;
  signature_verified: boolean;
  captured_at: string | null;
  refund_id: string | null;
  refund_amount: number | null;
  refund_status: 'pending' | 'processed' | 'failed' | string | null;
  refunded_at: string | null;
  created_at: string;
}

export interface OrderCustomer {
  id: number;
  name: string;
  email: string;
  phone: string | null;
}

// Snapshot of what was bought (product details are copied at checkout).
export interface OrderItem {
  id: number;
  // Tracking device (needs IMEI + SIM per unit), copied from the product when ordered. false = accessory.
  is_device: boolean;
  product_id: number | null;
  variant_id: number | null;
  product_name: string;
  product_slug: string | null;
  variant_label: string | null;
  sku: string | null;
  image: string | null;
  unit_price: number;
  final_price: number;
  quantity: number;
  line_total: number;
  // GET /:id only: IMEIs saved for this line (at most `quantity`), and ones freed by a cancel / return.
  devices?: OrderDevice[];
  released_devices?: OrderDevice[];
}

// requested (customer or admin) -> received (device back, IMEIs freed) -> refunded; or rejected.
export type ReturnStatus = 'requested' | 'received' | 'rejected' | 'refunded';
export type RefundMethod = 'bank_transfer' | 'upi' | 'cash' | 'cheque' | 'razorpay' | 'other';

export interface Order {
  id: number;
  // "ORD-000012"
  order_no: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  razorpay_order_id: string | null;
  paid_at: string | null;
  subtotal: number;
  mrp_total: number;
  coupon_id: number | null;
  coupon_code: string | null;
  coupon_discount: number;
  shipping_fee: number;
  total: number;
  ship_name: string;
  ship_phone: string;
  ship_address_line1: string;
  ship_address_line2: string | null;
  ship_landmark: string | null;
  ship_city: string;
  ship_state: string;
  ship_pincode: string;
  // Billing snapshot, copied at checkout. When the same as delivery, bill_* repeat the ship_* values.
  billing_same_as_shipping: boolean;
  bill_name: string;
  bill_phone: string;
  bill_address_line1: string;
  bill_address_line2: string | null;
  bill_landmark: string | null;
  bill_city: string;
  bill_state: string;
  bill_pincode: string;
  // Optional, for a GST invoice.
  bill_company_name: string | null;
  bill_gstin: string | null;
  customer_note: string | null;
  admin_notes: string | null;
  cancel_reason: string | null;
  return_status: ReturnStatus | null;
  return_reason: string | null;
  return_requested_by: 'customer' | 'admin' | null;
  return_requested_at: string | null;
  return_received_at: string | null;
  return_rejected_at: string | null;
  return_reject_reason: string | null;
  // Manual refund record.
  refund_amount: number | null;
  refund_method: RefundMethod | null;
  refund_reference: string | null;
  refunded_on: string | null;
  refund_note: string | null;
  refund_recorded_at: string | null;
  refund_recorded_by_name: string | null;
  // Return window: customers can ask within return_days of delivery (until return_deadline, YYYY-MM-DD).
  return_days: number;
  return_deadline: string | null;
  // Admin can start a return for a delivered order (no time limit).
  can_start_return: boolean;
  // Still marked paid while cancelled / returned: record the refund.
  refund_due: boolean;
  confirmed_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  items_count: number;
  customer: OrderCustomer;
  // Statuses it can move to now (empty once delivered / cancelled).
  next_statuses: OrderStatus[];
  // GET /:id only.
  items?: OrderItem[];
  payments?: OrderPayment[];
  // Cancelled + still paid online: the refund can be (re)started.
  can_refund?: boolean;
  // IMEIs can be entered (confirmed / shipped / delivered orders).
  can_edit_devices?: boolean;
  // IMEIs can be removed (also on placed and cancelled orders, which can't get new ones).
  can_remove_devices?: boolean;
  // Units still without an IMEI (shipping is blocked until 0).
  imeis_missing?: number;
  // Saved devices without a SIM number (shipping and activation need one).
  sims_missing?: number;
  // Set when a cancel succeeded but the Razorpay refund failed.
  refund_error?: string;
}

export interface OrderFilters {
  page?: number;
  limit?: number;
  status?: OrderStatus;
  payment_status?: PaymentStatus;
  return_status?: ReturnStatus;
  refund_due?: boolean;
  search?: string;
  // YYYY-MM-DD, order date in India time.
  from?: string;
  to?: string;
  user_id?: number;
}

export type OrderSummary = Record<'all' | OrderStatus | 'return_requested' | 'refund_due', number>;

export interface RefundPayload {
  amount: number;
  method: RefundMethod;
  reference: string | null;
  refunded_on: string;
  note?: string | null;
}

export const RETURN_STATUS_LABEL: Record<ReturnStatus, string> = {
  requested: 'Return requested',
  received: 'Returned',
  rejected: 'Return rejected',
  refunded: 'Returned & refunded',
};

export const RETURN_STATUS_BADGE: Record<ReturnStatus, string> = {
  requested: 'bg-amber-50 text-amber-700',
  received: 'bg-violet-50 text-violet-700',
  rejected: 'bg-gray-100 text-gray-600',
  refunded: 'bg-sky-50 text-sky-700',
};

export const REFUND_METHOD_LABEL: Record<RefundMethod, string> = {
  bank_transfer: 'Bank transfer',
  upi: 'UPI',
  cash: 'Cash',
  cheque: 'Cheque',
  razorpay: 'Razorpay',
  other: 'Other',
};

// PUT /orders/:id/sims — SIM Info tab rows. sim_number must be in the SIM list (null = take the SIM out).
export interface OrderSimsPayload {
  devices: { id: number; sim_number: string | null; plan_months: number }[];
}

// PUT /orders/:id/devices — the full IMEI list of each line sent.
export interface OrderDevicesPayload {
  items: { order_item_id: number; imeis: string[] }[];
}

export interface OrderStatusPayload {
  status: OrderStatus;
  admin_notes?: string | null;
  cancel_reason?: string | null;
}

// Limits from the API's order.validation.js.
export const ORDER_LIMITS = {
  maxAdminNotes: 5000,
  maxCancelReason: 255,
} as const;

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cod: 'Cash on Delivery',
  razorpay: 'Online (Razorpay)',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'Payment Pending',
  placed: 'Placed',
  confirmed: 'Confirmed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

// Placed = waiting for the admin (orange).
export const ORDER_STATUS_BADGE: Record<OrderStatus, string> = {
  pending_payment: 'bg-amber-50 text-amber-700',
  placed: 'bg-brand-100 text-brand-600',
  confirmed: 'bg-sky-50 text-sky-700',
  shipped: 'bg-violet-50 text-violet-700',
  delivered: 'bg-green-50 text-green-700',
  cancelled: 'bg-red-50 text-red-600',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
  failed: 'Failed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export const PAYMENT_STATUS_BADGE: Record<PaymentStatus, string> = {
  pending: 'bg-amber-50 text-amber-700',
  paid: 'bg-green-50 text-green-700',
  failed: 'bg-red-50 text-red-600',
  cancelled: 'bg-gray-100 text-gray-500',
  refunded: 'bg-sky-50 text-sky-700',
};

// Button text for moving to a status.
export const ORDER_ACTION_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'Payment Pending',
  placed: 'Placed',
  confirmed: 'Confirm Order',
  shipped: 'Mark as Shipped',
  delivered: 'Mark as Delivered',
  cancelled: 'Cancel Order',
};
