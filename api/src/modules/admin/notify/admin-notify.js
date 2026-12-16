// After a purchase (supplier bill) or vendor invoice is added, edited or cancelled:
//  1. records it in document_history (who, when, "what changed" lines) — shown on the page's History;
//  2. emails every active admin whose role can view that section (Super Admins always), except the admin
//     who made the change.
// An edit that changed nothing is not recorded or emailed. Neither step can fail the save (errors are logged).
const db = require('../../../config/db');
const env = require('../../../config/env');
const { sendMail } = require('../../../utils/mailer');
const { adminDocumentEmail } = require('../../../utils/emailTemplates');
const { formatInr } = require('../../../utils/money');
const historyRepository = require('../history/history.repository');

async function recipients(module, exceptId) {
  const { rows } = await db.query(
    `SELECT u.email FROM admin_users u JOIN admin_roles r ON r.id = u.role_id
     WHERE u.is_active AND u.id <> $2
       AND (r.is_system OR r.permissions -> $1 ? 'view')`,
    [module, exceptId || 0],
  );
  return rows.map((r) => r.email);
}

// "12 Dec 2026"
const day = (ymd) => {
  if (!ymd) return '—';
  const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00Z`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// Plain-language differences between the saved versions (edits only).
function changes(before, after, { dateFields = [], textFields = [] }) {
  if (!before) return [];
  const out = [];
  if (before.grand_total !== after.grand_total) out.push(`Total ${formatInr(before.grand_total)} → ${formatInr(after.grand_total)}`);
  for (const [key, label] of dateFields) {
    if (before[key] !== after[key]) out.push(`${label} ${day(before[key])} → ${day(after[key])}`);
  }
  for (const [key, label] of textFields) {
    if ((before[key] || '') !== (after[key] || '')) out.push(`${label} "${before[key] || '—'}" → "${after[key] || '—'}"`);
  }
  const key = (i) => `${i.name}|${i.detail || ''}`;
  const was = new Map(before.items.map((i) => [key(i), i]));
  const now = new Map(after.items.map((i) => [key(i), i]));
  for (const [k, i] of now) {
    const old = was.get(k);
    if (!old) out.push(`Added ${i.name} × ${i.quantity}`);
    else if (old.quantity !== i.quantity || old.unit_price !== i.unit_price) {
      out.push(`${i.name}: ${old.quantity} × ${formatInr(old.unit_price)} → ${i.quantity} × ${formatInr(i.unit_price)}`);
    }
  }
  for (const [k, i] of was) if (!now.has(k)) out.push(`Removed ${i.name} × ${i.quantity}`);
  return out;
}

// Writes the history entry; never throws.
async function record(docType, docId, action, changeLines, actor) {
  try {
    await historyRepository.add(docType, docId, { action, changes: changeLines, admin: actor });
  } catch (err) {
    console.error(`History for ${docType} ${docId} failed:`, err.message);
  }
}

const createdLine = (doc, count) => `Created with ${count} item${count === 1 ? '' : 's'}, total ${formatInr(doc.grand_total)}`;

function send(module, actor, email) {
  (async () => {
    const to = await recipients(module, actor?.id);
    await Promise.all(to.map((address) => sendMail({ to: address, ...email }).catch((err) => {
      console.error(`Admin alert to ${address} failed:`, err.message);
    })));
  })().catch((err) => console.error('Admin alert failed:', err.message));
}

const purchaseItems = (p) => p.items.map((i) => ({
  name: i.name, detail: i.hsn_code ? `HSN ${i.hsn_code} · GST ${i.gst_rate}%` : null,
  quantity: i.quantity, unit_price: i.unit_price, line_total: i.line_total,
}));

// purchase / before: full purchase objects (purchase.service getById); before only for edits.
async function purchaseSaved(purchase, { actor, before = null }) {
  const after = { ...purchase, items: purchaseItems(purchase) };
  const prev = before && { ...before, items: purchaseItems(before) };
  const diff = changes(prev, after, { dateFields: [['bill_date', 'Bill date']], textFields: [['bill_no', 'Bill no']] });
  if (before && !diff.length) return;
  await record('purchase', purchase.id, before ? 'updated' : 'created', before ? diff : [createdLine(purchase, after.items.length)], actor);
  send('purchases', actor, adminDocumentEmail({
    kind: 'Purchase',
    number: purchase.purchase_no,
    action: before ? 'updated' : 'created',
    actor: actor?.name || 'An admin',
    party: purchase.supplier_name,
    partyLabel: 'supplier',
    meta: [
      ['Supplier bill no', purchase.bill_no],
      ['Bill date', day(purchase.bill_date)],
      ['Supplier GSTIN', purchase.supplier_gstin || '—'],
      ['Payment', `${purchase.payment_status} · paid ${formatInr(purchase.amount_paid)} · balance ${formatInr(purchase.balance)}`],
    ],
    items: after.items,
    totals: purchase,
    changes: diff,
    notes: purchase.notes,
    url: `${env.brand.adminUrl}/purchases/${purchase.id}/edit`,
  }));
}

const invoiceItems = (inv) => inv.items.map((i) => ({
  name: i.description, detail: [i.variant_label, i.hsn_sac && `HSN ${i.hsn_sac}`, `GST ${i.gst_rate}%`].filter(Boolean).join(' · '),
  quantity: i.quantity, unit_price: i.unit_price, line_total: i.line_total,
}));

const INVOICE_FIELDS = { dateFields: [['invoice_date', 'Invoice date'], ['due_date', 'Due date']], textFields: [['bill_name', 'Vendor']] };

function invoiceEmail(invoice, { actor, action, diff }) {
  return adminDocumentEmail({
    kind: invoice.type_name || 'Vendor invoice',
    number: invoice.invoice_no,
    action,
    actor: actor?.name || 'An admin',
    party: invoice.bill_name,
    partyLabel: 'vendor',
    meta: [
      ['Invoice date', day(invoice.invoice_date)],
      ['Due date', day(invoice.due_date)],
      ['Vendor GSTIN', invoice.bill_gstin || '—'],
      ['Place', [invoice.bill_city, invoice.bill_state].filter(Boolean).join(', ') || '—'],
      ['Payment', `${invoice.payment_status} · received ${formatInr(invoice.amount_paid)} · balance ${formatInr(invoice.balance)}`],
    ],
    items: invoiceItems(invoice),
    totals: invoice,
    changes: diff,
    notes: invoice.notes,
    url: `${env.brand.adminUrl}/vendor-invoices/${invoice.id}`,
  });
}

// invoice / before: full vendor invoice objects (vendor-invoice.service getById); before only for edits.
async function vendorInvoiceSaved(invoice, { actor, before = null }) {
  const after = { ...invoice, items: invoiceItems(invoice) };
  const prev = before && { ...before, items: invoiceItems(before) };
  const diff = changes(prev, after, INVOICE_FIELDS);
  if (before && !diff.length) return;
  await record('vendor_invoice', invoice.id, before ? 'updated' : 'created', before ? diff : [createdLine(invoice, after.items.length)], actor);
  send('vendor_invoices', actor, invoiceEmail(invoice, { actor, action: before ? 'updated' : 'created', diff }));
}

async function vendorInvoiceCancelled(invoice, { actor }) {
  const diff = [`Invoice cancelled (total ${formatInr(invoice.grand_total)})`];
  await record('vendor_invoice', invoice.id, 'cancelled', diff, actor);
  send('vendor_invoices', actor, invoiceEmail(invoice, { actor, action: 'cancelled', diff }));
}

module.exports = { purchaseSaved, vendorInvoiceSaved, vendorInvoiceCancelled, recipients };
