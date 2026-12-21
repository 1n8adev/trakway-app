// GPS hardware model as the tracking platform knows it, from /api/admin/device-models.
export interface DeviceModel {
  id: number;
  // Exactly as on the platform, e.g. "A18".
  model_code: string;
  display_name: string;
  manufacturer: string | null;
  protocol: string | null;
  // Inactive models stay on their products but can't be picked for others.
  is_active: boolean;
  products: { id: number; name: string }[];
  created_at: string;
  updated_at: string;
}

// GET /options, for the product form.
export type DeviceModelOption = Pick<DeviceModel, 'id' | 'model_code' | 'display_name' | 'is_active'>;

export type DeviceModelPayload = Pick<DeviceModel, 'model_code' | 'display_name' | 'manufacturer' | 'protocol' | 'is_active'>;

export interface DeviceModelFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: 'active' | 'inactive';
}

// Rules from the API's device-model.validation.js.
export const DEVICE_MODEL_LIMITS = {
  codePattern: /^[A-Za-z0-9][A-Za-z0-9_.\/-]*$/,
  model_code: 60,
  display_name: 120,
  manufacturer: 100,
  protocol: 50,
} as const;
