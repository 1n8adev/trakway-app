// Sends website customers and their devices to the tracking platform. Base TRACKING_API_URL + endpoint,
// "Authorization: Bearer TRACKING_API_TOKEN".
//  - POST /users: as soon as the account is created (email verified at sign-up; older accounts at their next login),
//    and again after a password reset. { login_account (users.tracking_login), password, phone (+91…), user_name,
//    email, role }.
//  - POST /provision: when an order is delivered. { user: {login_account, user_name, phone} (no password),
//    devices: [{imei, model_code, name, order_ref}], login_link: true }.
//  - POST /purchases/{imei}/activate: after an admin activates a device the platform asked for
//    (TRACKING_CONFIRM_ACTIVATION=true). { event_id, order_ref, vehicle_number, activated_on, expires_on, plan_months }.
//  - POST /users/{platform_user_id}/login-link: the website's "Monitor" button → { url, expires_at, user_id }.
// The platform needs the real password, so an encrypted copy is kept (users.platform_password_enc).
// Failures never break the website / admin flow: the error is saved and the job in server.js retries.
const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const secretBox = require('../../utils/secretBox');
const repository = require('./tracking-platform.repository');
const activationRequests = require('../activation-request/activation-request.repository');

const config = env.trackingPlatform;
const RETRY_MINUTES = 15;
const BATCH_SIZE = 20;
// Platform endpoints, added to TRACKING_API_URL (the base, e.g. https://app.example.com/api/v1).
const ENDPOINTS = {
  users: '/users',
  provision: '/provision',
  activate: (imei) => `/purchases/${encodeURIComponent(imei)}/activate`,
  loginLink: (platformUserId) => `/users/${encodeURIComponent(platformUserId)}/login-link`,
};

const NO_PASSWORD = 'No password on file yet: sent after the customer next logs in or resets the password';
const BAD_PASSWORD = 'Saved password can not be decrypted (TRACKING_PASSWORD_KEY changed?)';

const canStorePasswords = () => Boolean(config.passwordKey);
const isEnabled = () => Boolean(config.url && config.token && config.passwordKey);

const logError = (what) => (err) => console.error(`Tracking platform ${what} failed:`, err.message);
// Console log line for every platform call (never the password).
const log = (subject, message) => console.log(`[tracking-platform] ${subject}: ${message}`);

// Why nothing can be sent, or null when configured.
function missingConfig() {
  const missing = [['TRACKING_API_URL', config.url], ['TRACKING_API_TOKEN', config.token], ['TRACKING_PASSWORD_KEY', config.passwordKey]]
    .filter(([, value]) => !value).map(([name]) => name);
  return missing.length ? `not sent, ${missing.join(', ')} not set in .env` : null;
}

// ---- passwords ----

// Keeps an encrypted copy of the password the customer just typed (register / reset / login).
async function rememberPassword(userId, plain, client) {
  if (!canStorePasswords() || !userId || !plain) return;
  await repository.savePassword(userId, secretBox.encrypt(plain, config.passwordKey), client);
}

// Login: only saves it when none is on file yet (customers who signed up before this feature).
async function rememberPasswordIfMissing(userId, plain) {
  if (!canStorePasswords() || await repository.hasPassword(userId)) return;
  await rememberPassword(userId, plain);
}

// { password } or { error } for the saved copy.
function readPassword(encrypted) {
  if (!encrypted) return { error: NO_PASSWORD };
  try {
    return { password: secretBox.decrypt(encrypted, config.passwordKey) };
  } catch {
    return { error: BAD_PASSWORD };
  }
}

const platformPhone = (phone) => (phone ? `+91${phone}` : '');

// ---- HTTP ----

// A short, password-free description of a failed response.
async function describeFailure(res, password) {
  let body = '';
  try {
    body = (await res.text()).slice(0, 300);
  } catch { /* ignore */ }
  if (password) body = body.split(password).join('***');
  return `HTTP ${res.status}${body ? `: ${body}` : ''}`;
}

// POSTs to the platform and logs it. Returns { ok: true, body } or { ok: false, error }.
async function post(subject, endpoint, payload, password, label) {
  const url = `${config.url}${endpoint}`;
  const masked = password ? JSON.stringify(payload).split(JSON.stringify(password)).join('"***"') : JSON.stringify(payload);
  log(subject, `POST ${url}${label ? ` (${label})` : ''} ${masked}`);
  const started = Date.now();
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${config.token}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (err) {
    log(subject, `FAILED, no response: ${err.message}${err.cause?.code ? ` (${err.cause.code})` : ''}`);
    return { ok: false, error: `Request failed: ${err.message}` };
  }
  if (!res.ok) {
    const error = await describeFailure(res, password);
    log(subject, `FAILED in ${Date.now() - started} ms, ${error} (retried every ${RETRY_MINUTES} min)`);
    return { ok: false, error };
  }
  let body = null;
  try {
    const text = await res.text();
    body = text ? JSON.parse(text) : null;
  } catch { /* not JSON: keep null */ }
  const keys = body && typeof body === 'object' ? ` response keys: ${Object.keys(body).join(', ')}` : '';
  log(subject, `OK HTTP ${res.status} in ${Date.now() - started} ms${keys}`);
  return { ok: true, body };
}

const running = new Set();

// Runs fn once at a time per key (a retry and a trigger can't send the same thing twice in parallel).
async function once(key, fn) {
  if (running.has(key)) return false;
  running.add(key);
  try {
    return await fn();
  } finally {
    running.delete(key);
  }
}

// ---- users ----

function userPayload(user, password) {
  return {
    login_account: user.tracking_login,
    password,
    phone: platformPhone(user.phone),
    user_name: user.name,
    email: user.email,
    role: config.role,
  };
}

// Sends one customer if they are due. Returns true when the platform accepted it.
async function syncUser(userId) {
  const subject = `user ${userId}`;
  if (!isEnabled()) {
    log(subject, missingConfig());
    return false;
  }
  return once(`user:${userId}`, async () => {
    const user = await repository.findForSync(userId);
    if (!user?.platform_sync_needed) return false;
    const { password, error } = readPassword(user.platform_password_enc);
    if (error) {
      log(subject, `not sent, ${error}`);
      await repository.markFailed(userId, error);
      return false;
    }
    const result = await post(subject, ENDPOINTS.users, userPayload(user, password), password,
      user.platform_synced_at ? 'password update' : 'create');
    if (!result.ok) {
      await repository.markFailed(userId, result.error);
      return false;
    }
    // The platform's own id for this customer, e.g. {"id": "09f4…", "login_account": "tw-…", "created": false}.
    const platformUserId = typeof result.body?.id === 'string' && result.body.id ? result.body.id.slice(0, 64) : null;
    if (!platformUserId) log(subject, 'reply has no user id, nothing saved for it');
    try {
      await repository.markSynced(userId, user.platform_password_enc, platformUserId);
    } catch (err) {
      if (err.code !== '23505') throw err;
      const error = `Platform user id ${platformUserId} is already saved on another customer`;
      log(subject, error);
      await repository.markFailed(userId, error);
      return false;
    }
    if (platformUserId) log(subject, `saved platform user id ${platformUserId}${result.body.created === false ? ' (already existed on the platform)' : ''}`);
    return true;
  });
}

// ---- orders: provision the devices of a delivered order ----

// Provisions one order if it is due. Returns true when the platform accepted it.
async function provisionOrder(orderId) {
  const subject = `order ${orderId}`;
  if (!isEnabled()) {
    log(subject, missingConfig());
    return false;
  }
  return once(`order:${orderId}`, async () => {
    const order = await repository.findOrderForProvision(orderId);
    if (!order?.platform_provision_needed) return false;
    const fail = async (error, options) => {
      log(subject, `not sent, ${error}`);
      await repository.markOrderFailed(orderId, error, options);
      return false;
    };

    const devices = await repository.findOrderDevices(orderId);
    if (!devices.length) return fail('No tracking devices (IMEIs) on this order', { stop: true });
    const noModel = [...new Set(devices.filter((d) => !d.model_code).map((d) => d.product_name))];
    if (noModel.length) {
      return fail(`No device model on product ${noModel.join(', ')}: set it in Products > Basic Information`);
    }
    const payload = {
      user: {
        login_account: order.tracking_login,
        user_name: order.user_name,
        phone: platformPhone(order.phone),
      },
      devices: devices.map((d) => ({
        imei: d.imei, model_code: d.model_code, name: d.product_name, order_ref: order.order_no,
      })),
      login_link: true,
    };
    const result = await post(subject, ENDPOINTS.provision, payload, null, order.order_no);
    if (!result.ok) {
      await repository.markOrderFailed(orderId, result.error);
      return false;
    }
    await repository.markOrderProvisioned(orderId, result.body);
    return true;
  });
}

// ---- login link: the customer opens the platform already logged in ----

const SETTING_UP = 'Your tracking account is being set up. Please try again in a few minutes.';
const LINK_FAILED = 'Could not open live tracking right now. Please try again.';

// Only follow links to the platform's own site (https, same host as TRACKING_API_URL or its parent domain).
function isPlatformUrl(value) {
  try {
    const link = new URL(value);
    const api = new URL(config.url);
    const site = api.hostname.split('.').slice(-2).join('.');
    return link.protocol === 'https:' && (link.hostname === api.hostname || link.hostname === site || link.hostname.endsWith(`.${site}`));
  } catch {
    return false;
  }
}

// A one-time login link for this customer → { url, expires_at }. Throws ApiError for the website.
async function loginLink(userId) {
  const subject = `user ${userId}`;
  if (!isEnabled()) {
    log(subject, `login link ${missingConfig()}`);
    throw new ApiError(503, 'Live tracking is not available right now.');
  }
  let user = await repository.findForSync(userId);
  if (!user?.platform_user_id && user?.platform_password_enc) {
    // Not on the platform yet (or sent before we kept its id): try sending the account now.
    await repository.markAccountReady(userId);
    await syncUser(userId);
    user = await repository.findForSync(userId);
  }
  if (!user?.platform_user_id) {
    log(subject, 'login link refused, no platform user id yet');
    throw ApiError.conflict(SETTING_UP);
  }
  const result = await post(subject, ENDPOINTS.loginLink(user.platform_user_id), {}, null, 'login link');
  if (!result.ok) throw new ApiError(502, LINK_FAILED);
  const { url, expires_at: expiresAt } = result.body || {};
  if (typeof url !== 'string' || !isPlatformUrl(url)) {
    log(subject, 'login link reply has no usable platform url');
    throw new ApiError(502, LINK_FAILED);
  }
  return { url, expires_at: expiresAt ?? null };
}

// ---- activation: tell the platform the admin activated the device it asked for ----

const confirmsActivations = () => isEnabled() && config.confirmActivation;

// Sends one confirmation if it is due. Returns true when the platform accepted it.
async function confirmActivation(requestId) {
  const subject = `activation request ${requestId}`;
  if (!confirmsActivations()) return false;
  return once(`activation:${requestId}`, async () => {
    const request = await activationRequests.findForConfirm(requestId);
    if (!request?.platform_confirm_needed || request.status !== 'activated') return false;
    const payload = {
      event_id: request.event_id,
      order_ref: request.order_no,
      vehicle_number: request.vehicle_number,
      activated_on: request.activated_on,
      expires_on: request.expires_on,
      plan_months: request.plan_months,
    };
    const result = await post(subject, ENDPOINTS.activate(request.imei), payload, null, request.imei);
    if (!result.ok) {
      await activationRequests.markConfirmFailed(requestId, result.error);
      return false;
    }
    await activationRequests.markConfirmed(requestId);
    return true;
  });
}

// ---- triggers for other modules: never throw, never wait ----

function activationConfirmed(requestId) {
  if (!requestId) return;
  confirmActivation(requestId).catch(logError('activation confirm'));
}


function accountCreated(userId) {
  if (!userId) return;
  repository.markAccountReady(userId).then(() => syncUser(userId)).catch(logError('sync'));
}

function passwordChanged(userId) {
  if (!userId) return;
  syncUser(userId).catch(logError('password update'));
}

function orderDelivered(orderId) {
  if (!orderId) return;
  repository.markOrderDelivered(orderId).then(() => provisionOrder(orderId)).catch(logError('provision'));
}

// Retry job (server.js): users first, so a new account exists before its devices are provisioned.
async function syncDue() {
  if (!isEnabled()) return;
  for (const id of await repository.findDue(RETRY_MINUTES, BATCH_SIZE)) {
    await syncUser(id).catch(logError('retry'));
  }
  for (const id of await repository.findDueOrders(RETRY_MINUTES, BATCH_SIZE)) {
    await provisionOrder(id).catch(logError('provision retry'));
  }
  if (confirmsActivations()) {
    for (const id of await activationRequests.findDueConfirms(RETRY_MINUTES, BATCH_SIZE)) {
      await confirmActivation(id).catch(logError('activation confirm retry'));
    }
  }
}

module.exports = {
  isEnabled,
  rememberPassword,
  rememberPasswordIfMissing,
  syncUser,
  provisionOrder,
  loginLink,
  confirmsActivations,
  confirmActivation,
  activationConfirmed,
  accountCreated,
  passwordChanged,
  orderDelivered,
  syncDue,
};
