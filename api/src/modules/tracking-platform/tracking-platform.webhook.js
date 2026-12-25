// Webhook for the tracking platform, mounted at /api/webhooks/tracking-platform. Public; trusted only after the
// signature check.
//
//   POST /api/webhooks/tracking-platform
//   X-Trakway-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with TRACKING_WEBHOOK_SECRET>
//   { event_id, event: "device.activated", occurred_at, data: { imei, order_ref, user_id, login_account,
//     vehicle_number?, activated_at } }
//
// Replies: 200 received (also for an event_id sent before) · 400 bad data · 401 bad / old signature (don't retry)
// · 503 not configured · 500 our failure (retry). Error replies never say more than that.
const crypto = require('crypto');
const express = require('express');
const env = require('../../config/env');
const { limitRequests } = require('../../middlewares/rateLimit');
const { normalizeImei, isValidImei, normalizeVehicle } = require('../../utils/device');
const activationRequests = require('../activation-request/activation-request.service');

const config = env.trackingPlatform;
const TOLERANCE_SECONDS = 5 * 60;
const MAX_BODY_BYTES = 64 * 1024;
const EVENTS = ['device.activated'];

const reply = (res, statusCode, message, extra = {}) => res.status(statusCode).json({ success: statusCode < 300, statusCode, message, ...extra });
const log = (message) => console.log(`[tracking-platform] webhook: ${message}`);

// "t=1766656800,v1=ab12…[,v1=…]" → { t, signatures }
function parseSignature(header) {
  const parts = String(header || '').split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const signatures = parts.filter(([k, v]) => k === 'v1' && v).map(([, v]) => v);
  return { t, signatures };
}

const sameHex = (a, b) => {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

// null = OK, else why it was refused (logged only).
function signatureProblem(rawBody, header, now = Date.now()) {
  const { t, signatures } = parseSignature(header);
  if (!t || !/^\d{9,11}$/.test(t) || !signatures.length) return 'missing or malformed signature header';
  if (Math.abs(now / 1000 - Number(t)) > TOLERANCE_SECONDS) return 'timestamp outside 5 minutes';
  const secrets = [config.webhookSecret, config.webhookSecretPrevious].filter(Boolean);
  const signed = Buffer.concat([Buffer.from(`${t}.`), rawBody]);
  const valid = secrets.some((secret) => {
    const expected = crypto.createHmac('sha256', secret).update(signed).digest('hex');
    return signatures.some((sig) => /^[0-9a-f]{64}$/i.test(sig) && sameHex(sig.toLowerCase(), expected));
  });
  return valid ? null : 'signature does not match';
}

const text = (value, max) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
function isoDate(value) {
  if (value === undefined || value === null || value === '') return { value: null };
  const date = typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? { value: date.toISOString() } : { error: true };
}

// The event in our shape, or { error } for a 400.
function parseEvent(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Body must be a JSON object' };
  const eventId = text(body.event_id, 100);
  if (!eventId || !/^[\w.:-]+$/.test(eventId)) return { error: 'event_id is required' };
  if (!EVENTS.includes(body.event)) return { error: 'Unsupported event' };
  const data = body.data;
  if (!data || typeof data !== 'object') return { error: 'data is required' };
  const imei = typeof data.imei === 'string' ? normalizeImei(data.imei) : null;
  if (!imei || !isValidImei(imei)) return { error: 'data.imei must be a valid 15-digit IMEI' };
  const occurred = isoDate(body.occurred_at);
  const activated = isoDate(data.activated_at);
  if (occurred.error || activated.error) return { error: 'Dates must be ISO 8601' };
  const vehicle = text(data.vehicle_number, 20);
  return {
    event: {
      event_id: eventId,
      event: body.event,
      occurred_at: occurred.value,
      data: {
        imei,
        order_ref: text(data.order_ref, 30),
        user_id: text(data.user_id, 64),
        login_account: text(data.login_account, 30),
        vehicle_number: vehicle ? normalizeVehicle(vehicle).slice(0, 20) : null,
        activated_at: activated.value,
      },
    },
  };
}

const router = express.Router();
const webhookLimit = limitRequests({ windowMinutes: 1, max: 120, count: 'all', message: 'Too many requests' });

router.post('/', webhookLimit, async (req, res) => {
  if (!config.webhookSecret) {
    log('refused, TRACKING_WEBHOOK_SECRET not set in .env');
    return reply(res, 503, 'Not available');
  }
  if (!req.rawBody || !req.is('application/json')) return reply(res, 400, 'Expected a JSON body');
  if (req.rawBody.length > MAX_BODY_BYTES) return reply(res, 400, 'Body too large');
  const problem = signatureProblem(req.rawBody, req.get('X-Trakway-Signature'));
  if (problem) {
    log(`refused (401), ${problem}`);
    return reply(res, 401, 'Invalid signature');
  }
  const { event, error } = parseEvent(req.body);
  if (error) {
    log(`refused (400), ${error}`);
    return reply(res, 400, error);
  }
  try {
    const result = await activationRequests.receive(event);
    log(result.duplicate
      ? `${event.event} ${event.event_id} already received, ignored`
      : `${event.event} ${event.event_id} IMEI ${event.data.imei} saved as request ${result.id}`
        + (result.problems.length ? ` (${result.problems.length} problem(s): ${result.problems.join('; ')})` : ' (matches our records)'));
    return reply(res, 200, 'Received', { duplicate: result.duplicate });
  } catch (err) {
    // Non-2xx makes the platform retry the event later.
    console.error(`[tracking-platform] webhook ${event.event_id} failed:`, err.message);
    return reply(res, 500, 'Webhook processing failed');
  }
});

module.exports = router;
module.exports.signatureProblem = signatureProblem;
module.exports.parseEvent = parseEvent;
