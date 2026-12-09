import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, PaginatedResponse } from '../models/api.model';
import { AdminUser, AdminUserFilters, AdminUserPayload } from '../models/admin-user.model';

// /api/admin/admin-users — admin panel accounts.
@Injectable({ providedIn: 'root' })
export class AdminUserService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/admin-users`;

  list(filters: AdminUserFilters = {}): Observable<PaginatedResponse<AdminUser>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<PaginatedResponse<AdminUser>>(this.baseUrl, { params });
  }

  create(body: AdminUserPayload): Observable<ApiResponse<AdminUser>> {
    return this.http.post<ApiResponse<AdminUser>>(this.baseUrl, body);
  }

  update(id: number, body: AdminUserPayload): Observable<ApiResponse<AdminUser>> {
    return this.http.put<ApiResponse<AdminUser>>(`${this.baseUrl}/${id}`, body);
  }

  // Disabling signs the user out immediately.
  setStatus(id: number, isActive: boolean): Observable<ApiResponse<AdminUser>> {
    return this.http.patch<ApiResponse<AdminUser>>(`${this.baseUrl}/${id}/status`, { is_active: isActive });
  }

  // New password for another admin; they're signed out everywhere.
  resetPassword(id: number, password: string): Observable<ApiResponse<AdminUser>> {
    return this.http.put<ApiResponse<AdminUser>>(`${this.baseUrl}/${id}/password`, { password });
  }

  unlock(id: number): Observable<ApiResponse<AdminUser>> {
    return this.http.patch<ApiResponse<AdminUser>>(`${this.baseUrl}/${id}/unlock`, {});
  }

  remove(id: number): Observable<ApiResponse<null>> {
    return this.http.delete<ApiResponse<null>>(`${this.baseUrl}/${id}`);
  }
}
