// Activation requests from the tracking platform (/api/admin/activation-requests): the customer activated a device
// there; an admin checks it and activates the device on the Devices page (or rejects the request).

export type ActivationRequestStatus = 'pending' | 'activated' | 'rejected';

export interface ActivationRequest {
  id: number;
  event_id: string;
  event: string;
  imei: string;
  // What the platform sent.
  order_ref: string | null;
  platform_user_id: string | null;
  login_account: string | null;
  vehicle_number: string | null;
  platform_activated_at: string | null;
  occurred_at: string | null;
  // Our device with this IMEI when it arrived (null = not on any current order).
  order_device_id: number | null;
  order_id: number | null;
  order_no: string | null;
  customer_name: string | null;
  device_activated_on: string | null;
  // What did not match our records (empty = all checks passed).
  problems: string[];
  status: ActivationRequestStatus;
  received_at: string;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  platform_confirm_needed: boolean;
  platform_confirmed_at: string | null;
  platform_confirm_error: string | null;
}

// Devices list → activation_request: the newest pending request of that device (count = how many are pending).
export interface DeviceActivationRequest {
  id: number;
  received_at: string;
  vehicle_number: string | null;
  problems: string[];
  count: number;
}

export interface ActivationRequestSummary {
  pending: number;
  activated: number;
  rejected: number;
}

// GET /feed?after_id= — for the header badge and pop-ups.
export interface ActivationRequestFeed {
  pending: number;
  latest_id: number;
  items: ActivationRequest[];
}
