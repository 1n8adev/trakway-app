const env = require('./config/env');
const app = require('./app');
const { pool, checkConnection } = require('./config/db');
const paymentService = require('./modules/payment/payment.service');
const trackingPlatform = require('./modules/tracking-platform/tracking-platform.service');

async function start() {
  try {
    const db = await checkConnection();
    console.log(`PostgreSQL connected: ${db.db}`);
  } catch (err) {
    console.error('PostgreSQL connection failed:', err.message);
    process.exit(1);
  }

  const server = app.listen(env.port, () => {
    console.log(`Trakway API running on http://localhost:${env.port}`);
  });

  // Cancels online orders left unpaid (checks Razorpay first, so a missed webhook still counts as paid).
  let expiryTimer = null;
  if (paymentService.isEnabled()) {
    const runExpiry = () => paymentService.expireStalePending().catch((err) => console.error('Payment expiry job failed:', err.message));
    expiryTimer = setInterval(runExpiry, 5 * 60 * 1000);
    runExpiry();
  }

  // Retries customers not yet accepted by the tracking platform.
  let platformTimer = null;
  if (trackingPlatform.isEnabled()) {
    const runSync = () => trackingPlatform.syncDue().catch((err) => console.error('Tracking platform job failed:', err.message));
    platformTimer = setInterval(runSync, 10 * 60 * 1000);
    runSync();
  }

  const shutdown = () => {
    clearInterval(expiryTimer);
    clearInterval(platformTimer);
    server.close(() => pool.end().then(() => process.exit(0)));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start();
