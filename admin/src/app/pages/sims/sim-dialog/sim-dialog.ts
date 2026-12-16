import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Observable, startWith } from 'rxjs';
import { ApiResponse } from '../../../core/models/api.model';
import { normalizeSim, planLabel } from '../../../core/models/device.model';
import { Sim } from '../../../core/models/sim.model';
import { SimService } from '../../../core/services/sim.service';
import { ToastService } from '../../../core/services/toast.service';
import { formatIsoDate, todayIso } from '../../../core/utils/date';
import { getErrorMessage, getFieldErrors } from '../../../core/utils/http-error';
import { FIELD_BASE, fieldState } from '../../../core/utils/ui';

export type SimDialogMode = 'add' | 'edit' | 'recharge' | 'block' | 'unblock';

export interface SimDialogData {
  mode: SimDialogMode;
  // edit / block / unblock: one SIM. recharge: one or many.
  sims?: Sim[];
  operators?: string[];
}

const RECHARGE_MONTHS = [1, 3, 6, 12, 24, 36, 60];

// 'YYYY-MM-DD' + n months, same as the API.
function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, d));
  if (target.getUTCDate() !== d) target.setUTCDate(0);
  return target.toISOString().slice(0, 10);
}

// Splits pasted / scanned text into numbers (one per line, or separated by spaces, commas or semicolons).
const splitList = (text: string): string[] => text.split(/[\s,;]+/).map(normalizeSim).filter(Boolean);

// One dialog for every SIM action. Calls the API itself and closes with true when something changed.
@Component({
  selector: 'app-sim-dialog',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="max-h-[85vh] overflow-y-auto px-6 pt-6 pb-6 font-sans sm:px-8">
      <h2 class="text-[20px] font-semibold text-gray-800">{{ title }}</h2>
      @if (mode === 'recharge') {
        <p class="mt-1 text-[14px] text-gray-500">
          @if (sims.length === 1) {
            SIM <span class="font-mono text-gray-700">{{ sims[0].sim_number }}</span> · {{ sims[0].operator }} ·
            {{ sims[0].recharge_expires_on ? 'valid till ' + formatIsoDate(sims[0].recharge_expires_on) : 'not recharged yet' }}
          } @else {
            {{ sims.length }} SIMs selected
          }
        </p>
      } @else if (sims.length === 1) {
        <p class="mt-1 text-[14px] text-gray-500">SIM <span class="font-mono text-gray-700">{{ sims[0].sim_number }}</span> · {{ sims[0].operator }}</p>
      }

      @if (mode === 'add') {
        <label for="sim-numbers" class="mt-5 mb-1.5 flex justify-between text-[15px] text-gray-700">
          <span>SIM numbers (ICCID)</span>
          <span class="text-[13px] text-gray-400">{{ simList().length }} entered</span>
        </label>
        <textarea
          id="sim-numbers"
          formControlName="sim_numbers"
          rows="6"
          placeholder="Paste or scan, one per line (19–20 digits)"
          class="px-4 py-3 font-mono text-[14px]"
          [class]="FIELD_BASE + ' ' + fieldState(!!listError())"
        ></textarea>
        @if (listError(); as e) {
          <p class="mt-1 text-[13px] text-red-600">{{ e }}</p>
        }

        <label for="sim-mobiles" class="mt-4 mb-1.5 block text-[15px] text-gray-700">
          Mobile numbers <span class="text-[13px] text-gray-400">(optional, same order as the SIMs)</span>
        </label>
        <textarea id="sim-mobiles" formControlName="mobile_numbers" rows="3" placeholder="One per line" class="px-4 py-3 font-mono text-[14px]" [class]="FIELD_BASE + ' ' + fieldState(!!errorFor('mobile_numbers'))"></textarea>
        @if (errorFor('mobile_numbers'); as e) {
          <p class="mt-1 text-[13px] text-red-600">{{ e }}</p>
        }
      }

      @if (mode === 'edit') {
        <label for="sim-number" class="mt-5 mb-1.5 block text-[15px] text-gray-700">SIM number (ICCID)</label>
        <input id="sim-number" formControlName="sim_number" maxlength="24" class="h-[42px] px-3.5 font-mono" [class]="FIELD_BASE + ' ' + fieldState(!!errorFor('sim_number'))" />
        @if (errorFor('sim_number'); as e) {
          <p class="mt-1 text-[13px] text-red-600">{{ e }}</p>
        } @else if (sims[0].device_id || sims[0].status === 'in_use') {
          <p class="mt-1 text-[13px] text-gray-400">Locked once the SIM has been in a device.</p>
        }
        <label for="sim-mobile" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Mobile number <span class="text-[13px] text-gray-400">(optional)</span></label>
        <input id="sim-mobile" formControlName="mobile_number" inputmode="numeric" maxlength="14" class="h-[42px] px-3.5 font-mono" [class]="FIELD_BASE + ' ' + fieldState(!!errorFor('mobile_number'))" />
        @if (errorFor('mobile_number'); as e) {
          <p class="mt-1 text-[13px] text-red-600">{{ e }}</p>
        }
      }

      @if (mode === 'add' || mode === 'edit') {
        <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="sim-operator" class="mb-1.5 block text-[15px] text-gray-700">Operator</label>
            <input id="sim-operator" formControlName="operator" list="sim-operators" maxlength="30" placeholder="e.g. Airtel" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!errorFor('operator'))" />
            <datalist id="sim-operators">
              @for (op of operators; track op) {
                <option [value]="op"></option>
              }
            </datalist>
            @if (errorFor('operator'); as e) {
              <p class="mt-1 text-[13px] text-red-600">{{ e }}</p>
            }
          </div>
          <div>
            <label for="sim-purchased" class="mb-1.5 block text-[15px] text-gray-700">Purchased on <span class="text-[13px] text-gray-400">(optional)</span></label>
            <input id="sim-purchased" type="date" formControlName="purchased_on" [max]="today" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(false)" />
          </div>
          <div>
            <label for="sim-batch" class="mb-1.5 block text-[15px] text-gray-700">Batch / bill no <span class="text-[13px] text-gray-400">(optional)</span></label>
            <input id="sim-batch" formControlName="batch" maxlength="60" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!errorFor('batch'))" />
          </div>
          @if (mode === 'add') {
            <div>
              <label for="sim-valid" class="mb-1.5 block text-[15px] text-gray-700">Recharge valid till <span class="text-[13px] text-gray-400">(if it came recharged)</span></label>
              <input id="sim-valid" type="date" formControlName="recharge_expires_on" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(false)" />
            </div>
          }
        </div>
        <label for="sim-notes" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Notes <span class="text-[13px] text-gray-400">(optional)</span></label>
        <textarea id="sim-notes" formControlName="notes" rows="2" maxlength="500" class="px-4 py-3" [class]="FIELD_BASE + ' ' + fieldState(false)"></textarea>
      }

      @if (mode === 'recharge') {
        <p class="mt-5 mb-1.5 text-[15px] text-gray-700">Recharge for</p>
        <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Recharge length">
          @for (m of rechargeMonths; track m) {
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="months() === m"
              (click)="months.set(m)"
              class="h-[38px] rounded-md border px-3.5 text-[14px] font-medium transition"
              [class]="months() === m ? 'border-brand-500 bg-brand-50 text-brand-600' : 'border-gray-300 text-gray-600 hover:bg-gray-50'"
            >
              {{ planLabel(m) }}
            </button>
          }
        </div>
        <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="sim-recharged-on" class="mb-1.5 block text-[15px] text-gray-700">Recharged on</label>
            <input id="sim-recharged-on" type="date" formControlName="recharged_on" [max]="today" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!errorFor('recharged_on'))" />
          </div>
          <div>
            <label for="sim-amount" class="mb-1.5 block text-[15px] text-gray-700">Amount {{ sims.length > 1 ? 'per SIM' : '' }} (₹) <span class="text-[13px] text-gray-400">(optional)</span></label>
            <input id="sim-amount" type="number" min="0" step="0.01" formControlName="amount" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!errorFor('amount'))" />
          </div>
        </div>
        <label for="sim-reference" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Reference <span class="text-[13px] text-gray-400">(optional, e.g. operator invoice / UTR)</span></label>
        <input id="sim-reference" formControlName="reference" maxlength="100" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(false)" />
        <div class="mt-4 rounded-md bg-brand-50 px-4 py-3 text-[14px] text-gray-700">
          @if (sims.length === 1) {
            Valid till <strong class="text-brand-600">{{ formatIsoDate(newExpiry()) }}</strong>
            <span class="block text-[13px] text-gray-500">Added to the current validity while it is still running, so no days are lost.</span>
          } @else {
            Each SIM gets {{ planLabel(months()) }} added to its own validity (or from the recharge date if it has run out).
          }
        </div>
      }

      @if (mode === 'recharge' || mode === 'block' || mode === 'unblock') {
        <label for="sim-note" class="mt-4 mb-1.5 block text-[15px] text-gray-700">
          {{ mode === 'block' ? 'Reason' : 'Note' }} <span class="text-[13px] text-gray-400">(optional)</span>
        </label>
        <input
          id="sim-note"
          formControlName="note"
          maxlength="255"
          [placeholder]="mode === 'block' ? 'e.g. Damaged, lost, deactivated by operator' : ''"
          class="h-[42px] px-3.5"
          [class]="FIELD_BASE + ' ' + fieldState(false)"
        />
      }

      <div class="mt-6 flex flex-col-reverse justify-end gap-3 sm:flex-row">
        <button type="button" (click)="ref.close()" class="h-[42px] rounded-md bg-gray-100 px-5 text-[15px] font-medium text-gray-600 transition hover:bg-gray-200">Cancel</button>
        <button
          type="submit"
          [disabled]="saving()"
          class="h-[42px] rounded-md px-5 text-[15px] font-medium text-white transition disabled:opacity-60"
          [class]="mode === 'block' ? 'bg-red-500 hover:bg-red-600' : 'bg-gradient-to-r from-brand-600 to-brand-500 hover:brightness-105'"
        >
          {{ saving() ? 'Saving…' : buttonText() }}
        </button>
      </div>
    </form>
  `,
})
export class SimDialog {
  protected readonly ref = inject<MatDialogRef<SimDialog, boolean>>(MatDialogRef);
  private readonly data = inject<SimDialogData>(MAT_DIALOG_DATA);
  private readonly simService = inject(SimService);
  private readonly toast = inject(ToastService);

  protected readonly mode = this.data.mode;
  protected readonly sims = this.data.sims ?? [];
  protected readonly operators = this.data.operators ?? [];
  protected readonly title = { add: 'Add SIMs', edit: 'Edit SIM', recharge: 'Recharge', block: 'Block SIM', unblock: 'Unblock SIM' }[this.mode];
  protected readonly rechargeMonths = RECHARGE_MONTHS;
  protected readonly today = todayIso();
  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fieldState = fieldState;
  protected readonly formatIsoDate = formatIsoDate;
  protected readonly planLabel = planLabel;

  protected readonly saving = signal(false);
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly months = signal(12);

  private readonly first = this.sims[0];
  protected readonly form = new FormGroup({
    sim_numbers: new FormControl('', { nonNullable: true }),
    mobile_numbers: new FormControl('', { nonNullable: true }),
    sim_number: new FormControl(this.first?.sim_number ?? '', { nonNullable: true }),
    mobile_number: new FormControl(this.first?.mobile_number ?? '', { nonNullable: true }),
    operator: new FormControl(this.first?.operator ?? this.operators[0] ?? '', { nonNullable: true }),
    purchased_on: new FormControl(this.first?.purchased_on ?? (this.mode === 'add' ? this.today : ''), { nonNullable: true }),
    batch: new FormControl(this.first?.batch ?? '', { nonNullable: true }),
    recharge_expires_on: new FormControl('', { nonNullable: true }),
    notes: new FormControl(this.first?.notes ?? '', { nonNullable: true }),
    recharged_on: new FormControl(this.today, { nonNullable: true }),
    amount: new FormControl<number | null>(null),
    reference: new FormControl('', { nonNullable: true }),
    note: new FormControl('', { nonNullable: true }),
  });

  private readonly listText = toSignal(this.form.controls.sim_numbers.valueChanges.pipe(startWith('')), { requireSync: true });
  private readonly rechargedOn = toSignal(this.form.controls.recharged_on.valueChanges.pipe(startWith(this.today)), { requireSync: true });
  protected readonly simList = computed(() => splitList(this.listText()));

  // Client-side check of the pasted list (the API checks again, including numbers already in the list).
  private readonly localListError = computed(() => {
    const list = this.simList();
    const bad = list.findIndex((s) => s.length < 19 || s.length > 20);
    if (bad >= 0) return `Line ${bad + 1}: "${list[bad]}" is not 19–20 digits`;
    const seen = new Set<string>();
    for (const [i, s] of list.entries()) {
      if (seen.has(s)) return `Line ${i + 1}: ${s} is entered twice`;
      seen.add(s);
    }
    return null;
  });
  private readonly submitted = signal(false);
  protected readonly listError = computed(() => {
    const errors = this.errors();
    if (errors['sim_numbers']) return errors['sim_numbers'];
    const line = Object.entries(errors).find(([k]) => k.startsWith('sim_numbers.'));
    if (line) {
      const index = Number(line[0].split('.')[1]);
      return `Line ${index + 1} (${this.simList()[index] ?? ''}): ${line[1]}`;
    }
    if (!this.submitted()) return this.simList().length ? this.localListError() : null;
    return this.simList().length ? this.localListError() : 'Enter at least one SIM number';
  });

  protected readonly newExpiry = computed(() => {
    const date = this.rechargedOn() || this.today;
    const current = this.first?.recharge_expires_on;
    return addMonths(current && current >= date ? current : date, this.months());
  });

  protected buttonText(): string {
    switch (this.mode) {
      case 'add':
        return `Add ${this.simList().length || ''} SIM${this.simList().length === 1 ? '' : 's'}`.replace('  ', ' ');
      case 'edit':
        return 'Save';
      case 'recharge':
        return `Recharge ${this.sims.length > 1 ? this.sims.length + ' SIMs' : ''} for ${planLabel(this.months())}`.replace('  ', ' ');
      case 'block':
        return 'Block SIM';
      default:
        return 'Unblock SIM';
    }
  }

  protected errorFor(field: string): string | null {
    const errors = this.errors();
    if (errors[field]) return errors[field];
    const nested = Object.entries(errors).find(([k]) => k.startsWith(`${field}.`));
    return nested ? `Line ${Number(nested[0].split('.')[1]) + 1}: ${nested[1]}` : null;
  }

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.errors.set({});
    const v = this.form.getRawValue();
    const orNull = (s: string) => s.trim() || null;
    let request: Observable<ApiResponse<unknown>>;
    switch (this.mode) {
      case 'add': {
        if (!this.simList().length || this.localListError()) return;
        if (!v.operator.trim()) {
          this.errors.set({ operator: 'Operator is required' });
          return;
        }
        const mobiles = v.mobile_numbers.split(/[\s,;]+/).filter(Boolean);
        request = this.simService.create({
          sim_numbers: this.simList(),
          ...(mobiles.length && { mobile_numbers: mobiles }),
          operator: v.operator.trim(),
          purchased_on: orNull(v.purchased_on),
          batch: orNull(v.batch),
          recharge_expires_on: orNull(v.recharge_expires_on),
          notes: orNull(v.notes),
        });
        break;
      }
      case 'edit':
        request = this.simService.update(this.first.id, {
          sim_number: normalizeSim(v.sim_number),
          mobile_number: orNull(v.mobile_number),
          operator: v.operator.trim(),
          purchased_on: orNull(v.purchased_on),
          batch: orNull(v.batch),
          notes: orNull(v.notes),
        });
        break;
      case 'recharge': {
        const payload = {
          months: this.months(),
          recharged_on: v.recharged_on || null,
          amount: v.amount === null || (v.amount as unknown) === '' ? null : Number(v.amount),
          reference: orNull(v.reference),
          note: orNull(v.note),
        };
        request = this.sims.length === 1
          ? this.simService.recharge(this.first.id, payload)
          : this.simService.rechargeMany(this.sims.map((s) => s.id), payload);
        break;
      }
      default:
        request = this.simService.setBlocked(this.first.id, this.mode === 'block', orNull(v.note));
    }
    this.saving.set(true);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        this.toast.success(res.message);
        this.ref.close(true);
      },
      error: (err) => {
        this.saving.set(false);
        this.errors.set(getFieldErrors(err));
        this.toast.error(getErrorMessage(err, 'Could not save'));
      },
    });
  }
}
