import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { startWith } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { getErrorMessage, getFieldErrors } from '../../core/utils/http-error';
import { passwordProblem } from '../../core/utils/password-policy';
import { FIELD_BASE, fieldState } from '../../core/utils/ui';
import { PasswordField } from '../../shared/password-field/password-field';

// The signed-in admin: profile, role and own password change (signs out every session, this one included, and goes to the login page).
@Component({
  selector: 'app-account',
  imports: [DatePipe, ReactiveFormsModule, PasswordField],
  template: `
    <div class="grid max-w-5xl grid-cols-1 gap-5 lg:grid-cols-5">
      <section class="rounded-md bg-white px-6 py-5 shadow-[0_2px_8px_rgba(47,43,61,0.12)] lg:col-span-2">
        <h2 class="mb-4 text-[16px] font-semibold text-gray-800">My Account</h2>
        @if (auth.admin(); as a) {
          <dl class="space-y-3 text-[14px]">
            <div><dt class="text-gray-500">Name</dt><dd class="text-[15px] font-medium text-gray-800">{{ a.name }}</dd></div>
            <div><dt class="text-gray-500">Email</dt><dd class="break-all text-gray-800">{{ a.email }}</dd></div>
            <div>
              <dt class="text-gray-500">Role</dt>
              <dd><span class="rounded bg-brand-50 px-2 py-0.5 text-[13px] font-medium text-brand-600">{{ a.role.name }}</span></dd>
            </div>
            <div><dt class="text-gray-500">Last sign-in</dt><dd class="text-gray-800">{{ a.last_login_at ? (a.last_login_at | date: 'd MMM y, h:mm a') : '—' }}</dd></div>
            <div><dt class="text-gray-500">Password changed</dt><dd class="text-gray-800">{{ a.password_changed_at ? (a.password_changed_at | date: 'd MMM y, h:mm a') : 'Never' }}</dd></div>
          </dl>
          <p class="mt-4 text-[13px] text-gray-400">To change your name, email or role, ask a Super Admin.</p>
        }
      </section>

      <form [formGroup]="form" (ngSubmit)="submit()" class="rounded-md bg-white px-6 py-5 shadow-[0_2px_8px_rgba(47,43,61,0.12)] lg:col-span-3">
        <h2 class="text-[16px] font-semibold text-gray-800">Change password</h2>
        <p class="mb-4 text-[14px] text-gray-500">After the change you're signed out everywhere, including here, and need to sign in with the new password.</p>

        <app-password-field
          [control]="current"
          label="Current password"
          inputId="current-password"
          autocomplete="current-password"
          [showStrength]="false"
          [submitted]="submitted()"
          [serverError]="errors()['current_password'] ?? null"
        />
        <div class="mt-4">
          <app-password-field
            [control]="next"
            label="New password"
            inputId="new-password"
            [canGenerate]="true"
            [email]="auth.admin()?.email ?? ''"
            [name]="auth.admin()?.name ?? ''"
            [submitted]="submitted()"
            [serverError]="errors()['new_password'] ?? null"
          />
        </div>
        <label for="confirm-password" class="mt-4 mb-1.5 block text-[15px] text-gray-700">Confirm new password</label>
        <input
          id="confirm-password"
          type="password"
          autocomplete="new-password"
          [formControl]="confirm"
          class="h-[42px] px-3.5 font-mono"
          [class]="FIELD_BASE + ' ' + fieldState(mismatch())"
        />
        @if (mismatch()) {
          <p class="mt-1 text-[13px] text-red-600">Passwords don't match</p>
        }

        <div class="mt-6 flex justify-end">
          <button
            type="submit"
            [disabled]="saving()"
            class="h-[42px] rounded-md bg-gradient-to-r from-brand-600 to-brand-500 px-5 text-[15px] font-medium text-white transition hover:brightness-105 disabled:opacity-60"
          >
            {{ saving() ? 'Saving…' : 'Change Password' }}
          </button>
        </div>
      </form>
    </div>
  `,
})
export class Account {
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fieldState = fieldState;
  protected readonly current = new FormControl('', { nonNullable: true });
  protected readonly next = new FormControl('', { nonNullable: true });
  protected readonly confirm = new FormControl('', { nonNullable: true });
  // Binding [formGroup] is what makes (ngSubmit) fire; without it the browser submits and reloads the page.
  protected readonly form = new FormGroup({ current: this.current, next: this.next, confirm: this.confirm });
  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly errors = signal<Record<string, string>>({});
  private readonly confirmTouched = signal(false);
  private readonly nextValue = toSignal(this.next.valueChanges.pipe(startWith('')), { requireSync: true });
  private readonly confirmValue = toSignal(this.confirm.valueChanges.pipe(startWith('')), { requireSync: true });
  protected readonly mismatch = computed(() => this.confirmTouched() && this.confirmValue() !== this.nextValue());

  constructor() {
    this.auth.loadProfile().subscribe();
    this.current.valueChanges.subscribe(() => this.errors.update(({ current_password: _, ...rest }) => rest));
    this.next.valueChanges.subscribe(() => this.errors.update(({ new_password: _, ...rest }) => rest));
  }

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.confirmTouched.set(true);
    const admin = this.auth.admin();
    if (!this.current.value || passwordProblem(this.next.value, { email: admin?.email, name: admin?.name })) return;
    if (this.confirm.value !== this.next.value) return;
    this.saving.set(true);
    this.auth.changePassword({ current_password: this.current.value, new_password: this.next.value }).subscribe({
      next: () => {
        // Sign out here too, so the admin signs in again with the new password.
        this.toast.success('Password reset successfully. Please sign in with your new password.');
        this.auth.logout();
      },
      error: (err) => {
        this.saving.set(false);
        this.errors.set(getFieldErrors(err));
        this.toast.error(getErrorMessage(err, 'Could not change the password'));
      },
    });
  }
}
