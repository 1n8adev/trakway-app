import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, PaginatedResponse } from '../models/api.model';
import { Device, DeviceFilters, DeviceSummary } from '../models/device.model';

// /api/admin/devices — IMEIs saved on orders: activation, renewal, on/off.
@Injectable({ providedIn: 'root' })
export class DeviceService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/devices`;

  list(filters: DeviceFilters = {}): Observable<PaginatedResponse<Device>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<PaginatedResponse<Device>>(this.baseUrl, { params });
  }

  summary(): Observable<DeviceSummary> {
    return this.http.get<ApiResponse<DeviceSummary>>(`${this.baseUrl}/summary`).pipe(map((res) => res.data));
  }

  // Includes events (history).
  getById(id: number): Observable<Device> {
    return this.http.get<ApiResponse<Device>>(`${this.baseUrl}/${id}`).pipe(map((res) => res.data));
  }

  // The customer's plan runs plan_months from activated_on. Needs a SIM.
  activate(id: number, body: { vehicle_number: string; activated_on: string; note?: string | null }): Observable<ApiResponse<Device>> {
    return this.http.patch<ApiResponse<Device>>(`${this.baseUrl}/${id}/activate`, body);
  }

  // Corrections. Changing activated_on moves the expiry by the same number of days.
  update(id: number, body: { vehicle_number?: string; activated_on?: string; notes?: string | null }): Observable<ApiResponse<Device>> {
    return this.http.patch<ApiResponse<Device>>(`${this.baseUrl}/${id}`, body);
  }

  // + months from the current expiry (still running) or from today (already expired).
  renew(id: number, months: number, note?: string | null): Observable<ApiResponse<Device>> {
    return this.http.post<ApiResponse<Device>>(`${this.baseUrl}/${id}/renew`, { months, note: note ?? null });
  }

  setStatus(id: number, isActive: boolean, note?: string | null): Observable<ApiResponse<Device>> {
    return this.http.patch<ApiResponse<Device>>(`${this.baseUrl}/${id}/status`, { is_active: isActive, note: note ?? null });
  }
}
