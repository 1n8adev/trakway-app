export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  expiresIn: string;
}

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete';

// Module keys from the API (src/constants/adminPermissions.js).
export type PermissionModule =
  | 'products'
  | 'accessories'
  | 'categories'
  | 'attributes'
  | 'device_models'
  | 'orders'
  | 'devices'
  | 'sims'
  | 'coupons'
  | 'vendors'
  | 'vendor_invoices'
  | 'suppliers'
  | 'supplier_products'
  | 'purchases'
  | 'stock'
  | 'expenses'
  | 'service_bookings'
  | 'technicians'
  | 'users'
  | 'faqs'
  | 'client_logos'
  | 'settings'
  | 'admin_users'
  | 'roles';

export type PermissionMap = Partial<Record<PermissionModule, PermissionAction[]>>;

// GET /admin/auth/me — the signed-in admin with role and permissions.
export interface AdminProfile {
  id: number;
  name: string;
  email: string;
  role: { id: number; name: string; is_system: boolean };
  // Super Admin: every permission.
  is_super: boolean;
  permissions: PermissionMap;
  last_login_at: string | null;
  password_changed_at: string | null;
  created_at: string;
}

// PUT /admin/auth/password
export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}
