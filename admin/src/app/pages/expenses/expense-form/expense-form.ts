import { Component, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import {
  EXPENSE_CATEGORY_LABEL,
  EXPENSE_FILE_TYPES,
  EXPENSE_LIMITS,
  EXPENSE_METHOD_LABEL,
  Expense,
  ExpenseCategory,
  ExpenseCurrency,
  ExpenseMethod,
  ExpensePaidFrom,
  ExpensePayload,
} from '../../../core/models/expense.model';
import { AuthService } from '../../../core/services/auth.service';
import { ExpenseService } from '../../../core/services/expense.service';
import { todayIso } from '../../../core/utils/date';
import { applyServerErrors, controlError } from '../../../core/utils/form-errors';
import { getErrorMessage, getFieldErrors } from '../../../core/utils/http-error';
import { TWO_DECIMALS, rawNumber } from '../../../core/utils/pricing';
import { FIELD_BASE, fieldState, fileSize } from '../../../core/utils/ui';

export interface ExpenseFormData {
  // null = new expense.
  expense: Expense | null;
}

const amount = (control: AbstractControl): ValidationErrors | null => {
  const raw = rawNumber(control.value);
  if (raw === '') return null;
  const n = Number(raw);
  if (!(n > 0) || n > EXPENSE_LIMITS.maxAmount) return { custom: 'Enter an amount more than 0' };
  return TWO_DECIMALS.test(raw) ? null : { custom: 'At most 2 decimal places' };
};

const notBlank = (control: AbstractControl): ValidationErrors | null => (control.value.trim() ? null : { required: true });

const notFuture = (control: AbstractControl): ValidationErrors | null =>
  control.value && control.value > todayIso() ? { custom: 'Date cannot be in the future' } : null;

const LABELS = {
  title: 'Paid for',
  amount: 'Amount',
  spent_on: 'Date',
  category: 'Category',
  method: 'Payment method',
  notes: 'Note',
} as const;

type Field = keyof typeof LABELS;

// Add / edit an expense. Closes with the saved Expense, or undefined when cancelled.
@Component({
  selector: 'app-expense-form',
  imports: [ReactiveFormsModule],
  templateUrl: './expense-form.html',
})
export class ExpenseForm {
  private readonly fb = inject(FormBuilder);
  private readonly expenseService = inject(ExpenseService);
  private readonly dialogRef = inject<MatDialogRef<ExpenseForm, Expense>>(MatDialogRef);
  private readonly isSuper = !!inject(AuthService).admin()?.is_super;
  protected readonly e = inject<ExpenseFormData>(MAT_DIALOG_DATA).expense;

  protected readonly isEdit = !!this.e;
  protected readonly limits = EXPENSE_LIMITS;
  protected readonly today = todayIso();
  protected readonly categories = Object.entries(EXPENSE_CATEGORY_LABEL);
  protected readonly methods = Object.entries(EXPENSE_METHOD_LABEL);

  protected readonly payers: { value: ExpensePaidFrom; label: string; hint: string }[] = [
    { value: 'personal', label: 'My own money', hint: 'Needs the bill and approval; you get it back' },
    { value: 'company', label: 'Trakway’s money', hint: 'Paid from the company; just note it' },
  ];
  protected readonly fileSize = fileSize;

  protected readonly form = this.fb.nonNullable.group({
    title: [this.e?.title ?? '', [notBlank, Validators.maxLength(EXPENSE_LIMITS.maxTitle)]],
    amount: [rawNumber(this.e?.amount), [Validators.required, amount]],
    currency: [(this.e?.currency ?? 'INR') as ExpenseCurrency],
    spent_on: [this.e?.spent_on ?? this.today, [Validators.required, notFuture]],
    category: [(this.e?.category ?? '') as ExpenseCategory | '', [Validators.required]],
    method: [(this.e?.method ?? '') as ExpenseMethod | '', [Validators.required]],
    // Staff usually claim their own spending; the Super Admin notes company costs.
    paid_from: [(this.e?.paid_from ?? (this.isSuper ? 'company' : 'personal')) as ExpensePaidFrom],
    notes: [this.e?.notes ?? '', [Validators.maxLength(EXPENSE_LIMITS.maxNotes)]],
  });

  // Bill: a newly picked file, or removal of the stored one.
  protected readonly newFile = signal<File | null>(null);
  protected readonly removeFile = signal(false);
  protected readonly fileError = signal<string | null>(null);

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected fieldError(field: Field): string | null {
    const control = this.form.controls[field];
    if (!control.touched || !control.errors) return null;
    return control.getError('custom') ?? controlError(control, LABELS[field]);
  }

  protected fieldClass(field: Field): string {
    return `${FIELD_BASE} ${fieldState(!!this.fieldError(field))}`;
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = ''; // so the same file can be picked again
    if (!file) return;
    if (!EXPENSE_FILE_TYPES.includes(file.type)) {
      this.fileError.set('Choose a PDF, JPG, PNG or WEBP file');
      return;
    }
    if (file.size > EXPENSE_LIMITS.maxFileMb * 1024 * 1024) {
      this.fileError.set(`The file must be ${EXPENSE_LIMITS.maxFileMb} MB or smaller`);
      return;
    }
    this.fileError.set(null);
    this.newFile.set(file);
    this.removeFile.set(false);
  }

  protected setPayer(value: ExpensePaidFrom): void {
    this.form.controls.paid_from.setValue(value);
    this.fileError.set(null);
  }

  protected close(): void {
    if (!this.saving()) this.dialogRef.close();
  }

  protected submit(): void {
    if (this.saving()) return;
    const v = this.form.getRawValue();
    const hasBill = !!this.newFile() || (!!this.e?.has_attachment && !this.removeFile());
    const billMissing = v.paid_from === 'personal' && !hasBill;
    this.fileError.set(billMissing ? 'Upload the bill to get the money back' : null);
    if (this.form.invalid || billMissing) {
      this.form.markAllAsTouched();
      return;
    }
    const payload: ExpensePayload = {
      title: v.title.trim(),
      amount: Number(rawNumber(v.amount)),
      currency: v.currency,
      spent_on: v.spent_on,
      category: v.category as ExpenseCategory,
      method: v.method as ExpenseMethod,
      notes: v.notes.trim() || null,
      paid_from: v.paid_from,
      remove_attachment: this.removeFile() && !this.newFile(),
    };

    this.saving.set(true);
    this.error.set(null);
    this.dialogRef.disableClose = true;
    const file = this.newFile();
    (this.e ? this.expenseService.update(this.e.id, payload, file) : this.expenseService.create(payload, file)).subscribe({
      next: (res) => this.dialogRef.close(res.data),
      error: (err) => {
        this.saving.set(false);
        this.dialogRef.disableClose = false;
        this.error.set(getErrorMessage(err, 'Could not save expense'));
        const fields = getFieldErrors(err);
        applyServerErrors(this.form, fields);
        if (fields['attachment']) this.fileError.set(fields['attachment']);
      },
    });
  }
}
