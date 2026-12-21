import { Component, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DEVICE_MODEL_LIMITS as LIMITS, DeviceModel, DeviceModelPayload } from '../../../core/models/device-model.model';
import { DeviceModelService } from '../../../core/services/device-model.service';
import { applyServerErrors, controlError } from '../../../core/utils/form-errors';
import { getErrorMessage, getFieldErrors } from '../../../core/utils/http-error';
import { FIELD_BASE, fieldState } from '../../../core/utils/ui';

export interface DeviceModelFormData {
  // null = new model.
  model: DeviceModel | null;
}

type Field = 'model_code' | 'display_name' | 'manufacturer' | 'protocol';

const notBlank = (control: AbstractControl): ValidationErrors | null => (control.value.trim() ? null : { required: true });

const code = (control: AbstractControl): ValidationErrors | null => {
  const value = control.value.trim();
  return !value || LIMITS.codePattern.test(value) ? null : { server: 'Only letters, numbers, _ - . and / (no spaces)' };
};

// Add / edit a device model. Closes with the saved DeviceModel, or undefined when cancelled.
@Component({
  selector: 'app-device-model-form',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="flex max-h-[90vh] flex-col font-sans">
      <h2 class="border-b border-gray-200 px-6 py-4 text-[18px] font-semibold text-gray-800">{{ m ? 'Edit Device Model' : 'Add Device Model' }}</h2>

      <div class="flex-1 overflow-y-auto px-6 py-6">
        @if (error()) {
          <div class="mb-5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-[14px] text-red-700" role="alert">{{ error() }}</div>
        }
        <div class="grid grid-cols-1 gap-5 sm:grid-cols-2">
          @for (f of fields; track f.key) {
            <div>
              <label [for]="f.id" class="mb-2 block text-[15px] text-gray-700">
                {{ f.label }}
                @if (f.required) {
                  <span class="text-red-500">*</span>
                } @else {
                  <span class="text-[13px] text-gray-400">(optional)</span>
                }
              </label>
              <input
                [id]="f.id"
                type="text"
                [formControlName]="f.key"
                [maxlength]="limits[f.key]"
                [placeholder]="f.placeholder"
                autocomplete="off"
                spellcheck="false"
                class="h-[46px] px-4"
                [class]="fieldClass(f.key)"
              />
              @if (fieldError(f.key); as msg) {
                <p class="mt-1.5 text-[13px] text-red-600">{{ msg }}</p>
              } @else if (f.key === 'model_code') {
                <p class="mt-1.5 text-[13px] text-gray-400">Same as on the tracking platform</p>
              }
            </div>
          }
          <div>
            <label for="model-status" class="mb-2 block text-[15px] text-gray-700">Status</label>
            <select id="model-status" formControlName="is_active" class="h-[46px] border-gray-300 px-4 focus:border-brand-600 focus:ring-brand-600/15" [class]="FIELD_BASE">
              <option [ngValue]="true">Active</option>
              <option [ngValue]="false">Inactive</option>
            </select>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-3 border-t border-gray-200 px-6 py-4">
        <button
          type="submit"
          [disabled]="saving()"
          class="h-[42px] rounded-md bg-gradient-to-r from-brand-600 to-brand-500 px-6 text-[15px] font-medium text-white shadow-[0_2px_6px_rgba(231,95,0,0.35)] transition hover:brightness-105 disabled:opacity-70"
        >
          {{ saving() ? 'Saving…' : m ? 'Save Changes' : 'Add Device Model' }}
        </button>
        <button
          type="button"
          (click)="ref.close()"
          [disabled]="saving()"
          class="h-[42px] rounded-md bg-red-50 px-6 text-[15px] font-medium text-red-500 transition hover:bg-red-100 disabled:opacity-50"
        >
          Discard
        </button>
      </div>
    </form>
  `,
})
export class DeviceModelForm {
  private readonly deviceModelService = inject(DeviceModelService);
  protected readonly ref = inject<MatDialogRef<DeviceModelForm, DeviceModel>>(MatDialogRef);
  protected readonly m = inject<DeviceModelFormData>(MAT_DIALOG_DATA).model;

  protected readonly limits = LIMITS;
  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fields: { key: Field; id: string; label: string; placeholder: string; required: boolean }[] = [
    { key: 'model_code', id: 'model-code', label: 'Model code', placeholder: 'e.g. A18', required: true },
    { key: 'display_name', id: 'model-name', label: 'Display name', placeholder: 'e.g. A18 (Fast-05)', required: true },
    { key: 'manufacturer', id: 'model-manufacturer', label: 'Manufacturer', placeholder: 'e.g. Generic', required: false },
    { key: 'protocol', id: 'model-protocol', label: 'Protocol', placeholder: 'e.g. a18', required: false },
  ];

  protected readonly form = inject(FormBuilder).nonNullable.group({
    model_code: [this.m?.model_code ?? '', [notBlank, Validators.maxLength(LIMITS.model_code), code]],
    display_name: [this.m?.display_name ?? '', [notBlank, Validators.maxLength(LIMITS.display_name)]],
    manufacturer: [this.m?.manufacturer ?? '', [Validators.maxLength(LIMITS.manufacturer)]],
    protocol: [this.m?.protocol ?? '', [Validators.maxLength(LIMITS.protocol)]],
    is_active: [this.m?.is_active ?? true],
  });

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected fieldError(field: Field): string | null {
    const control = this.form.controls[field];
    return control.touched ? controlError(control, this.fields.find((f) => f.key === field)?.label) : null;
  }

  protected fieldClass(field: Field): string {
    return `${FIELD_BASE} ${fieldState(!!this.fieldError(field))}`;
  }

  protected submit(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const payload: DeviceModelPayload = {
      model_code: v.model_code.trim(),
      display_name: v.display_name.trim(),
      manufacturer: v.manufacturer.trim() || null,
      protocol: v.protocol.trim() || null,
      is_active: v.is_active,
    };
    this.saving.set(true);
    this.error.set(null);
    this.ref.disableClose = true;
    (this.m ? this.deviceModelService.update(this.m.id, payload) : this.deviceModelService.create(payload)).subscribe({
      next: (res) => this.ref.close(res.data),
      error: (err) => {
        this.saving.set(false);
        this.ref.disableClose = false;
        this.error.set(getErrorMessage(err, 'Could not save the device model'));
        applyServerErrors(this.form, getFieldErrors(err));
      },
    });
  }
}
