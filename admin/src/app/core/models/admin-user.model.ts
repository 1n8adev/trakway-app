import { PermissionAction, PermissionMap, PermissionModule } from './auth.model';

export interface AdminRoleRef {
  id: number;
  name: string;
  is_system: boolean;
}

// Admin panel account (GET /admin/admin-users).
export interface AdminUser {
  id: number;
  name: string;
  email: string;
  is_active: boolean;
  // Locked after 5 wrong passwords in a row (15 minutes).
  is_locked: boolean;
  locked_until: string | null;
  last_login_at: string | null;
  password_changed_at: string | null;
  created_at: string;
  updated_at: string;
  created_by_name: string | null;
  role: AdminRoleRef;
}

export interface AdminUserFilters {
  page?: number;
  limit?: number;
  search?: string;
  role_id?: number;
  status?: 'active' | 'inactive';
}

export interface AdminUserPayload {
  name: string;
  email: string;
  role_id: number;
  password?: string;
  is_active?: boolean;
}

// GET /admin/roles
export interface AdminRole {
  id: number;
  name: string;
  description: string | null;
  permissions: PermissionMap;
  // Super Admin: full access, can't be edited or deleted.
  is_system: boolean;
  user_count: number;
  created_at: string;
  updated_at: string;
}

export interface RolePayload {
  name: string;
  description: string | null;
  permissions: PermissionMap;
}

// GET /admin/roles/modules — the permission catalog.
export interface PermissionModuleInfo {
  key: PermissionModule;
  label: string;
  group: string;
  actions: PermissionAction[];
}
