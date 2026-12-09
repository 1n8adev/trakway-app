import type { OrderStatus, PaymentStatus, ReturnStatus } from '@/lib/checkout';

export const ORDER_STATUS: Record<OrderStatus, { label: string; className: string }> = {
  pending_payment: { label: 'Payment pending', className: 'bg-amber-50 text-amber-700' },
  placed: { label: 'Placed', className: 'bg-blue-50 text-blue-700' },
  confirmed: { label: 'Confirmed', className: 'bg-brand-50 text-brand-700' },
  shipped: { label: 'Shipped', className: 'bg-purple-50 text-purple-700' },
  delivered: { label: 'Delivered', className: 'bg-green-50 text-green-700' },
  cancelled: { label: 'Cancelled', className: 'bg-red-50 text-red-700' }
};

export const PAYMENT_STATUS: Record<PaymentStatus, string> = {
  pending: 'Pay on delivery',
  paid: 'Paid',
  failed: 'Not paid',
  cancelled: 'Cancelled',
  refunded: 'Refunded'
};

// A return (or a refund still owed after a cancel) is what the customer cares about, so it replaces "Delivered" / "Cancelled".
const RETURN_BADGE: Partial<Record<ReturnStatus, { label: string; className: string }>> = {
  requested: { label: 'Return requested', className: 'bg-amber-50 text-amber-700' },
  received: { label: 'Returned · refund pending', className: 'bg-purple-50 text-purple-700' },
  refunded: { label: 'Returned & refunded', className: 'bg-sky-50 text-sky-700' }
};

export function OrderStatusBadge({
  status,
  returnStatus,
  paymentStatus
}: {
  status: OrderStatus;
  returnStatus?: ReturnStatus | null;
  paymentStatus?: PaymentStatus;
}) {
  let badge = ORDER_STATUS[status] ?? { label: status, className: 'bg-gray-100 text-gray-700' };
  if (returnStatus && RETURN_BADGE[returnStatus]) badge = RETURN_BADGE[returnStatus]!;
  else if (status === 'cancelled' && paymentStatus === 'paid') badge = { label: 'Cancelled · refund pending', className: 'bg-red-50 text-red-700' };
  else if (status === 'cancelled' && paymentStatus === 'refunded') badge = { label: 'Cancelled · refunded', className: 'bg-red-50 text-red-700' };
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}>{badge.label}</span>;
}

// "9 Oct 2026"
export function formatOrderDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

// "9 Oct 2026, 2:45 pm"
export function formatOrderDateTime(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
