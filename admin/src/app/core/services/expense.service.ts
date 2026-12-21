import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, PaginatedResponse } from '../models/api.model';
import {
  Expense,
  ExpenseFilters,
  ExpensePayload,
  ExpenseSummary,
  RejectPayload,
  ReimbursePayload,
  SeenAmount,
} from '../models/expense.model';
import { toFormData } from '../utils/form-data';

// /api/admin/expenses — Super Admins get every expense, other admins only their own.
@Injectable({ providedIn: 'root' })
export class ExpenseService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/expenses`;

  list(filters: ExpenseFilters): Observable<PaginatedResponse<Expense>> {
    return this.http.get<PaginatedResponse<Expense>>(this.baseUrl, { params: this.params(filters) });
  }

  summary(filters: ExpenseFilters): Observable<ExpenseSummary> {
    return this.http
      .get<ApiResponse<ExpenseSummary>>(`${this.baseUrl}/summary`, { params: this.params(filters) })
      .pipe(map((res) => res.data));
  }

  create(payload: ExpensePayload, attachment: File | null): Observable<ApiResponse<Expense>> {
    return this.http.post<ApiResponse<Expense>>(this.baseUrl, toFormData(payload, { attachment }));
  }

  update(id: number, payload: ExpensePayload, attachment: File | null): Observable<ApiResponse<Expense>> {
    return this.http.put<ApiResponse<Expense>>(`${this.baseUrl}/${id}`, toFormData(payload, { attachment }));
  }

  remove(id: number): Observable<ApiResponse<null>> {
    return this.http.delete<ApiResponse<null>>(`${this.baseUrl}/${id}`);
  }

  // The bill is private, so it's fetched with the token as a blob.
  attachment(id: number): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/${id}/attachment`, { responseType: 'blob' });
  }

  // Super Admin only.
  approve(id: number, payload: SeenAmount): Observable<ApiResponse<Expense>> {
    return this.http.patch<ApiResponse<Expense>>(`${this.baseUrl}/${id}/approve`, payload);
  }

  reject(id: number, payload: RejectPayload): Observable<ApiResponse<Expense>> {
    return this.http.patch<ApiResponse<Expense>>(`${this.baseUrl}/${id}/reject`, payload);
  }

  reimburse(id: number, payload: ReimbursePayload): Observable<ApiResponse<Expense>> {
    return this.http.patch<ApiResponse<Expense>>(`${this.baseUrl}/${id}/reimburse`, payload);
  }

  private params(filters: ExpenseFilters): HttpParams {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filters)) if (value) params = params.set(key, String(value));
    return params;
  }
}
