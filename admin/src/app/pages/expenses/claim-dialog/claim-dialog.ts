import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import {
  EXPENSE_LIMITS,
  EXPENSE_METHOD_LABEL,
  Expense,
  REIMBURSE_METHODS,
  ReimburseMethod,
  expenseAmount,
} from '../../../core/models/expense.model';
import { ExpenseService } from '../../../core/services/expense.service';
import { todayIso } from '../../../core/utils/date';
import { getErrorMessage, getFieldErrors } from '../../../core/utils/http-error';
import { FIELD_BASE, fieldState } from '../../../core/utils/ui';

export interface ClaimDialogData {
  expense: Expense;
  action: 'pay' | 'reject';
}

type Field = 'paid_on' | 'method' | 'reference' | 'reason';

// Super Admin: record the money given back to the person who paid, or reject the claim with a reason.
// Closes with the saved Expense, or undefined when cancelled.
@Component({
  selector: 'app-claim-dialog',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="px-6 py-6 font-sans">
      <h2 class="text-[18px] font-semibold text-gray-800">{{ isPay ? 'Settle' : 'Reject' }} {{ amount }}</h2>
      <p class="mt-1 text-[14px] text-gray-500">{{ e.title }} · {{ e.created_by_name ?? 'Deleted admin' }}</p>
      @if (isPay) {
        <p class="mt-3 rounded-md bg-brand-50 px-4 py-3 text-[14px] text-gray-700">
          Give the money by bank, UPI or hand first, then enter it here.
          @if (e.claim_status === 'pending') {
            This also approves the expense.
          }
        </p>
      }
      @if (error()) {
        <div class="mt-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-[14px] text-red-700" role="alert">{{ error() }}</div>
      }

      <div class="mt-5 space-y-5">
        @if (isPay) {
          <div class="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label for="claim-date" class="mb-2 block text-[15px] text-gray-700">Given on <span class="text-red-500">*</span></label>
              <input id="claim-date" type="date" formControlName="paid_on" [max]="today" class="h-[46px] px-4" [class]="fieldClass('paid_on')" />
              @if (errors()['paid_on']; as msg) {
                <p class="mt-1.5 text-[13px] text-red-600">{{ msg }}</p>
              }
            </div>
            <div>
              <label for="claim-method" class="mb-2 block text-[15px] text-gray-700">Given by <span class="text-red-500">*</span></label>
              <select id="claim-method" formControlName="method" class="h-[46px] px-4" [class]="fieldClass('method')">
                @for (m of methods; track m) {
                  <option [value]="m">{{ m === 'cash' ? 'Cash (by hand)' : METHOD_LABEL[m] }}</option>
                }
              </select>
              @if (errors()['method']; as msg) {
                <p class="mt-1.5 text-[13px] text-red-600">{{ msg }}</p>
              }
            </div>
          </div>
          <div>
            <label for="claim-reference" class="mb-2 block text-[15px] text-gray-700">
              Reference no <span class="text-[13px] text-gray-400">(optional)</span>
            </label>
            <input
              id="claim-reference"
              type="text"
              formControlName="reference"
              [maxlength]="limits.maxReference"
              autocomplete="off"
              placeholder="UPI / bank reference no"
              class="h-[46px] px-4"
              [class]="fieldClass('reference')"
            />
            @if (errors()['reference']; as msg) {
              <p class="mt-1.5 text-[13px] text-red-600">{{ msg }}</p>
            }
          </div>
        } @else {
          <div>
            <label for="claim-reason" class="mb-2 block text-[15px] text-gray-700">Reason <span class="text-red-500">*</span></label>
            <textarea
              id="claim-reason"
              formControlName="reason"
              rows="3"
              [maxlength]="limits.maxReason"
              placeholder="e.g. The bill is not clear, upload it again"
              class="px-4 py-3"
              [class]="fieldClass('reason')"
            ></textarea>
            @if (errors()['reason']; as msg) {
              <p class="mt-1.5 text-[13px] text-red-600">{{ msg }}</p>
            } @else {
              <p class="mt-1.5 text-[13px] text-gray-400">They see this, and can fix the expense and send it again.</p>
            }
          </div>
        }
      </div>

      <div class="mt-7 flex justify-end gap-3">
        <button
          type="button"
          (click)="ref.close()"
          [disabled]="saving()"
          class="h-[42px] rounded-md bg-gray-100 px-6 text-[15px] font-medium text-gray-600 transition hover:bg-gray-200 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          [disabled]="saving()"
          class="h-[42px] rounded-md px-6 text-[15px] font-medium text-white transition hover:brightness-105 disabled:opacity-70"
          [class]="isPay ? 'bg-gradient-to-r from-brand-600 to-brand-500' : 'bg-red-500'"
        >
          {{ saving() ? 'Saving…' : isPay ? 'Settle' : 'Reject' }}
        </button>
      </div>
    </form>
  `,
})
export class ClaimDialog {
  private readonly expenseService = inject(ExpenseService);
  private readonly data = inject<ClaimDialogData>(MAT_DIALOG_DATA);
  protected readonly ref = inject<MatDialogRef<ClaimDialog, Expense>>(MatDialogRef);

  protected readonly e = this.data.expense;
  protected readonly isPay = this.data.action === 'pay';
  protected readonly amount = expenseAmount(this.e.amount, this.e.currency);
  protected readonly methods = REIMBURSE_METHODS;
  protected readonly METHOD_LABEL = EXPENSE_METHOD_LABEL;
  protected readonly limits = EXPENSE_LIMITS;
  protected readonly today = todayIso();

  protected readonly form = inject(FormBuilder).nonNullable.group({
    paid_on: [this.today],
    method: ['upi' as ReimburseMethod],
    reference: [''],
    reason: [''],
  });

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly errors = signal<Partial<Record<Field, string>>>({});

  protected fieldClass(field: Field): string {
    return `${FIELD_BASE} ${fieldState(!!this.errors()[field])}`;
  }

  protected submit(): void {
    if (this.saving()) return;
    const v = this.form.getRawValue();
    const reference = v.reference.trim();
    const reason = v.reason.trim();

    const errors: Partial<Record<Field, string>> = {};
    if (this.isPay) {
      if (!v.paid_on) errors.paid_on = 'Date is required';
      else if (v.paid_on > this.today) errors.paid_on = 'Date cannot be in the future';
    } else if (!reason) {
      errors.reason = 'Enter the reason';
    }
    this.errors.set(errors);
    if (Object.keys(errors).length) return;

    const { id, amount, currency } = this.e;
    const request = this.isPay
      ? this.expenseService.reimburse(id, { amount, currency, paid_on: v.paid_on, method: v.method, reference: reference || null })
      : this.expenseService.reject(id, { amount, currency, reason });

    this.saving.set(true);
    this.error.set(null);
    this.ref.disableClose = true;
    request.subscribe({
      next: (res) => this.ref.close(res.data),
      error: (err) => {
        this.saving.set(false);
        this.ref.disableClose = false;
        this.error.set(getErrorMessage(err, 'Could not save'));
        this.errors.set(getFieldErrors(err));
      },
    });
  }
}
