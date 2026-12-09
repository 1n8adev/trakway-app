import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { AdminRole, PermissionModuleInfo } from '../../../core/models/admin-user.model';
import { AuthService } from '../../../core/services/auth.service';
import { RoleService } from '../../../core/services/role.service';
import { ToastService } from '../../../core/services/toast.service';
import { getErrorMessage } from '../../../core/utils/http-error';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/confirm-dialog/confirm-dialog';

// Roles list: who has which access. Super Admin is built in (full access).
@Component({
  selector: 'app-roles',
  imports: [RouterLink],
  template: `
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <p class="text-[14px] text-gray-500">A role decides which sections an admin sees and what they can do there. Changes apply immediately.</p>
      @if (auth.can('roles', 'create')) {
        <a routerLink="/settings/roles/new" class="flex h-[42px] items-center rounded-md bg-gradient-to-r from-brand-600 to-brand-500 px-5 text-[15px] font-medium text-white shadow-[0_2px_6px_rgba(231,95,0,0.35)] hover:brightness-105">+ Add Role</a>
      }
    </div>
    @if (loading() && !roles().length) {
      <div class="h-40 animate-pulse rounded-md bg-white shadow-[0_2px_8px_rgba(47,43,61,0.12)]"></div>
    } @else if (error()) {
      <div class="rounded-md bg-white px-6 py-14 text-center shadow-[0_2px_8px_rgba(47,43,61,0.12)]">
        <p class="text-red-600">{{ error() }}</p>
        <button type="button" class="mt-2 font-medium text-brand-500 hover:underline" (click)="load()">Try again</button>
      </div>
    } @else {
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        @for (r of roles(); track r.id) {
          <div class="flex flex-col rounded-md bg-white px-5 py-4 shadow-[0_2px_8px_rgba(47,43,61,0.12)]">
            <div class="flex items-start justify-between gap-2">
              <div>
                <h3 class="text-[16px] font-semibold text-gray-800">{{ r.name }}</h3>
                <p class="text-[13px] text-gray-500">{{ r.user_count }} {{ r.user_count === 1 ? 'user' : 'users' }}</p>
              </div>
              @if (r.is_system) {
                <span class="rounded bg-brand-100 px-2 py-0.5 text-[12px] font-medium text-brand-600">Built in</span>
              }
            </div>
            @if (r.description) { <p class="mt-2 text-[14px] text-gray-600">{{ r.description }}</p> }
            <p class="mt-2 text-[13px] text-gray-500">
              @if (r.is_system) { Full access to every section. } @else { {{ summary(r) }} }
            </p>
            <div class="mt-auto flex items-center gap-3 pt-4 text-[14px] font-medium">
              @if (!r.is_system) {
                <a [routerLink]="['/settings/roles', r.id]" class="text-brand-500 hover:underline">{{ auth.can('roles', 'edit') ? 'Edit permissions' : 'View permissions' }}</a>
                @if (auth.can('roles', 'delete')) {
                  <button type="button" (click)="remove(r)" class="text-red-500 hover:underline">Delete</button>
                }
              } @else {
                <span class="text-gray-400">Can't be changed</span>
              }
            </div>
          </div>
        }
      </div>
    }
  `,
})
export class Roles implements OnInit {
  private readonly roleService = inject(RoleService);
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  protected readonly roles = signal<AdminRole[]>([]);
  private readonly modules = signal<PermissionModuleInfo[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.auth.loadProfile().subscribe();
    this.roleService.modules().subscribe({ next: (m) => this.modules.set(m), error: () => {} });
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.roleService.list().subscribe({
      next: (roles) => {
        this.roles.set(roles);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(getErrorMessage(err, 'Could not load roles'));
      },
    });
  }

  // "Orders (view, edit), Products (view) +3 more"
  protected summary(r: AdminRole): string {
    const entries = Object.entries(r.permissions);
    if (!entries.length) return 'No access yet.';
    const label = (key: string) => this.modules().find((m) => m.key === key)?.label.split(' (')[0] ?? key;
    const parts = entries.map(([key, actions]) => `${label(key)} (${(actions ?? []).join(', ')})`);
    return parts.slice(0, 4).join(' · ') + (parts.length > 4 ? ` +${parts.length - 4} more` : '');
  }

  protected remove(r: AdminRole): void {
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
        data: { title: `Delete role "${r.name}"?`, message: r.user_count ? `${r.user_count} admin user(s) still have this role — move them first.` : 'This can\'t be undone.', confirmText: 'Delete' },
        width: '440px',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((ok) => {
        if (!ok) return;
        this.roleService.remove(r.id).subscribe({
          next: (res) => {
            this.toast.success(res.message);
            this.load();
          },
          error: (err) => this.toast.error(getErrorMessage(err, 'Could not delete the role')),
        });
      });
  }
}
