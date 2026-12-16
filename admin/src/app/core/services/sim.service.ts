import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, PaginatedResponse } from '../models/api.model';
import { Sim, SimCreatePayload, SimFilters, SimRechargePayload, SimSummary, SimUpdatePayload } from '../models/sim.model';

// /api/admin/sims — SIM stock: bulk add, edit, recharge (one or many), block, delete.
@Injectable({ providedIn: 'root' })
export class SimService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/sims`;

  list(filters: SimFilters = {}): Observable<PaginatedResponse<Sim>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<PaginatedResponse<Sim>>(this.baseUrl, { params });
  }

  summary(): Observable<SimSummary> {
    return this.http.get<ApiResponse<SimSummary>>(`${this.baseUrl}/summary`).pipe(map((res) => res.data));
  }

  // Includes recharges and assignments (history).
  getById(id: number): Observable<Sim> {
    return this.http.get<ApiResponse<Sim>>(`${this.baseUrl}/${id}`).pipe(map((res) => res.data));
  }

  create(payload: SimCreatePayload): Observable<ApiResponse<{ created: number; ids: number[] }>> {
    return this.http.post<ApiResponse<{ created: number; ids: number[] }>>(this.baseUrl, payload);
  }

  update(id: number, payload: SimUpdatePayload): Observable<ApiResponse<Sim>> {
    return this.http.put<ApiResponse<Sim>>(`${this.baseUrl}/${id}`, payload);
  }

  recharge(id: number, payload: SimRechargePayload): Observable<ApiResponse<Sim>> {
    return this.http.post<ApiResponse<Sim>>(`${this.baseUrl}/${id}/recharge`, payload);
  }

  rechargeMany(ids: number[], payload: SimRechargePayload): Observable<ApiResponse<{ recharged: number }>> {
    return this.http.post<ApiResponse<{ recharged: number }>>(`${this.baseUrl}/recharge`, { ids, ...payload });
  }

  setBlocked(id: number, isBlocked: boolean, reason?: string | null): Observable<ApiResponse<Sim>> {
    return this.http.patch<ApiResponse<Sim>>(`${this.baseUrl}/${id}/block`, { is_blocked: isBlocked, reason: reason ?? null });
  }

  remove(id: number): Observable<ApiResponse<null>> {
    return this.http.delete<ApiResponse<null>>(`${this.baseUrl}/${id}`);
  }
}
