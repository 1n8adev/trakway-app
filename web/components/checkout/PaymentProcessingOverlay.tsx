'use client';

import { useEffect } from 'react';

// Set right before we navigate away on purpose, so the "Leave site?" warning doesn't fire.
let leaving = false;

// Full page load to `href` (a locale-prefixed path such as "/en/checkout/success?order=...").
// Used after payment instead of router.replace: a client-side navigation can stall while this
// overlay is up, leaving the customer on the spinner; a real page load always completes.
export function leavePaymentPage(href: string) {
  leaving = true;
  window.location.replace(href);
}

// Full-screen "Confirming your payment" screen, shown from the moment Razorpay reports success
// until the next page opens. Blocks clicks behind it and asks the browser to warn before the tab
// is closed or reloaded (the payment is still being confirmed with our server).
export default function PaymentProcessingOverlay({ show }: { show: boolean }) {
  useEffect(() => {
    if (!show) return;
    leaving = false;
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.body.style.overflow = overflow;
    };
  }, [show]);

  if (!show) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="payment-processing-title"
      aria-describedby="payment-processing-text"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-white/95 px-6 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm text-center">
        <div className="relative mx-auto h-20 w-20">
          <div className="absolute inset-0 rounded-full border-4 border-brand-100" />
          <div className="absolute inset-0 animate-spin rounded-full border-4 border-transparent border-t-brand-600" />
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="absolute inset-0 m-auto h-8 w-8 text-brand-600"
            aria-hidden="true"
          >
            <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
            <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
          </svg>
        </div>

        <h2 id="payment-processing-title" className="mt-6 text-xl font-extrabold text-gray-900">
          Payment received — placing your order
        </h2>
        <p id="payment-processing-text" className="mt-2 text-sm leading-6 text-gray-600">
          We&apos;re confirming your payment with the bank. This usually takes a few seconds.
        </p>
        <p className="mt-5 rounded-lg bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
          Please don&apos;t close this page, refresh or press back.
        </p>
        <p role="status" className="sr-only">
          Confirming payment, please wait.
        </p>
      </div>
    </div>
  );
}
