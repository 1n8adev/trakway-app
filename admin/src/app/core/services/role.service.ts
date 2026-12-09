import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, shareReplay } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/api.model';
import { AdminRole, PermissionModuleInfo, RolePayload } from '../models/admin-user.model';

// /api/admin/roles — roles and their per-module permissions.
@Injectable({ providedIn: 'root' })
export class RoleService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/roles`;

  // The catalog never changes while the app runs.
  private modules$?: Observable<PermissionModuleInfo[]>;

  list(): Observable<AdminRole[]> {
    return this.http.get<ApiResponse<AdminRole[]>>(this.baseUrl).pipe(map((res) => res.data));
  }

  modules(): Observable<PermissionModuleInfo[]> {
    this.modules$ ??= this.http
      .get<ApiResponse<PermissionModuleInfo[]>>(`${this.baseUrl}/modules`)
      .pipe(map((res) => res.data), shareReplay(1));
    return this.modules$;
  }

  getById(id: number): Observable<AdminRole> {
    return this.http.get<ApiResponse<AdminRole>>(`${this.baseUrl}/${id}`).pipe(map((res) => res.data));
  }

  create(body: RolePayload): Observable<ApiResponse<AdminRole>> {
    return this.http.post<ApiResponse<AdminRole>>(this.baseUrl, body);
  }

  update(id: number, body: RolePayload): Observable<ApiResponse<AdminRole>> {
    return this.http.put<ApiResponse<AdminRole>>(`${this.baseUrl}/${id}`, body);
  }

  remove(id: number): Observable<ApiResponse<null>> {
    return this.http.delete<ApiResponse<null>>(`${this.baseUrl}/${id}`);
  }
}
