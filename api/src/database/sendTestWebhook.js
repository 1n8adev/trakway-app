// Sends a signed test "device.activated" webhook, the way the tracking platform will.
// Usage: npm run webhook:test -- <imei> [order_ref] [vehicle_number] [url]
//   url defaults to http://localhost:<PORT>/api/webhooks/tracking-platform; signs with TRACKING_WEBHOOK_SECRET.
// Signature: X-Trakway-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">.
require('dotenv').config();
const crypto = require('crypto');

const [imei, orderRef = null, vehicle = null, urlArg] = process.argv.slice(2);
const secret = (process.env.TRACKING_WEBHOOK_SECRET || '').trim();
if (!imei) {
  console.error('Usage: npm run webhook:test -- <imei> [order_ref] [vehicle_number] [url]');
  process.exit(1);
}
if (!secret) {
  console.error('TRACKING_WEBHOOK_SECRET is not set in .env');
  process.exit(1);
}

const url = urlArg || `http://localhost:${process.env.PORT || 5000}/api/webhooks/tracking-platform`;
const now = new Date().toISOString();
const body = JSON.stringify({
  event_id: `evt_test_${crypto.randomBytes(6).toString('hex')}`,
  event: 'device.activated',
  occurred_at: now,
  data: { imei, order_ref: orderRef, vehicle_number: vehicle, activated_at: now },
});
const t = Math.floor(Date.now() / 1000);
const signature = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Trakway-Signature': `t=${t},v1=${signature}` },
  body,
})
  .then(async (res) => console.log(`POST ${url} → ${res.status} ${await res.text()}`))
  .catch((err) => {
    console.error(`POST ${url} failed: ${err.message}`);
    process.exitCode = 1;
  });
