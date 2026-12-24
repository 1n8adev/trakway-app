// Sends website customers and their devices to the tracking platform. Base TRACKING_API_URL + endpoint,
// "Authorization: Bearer TRACKING_API_TOKEN".
//  - POST /users: as soon as the account is created (email verified at sign-up; older accounts at their next login),
//    and again after a password reset. { login_account (users.tracking_login), password, phone (+91…), user_name,
//    email, role }.
//  - POST /provision: when an order is delivered. { user: {login_account, user_name, phone} (no password),
//    devices: [{imei, model_code, name, order_ref}], login_link: true }.
// The platform needs the real password, so an encrypted copy is kept (users.platform_password_enc).
// Failures never break the website / admin flow: the error is saved and the job in server.js retries.
const env = require('../../config/env');
const secretBox = require('../../utils/secretBox');
const repository = require('./tracking-platform.repository');

const config = env.trackingPlatform;
const RETRY_MINUTES = 15;
const BATCH_SIZE = 20;
// Platform endpoints, added to TRACKING_API_URL (the base, e.g. https://app.example.com/api/v1).
const ENDPOINTS = { users: '/users', provision: '/provision' };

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
    await repository.markSynced(userId, user.platform_password_enc);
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

// ---- triggers for other modules: never throw, never wait ----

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
}

module.exports = {
  isEnabled,
  rememberPassword,
  rememberPasswordIfMissing,
  syncUser,
  provisionOrder,
  accountCreated,
  passwordChanged,
  orderDelivered,
  syncDue,
};
