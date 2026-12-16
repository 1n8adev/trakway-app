// SIM cards Trakway buys in bulk and recharges itself. A SIM sits in stock, goes into a device on the order's
// SIM Info tab, can be swapped out, recharged or blocked. Status is derived: blocked > in use > in stock.

export type SimStatus = 'in_stock' | 'in_use' | 'blocked';
export type SimRechargeStatus = 'not_recharged' | 'active' | 'expiring' | 'expired';
export type SimSort = 'newest' | 'recharge' | 'sim_number';

export interface Sim {
  id: number;
  sim_number: string;
  mobile_number: string | null;
  operator: string;
  purchased_on: string | null;
  batch: string | null;
  // Trakway's recharge with the operator (YYYY-MM-DD); null = never recharged.
  recharge_expires_on: string | null;
  days_left: number | null;
  is_blocked: boolean;
  blocked_reason: string | null;
  notes: string | null;
  status: SimStatus;
  recharge_status: SimRechargeStatus;
  // The device holding it now (null when in stock).
  device_id: number | null;
  imei: string | null;
  order_id: number | null;
  order_no: string | null;
  vehicle_number: string | null;
  device_activated_on: string | null;
  device_expires_on: string | null;
  customer_name: string | null;
  created_at: string;
  updated_at: string;
  updated_by_name: string | null;
  // GET /:id only, newest first.
  recharges?: SimRecharge[];
  assignments?: SimAssignment[];
}

export interface SimRecharge {
  id: number;
  months: number;
  recharged_on: string;
  old_expires_on: string | null;
  new_expires_on: string;
  amount: number | null;
  reference: string | null;
  note: string | null;
  admin_name: string | null;
  created_at: string;
}

export interface SimAssignment {
  id: number;
  device_id: number;
  imei: string;
  order_id: number;
  order_no: string;
  vehicle_number: string | null;
  assigned_at: string;
  removed_at: string | null;
  remove_reason: 'swapped' | 'corrected' | 'released' | null;
  assigned_by_name: string | null;
  removed_by_name: string | null;
}

export interface SimSummary {
  status: Record<'all' | SimStatus, number>;
  recharge: Record<SimRechargeStatus, number>;
  operators: { operator: string; total: number }[];
  expiring_days: number;
}

export interface SimFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: SimStatus;
  recharge?: SimRechargeStatus;
  operator?: string;
  sort?: SimSort;
}

// POST /sims — bulk add from a purchase.
export interface SimCreatePayload {
  sim_numbers: string[];
  mobile_numbers?: (string | null)[];
  operator: string;
  purchased_on?: string | null;
  batch?: string | null;
  recharge_expires_on?: string | null;
  notes?: string | null;
}

export interface SimUpdatePayload {
  sim_number?: string;
  mobile_number?: string | null;
  operator?: string;
  purchased_on?: string | null;
  batch?: string | null;
  notes?: string | null;
}

export interface SimRechargePayload {
  months: number;
  recharged_on?: string | null;
  // Per SIM.
  amount?: number | null;
  reference?: string | null;
  note?: string | null;
}

export const SIM_STATUS_LABEL: Record<SimStatus, string> = { in_stock: 'In stock', in_use: 'In a device', blocked: 'Blocked' };
export const SIM_STATUS_BADGE: Record<SimStatus, string> = {
  in_stock: 'bg-sky-50 text-sky-700',
  in_use: 'bg-green-50 text-green-700',
  blocked: 'bg-gray-200 text-gray-500',
};
export const SIM_RECHARGE_LABEL: Record<SimRechargeStatus, string> = {
  not_recharged: 'Not recharged',
  active: 'Recharged',
  expiring: 'Recharge due soon',
  expired: 'Recharge expired',
};
export const SIM_REMOVE_REASON: Record<string, string> = {
  swapped: 'Swapped out',
  corrected: 'Corrected (before activation)',
  released: 'Order cancelled / returned',
};
