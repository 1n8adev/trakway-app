'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/navigation';
import { AuthApiError } from '@/lib/auth';
import {
  cancelOrder,
  canCancelOrder,
  canDownloadInvoice,
  canPayOrder,
  downloadInvoice,
  fetchOrder,
  payOrder,
  REFUND_METHOD_LABEL,
  requestReturn,
  verifyOrderPayment,
  type Order,
  type OrderStatus
} from '@/lib/checkout';
import { openRazorpayCheckout, RazorpayCheckoutError } from '@/lib/razorpay';
import { formatPrice } from '@/lib/format';
import { FormAlert } from '@/components/auth/fields';
import { BillingAddress, GstDetails } from '@/components/checkout/OrderBilling';
import { useLocale } from 'next-intl';
import PaymentProcessingOverlay, { leavePaymentPage } from '@/components/checkout/PaymentProcessingOverlay';
import { OrderStatusBadge, PAYMENT_STATUS, formatOrderDateTime } from './orderUi';

const PLACEHOLDER_IMAGE = '/images/products/v5/v5.png';
const REASON_LIMIT = 255;

function errorMessage(error: unknown) {
  return error instanceof AuthApiError ? error.message : 'Something went wrong. Please try again.';
}

const STEPS: { status: Exclude<OrderStatus, 'cancelled' | 'pending_payment'>; label: string; date: (o: Order) => string | null }[] = [
  { status: 'placed', label: 'Order placed', date: (o) => o.created_at },
  { status: 'confirmed', label: 'Confirmed', date: (o) => o.confirmed_at },
  { status: 'shipped', label: 'Shipped', date: (o) => o.shipped_at },
  { status: 'delivered', label: 'Delivered', date: (o) => o.delivered_at }
];

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  upi: 'UPI',
  card: 'Card',
  netbanking: 'Net banking',
  wallet: 'Wallet',
  emi: 'EMI',
  paylater: 'Pay later'
};

// Message for ?payment= after returning from checkout without a confirmed payment.
const RETURN_MESSAGES: Record<string, string> = {
  cancelled: 'Payment was cancelled. Your order is saved — complete the payment to place it.',
  failed: 'Payment failed. No money was taken for this order — please try again.'
};

function Timeline({ order }: { order: Order }) {
  if (order.status === 'pending_payment') {
    return (
      <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
        <p className="font-bold">Waiting for payment</p>
        <p className="mt-1">
          This order will be placed as soon as the payment is complete. Unpaid orders are cancelled automatically after a short
          while.
        </p>
      </div>
    );
  }
  if (order.status === 'cancelled') {
    return (
      <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
        <p className="font-bold">Order cancelled{order.cancelled_at && ` on ${formatOrderDateTime(order.cancelled_at)}`}</p>
        {order.cancel_reason && <p className="mt-1">Reason: {order.cancel_reason}</p>}
        {order.payment_status === 'refunded' && <RefundDone order={order} />}
        {order.payment_status === 'paid' && (
          <p className="mt-1">
            Refund of {formatPrice(order.total)} pending. Our team will send it to you and the details will appear here.
          </p>
        )}
      </div>
    );
  }

  const current = STEPS.findIndex((s) => s.status === order.status);

  return (
    <ol className="grid gap-4 sm:grid-cols-4 sm:gap-0">
      {STEPS.map((step, index) => {
        const done = index <= current;
        const date = done ? formatOrderDateTime(step.date(order)) : null;
        return (
          <li key={step.status} className="relative flex gap-3 sm:flex-col sm:items-center sm:text-center">
            {/* Connector to the next step */}
            {index < STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute top-4 left-[calc(50%+1rem)] hidden h-0.5 w-[calc(100%-2rem)] sm:block ${
                  index < current ? 'bg-brand-600' : 'bg-gray-200'
                }`}
              />
            )}
            <span
              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                done ? 'bg-brand-600 text-white' : 'bg-gray-100 text-gray-400'
              }`}
            >
              {done ? '✓' : index + 1}
            </span>
            <span className="sm:mt-2">
              <span className={`block text-sm font-semibold ${done ? 'text-gray-900' : 'text-gray-400'}`}>{step.label}</span>
              {date && <span className="block text-xs text-gray-500">{date}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function formatDay(iso: string | null | undefined) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// "Refund of ₹2,499 sent on 12 Dec 2026 by UPI · Ref 123…"
function RefundDone({ order }: { order: Order }) {
  if (order.refund_amount) {
    return (
      <p className="mt-1">
        Refund of {formatPrice(order.refund_amount)} sent on {formatDay(order.refunded_on)}
        {order.refund_method && ` by ${REFUND_METHOD_LABEL[order.refund_method] ?? order.refund_method}`}
        {order.refund_reference && ` · Ref ${order.refund_reference}`}.
      </p>
    );
  }
  // Refunded through Razorpay.
  return (
    <p className="mt-1">
      Refund of {formatPrice(order.payment?.refund_amount ?? order.total)}{' '}
      {order.payment?.refund_status === 'processed' ? 'has been processed' : 'has been started'} to your original payment
      method. It usually reaches you in 5–7 working days.
    </p>
  );
}

// Return status for a delivered order, and the "Return this order" form inside the return window.
function ReturnCard({ order, onUpdated }: { order: Order; onUpdated: (o: Order) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (order.status !== 'delivered') return null;

  if (order.return_status) {
    const steps = [
      { label: 'Return requested', done: true },
      { label: 'Device received', done: ['received', 'refunded'].includes(order.return_status) },
      { label: 'Refunded', done: order.return_status === 'refunded' }
    ];
    const tone =
      order.return_status === 'rejected' ? 'bg-gray-50 text-gray-700' : order.return_status === 'refunded' ? 'bg-sky-50 text-sky-800' : 'bg-amber-50 text-amber-800';
    return (
      <div className={`rounded-2xl p-5 text-sm ${tone}`}>
        {order.return_status !== 'rejected' && (
          <ol className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs font-semibold">
            {steps.map((step) => (
              <li key={step.label} className={step.done ? '' : 'opacity-50'}>
                {step.done ? '✓' : '○'} {step.label}
              </li>
            ))}
          </ol>
        )}
        {order.return_status === 'requested' && (
          <>
            <p className="font-bold">Return requested{order.return_requested_at && ` on ${formatOrderDateTime(order.return_requested_at)}`}</p>
            <p className="mt-1">Our team will contact you to collect the device. Your refund is sent once it reaches us.</p>
          </>
        )}
        {order.return_status === 'received' && (
          <>
            <p className="font-bold">We’ve received the device back</p>
            <p className="mt-1">Your refund of {formatPrice(order.total)} is being processed. The details will appear here.</p>
          </>
        )}
        {order.return_status === 'refunded' && (
          <>
            <p className="font-bold">Returned &amp; refunded</p>
            <RefundDone order={order} />
          </>
        )}
        {order.return_status === 'rejected' && (
          <>
            <p className="font-bold">Return request not accepted</p>
            {order.return_reject_reason && <p className="mt-1">Reason: {order.return_reject_reason}</p>}
            <p className="mt-1">
              Questions?{' '}
              <Link href="/contact" className="font-semibold text-brand-600 hover:text-brand-700">
                Contact support
              </Link>
            </p>
          </>
        )}
        {order.return_reason && <p className="mt-2 text-xs opacity-80">Your reason: {order.return_reason}</p>}
      </div>
    );
  }

  if (!order.can_request_return) return null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!reason.trim()) {
      setError('Please tell us why you want to return it.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      onUpdated(await requestReturn(order.order_no, reason));
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-600">
          Not satisfied? You can return this order until <span className="font-semibold text-gray-900">{formatDay(order.return_deadline)}</span>.
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-full border-2 border-gray-200 px-5 py-2 text-sm font-semibold text-gray-700 transition hover:border-brand-600 hover:text-brand-600"
        >
          Return this order
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-2xl border border-gray-200 bg-white p-5">
      <h2 className="font-bold text-gray-900">Return this order?</h2>
      <p className="mt-1 text-sm text-gray-600">
        Our team will contact you to collect the device. Once it reaches us, we refund {formatPrice(order.total)} and you can follow the
        refund here.
      </p>
      {error && (
        <div className="mt-4">
          <FormAlert>{error}</FormAlert>
        </div>
      )}
      <label htmlFor="return_reason" className="mt-4 mb-1.5 block text-sm font-semibold text-gray-700">
        Why are you returning it?
      </label>
      <textarea
        id="return_reason"
        value={reason}
        onChange={(e) => setReason(e.target.value.slice(0, 500))}
        rows={3}
        placeholder="Not working as expected, not what I needed…"
        className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
      />
      <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={pending}
          className="rounded-full border border-gray-200 bg-white px-6 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
        >
          Keep order
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {pending ? 'Sending…' : 'Request return'}
        </button>
      </div>
    </form>
  );
}

function CancelPanel({ order, onCancelled, onClose }: { order: Order; onCancelled: (o: Order) => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      onCancelled(await cancelOrder(order.order_no, reason));
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-2xl border border-red-200 bg-red-50/50 p-5">
      <h2 className="font-bold text-gray-900">Cancel this order?</h2>
      <p className="mt-1 text-sm text-gray-600">
        {order.payment_status === 'paid'
          ? `This can’t be undone. Our team will refund the ${formatPrice(order.total)} you paid — you can follow the refund on this page.`
          : 'This can’t be undone. You won’t be charged anything for a cancelled order.'}
      </p>
      {error && (
        <div className="mt-4">
          <FormAlert>{error}</FormAlert>
        </div>
      )}
      <label htmlFor="cancel_reason" className="mt-4 mb-1.5 block text-sm font-semibold text-gray-700">
        Reason <span className="font-normal text-gray-400">(optional)</span>
      </label>
      <textarea
        id="cancel_reason"
        value={reason}
        onChange={(e) => setReason(e.target.value.slice(0, REASON_LIMIT))}
        rows={2}
        placeholder="Ordered by mistake, found a better option…"
        className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
      />
      <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onClose}
          disabled={pending}
          className="rounded-full border border-gray-200 bg-white px-6 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
        >
          Keep order
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-red-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
        >
          {pending ? 'Cancelling…' : 'Yes, cancel order'}
        </button>
      </div>
    </form>
  );
}

export default function OrderDetails({ orderNo }: { orderNo: string }) {
  const locale = useLocale();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [payState, setPayState] = useState<'paying' | 'verifying' | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  // Back from checkout without a confirmed payment (?payment=cancelled|failed|unverified&message=).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('payment');
    if (!result) return;
    setPayError(result === 'unverified' ? params.get('message') || 'We could not confirm your payment yet.' : RETURN_MESSAGES[result] ?? null);
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function handlePay() {
    if (!order) return;
    setPayError(null);
    setNotice(null);
    setPayState('paying');
    try {
      const options = await payOrder(order.order_no);
      const result = await openRazorpayCheckout(options);
      setPayState('verifying');
      await verifyOrderPayment(order.order_no, result);
      // Full page load to the confirmation (also refreshes the emptied cart badge).
      leavePaymentPage(`/${locale}/checkout/success?order=${encodeURIComponent(order.order_no)}`);
    } catch (err) {
      setPayState(null);
      if (err instanceof RazorpayCheckoutError) setPayError(err.reason === 'dismissed' ? RETURN_MESSAGES.cancelled : err.message);
      else setPayError(errorMessage(err));
      // The order may have been paid, cancelled or expired meanwhile.
      fetchOrder(order.order_no).then(setOrder).catch(() => {});
    }
  }
  const [invoicePending, setInvoicePending] = useState(false);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);

  const onDownloadInvoice = async () => {
    if (!order) return;
    setInvoiceError(null);
    setInvoicePending(true);
    try {
      await downloadInvoice(order.order_no);
    } catch (err) {
      setInvoiceError(errorMessage(err));
    } finally {
      setInvoicePending(false);
    }
  };

  useEffect(() => {
    fetchOrder(orderNo)
      .then(setOrder)
      .catch((err) => setError(errorMessage(err)));
  }, [orderNo]);

  const back = (
    <Link href="/account/orders" className="text-sm font-medium text-gray-500 hover:text-brand-600 mb-3 inline-block">
      ← Back to orders
    </Link>
  );

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center">
          <p className="text-lg font-bold text-gray-900">{error}</p>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="space-y-6" aria-busy="true">
        {back}
        <div className="h-40 animate-pulse rounded-2xl bg-gray-100" />
        <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />
      </div>
    );
  }

  const productDiscount = Math.max(0, order.mrp_total - order.subtotal);

  return (
    <div className="space-y-6">
      <PaymentProcessingOverlay show={payState === 'verifying'} />
      {back}

      <div className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-2xl font-extrabold text-gray-900">{order.order_no}</h2>
              <OrderStatusBadge status={order.status} returnStatus={order.return_status} paymentStatus={order.payment_status} />
            </div>
            <p className="mt-1 text-sm text-gray-500">Placed on {formatOrderDateTime(order.created_at)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {canPayOrder(order) && (
              <button
                type="button"
                onClick={handlePay}
                disabled={payState !== null}
                className="rounded-full bg-brand-600 px-6 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
              >
                {payState === 'verifying'
                  ? 'Confirming payment…'
                  : payState === 'paying'
                    ? 'Opening payment…'
                    : `Pay now · ${formatPrice(order.total)}`}
              </button>
            )}
            {canDownloadInvoice(order) && (
              <button
                type="button"
                onClick={onDownloadInvoice}
                disabled={invoicePending}
                className="inline-flex items-center gap-2 rounded-full border-2 border-gray-200 px-5 py-2 text-sm font-semibold text-gray-700 transition hover:border-brand-600 hover:text-brand-600 disabled:opacity-60"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3v12" />
                  <path d="m7 10 5 5 5-5" />
                  <path d="M5 21h14" />
                </svg>
                {invoicePending ? 'Preparing…' : 'Download invoice'}
              </button>
            )}
            {canCancelOrder(order) && !cancelling && (
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  setCancelling(true);
                }}
                className="rounded-full border-2 border-red-200 px-5 py-2 text-sm font-semibold text-red-600 transition hover:border-red-600 hover:bg-red-600 hover:text-white"
              >
                Cancel order
              </button>
            )}
          </div>
        </div>

        {invoiceError && (
          <div className="mt-4">
            <FormAlert>{invoiceError}</FormAlert>
          </div>
        )}
        {payError && (
          <div className="mt-4">
            <FormAlert>{payError}</FormAlert>
          </div>
        )}

        <div className="mt-6">
          <Timeline order={order} />
        </div>
      </div>

      {notice && <FormAlert tone="success">{notice}</FormAlert>}

      <ReturnCard
        order={order}
        onUpdated={(updated) => {
          setOrder(updated);
          setNotice(`Return requested for ${updated.order_no}. Our team will contact you.`);
        }}
      />

      {cancelling && (
        <CancelPanel
          order={order}
          onClose={() => setCancelling(false)}
          onCancelled={(updated) => {
            setOrder(updated);
            setCancelling(false);
            setNotice(updated.refund_error ?? `Order ${updated.order_no} has been cancelled.`);
          }}
        />
      )}

      <section className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
        <h2 className="font-bold text-gray-900">
          Items ({order.items.reduce((sum, item) => sum + item.quantity, 0)})
        </h2>
        <ul className="mt-4 divide-y divide-gray-100">
          {order.items.map((item) => {
            const name = <span className="font-semibold text-gray-900">{item.product_name}</span>;
            return (
              <li key={item.id} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                  <Image src={item.image ?? PLACEHOLDER_IMAGE} alt={item.product_name} fill sizes="80px" className="object-contain p-1" />
                </div>
                <div className="min-w-0 flex-1 text-sm">
                  {item.product_slug ? (
                    <Link href={`/product/${item.product_slug}`} className="hover:text-brand-600 hover:underline">
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                  {item.variant_label && <p className="text-gray-500">{item.variant_label}</p>}
                  <p className="mt-1 text-gray-500">
                    {item.quantity} × {formatPrice(item.final_price)}
                    {item.unit_price > item.final_price && (
                      <span className="ml-2 text-gray-400 line-through">{formatPrice(item.unit_price)}</span>
                    )}
                  </p>
                </div>
                <p className="text-sm font-bold text-gray-900">{formatPrice(item.line_total)}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
          <h2 className="font-bold text-gray-900">Shipping address</h2>
          <address className="mt-3 text-sm leading-relaxed text-gray-600 not-italic">
            <span className="font-semibold text-gray-900">{order.ship_name}</span>
            <br />
            {order.ship_address_line1}
            {order.ship_address_line2 && `, ${order.ship_address_line2}`}
            {order.ship_landmark && (
              <>
                <br />
                {order.ship_landmark}
              </>
            )}
            <br />
            {order.ship_city}, {order.ship_state} - {order.ship_pincode}
            <br />
            {order.ship_phone}
          </address>
          <h2 className="mt-6 border-t border-gray-100 pt-5 font-bold text-gray-900">Billing address</h2>
          <BillingAddress order={order} />
          <GstDetails order={order} />
          {order.customer_note && (
            <div className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
              <p className="font-semibold text-gray-800">Your note</p>
              <p className="mt-0.5 whitespace-pre-line">{order.customer_note}</p>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-bold text-gray-900">Payment</h2>
            <span className="text-xs font-semibold text-gray-500">
              {order.payment_method === 'razorpay' ? 'Online' : 'Cash on Delivery'} ·{' '}
              {order.payment_method === 'razorpay' && order.payment_status === 'pending'
                ? 'Awaiting payment'
                : (PAYMENT_STATUS[order.payment_status] ?? order.payment_status)}
            </span>
          </div>
          {order.payment_method === 'razorpay' && order.payment && ['captured', 'refunded'].includes(order.payment.status) && (
            <p className="mt-2 text-xs text-gray-500">
              Paid via {PAYMENT_METHOD_LABEL[order.payment.method ?? ''] ?? order.payment.method ?? 'Razorpay'}
              {order.paid_at && ` on ${formatOrderDateTime(order.paid_at)}`} · Payment ID {order.payment.razorpay_payment_id}
            </p>
          )}
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-gray-500">Price</dt>
              <dd className="font-semibold text-gray-900">{formatPrice(order.mrp_total)}</dd>
            </div>
            {productDiscount > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-gray-500">Discount</dt>
                <dd className="font-semibold text-red-500">- {formatPrice(productDiscount)}</dd>
              </div>
            )}
            {order.coupon_discount > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-gray-500">Coupon ({order.coupon_code})</dt>
                <dd className="font-semibold text-red-500">- {formatPrice(order.coupon_discount)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-gray-500">Shipping</dt>
              <dd className={`font-semibold ${order.shipping_fee > 0 ? 'text-gray-900' : 'text-green-600'}`}>
                {order.shipping_fee > 0 ? formatPrice(order.shipping_fee) : 'Free'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-gray-200 pt-3">
              <dt className="font-semibold text-gray-900">Total</dt>
              <dd className="text-lg font-bold text-gray-900">{formatPrice(order.total)}</dd>
            </div>
          </dl>
        </section>
      </div>

      {order.status === 'shipped' && (
        <p className="text-center text-sm text-gray-500">
          Shipped orders can’t be cancelled — you can return it within {order.return_days ?? 7} days of delivery. Questions?{' '}
          <Link href="/contact" className="font-semibold text-brand-600 hover:text-brand-700">
            Contact support
          </Link>
        </p>
      )}
    </div>
  );
}
