const express = require('express');
const { authenticate, authorize } = require('../../middlewares/auth');
const { loadAdmin, can } = require('../../middlewares/adminAccess');
const authRoutes = require('./auth/auth.routes');
const categoryRoutes = require('./category/category.routes');
const productRoutes = require('./product/product.routes');
const attributeRoutes = require('./attribute/attribute.routes');
const faqRoutes = require('./faq/faq.routes');
const serviceBookingRoutes = require('./service-booking/service-booking.routes');
const technicianRoutes = require('./technician/technician.routes');
const userRoutes = require('./user/user.routes');
const couponRoutes = require('./coupon/coupon.routes');
const orderRoutes = require('./order/order.routes');
const clientLogoRoutes = require('./client-logo/client-logo.routes');
const vendorRoutes = require('./vendor/vendor.routes');
const vendorInvoiceRoutes = require('./vendor-invoice/vendor-invoice.routes');
const vendorInvoiceTypeRoutes = require('./vendor-invoice-type/vendor-invoice-type.routes');
const productAccessoryRoutes = require('./product-accessory/product-accessory.routes');
const supplierRoutes = require('./supplier/supplier.routes');
const supplierProductRoutes = require('./supplier-product/supplier-product.routes');
const purchaseRoutes = require('./purchase/purchase.routes');
const stockRoutes = require('./stock/stock.routes');
const expenseRoutes = require('./expense/expense.routes');
const settingRoutes = require('./setting/setting.routes');
const deviceModelRoutes = require('./device-model/device-model.routes');
const deviceRoutes = require('./device/device.routes');
const simRoutes = require('./sim/sim.routes');
const roleRoutes = require('./role/role.routes');
const adminUserRoutes = require('./admin-user/admin-user.routes');
const activationRequestRoutes = require('./activation-request/activation-request.routes');

const router = express.Router();

// Public admin routes
router.use('/auth', authRoutes);

// Everything below requires an admin JWT, an active account, and the role's permission for the module.
// The HTTP method picks the action: GET = view, POST = create, PUT/PATCH = edit, DELETE = delete.
router.use(authenticate, authorize('admin'), loadAdmin);
router.use('/products', can('products'), productRoutes);
router.use('/product-accessories', can('accessories'), productAccessoryRoutes);
router.use('/categories', can('categories', { viewWith: ['products'] }), categoryRoutes);
router.use('/device-models', can('device_models', { viewWith: ['products'] }), deviceModelRoutes);
router.use('/attributes', can('attributes', { viewWith: ['products'] }), attributeRoutes);
// Order / device POSTs are actions on an existing record (IMEIs, returns, refunds, renewals) = edit.
router.use('/orders', can('orders', { methods: { POST: 'edit' } }), orderRoutes);
router.use('/devices', can('devices', { methods: { POST: 'edit' } }), deviceRoutes);
router.use('/activation-requests', can('devices'), activationRequestRoutes);
// SIM cards: POST = add SIMs / record recharges (create); the order SIM Info tab needs orders → edit only.
router.use('/sims', can('sims'), simRoutes);
router.use('/coupons', can('coupons'), couponRoutes);
router.use('/vendors', can('vendors'), vendorRoutes);
router.use('/vendor-invoices', can('vendor_invoices'), vendorInvoiceRoutes);
router.use('/suppliers', can('suppliers', { viewWith: ['purchases', 'supplier_products'] }), supplierRoutes);
router.use('/supplier-products', can('supplier_products'), supplierProductRoutes);
router.use('/purchases', can('purchases'), purchaseRoutes);
router.use('/stock', can('stock'), stockRoutes);
router.use('/expenses', can('expenses'), expenseRoutes);
// /options = dropdown lists (Indian states etc.) used by the vendor, supplier and technician forms too.
router.use('/service-bookings', can('service_bookings', { open: ['/options'] }), serviceBookingRoutes);
router.use('/technicians', can('technicians', { viewWith: ['service_bookings'] }), technicianRoutes);
router.use('/users', can('users'), userRoutes);
router.use('/faqs', can('faqs'), faqRoutes);
router.use('/client-logos', can('client_logos'), clientLogoRoutes);
router.use('/settings', can('settings'), settingRoutes);
router.use('/vendor-invoice-types', can('settings', { viewWith: ['vendor_invoices'] }), vendorInvoiceTypeRoutes);
router.use('/admin-users', can('admin_users'), adminUserRoutes);
router.use('/roles', can('roles', { viewWith: ['admin_users'] }), roleRoutes);

module.exports = router;
