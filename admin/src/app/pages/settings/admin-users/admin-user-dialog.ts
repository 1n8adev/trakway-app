import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Observable, startWith } from 'rxjs';
import { ApiResponse } from '../../../core/models/api.model';
import { AdminRole, AdminUser } from '../../../core/models/admin-user.model';
import { AdminUserService } from '../../../core/services/admin-user.service';
import { ToastService } from '../../../core/services/toast.service';
import { getErrorMessage, getFieldErrors } from '../../../core/utils/http-error';
import { passwordProblem } from '../../../core/utils/password-policy';
import { FIELD_BASE, fieldState } from '../../../core/utils/ui';
import { PasswordField } from '../../../shared/password-field/password-field';

export interface AdminUserDialogData {
  mode: 'create' | 'edit' | 'password';
  user?: AdminUser;
  roles: AdminRole[];
  // The signed-in admin (can't change their own role).
  selfId: number;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Create an admin, edit name / email / role, or set a new password. Calls the API and closes with the user.
@Component({
  selector: 'app-admin-user-dialog',
  imports: [ReactiveFormsModule, PasswordField],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="px-6 pt-6 pb-6 font-sans sm:px-8">
      <h2 class="text-[20px] font-semibold text-gray-800">{{ title }}</h2>
      @if (data.user && mode !== 'create') {
        <p class="mt-1 text-[14px] text-gray-500">{{ data.user.name }} · {{ data.user.email }}</p>
      }

      @if (mode !== 'password') {
        <label for="au-name" class="mt-5 mb-1.5 block text-[15px] text-gray-700">Full name</label>
        <input id="au-name" formControlName="name" maxlength="100" autocomplete="off" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!err('name'))" />
        @if (err('name'); as e) { <p class="mt-1 text-[13px] text-red-600">{{ e }}</p> }

        <label for="au-email" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Email (used to sign in)</label>
        <input id="au-email" type="email" formControlName="email" maxlength="255" autocomplete="off" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!err('email'))" />
        @if (err('email'); as e) { <p class="mt-1 text-[13px] text-red-600">{{ e }}</p> }

        <label for="au-role" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Role</label>
        <select id="au-role" formControlName="role_id" class="h-[42px] px-3" [class]="FIELD_BASE + ' ' + fieldState(!!err('role_id'))">
          <option [ngValue]="null" disabled>Select a role</option>
          @for (r of data.roles; track r.id) {
            <option [ngValue]="r.id">{{ r.name }}{{ r.is_system ? ' (full access)' : '' }}</option>
          }
        </select>
        @if (err('role_id'); as e) {
          <p class="mt-1 text-[13px] text-red-600">{{ e }}</p>
        } @else if (isSelf) {
          <p class="mt-1 text-[13px] text-gray-400">You can't change your own role.</p>
        }
      }

      @if (mode !== 'edit') {
        <div class="mt-4">
          <app-password-field
            [control]="form.controls.password"
            [label]="mode === 'password' ? 'New password' : 'Password'"
            inputId="au-password"
            [canGenerate]="true"
            [email]="emailValue()"
            [name]="nameValue()"
            [submitted]="submitted()"
            [serverError]="errors()['password'] ?? null"
          />
        </div>
        <p class="mt-3 rounded-md bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800">
          Share the password with the person privately (not by email or a group chat). They can change it from My Account after signing in.
          @if (mode === 'password') { Saving signs them out of every device. }
        </p>
      }

      @if (mode === 'create') {
        <label class="mt-4 flex items-center gap-2 text-[15px] text-gray-700">
          <input type="checkbox" formControlName="is_active" class="h-4 w-4 accent-brand-600" />
          Account is active (can sign in now)
        </label>
      }

      <div class="mt-6 flex flex-col-reverse justify-end gap-3 sm:flex-row">
        <button type="button" (click)="ref.close()" class="h-[42px] rounded-md bg-gray-100 px-5 text-[15px] font-medium text-gray-600 transition hover:bg-gray-200">Cancel</button>
        <button type="submit" [disabled]="saving()" class="h-[42px] rounded-md bg-gradient-to-r from-brand-600 to-brand-500 px-5 text-[15px] font-medium text-white transition hover:brightness-105 disabled:opacity-60">
          {{ saving() ? 'Saving…' : buttonText }}
        </button>
      </div>
    </form>
  `,
})
export class AdminUserDialog {
  protected readonly ref = inject<MatDialogRef<AdminUserDialog, AdminUser>>(MatDialogRef);
  protected readonly data = inject<AdminUserDialogData>(MAT_DIALOG_DATA);
  private readonly service = inject(AdminUserService);
  private readonly toast = inject(ToastService);

  protected readonly mode = this.data.mode;
  protected readonly title = { create: 'Add admin user', edit: 'Edit admin user', password: 'Set new password' }[this.mode];
  protected readonly buttonText = { create: 'Create User', edit: 'Save', password: 'Set Password' }[this.mode];
  protected readonly isSelf = this.data.user?.id === this.data.selfId;
  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fieldState = fieldState;

  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly errors = signal<Record<string, string>>({});

  protected readonly form = new FormGroup({
    name: new FormControl(this.data.user?.name ?? '', { nonNullable: true }),
    email: new FormControl(this.data.user?.email ?? '', { nonNullable: true }),
    role_id: new FormControl<number | null>(this.data.user?.role.id ?? null),
    password: new FormControl('', { nonNullable: true }),
    is_active: new FormControl(true, { nonNullable: true }),
  });

  protected readonly emailValue = toSignal(this.form.controls.email.valueChanges.pipe(startWith(this.form.controls.email.value)), { requireSync: true });
  protected readonly nameValue = toSignal(this.form.controls.name.valueChanges.pipe(startWith(this.form.controls.name.value)), { requireSync: true });

  constructor() {
    if (this.isSelf) this.form.controls.role_id.disable();
  }

  protected err(field: 'name' | 'email' | 'role_id'): string | null {
    if (this.errors()[field]) return this.errors()[field];
    if (!this.submitted()) return null;
    const v = this.form.getRawValue();
    if (field === 'name') return v.name.trim() ? null : 'Name is required';
    if (field === 'email') return EMAIL_REGEX.test(v.email.trim()) ? null : 'Enter a valid email';
    return v.role_id ? null : 'Select a role';
  }

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.errors.set({});
    const v = this.form.getRawValue();
    if (this.mode !== 'password' && (this.err('name') || this.err('email') || this.err('role_id'))) return;
    const target = this.mode === 'password' ? this.data.user! : { email: v.email.trim(), name: v.name.trim() };
    if (this.mode !== 'edit' && passwordProblem(v.password, target)) return;

    let request: Observable<ApiResponse<AdminUser>>;
    const profile = { name: v.name.trim(), email: v.email.trim().toLowerCase(), role_id: v.role_id! };
    if (this.mode === 'create') request = this.service.create({ ...profile, password: v.password, is_active: v.is_active });
    else if (this.mode === 'edit') request = this.service.update(this.data.user!.id, profile);
    else request = this.service.resetPassword(this.data.user!.id, v.password);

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
