import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { ApiResponse } from '../../../core/models/api.model';
import { Order, REFUND_METHOD_LABEL, RefundMethod } from '../../../core/models/order.model';
import { OrderService } from '../../../core/services/order.service';
import { ToastService } from '../../../core/services/toast.service';
import { todayIso } from '../../../core/utils/date';
import { getErrorMessage, getFieldErrors } from '../../../core/utils/http-error';
import { rupees } from '../../../core/utils/pricing';
import { FIELD_BASE, fieldState } from '../../../core/utils/ui';

export type ReturnDialogMode = 'start' | 'reject' | 'refund';

export interface ReturnDialogData {
  order: Order;
  mode: ReturnDialogMode;
}

const METHODS = Object.keys(REFUND_METHOD_LABEL) as RefundMethod[];

// Start a return (admin), reject a return request, or record a manual refund. Calls the API and closes with the order.
@Component({
  selector: 'app-return-dialog',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="px-6 pt-6 pb-6 font-sans sm:px-8">
      <h2 class="text-[20px] font-semibold text-gray-800">{{ title }}</h2>
      <p class="mt-1 text-[14px] text-gray-500">{{ o.order_no }} · {{ o.customer.name }} · {{ rupees(o.total) }}</p>

      @if (mode === 'refund') {
        <p class="mt-3 rounded-md bg-brand-50 px-4 py-3 text-[14px] text-gray-700">
          Send the money to the customer first (bank / UPI / cash), then record it here. The customer sees it on their order page.
        </p>
        <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="refund-amount" class="mb-1.5 block text-[15px] text-gray-700">Amount (₹)</label>
            <input id="refund-amount" type="number" step="0.01" min="0" formControlName="amount" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!errors()['amount'])" />
            @if (errors()['amount']; as e) { <p class="mt-1 text-[13px] text-red-600">{{ e }}</p> }
          </div>
          <div>
            <label for="refund-date" class="mb-1.5 block text-[15px] text-gray-700">Refunded on</label>
            <input id="refund-date" type="date" formControlName="refunded_on" [max]="today" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!errors()['refunded_on'])" />
            @if (errors()['refunded_on']; as e) { <p class="mt-1 text-[13px] text-red-600">{{ e }}</p> }
          </div>
          <div>
            <label for="refund-method" class="mb-1.5 block text-[15px] text-gray-700">Method</label>
            <select id="refund-method" formControlName="method" class="h-[42px] px-3" [class]="FIELD_BASE + ' ' + fieldState(!!errors()['method'])">
              @for (m of methods; track m) {
                <option [value]="m">{{ METHOD_LABEL[m] }}</option>
              }
            </select>
          </div>
          <div>
            <label for="refund-ref" class="mb-1.5 block text-[15px] text-gray-700">
              UTR / reference @if (form.controls.method.value === 'cash') { <span class="text-[13px] text-gray-400">(optional)</span> }
            </label>
            <input id="refund-ref" formControlName="reference" maxlength="100" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!errors()['reference'])" />
            @if (errors()['reference']; as e) { <p class="mt-1 text-[13px] text-red-600">{{ e }}</p> }
          </div>
        </div>
        <label for="refund-note" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Note <span class="text-[13px] text-gray-400">(optional, internal)</span></label>
        <input id="refund-note" formControlName="note" maxlength="500" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(false)" />
      } @else {
        @if (mode === 'start') {
          <p class="mt-3 text-[14px] text-gray-600">
            Use this when the customer contacts you directly. Once the device is back with you, mark it received — its IMEI is then freed for another order.
          </p>
        }
        <label for="return-reason" class="mt-4 mb-1.5 block text-[15px] text-gray-700">
          {{ mode === 'start' ? 'Why is the customer returning it?' : 'Reason for rejecting' }}
          @if (mode === 'reject') { <span class="text-[13px] text-gray-400">(shown to the customer)</span> }
        </label>
        <textarea id="return-reason" formControlName="reason" rows="3" [maxlength]="mode === 'start' ? 500 : 255" class="px-4 py-3" [class]="FIELD_BASE + ' ' + fieldState(!!errors()['reason'])"></textarea>
        @if (errors()['reason']; as e) { <p class="mt-1 text-[13px] text-red-600">{{ e }}</p> }
      }

      <div class="mt-6 flex flex-col-reverse justify-end gap-3 sm:flex-row">
        <button type="button" (click)="ref.close()" class="h-[42px] rounded-md bg-gray-100 px-5 text-[15px] font-medium text-gray-600 transition hover:bg-gray-200">Cancel</button>
        <button
          type="submit"
          [disabled]="saving()"
          class="h-[42px] rounded-md px-5 text-[15px] font-medium text-white transition disabled:opacity-60"
          [class]="mode === 'reject' ? 'bg-red-500 hover:bg-red-600' : 'bg-gradient-to-r from-brand-600 to-brand-500 hover:brightness-105'"
        >
          {{ saving() ? 'Saving…' : buttonText }}
        </button>
      </div>
    </form>
  `,
})
export class ReturnDialog {
  protected readonly ref = inject<MatDialogRef<ReturnDialog, Order>>(MatDialogRef);
  private readonly data = inject<ReturnDialogData>(MAT_DIALOG_DATA);
  private readonly orderService = inject(OrderService);
  private readonly toast = inject(ToastService);

  protected readonly o = this.data.order;
  protected readonly mode = this.data.mode;
  protected readonly title = { start: 'Start a return', reject: 'Reject return request', refund: 'Record refund' }[this.mode];
  protected readonly buttonText = { start: 'Start Return', reject: 'Reject Return', refund: 'Record Refund' }[this.mode];
  protected readonly methods = METHODS;
  protected readonly METHOD_LABEL = REFUND_METHOD_LABEL;
  protected readonly today = todayIso();
  protected readonly rupees = rupees;
  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fieldState = fieldState;

  protected readonly saving = signal(false);
  protected readonly errors = signal<Record<string, string>>({});

  protected readonly form = new FormGroup({
    reason: new FormControl('', { nonNullable: true }),
    amount: new FormControl<number | null>(this.o.total),
    refunded_on: new FormControl(this.today, { nonNullable: true }),
    method: new FormControl<RefundMethod>(this.o.payment_method === 'razorpay' ? 'upi' : 'bank_transfer', { nonNullable: true }),
    reference: new FormControl('', { nonNullable: true }),
    note: new FormControl('', { nonNullable: true }),
  });

  protected submit(): void {
    if (this.saving()) return;
    const v = this.form.getRawValue();
    const errors: Record<string, string> = {};
    if (this.mode !== 'refund' && !v.reason.trim()) errors['reason'] = 'Please enter a reason';
    if (this.mode === 'refund') {
      if (!v.amount || v.amount <= 0) errors['amount'] = 'Enter the refunded amount';
      else if (v.amount > this.o.total) errors['amount'] = `At most ${rupees(this.o.total)}`;
      if (v.method !== 'cash' && !v.reference.trim()) errors['reference'] = 'Enter the UTR / reference number';
      if (!v.refunded_on) errors['refunded_on'] = 'Pick the refund date';
    }
    this.errors.set(errors);
    if (Object.keys(errors).length) return;

    let request: Observable<ApiResponse<Order>>;
    if (this.mode === 'start') request = this.orderService.startReturn(this.o.id, v.reason.trim());
    else if (this.mode === 'reject') request = this.orderService.rejectReturn(this.o.id, v.reason.trim());
    else {
      request = this.orderService.recordRefund(this.o.id, {
        amount: Number(v.amount),
        method: v.method,
        reference: v.reference.trim() || null,
        refunded_on: v.refunded_on,
        note: v.note.trim() || null,
      });
    }
    this.saving.set(true);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        this.toast.success(res.message);
        this.ref.close(res.data);
      },
      error: (err) => {
        this.saving.set(false);
        this.errors.set(getFieldErrors(err));
        this.toast.error(getErrorMessage(err, 'Could not save'));
      },
    });
  }
}
