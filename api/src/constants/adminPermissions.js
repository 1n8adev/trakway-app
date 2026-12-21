// Admin panel permission catalog: one entry per module (matches the sidebar), with the actions it supports.
// Roles store { "<key>": ["view", "create", "edit", "delete"] }. "view" is needed for anything else.
const ACTIONS = ['view', 'create', 'edit', 'delete'];
const ALL = ACTIONS;

const MODULES = [
  { key: 'products', label: 'Products', group: 'Catalog', actions: ALL },
  { key: 'accessories', label: 'Product Accessories', group: 'Catalog', actions: ALL },
  { key: 'categories', label: 'Categories', group: 'Catalog', actions: ALL },
  { key: 'attributes', label: 'Attributes', group: 'Catalog', actions: ALL },
  { key: 'device_models', label: 'Device Models', group: 'Catalog', actions: ALL },
  { key: 'orders', label: 'Orders (incl. IMEIs, returns, refunds)', group: 'Sales', actions: ['view', 'edit'] },
  { key: 'devices', label: 'Devices (IMEI activation / renewal)', group: 'Sales', actions: ['view', 'edit'] },
  { key: 'sims', label: 'SIM Cards (stock, recharges, block; create = add SIMs / record recharges)', group: 'Sales', actions: ALL },
  { key: 'coupons', label: 'Coupons', group: 'Sales', actions: ALL },
  { key: 'vendors', label: 'Vendors', group: 'Vendor Sales', actions: ALL },
  { key: 'vendor_invoices', label: 'Vendor Invoices (incl. payments)', group: 'Vendor Sales', actions: ALL },
  { key: 'suppliers', label: 'Suppliers', group: 'Purchases', actions: ALL },
  { key: 'supplier_products', label: 'Supplier Products', group: 'Purchases', actions: ALL },
  { key: 'purchases', label: 'Purchases (incl. payments)', group: 'Purchases', actions: ALL },
  { key: 'stock', label: 'Stock', group: 'Purchases', actions: ['view'] },
  { key: 'expenses', label: 'Expenses (own only; Super Admin sees all and approves)', group: 'Accounts', actions: ALL },
  { key: 'service_bookings', label: 'Service Bookings', group: 'Service', actions: ['view', 'edit', 'delete'] },
  { key: 'technicians', label: 'Technicians', group: 'Service', actions: ALL },
  { key: 'users', label: 'Website Users', group: 'Customers', actions: ['view', 'edit'] },
  { key: 'faqs', label: 'FAQs', group: 'Website', actions: ALL },
  { key: 'client_logos', label: 'Client Logos', group: 'Website', actions: ALL },
  { key: 'settings', label: 'Invoice Settings (terms, invoice types)', group: 'Settings', actions: ALL },
  { key: 'admin_users', label: 'Admin Users', group: 'Settings', actions: ALL },
  { key: 'roles', label: 'Roles & Permissions', group: 'Settings', actions: ALL },
];

const MODULE_MAP = new Map(MODULES.map((m) => [m.key, m]));

// Keeps only known modules / actions; any permission implies "view".
function cleanPermissions(input) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, actions] of Object.entries(input)) {
    const module = MODULE_MAP.get(key);
    if (!module || !Array.isArray(actions)) continue;
    const allowed = module.actions.filter((a) => actions.includes(a));
    if (!allowed.length) continue;
    if (!allowed.includes('view') && module.actions.includes('view')) allowed.unshift('view');
    out[key] = ACTIONS.filter((a) => allowed.includes(a));
  }
  return out;
}

// Full permission map, used for the Super Admin role.
const fullPermissions = () => Object.fromEntries(MODULES.map((m) => [m.key, [...m.actions]]));

module.exports = { ACTIONS, MODULES, MODULE_MAP, cleanPermissions, fullPermissions };
