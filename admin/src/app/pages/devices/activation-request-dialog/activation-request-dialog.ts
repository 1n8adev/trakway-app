import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ActivationRequest } from '../../../core/models/activation-request.model';
import { ActivationRequestService } from '../../../core/services/activation-request.service';
import { ToastService } from '../../../core/services/toast.service';
import { formatIsoDate } from '../../../core/utils/date';
import { getErrorMessage } from '../../../core/utils/http-error';

export interface ActivationRequestDialogData {
  requestId: number;
  // false = the IMEI is on no device we can activate (only Reject is offered).
  canActivate: boolean;
}

// 'activate' = open the Activate dialog for this device (vehicle number from the request) · 'rejected' · undefined.
export type ActivationRequestDialogResult = { action: 'activate'; request: ActivationRequest } | { action: 'rejected' };

// One activation request from the tracking platform: what it sent, what did not match our records,
// and the admin's choice. Activating happens in the usual Activate dialog, which completes the request.
@Component({
  selector: 'app-activation-request-dialog',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="px-6 pt-6 pb-6 font-sans sm:px-8">
      <h2 class="text-[20px] font-semibold text-gray-800">Activation request</h2>
      <p class="mt-1 text-[14px] text-gray-500">From the tracking platform · the customer activated this device there</p>

      @if (loading()) {
        <div class="mt-5 space-y-2">
          <div class="h-4 w-2/3 animate-pulse rounded bg-gray-100"></div>
          <div class="h-4 w-1/2 animate-pulse rounded bg-gray-100"></div>
        </div>
      } @else if (loadError()) {
        <p class="mt-5 text-[14px] text-red-600">{{ loadError() }}</p>
      } @else if (request(); as r) {
        @if (r.problems.length) {
          <div class="mt-4 rounded-md bg-amber-50 px-4 py-3 text-[14px] text-amber-900" role="alert">
            <p class="font-medium">Check before activating:</p>
            <ul class="mt-1 list-disc pl-5">
              @for (p of r.problems; track p) {
                <li>{{ p }}</li>
              }
            </ul>
          </div>
        } @else {
          <p class="mt-4 rounded-md bg-green-50 px-4 py-3 text-[14px] text-green-800">Matches our records: IMEI on this order, same customer, order delivered.</p>
        }

        <dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
          <dt class="text-gray-500">IMEI</dt>
          <dd class="font-mono text-gray-800">{{ r.imei }}</dd>
          <dt class="text-gray-500">Order (platform)</dt>
          <dd class="text-gray-800">{{ r.order_ref || '—' }}@if (r.order_no && r.order_no !== r.order_ref) { <span class="text-gray-500"> · ours: {{ r.order_no }}</span> }</dd>
          <dt class="text-gray-500">Customer</dt>
          <dd class="text-gray-800">{{ r.customer_name || '—' }}@if (r.login_account) { <span class="font-mono text-[13px] text-gray-500"> · {{ r.login_account }}</span> }</dd>
          <dt class="text-gray-500">Vehicle</dt>
          <dd class="font-mono text-gray-800">{{ r.vehicle_number || 'Not sent' }}</dd>
          <dt class="text-gray-500">Activated there</dt>
          <dd class="text-gray-800">{{ r.platform_activated_at ? (r.platform_activated_at | date: 'd MMM y, h:mm a') : '—' }}</dd>
          <dt class="text-gray-500">Received</dt>
          <dd class="text-gray-800">{{ r.received_at | date: 'd MMM y, h:mm a' }}</dd>
          @if (r.status !== 'pending') {
            <dt class="text-gray-500">Status</dt>
            <dd class="text-gray-800">
              {{ r.status === 'activated' ? 'Activated' : 'Rejected' }}{{ r.reviewed_by_name ? ' by ' + r.reviewed_by_name : '' }}
              {{ r.reviewed_at ? '· ' + (r.reviewed_at | date: 'd MMM y') : '' }}
              @if (r.review_note) { <span class="block text-gray-500">{{ r.review_note }}</span> }
              @if (r.status === 'activated') {
                <span class="block text-[13px]" [class]="r.platform_confirm_error ? 'text-amber-700' : 'text-gray-500'">
                  Platform: {{ r.platform_confirmed_at ? 'told on ' + (r.platform_confirmed_at | date: 'd MMM, h:mm a') : r.platform_confirm_needed ? 'sending…' + (r.platform_confirm_error ? ' (last try failed)' : '') : 'not sent (turned off)' }}
                </span>
              }
            </dd>
          }
        </dl>

        @if (r.status === 'pending') {
          @if (rejecting()) {
            <label for="reject-reason" class="mt-5 mb-1.5 block text-[15px] text-gray-700">Why are you rejecting it?</label>
            <textarea
              id="reject-reason"
              [(ngModel)]="reason"
              rows="3"
              maxlength="500"
              placeholder="e.g. Wrong IMEI, customer contacted"
              class="w-full rounded-md border border-gray-300 px-3.5 py-2.5 text-[15px] outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15"
            ></textarea>
            @if (error()) {
              <p class="mt-1 text-[13px] text-red-600">{{ error() }}</p>
            }
            <div class="mt-5 flex justify-end gap-3">
              <button type="button" (click)="rejecting.set(false)" class="h-[42px] rounded-md px-4 text-[15px] font-medium text-gray-600 hover:bg-gray-100">Back</button>
              <button
                type="button"
                (click)="reject()"
                [disabled]="saving() || !reason.trim()"
                class="h-[42px] rounded-md bg-red-600 px-5 text-[15px] font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >{{ saving() ? 'Rejecting…' : 'Reject request' }}</button>
            </div>
          } @else {
            <div class="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" (click)="close()" class="h-[42px] rounded-md px-4 text-[15px] font-medium text-gray-600 hover:bg-gray-100">Close</button>
              <button type="button" (click)="rejecting.set(true)" class="h-[42px] rounded-md border border-red-300 px-4 text-[15px] font-medium text-red-600 hover:bg-red-50">Reject</button>
              @if (data.canActivate) {
                <button
                  type="button"
                  (click)="activate(r)"
                  class="h-[42px] rounded-md bg-gradient-to-r from-brand-600 to-brand-500 px-5 text-[15px] font-medium text-white hover:brightness-105"
                >Activate device</button>
              }
            </div>
          }
        } @else {
          <div class="mt-6 flex justify-end">
            <button type="button" (click)="close()" class="h-[42px] rounded-md px-4 text-[15px] font-medium text-gray-600 hover:bg-gray-100">Close</button>
          </div>
        }
      }
    </div>
  `,
})
export class ActivationRequestDialog {
  protected readonly data = inject<ActivationRequestDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<ActivationRequestDialog, ActivationRequestDialogResult>>(MatDialogRef);
  private readonly requests = inject(ActivationRequestService);
  private readonly toast = inject(ToastService);

  protected readonly formatIsoDate = formatIsoDate;
  protected readonly request = signal<ActivationRequest | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly rejecting = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected reason = '';

  constructor() {
    this.requests.getById(this.data.requestId).subscribe({
      next: (r) => {
        this.request.set(r);
        this.loading.set(false);
      },
      error: (err) => {
        this.loadError.set(getErrorMessage(err, 'Could not load this request'));
        this.loading.set(false);
      },
    });
  }

  protected activate(request: ActivationRequest): void {
    this.dialogRef.close({ action: 'activate', request });
  }

  protected reject(): void {
    const reason = this.reason.trim();
    if (!reason) return;
    this.saving.set(true);
    this.error.set(null);
    this.requests.reject(this.data.requestId, reason).subscribe({
      next: () => {
        this.toast.success('Request rejected');
        this.dialogRef.close({ action: 'rejected' });
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(getErrorMessage(err, 'Could not reject the request'));
      },
    });
  }

  protected close(): void {
    this.dialogRef.close();
  }
}
