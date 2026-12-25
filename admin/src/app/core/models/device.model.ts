import { DeviceActivationRequest } from './activation-request.model';

// GPS devices sold on website orders, one per IMEI. IMEIs are entered on the order detail page;
// the SIM Info tab puts a SIM from stock into each and sets the customer's plan (months); the Devices page activates and renews them.

// not_activated: IMEI saved, no vehicle yet · expiring: ≤ expiring_days left · deactivated: switched off by admin.
// released: freed from its order (cancelled / returned) — kept for history; the IMEI can be on another order.
export type DeviceStatus = 'not_activated' | 'active' | 'expiring' | 'expired' | 'deactivated' | 'released';
export type DeviceSort = 'newest' | 'expiry' | 'activated';
export type DeviceEventType = 'activated' | 'renewed' | 'updated' | 'deactivated' | 'reactivated' | 'released' | 'sim_changed';

export interface Device {
  id: number;
  imei: string;
  // Current SIM (from the SIM list): number, mobile, operator and Trakway's recharge validity.
  sim_id: number | null;
  sim_number: string | null;
  sim_mobile_number: string | null;
  sim_operator: string | null;
  sim_recharge_expires_on: string | null;
  sim_days_left: number | null;
  // Customer's plan: activation sets expires_on = activated_on + plan_months.
  plan_months: number;
  vehicle_number: string | null;
  // YYYY-MM-DD
  activated_on: string | null;
  expires_on: string | null;
  // Days until expires_on (negative = expired), null until activated.
  days_left: number | null;
  is_active: boolean;
  notes: string | null;
  status: DeviceStatus;
  released_at: string | null;
  release_reason: 'cancelled' | 'returned' | null;
  order_id: number;
  order_no: string;
  order_status: string;
  order_return_status: string | null;
  ordered_at: string;
  order_item_id: number;
  product_id: number | null;
  product_name: string;
  variant_label: string | null;
  image: string | null;
  customer: { id: number; name: string; email: string; phone: string | null };
  ship_name: string;
  ship_phone: string;
  ship_city: string;
  created_at: string;
  updated_at: string;
  updated_by_name: string | null;
  // Newest pending activation request from the tracking platform ("Customer request" column), or null.
  activation_request: DeviceActivationRequest | null;
  // GET /:id only, newest first.
  events?: DeviceEvent[];
  // GET /:id only: the same IMEI on other orders (earlier cancelled / returned sales, or its current order).
  other_records?: { id: number; order_id: number; order_no: string; vehicle_number: string | null; activated_on: string | null; released_at: string | null; release_reason: string | null; created_at: string }[];
}

export interface DeviceEvent {
  id: number;
  event: DeviceEventType;
  vehicle_number: string | null;
  old_expires_on: string | null;
  new_expires_on: string | null;
  note: string | null;
  admin_name: string | null;
  created_at: string;
}

export type DeviceSummary = Record<'all' | DeviceStatus, number> & { expiring_days: number };

export interface DeviceFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: DeviceStatus;
  sort?: DeviceSort;
  // Only devices with a pending activation request from the tracking platform.
  requested?: boolean;
}

// Device as listed on the order detail page (GET /orders/:id → items[].devices).
export interface OrderDevice {
  id: number;
  order_item_id: number;
  imei: string;
  sim_id: number | null;
  sim_number: string | null;
  sim_mobile_number: string | null;
  sim_operator: string | null;
  sim_recharge_expires_on: string | null;
  sim_days_left: number | null;
  plan_months: number;
  vehicle_number: string | null;
  activated_on: string | null;
  expires_on: string | null;
  is_active: boolean;
  status: DeviceStatus;
  released_at?: string | null;
  release_reason?: 'cancelled' | 'returned' | null;
}

export const DEVICE_STATUS_LABEL: Record<DeviceStatus, string> = {
  not_activated: 'Not activated',
  active: 'Active',
  expiring: 'Expiring soon',
  expired: 'Expired',
  deactivated: 'Deactivated',
  released: 'Released',
};

export const DEVICE_STATUS_BADGE: Record<DeviceStatus, string> = {
  not_activated: 'bg-gray-100 text-gray-600',
  active: 'bg-green-50 text-green-700',
  expiring: 'bg-amber-50 text-amber-700',
  expired: 'bg-red-50 text-red-600',
  deactivated: 'bg-gray-200 text-gray-500',
  released: 'bg-sky-50 text-sky-700',
};

export const DEVICE_EVENT_LABEL: Record<DeviceEventType, string> = {
  activated: 'Activated',
  renewed: 'Renewed',
  updated: 'Details changed',
  deactivated: 'Deactivated',
  reactivated: 'Reactivated',
  released: 'Freed from order',
  sim_changed: 'SIM changed',
};

// Plan / recharge lengths offered (months); the API accepts any 1–60.
export const PLAN_MONTHS = [6, 12, 24, 36, 48, 60];
// 6 → "6 Months", 12 → "1 Year", 24 → "2 Years"
export const planLabel = (months: number): string =>
  months % 12 === 0 ? `${months / 12} Year${months === 12 ? '' : 's'}` : `${months} Month${months === 1 ? '' : 's'}`;
// "8991 0000 ..." → digits only (same as the API).
export const normalizeSim = (value: string): string => value.replace(/\D/g, '');

// "tn 09 ab-1234" → "TN09AB1234" (same as the API).
export const normalizeVehicle = (value: string): string => value.replace(/[\s.-]/g, '').toUpperCase();
export const VEHICLE_PATTERN = /^(?:[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2})$/;
