// Email bodies. Each returns { subject, html, text }.
// Every HTML email uses layout(): logo header, white card, help strip and footer (table-based,
// inline styles only, so Gmail / Outlook / Apple Mail render it the same). Brand values: env.brand.
const env = require('../config/env');
const { formatInr } = require('./money');

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const ORANGE = '#f7931e';
const GREEN = '#0d4d3d';
const FONT = 'Arial,Helvetica,sans-serif';

// "+919790919242" -> "+91 97909 19242"
const prettyPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const local = digits.slice(-10);
  return local.length === 10 ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : String(phone || '');
};

// ---------- building blocks ----------

const eyebrow = (text, color = ORANGE) => `<p style="margin:0 0 6px;font-size:13px;font-weight:bold;letter-spacing:1px;color:${color};text-transform:uppercase">${text}</p>`;
const heading = (text) => `<h1 style="margin:0 0 12px;font-size:24px;line-height:1.3;color:${GREEN}">${text}</h1>`;
const paragraph = (html, extra = '') => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#4b5563;${extra}">${html}</p>`;
const sectionTitle = (text) => `<p style="margin:0 0 6px;font-size:13px;font-weight:bold;color:${GREEN};text-transform:uppercase;letter-spacing:.5px">${text}</p>`;

// One padded row of the card.
const row = (inner, padding = '24px 32px 0') => `
          <tr><td style="padding:${padding}">${inner}</td></tr>`;

// Light-orange box with up to 3 label/value columns.
const metaBox = (cells) => `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fff7ed;border-radius:8px">
                <tr>${cells.map(([label, value, color = '#111827']) => `
                  <td style="padding:14px 16px;font-size:13px;color:#6b7280;vertical-align:top">
                    ${label}<br><strong style="font-size:15px;color:${color}">${value}</strong>
                  </td>`).join('')}
                </tr>
              </table>`;

// Bulletproof (table) button.
const button = (href, label) => `
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
                <tr>
                  <td align="center" bgcolor="${ORANGE}" style="border-radius:999px">
                    <a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px">${label}</a>
                  </td>
                </tr>
              </table>`;

// Label / value rows (admin emails).
const detailTable = (rows) => `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px">${rows.map(([label, value]) => `
                <tr>
                  <td style="padding:8px 12px 8px 0;color:#6b7280;white-space:nowrap;vertical-align:top;border-bottom:1px solid #f3f4f6">${label}</td>
                  <td style="padding:8px 0;color:#111827;border-bottom:1px solid #f3f4f6">${value}</td>
                </tr>`).join('')}
              </table>`;

// The whole email. `body` = card rows (see row()); `preheader` = inbox preview text;
// `audience` 'customer' adds the help strip and "why you got this" line, 'team' keeps it short.
function layout({ title, preheader = '', body, audience = 'customer', footerNote = '' }) {
  const b = env.brand;
  const help = audience === 'customer' ? `
          <tr>
            <td align="center" style="padding:18px 32px;background:${GREEN};color:#ffffff;font-size:14px;line-height:1.6">
              Need help? WhatsApp us at
              <a href="https://wa.me/${b.whatsapp.replace(/\D/g, '')}" style="color:#fbbf24;font-weight:bold;text-decoration:none">${prettyPhone(b.whatsapp)}</a>
              or write to
              <a href="mailto:${b.supportEmail}" style="color:#fbbf24;font-weight:bold;text-decoration:none">${b.supportEmail}</a>
            </td>
          </tr>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6">
    <tr>
      <td align="center" style="padding:24px 12px">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
               style="width:100%;max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:${FONT};color:#1f2937">
          <tr>
            <td align="center" style="padding:28px 24px 20px;border-bottom:4px solid ${ORANGE}">
              <a href="${b.siteUrl}" target="_blank" style="text-decoration:none">
                <img src="${b.logoUrl}" width="200" height="50" alt="Trakway Technologies"
                     style="display:block;width:200px;height:auto;border:0;outline:none">
              </a>
            </td>
          </tr>${body}
          <tr><td style="padding:0 0 32px"></td></tr>${help}
          <tr>
            <td align="center" style="padding:20px 32px 28px;font-size:12px;line-height:1.6;color:#9ca3af">
              <strong style="color:#6b7280">Trakway Technologies</strong><br>
              ${escapeHtml(b.address)}${footerNote ? `<br>${footerNote}` : ''}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ---------- OTP (register / forgot password) ----------

const PURPOSE = {
  register: {
    subject: 'Verify your Trakway account',
    eyebrow: 'Verify your email',
    heading: 'Welcome to Trakway!',
    intro: 'Use this code to verify your email and finish creating your account.',
  },
  reset_password: {
    subject: 'Reset your Trakway password',
    eyebrow: 'Password reset',
    heading: 'Reset your password',
    intro: 'Use this code to reset your password.',
  },
};

function otpEmail({ name, code, purpose, minutes }) {
  const p = PURPOSE[purpose];
  const greeting = name ? `Hi ${escapeHtml(name)},` : 'Hi,';
  const text = `${name ? `Hi ${name},` : 'Hi,'}\n\n${p.intro}\n\nYour code: ${code}\n\n`
    + `It expires in ${minutes} minutes. If you didn't request this, you can ignore this email.\n\n— Team Trakway`;
  const body = row(`${eyebrow(p.eyebrow)}${heading(p.heading)}${paragraph(greeting)}${paragraph(p.intro, 'margin:0')}`, '32px 32px 0')
    + row(`
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="padding:20px;background:#fff7ed;border:1px dashed ${ORANGE};border-radius:10px">
                    <span style="font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:bold;letter-spacing:10px;color:#111827">${escapeHtml(code)}</span>
                  </td>
                </tr>
              </table>`)
    + row(paragraph(`This code expires in <strong>${minutes} minutes</strong>. Don't share it with anyone — Trakway will never ask for it.
      If you didn't request it, you can safely ignore this email.`, 'font-size:14px;margin:0'));
  const html = layout({
    title: p.subject,
    preheader: `Your Trakway code is ${code}. It expires in ${minutes} minutes.`,
    body,
    footerNote: 'You received this email because this address was entered on trakwaytechnologies.com.',
  });
  return { subject: p.subject, html, text };
}

// ---------- orders ----------

const isPaidOnline = (order) => order.payment_method === 'razorpay' && order.payment_status === 'paid';
// "Cash on Delivery" / "Paid online (Razorpay)"
const paymentLabel = (order) => (order.payment_method === 'razorpay'
  ? (isPaidOnline(order) ? 'Paid online (Razorpay)' : 'Online (Razorpay)') : 'Cash on Delivery');
const paymentShort = (order) => (order.payment_method === 'razorpay' ? 'PAID ONLINE' : 'COD');

const orderDate = (order) => new Date(order.created_at || Date.now())
  .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

const itemsHtml = (items) => `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px">${items.map((item) => `
                <tr>
                  <td style="padding:12px 0;border-bottom:1px solid #f3f4f6">
                    <strong style="color:#111827">${escapeHtml(item.product_name)}</strong><br>
                    <span style="color:#6b7280;font-size:13px">${item.variant_label ? `${escapeHtml(item.variant_label)} · ` : ''}Qty ${item.quantity} × ${formatInr(item.final_price)}</span>
                  </td>
                  <td align="right" style="padding:12px 0;border-bottom:1px solid #f3f4f6;white-space:nowrap;vertical-align:top">${formatInr(item.line_total)}</td>
                </tr>`).join('')}
              </table>`;

const totalsHtml = (order) => {
  const line = (label, value, color = '') => `
                <tr><td style="padding:4px 0;color:${color || '#6b7280'}">${label}</td><td align="right" style="padding:4px 0;${color ? `color:${color}` : ''}">${value}</td></tr>`;
  return `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;margin-top:8px">${line('Subtotal', formatInr(order.subtotal))}${
  order.coupon_discount > 0 ? line(`Coupon ${escapeHtml(order.coupon_code)}`, `− ${formatInr(order.coupon_discount)}`, '#16a34a') : ''}${
  order.shipping_fee > 0 ? line('Shipping', formatInr(order.shipping_fee)) : line('Shipping', 'Free', '#16a34a')}
                <tr>
                  <td style="padding:12px 0 0;font-size:16px;font-weight:bold;border-top:2px solid #e5e7eb">${isPaidOnline(order) ? 'Total paid' : `Total (${paymentLabel(order)})`}</td>
                  <td align="right" style="padding:12px 0 0;font-size:16px;font-weight:bold;border-top:2px solid #e5e7eb;color:${GREEN}">${formatInr(order.total)}</td>
                </tr>
              </table>`;
};

// prefix "ship" (delivery) or "bill" (billing) order columns.
const addressHtml = (order, prefix = 'ship') => {
  const f = (key) => order[`${prefix}_${key}`];
  return [
    `<strong style="color:#111827">${escapeHtml(f('name'))}</strong>`,
    escapeHtml(f('address_line1')),
    f('address_line2') && escapeHtml(f('address_line2')),
    f('landmark') && `Landmark: ${escapeHtml(f('landmark'))}`,
    `${escapeHtml(f('city'))}, ${escapeHtml(f('state'))} - ${escapeHtml(f('pincode'))}`,
    `Phone: ${escapeHtml(f('phone'))}`,
  ].filter(Boolean).join('<br>');
};

const addressBlock = (title, html) => `${sectionTitle(title)}<p style="margin:0;font-size:14px;line-height:1.6;color:#4b5563">${html}</p>`;

// Billing block: shown when billing differs from delivery or GST details were given.
const billingRow = (order) => {
  if (order.billing_same_as_shipping && !order.bill_company_name && !order.bill_gstin) return '';
  const gst = [
    order.bill_company_name && `<strong style="color:#111827">${escapeHtml(order.bill_company_name)}</strong>`,
    order.bill_gstin && `GSTIN: ${escapeHtml(order.bill_gstin)}`,
  ].filter(Boolean).join('<br>');
  const address = order.billing_same_as_shipping ? 'Same as delivery address' : addressHtml(order, 'bill');
  return row(addressBlock('Billing details', `${gst ? `${gst}<br>` : ''}${address}`));
};

const itemsText = (items) => items
  .map((i) => `- ${i.product_name}${i.variant_label ? ` (${i.variant_label})` : ''} x${i.quantity}: ${formatInr(i.line_total)}`)
  .join('\n');

// Sent to the customer after placing an order (COD) or paying for it (Razorpay).
function orderPlacedEmail({ order, items, customerName }) {
  const paid = isPaidOnline(order);
  const subject = `Order ${order.order_no} placed — Trakway`;
  const firstName = String(customerName || '').trim().split(/\s+/)[0];
  const body = row(`${eyebrow('Order confirmed')}${heading(`Thank you for your order${firstName ? `, ${escapeHtml(firstName)}` : ''}!`)}${paragraph(paid
    ? `We've received your payment of <strong>${formatInr(order.total)}</strong> and our team is getting your order ready. We'll contact you shortly to confirm delivery.`
    : `We've received your order and will contact you shortly to confirm delivery. Please keep <strong>${formatInr(order.total)}</strong> ready at the time of delivery.`, 'margin:0')}`, '32px 32px 0')
    + row(metaBox([
      ['Order number', escapeHtml(order.order_no)],
      ['Order date', orderDate(order)],
      ['Payment', paid ? 'Paid online' : escapeHtml(paymentLabel(order)), paid ? '#16a34a' : '#111827'],
    ]), '20px 32px 0')
    + row(`${itemsHtml(items)}${totalsHtml(order)}`)
    + row(addressBlock('Delivering to', addressHtml(order)))
    + billingRow(order)
    + row(button(`${env.brand.siteUrl}/en/account/orders/${encodeURIComponent(order.order_no)}`, 'View your order'), '28px 32px 0');
  const html = layout({
    title: subject,
    preheader: paid ? `Thank you! We've received your payment of ${formatInr(order.total)} for order ${order.order_no}.`
      : `Thank you! Your order ${order.order_no} has been placed.`,
    body,
    footerNote: 'You received this email because you placed an order on trakwaytechnologies.com.',
  });
  const text = `Hi ${customerName},\n\nThank you for your order! Order number: ${order.order_no}\nPayment: ${paymentLabel(order)}\n\n`
    + `${itemsText(items)}\n\nTotal: ${formatInr(order.total)}\n\nDelivery to: ${order.ship_name}, ${order.ship_address_line1}, `
    + `${order.ship_city}, ${order.ship_state} - ${order.ship_pincode} (${order.ship_phone})\n\n— Team Trakway`;
  return { subject, html, text };
}

// Sent to ADMIN_ORDER_EMAIL when a new order comes in.
function newOrderAdminEmail({ order, items, customer }) {
  const subject = `New order ${order.order_no} — ${formatInr(order.total)} (${paymentShort(order)})`;
  const paid = isPaidOnline(order);
  const body = row(`${eyebrow('New order', GREEN)}${heading(`${escapeHtml(order.order_no)} · ${formatInr(order.total)}`)}${paragraph(
    `<strong style="color:#111827">${escapeHtml(customer.name)}</strong> &lt;<a href="mailto:${escapeHtml(customer.email)}" style="color:${ORANGE}">${escapeHtml(customer.email)}</a>&gt;`
    + `${customer.phone ? ` · ${escapeHtml(customer.phone)}` : ''}`, 'margin:0')}`, '32px 32px 0')
    + row(metaBox([
      ['Payment', paid ? 'Paid online' : escapeHtml(paymentLabel(order)), paid ? '#16a34a' : '#b45309'],
      ['Items', String(items.reduce((sum, i) => sum + Number(i.quantity || 0), 0))],
      ['Order date', orderDate(order)],
    ]), '20px 32px 0')
    + row(`${itemsHtml(items)}${totalsHtml(order)}`)
    + row(addressBlock('Deliver to', addressHtml(order)))
    + billingRow(order)
    + (order.customer_note ? row(addressBlock('Customer note', escapeHtml(order.customer_note))) : '')
    + (order.id ? row(button(`${env.brand.adminUrl}/orders/${order.id}`, 'Open in admin'), '28px 32px 0') : '');
  const html = layout({ title: subject, preheader: `${customer.name} placed ${order.order_no} for ${formatInr(order.total)}.`, body, audience: 'team' });
  const text = `New order ${order.order_no} from ${customer.name} (${customer.email})\n\n${itemsText(items)}\n\n`
    + `Total: ${formatInr(order.total)} (${paymentShort(order)})\nDeliver to: ${order.ship_name}, ${order.ship_phone}, ${order.ship_city} ${order.ship_pincode}`;
  return { subject, html, text };
}

// ---------- service bookings ----------

// "2026-12-05" -> "Sat, 5 Dec 2026"
const formatDay = (ymd) => {
  const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(ymd ?? '')
    : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// Sent to ADMIN_BOOKING_EMAIL when someone books a service on the website.
// booking: the saved row with *_label fields (see constants/serviceBooking.withLabels).
function newServiceBookingAdminEmail({ booking }) {
  const when = `${formatDay(booking.preferred_date)}, ${booking.preferred_time_label}`;
  const subject = `New service booking ${booking.booking_no} — ${booking.service_label} (${booking.name})`;
  const rows = [
    ['Booking no', booking.booking_no],
    ['Service', booking.service_label],
    ['Vehicle', booking.vehicle_type_label],
    ['Preferred slot', when],
    ['Name', booking.name],
    ['Phone', booking.phone],
    ['Email', booking.email || '—'],
    ['Address', booking.address],
    ['Pincode', booking.pincode],
    ['State', booking.state],
  ];
  const body = row(`${eyebrow('New service booking', GREEN)}${heading(escapeHtml(booking.service_label))}${paragraph(
    `<strong style="color:#111827">${escapeHtml(booking.name)}</strong> wants a visit on <strong style="color:#111827">${escapeHtml(when)}</strong>.`, 'margin:0')}`, '32px 32px 0')
    + row(detailTable(rows.map(([label, value]) => [label, escapeHtml(value)])))
    + row(button(`tel:${booking.phone}`, `Call ${escapeHtml(booking.phone)}`), '28px 32px 0')
    + row(paragraph(`Assign a technician in <a href="${env.brand.adminUrl}/service-bookings" style="color:${ORANGE}">Admin → Service Bookings</a>.`,
      'font-size:13px;text-align:center;margin:0'), '16px 32px 0');
  const html = layout({ title: subject, preheader: `${booking.name} · ${booking.service_label} · ${when}`, body, audience: 'team' });
  const text = `New service booking ${booking.booking_no}\n\n${rows.map(([label, value]) => `${label}: ${value ?? ''}`).join('\n')}`;
  return { subject, html, text };
}

// ---------- purchases & vendor invoices (team alerts) ----------

// Line items table for supplier bills / vendor invoices: name, qty × rate (before GST), GST %, line total.
const docItemsHtml = (items) => `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px">
                <tr>
                  <td style="padding:0 0 8px;color:#6b7280;font-size:12px;text-transform:uppercase;border-bottom:1px solid #e5e7eb">Item</td>
                  <td align="right" style="padding:0 0 8px;color:#6b7280;font-size:12px;text-transform:uppercase;border-bottom:1px solid #e5e7eb">Qty × Rate</td>
                  <td align="right" style="padding:0 0 8px 12px;color:#6b7280;font-size:12px;text-transform:uppercase;border-bottom:1px solid #e5e7eb">Total</td>
                </tr>${items.map((i) => `
                <tr>
                  <td style="padding:8px 8px 8px 0;color:#111827;border-bottom:1px solid #f3f4f6">${escapeHtml(i.name)}${i.detail ? `<br><span style="font-size:12px;color:#6b7280">${escapeHtml(i.detail)}</span>` : ''}</td>
                  <td align="right" style="padding:8px 0;color:#4b5563;white-space:nowrap;border-bottom:1px solid #f3f4f6">${i.quantity} × ${formatInr(i.unit_price)}</td>
                  <td align="right" style="padding:8px 0 8px 12px;color:#111827;white-space:nowrap;border-bottom:1px solid #f3f4f6">${formatInr(i.line_total)}</td>
                </tr>`).join('')}
              </table>`;

const docTotalsHtml = (doc) => `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;margin-top:8px">
                <tr><td align="right" style="padding:4px 0;color:#6b7280">Taxable value</td><td align="right" width="120" style="padding:4px 0;color:#111827">${formatInr(doc.subtotal)}</td></tr>
                <tr><td align="right" style="padding:4px 0;color:#6b7280">GST</td><td align="right" style="padding:4px 0;color:#111827">${formatInr(doc.total_tax)}</td></tr>
                <tr><td align="right" style="padding:8px 0 0;font-weight:bold;color:${GREEN};font-size:16px">Total</td><td align="right" style="padding:8px 0 0;font-weight:bold;color:${GREEN};font-size:16px">${formatInr(doc.grand_total)}</td></tr>
              </table>`;

// Shared body for "purchase / vendor invoice added or edited" alerts to admins.
// doc: { kind, number, action ('created'|'updated'), actor, party, partyLabel, meta: [[label, value]], items, totals, changes: [text], notes, url }
function adminDocumentEmail(doc) {
  const verb = { created: 'added', updated: 'edited', cancelled: 'cancelled' }[doc.action] || 'edited';
  const subject = `${doc.kind} ${doc.number} ${verb} by ${doc.actor} — ${formatInr(doc.totals.grand_total)} (${doc.party})`;
  const body = row(`${eyebrow(`${doc.kind} ${verb}`, GREEN)}${heading(`${escapeHtml(doc.number)} · ${formatInr(doc.totals.grand_total)}`)}${paragraph(
    `<strong style="color:#111827">${escapeHtml(doc.actor)}</strong> ${verb} this ${escapeHtml(doc.kind.toLowerCase())} for `
    + `<strong style="color:#111827">${escapeHtml(doc.party)}</strong>${doc.partyLabel ? ` (${escapeHtml(doc.partyLabel)})` : ''}.`, 'margin:0')}`, '32px 32px 0')
    + (doc.changes?.length ? row(`${sectionTitle('What changed')}<ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.7;color:#b45309">${doc.changes.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>`, '20px 32px 0') : '')
    + row(detailTable(doc.meta.map(([label, value]) => [label, escapeHtml(value)])), '20px 32px 0')
    + row(`${sectionTitle('Items')}${docItemsHtml(doc.items)}${docTotalsHtml(doc.totals)}`)
    + (doc.notes ? row(addressBlock('Notes', escapeHtml(doc.notes))) : '')
    + row(button(doc.url, 'Open in admin'), '28px 32px 0');
  const footerNote = 'You get this because your admin role can view this section.';
  const html = layout({ title: subject, preheader: `${doc.actor} ${verb} ${doc.number} for ${doc.party}.`, body, audience: 'team', footerNote });
  const text = `${doc.kind} ${doc.number} ${verb} by ${doc.actor}\n${doc.partyLabel || 'Party'}: ${doc.party}\n`
    + `${doc.changes?.length ? `\nWhat changed:\n${doc.changes.map((c) => `- ${c}`).join('\n')}\n` : ''}`
    + `\n${doc.meta.map(([l, v]) => `${l}: ${v}`).join('\n')}\n\n`
    + `${doc.items.map((i) => `${i.name} — ${i.quantity} × ${formatInr(i.unit_price)} = ${formatInr(i.line_total)}`).join('\n')}\n\n`
    + `Total: ${formatInr(doc.totals.grand_total)} (GST ${formatInr(doc.totals.total_tax)})\n${doc.url}`;
  return { subject, html, text };
}

module.exports = { otpEmail, orderPlacedEmail, newOrderAdminEmail, newServiceBookingAdminEmail, adminDocumentEmail };
