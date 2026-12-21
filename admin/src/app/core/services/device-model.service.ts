import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, PaginatedResponse } from '../models/api.model';
import { DeviceModel, DeviceModelFilters, DeviceModelOption, DeviceModelPayload } from '../models/device-model.model';

// /api/admin/device-models
@Injectable({ providedIn: 'root' })
export class DeviceModelService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/device-models`;

  list(filters: DeviceModelFilters): Observable<PaginatedResponse<DeviceModel>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filters)) if (value) params = params.set(key, String(value));
    return this.http.get<PaginatedResponse<DeviceModel>>(this.baseUrl, { params });
  }

  options(): Observable<DeviceModelOption[]> {
    return this.http.get<ApiResponse<DeviceModelOption[]>>(`${this.baseUrl}/options`).pipe(map((res) => res.data));
  }

  create(payload: DeviceModelPayload): Observable<ApiResponse<DeviceModel>> {
    return this.http.post<ApiResponse<DeviceModel>>(this.baseUrl, payload);
  }

  update(id: number, payload: DeviceModelPayload): Observable<ApiResponse<DeviceModel>> {
    return this.http.put<ApiResponse<DeviceModel>>(`${this.baseUrl}/${id}`, payload);
  }

  setStatus(id: number, isActive: boolean): Observable<ApiResponse<DeviceModel>> {
    return this.http.patch<ApiResponse<DeviceModel>>(`${this.baseUrl}/${id}/status`, { is_active: isActive });
  }

  // 409 while products use the model.
  remove(id: number): Observable<ApiResponse<null>> {
    return this.http.delete<ApiResponse<null>>(`${this.baseUrl}/${id}`);
  }
}
