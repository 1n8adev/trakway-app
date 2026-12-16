import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { startWith } from 'rxjs';
import { Device, VEHICLE_PATTERN, normalizeVehicle, planLabel } from '../../../core/models/device.model';
import { ApiResponse } from '../../../core/models/api.model';
import { DeviceService } from '../../../core/services/device.service';
import { ToastService } from '../../../core/services/toast.service';
import { formatIsoDate, todayIso } from '../../../core/utils/date';
import { getErrorMessage, getFieldErrors } from '../../../core/utils/http-error';
import { FIELD_BASE, fieldState } from '../../../core/utils/ui';
import { Observable } from 'rxjs';

export type DeviceDialogMode = 'activate' | 'edit' | 'renew' | 'deactivate' | 'reactivate';

export interface DeviceDialogData {
  device: Device;
  mode: DeviceDialogMode;
}

// 'YYYY-MM-DD' + n months (31 Jan + 1 → 28/29 Feb), same as the API.
function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, d));
  if (target.getUTCDate() !== d) target.setUTCDate(0);
  return target.toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const target = new Date(Date.parse(date));
  target.setUTCDate(target.getUTCDate() + days);
  return target.toISOString().slice(0, 10);
}

const TITLES: Record<DeviceDialogMode, string> = {
  activate: 'Activate device',
  edit: 'Edit device',
  renew: 'Renew plan',
  deactivate: 'Deactivate device',
  reactivate: 'Reactivate device',
};

// One dialog for every device action. Calls the API itself and closes with the updated device.
@Component({
  selector: 'app-device-dialog',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="px-6 pt-6 pb-6 font-sans sm:px-8">
      <h2 class="text-[20px] font-semibold text-gray-800">{{ title }}</h2>
      <p class="mt-1 text-[14px] text-gray-500">
        IMEI <span class="font-mono text-gray-700">{{ d.imei }}</span> · {{ d.product_name }}{{ d.variant_label ? ' · ' + d.variant_label : '' }}
      </p>
      <p class="text-[14px] text-gray-500">{{ d.order_no }} · {{ d.customer.name }}</p>
      <p class="text-[14px] text-gray-500">
        SIM <span class="font-mono text-gray-700">{{ d.sim_number || '—' }}</span>{{ d.sim_operator ? ' · ' + d.sim_operator : '' }} · {{ planLabel(d.plan_months) }} plan
        @if (d.sim_number) {
          <span class="block text-[13px]">SIM recharge: {{ d.sim_recharge_expires_on ? 'till ' + formatIsoDate(d.sim_recharge_expires_on) : 'not recharged yet' }}</span>
        }
      </p>
      @if (mode === 'activate' && !d.sim_number) {
        <p class="mt-3 rounded-md bg-amber-50 px-4 py-3 text-[14px] text-amber-800">
          This device has no SIM yet. Add its SIM number on the order's SIM Info tab first — activation needs it.
        </p>
      }

      @if (mode === 'activate' || mode === 'edit') {
        <label for="device-vehicle" class="mt-5 mb-1.5 block text-[15px] text-gray-700">Vehicle number</label>
        <input
          id="device-vehicle"
          formControlName="vehicle_number"
          placeholder="TN09AB1234"
          autocomplete="off"
          (blur)="tidyVehicle()"
          class="h-[42px] px-3.5 font-mono uppercase tracking-wide"
          [class]="FIELD_BASE + ' ' + fieldState(showError('vehicle_number'))"
        />
        @if (showError('vehicle_number')) {
          <p class="mt-1 text-[13px] text-red-600">{{ errors()['vehicle_number'] || 'Enter a valid vehicle number, e.g. TN09AB1234' }}</p>
        }

        <label for="device-date" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Activation date</label>
        <input
          id="device-date"
          type="date"
          formControlName="activated_on"
          [max]="today"
          class="h-[42px] px-3.5"
          [class]="FIELD_BASE + ' ' + fieldState(showError('activated_on'))"
        />
        @if (showError('activated_on')) {
          <p class="mt-1 text-[13px] text-red-600">{{ errors()['activated_on'] || 'Pick a date up to today' }}</p>
        }
      }

      @if (mode === 'renew') {
        <p class="mt-5 mb-1.5 text-[15px] text-gray-700">Renew for</p>
        <div class="flex gap-2" role="radiogroup" aria-label="Renewal length">
          @for (y of renewOptions; track y) {
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="renewMonths() === y"
              (click)="renewMonths.set(y)"
              class="h-[40px] rounded-md border px-4 text-[14px] font-medium transition"
              [class]="renewMonths() === y ? 'border-brand-500 bg-brand-50 text-brand-600' : 'border-gray-300 text-gray-600 hover:bg-gray-50'"
            >
              {{ planLabel(y) }}
            </button>
          }
        </div>
      }

      @if (mode === 'activate' || mode === 'edit' || mode === 'renew') {
        <div class="mt-4 rounded-md bg-brand-50 px-4 py-3 text-[14px] text-gray-700">
          @if (mode === 'renew') {
            Valid till <strong>{{ formatIsoDate(d.expires_on) }}</strong> → <strong class="text-brand-600">{{ formatIsoDate(newExpiry()) }}</strong>
            <span class="block text-[13px] text-gray-500">
              {{ (d.days_left ?? 0) >= 0 ? 'Added to the current expiry, so no days are lost.' : 'Already expired, so the new plan starts today.' }}
            </span>
          } @else if (newExpiry()) {
            {{ planLabel(d.plan_months) }} plan, valid till <strong class="text-brand-600">{{ formatIsoDate(newExpiry()) }}</strong>
          } @else {
            Pick the activation date to see the expiry.
          }
        </div>
      }

      @if (mode === 'edit') {
        <label for="device-notes" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Notes <span class="text-[13px] text-gray-400">(optional)</span></label>
        <textarea id="device-notes" formControlName="notes" rows="2" maxlength="500" class="px-4 py-3" [class]="FIELD_BASE + ' ' + fieldState(false)"></textarea>
      } @else {
        <label for="device-note" class="mt-4 mb-1.5 block text-[15px] text-gray-700">
          {{ mode === 'deactivate' ? 'Reason' : 'Note' }} <span class="text-[13px] text-gray-400">(optional, kept in history)</span>
        </label>
        <input
          id="device-note"
          formControlName="note"
          maxlength="500"
          [placeholder]="mode === 'renew' ? 'e.g. Paid ₹1,500 by UPI' : mode === 'deactivate' ? 'e.g. Renewal not paid' : ''"
          class="h-[42px] px-3.5"
          [class]="FIELD_BASE + ' ' + fieldState(false)"
        />
      }

      <div class="mt-6 flex flex-col-reverse justify-end gap-3 sm:flex-row">
        <button type="button" (click)="ref.close()" class="h-[42px] rounded-md bg-gray-100 px-5 text-[15px] font-medium text-gray-600 transition hover:bg-gray-200">
          Cancel
        </button>
        <button
          type="submit"
          [disabled]="saving()"
          class="h-[42px] rounded-md px-5 text-[15px] font-medium text-white transition disabled:opacity-60"
          [class]="mode === 'deactivate' ? 'bg-red-500 hover:bg-red-600' : 'bg-gradient-to-r from-brand-600 to-brand-500 hover:brightness-105'"
        >
          {{ saving() ? 'Saving…' : buttonText }}
        </button>
      </div>
    </form>
  `,
})
export class DeviceDialog {
  protected readonly ref = inject<MatDialogRef<DeviceDialog, Device>>(MatDialogRef);
  private readonly data = inject<DeviceDialogData>(MAT_DIALOG_DATA);
  private readonly deviceService = inject(DeviceService);
  private readonly toast = inject(ToastService);

  protected readonly d = this.data.device;
  protected readonly mode = this.data.mode;
  protected readonly title = TITLES[this.mode];
  // Renewal length (months); starts at the plan the device was bought with.
  protected readonly renewMonths = signal(this.data.device.plan_months || 12);
  protected readonly renewOptions = [...new Set([6, 12, 24, this.data.device.plan_months || 12])].sort((a, b) => a - b);
  protected readonly planLabel = planLabel;
  protected get buttonText(): string {
    if (this.mode === 'renew') return `Renew ${planLabel(this.renewMonths())}`;
    return { activate: 'Activate', edit: 'Save', deactivate: 'Deactivate', reactivate: 'Reactivate' }[this.mode];
  }
  protected readonly today = todayIso();
  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fieldState = fieldState;
  protected readonly formatIsoDate = formatIsoDate;

  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly errors = signal<Record<string, string>>({});

  private readonly needsVehicle = this.mode === 'activate' || this.mode === 'edit';
  protected readonly form = new FormGroup({
    vehicle_number: new FormControl(this.d.vehicle_number ?? '', {
      nonNullable: true,
      validators: this.needsVehicle ? [Validators.required] : [],
    }),
    activated_on: new FormControl(this.d.activated_on ?? (this.mode === 'activate' ? this.today : ''), {
      nonNullable: true,
      validators: this.needsVehicle ? [Validators.required] : [],
    }),
    notes: new FormControl(this.d.notes ?? '', { nonNullable: true }),
    note: new FormControl('', { nonNullable: true }),
  });

  private readonly activatedOn = toSignal(this.form.controls.activated_on.valueChanges.pipe(startWith(this.form.controls.activated_on.value)), {
    requireSync: true,
  });

  protected readonly newExpiry = computed(() => {
    if (this.mode === 'renew') {
      const running = (this.d.days_left ?? -1) >= 0 && this.d.expires_on;
      return addMonths(running ? this.d.expires_on! : this.today, this.renewMonths());
    }
    const date = this.activatedOn();
    if (!date) return null;
    // Editing keeps any renewals: the expiry moves by the same number of days as the activation date.
    if (this.mode === 'edit' && this.d.activated_on && this.d.expires_on) {
      return addDays(this.d.expires_on, Math.round((Date.parse(date) - Date.parse(this.d.activated_on)) / 86400000));
    }
    return addMonths(date, this.d.plan_months || 12);
  });

  protected tidyVehicle(): void {
    const control = this.form.controls.vehicle_number;
    control.setValue(normalizeVehicle(control.value));
  }

  private vehicleInvalid(): boolean {
    return !VEHICLE_PATTERN.test(normalizeVehicle(this.form.controls.vehicle_number.value));
  }

  protected showError(field: 'vehicle_number' | 'activated_on'): boolean {
    if (this.errors()[field]) return true;
    if (!this.submitted()) return false;
    if (field === 'vehicle_number') return this.vehicleInvalid();
    const date = this.form.controls.activated_on.value;
    return !date || date > this.today;
  }

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.errors.set({});
    if (this.needsVehicle && (this.showError('vehicle_number') || this.showError('activated_on'))) return;

    const v = this.form.getRawValue();
    const vehicle = normalizeVehicle(v.vehicle_number);
    const note = v.note.trim() || null;
    let request: Observable<ApiResponse<Device>>;
    switch (this.mode) {
      case 'activate':
        request = this.deviceService.activate(this.d.id, { vehicle_number: vehicle, activated_on: v.activated_on, note });
        break;
      case 'edit':
        request = this.deviceService.update(this.d.id, { vehicle_number: vehicle, activated_on: v.activated_on, notes: v.notes.trim() || null });
        break;
      case 'renew':
        request = this.deviceService.renew(this.d.id, this.renewMonths(), note);
        break;
      default:
        request = this.deviceService.setStatus(this.d.id, this.mode === 'reactivate', note);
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
