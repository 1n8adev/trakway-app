import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, PaginatedResponse } from '../models/api.model';
import {
  ActivationRequest,
  ActivationRequestFeed,
  ActivationRequestStatus,
  ActivationRequestSummary,
} from '../models/activation-request.model';

// /api/admin/activation-requests — the tracking platform's "please activate this IMEI" requests.
@Injectable({ providedIn: 'root' })
export class ActivationRequestService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/activation-requests`;

  list(filters: { status?: ActivationRequestStatus; search?: string; page?: number; limit?: number } = {}): Observable<PaginatedResponse<ActivationRequest>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<PaginatedResponse<ActivationRequest>>(this.baseUrl, { params });
  }

  summary(): Observable<ActivationRequestSummary> {
    return this.http.get<ApiResponse<ActivationRequestSummary>>(`${this.baseUrl}/summary`).pipe(map((res) => res.data));
  }

  // afterId null = first load: counts only, no items.
  feed(afterId: number | null): Observable<ActivationRequestFeed> {
    const params = afterId === null ? undefined : new HttpParams().set('after_id', String(afterId));
    return this.http.get<ApiResponse<ActivationRequestFeed>>(`${this.baseUrl}/feed`, { params }).pipe(map((res) => res.data));
  }

  getById(id: number): Observable<ActivationRequest> {
    return this.http.get<ApiResponse<ActivationRequest>>(`${this.baseUrl}/${id}`).pipe(map((res) => res.data));
  }

  reject(id: number, reason: string): Observable<ActivationRequest> {
    return this.http.patch<ApiResponse<ActivationRequest>>(`${this.baseUrl}/${id}/reject`, { reason }).pipe(map((res) => res.data));
  }
}
