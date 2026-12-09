import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { Pagination } from '../../../core/models/api.model';
import { AdminRole, AdminUser } from '../../../core/models/admin-user.model';
import { AdminUserService } from '../../../core/services/admin-user.service';
import { AuthService } from '../../../core/services/auth.service';
import { RoleService } from '../../../core/services/role.service';
import { ToastService } from '../../../core/services/toast.service';
import { getErrorMessage } from '../../../core/utils/http-error';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/confirm-dialog/confirm-dialog';
import { AdminUserDialog, AdminUserDialogData } from './admin-user-dialog';

// Admin panel accounts: add, edit, role, enable/disable, reset password, unlock, delete.
@Component({
  selector: 'app-admin-users',
  imports: [FormsModule, DatePipe, MatMenuModule, RouterLink],
  templateUrl: './admin-users.html',
})
export class AdminUsers implements OnInit {
  private readonly service = inject(AdminUserService);
  private readonly roleService = inject(RoleService);
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly search$ = new Subject<string>();

  protected readonly users = signal<AdminUser[]>([]);
  protected readonly roles = signal<AdminRole[]>([]);
  protected readonly pagination = signal<Pagination | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected search = '';
  protected roleId: number | '' = '';
  protected status: '' | 'active' | 'inactive' = '';
  protected page = 1;

  constructor() {
    this.search$.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => {
      this.page = 1;
      this.load();
    });
  }

  ngOnInit(): void {
    this.auth.loadProfile().subscribe();
    this.roleService.list().subscribe({ next: (roles) => this.roles.set(roles), error: () => {} });
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.service
      .list({ page: this.page, limit: 20, search: this.search.trim() || undefined, role_id: this.roleId || undefined, status: this.status || undefined })
      .subscribe({
        next: (res) => {
          this.users.set(res.data);
          this.pagination.set(res.pagination);
          this.loading.set(false);
        },
        error: (err) => {
          this.loading.set(false);
          this.error.set(getErrorMessage(err, 'Could not load admin users'));
        },
      });
  }

  protected onSearch(value: string): void {
    this.search$.next(value);
  }

  protected onFilter(): void {
    this.page = 1;
    this.load();
  }

  protected goTo(page: number): void {
    this.page = page;
    this.load();
  }

  protected isSelf(u: AdminUser): boolean {
    return u.id === this.auth.admin()?.id;
  }

  // Only Super Admins manage Super Admin accounts.
  protected canManage(u: AdminUser): boolean {
    return !u.role.is_system || !!this.auth.admin()?.is_super;
  }

  protected open(mode: AdminUserDialogData['mode'], user?: AdminUser): void {
    this.dialog
      .open<AdminUserDialog, AdminUserDialogData, AdminUser>(AdminUserDialog, {
        data: { mode, user, roles: this.roles(), selfId: this.auth.admin()?.id ?? 0 },
        width: '520px',
        autoFocus: mode === 'password' ? '#au-password' : '#au-name',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) this.load();
      });
  }

  protected setStatus(u: AdminUser, isActive: boolean): void {
    const go = () => {
      this.busyId.set(u.id);
      this.service.setStatus(u.id, isActive).subscribe({
        next: (res) => this.done(res.message),
        error: (err) => this.fail(err),
      });
    };
    if (isActive) return go();
    this.confirm(`Disable ${u.name}?`, `${u.email} is signed out at once and can't sign in until enabled again.`, 'Disable', go);
  }

  protected unlock(u: AdminUser): void {
    this.busyId.set(u.id);
    this.service.unlock(u.id).subscribe({ next: (res) => this.done(res.message), error: (err) => this.fail(err) });
  }

  protected remove(u: AdminUser): void {
    this.confirm(
      `Delete ${u.name}?`,
      `${u.email} is removed permanently and can't sign in. Records they created stay, without their name. Disabling the account is usually better.`,
      'Delete',
      () => {
        this.busyId.set(u.id);
        this.service.remove(u.id).subscribe({ next: (res) => this.done(res.message), error: (err) => this.fail(err) });
      },
    );
  }

  private confirm(title: string, message: string, confirmText: string, then: () => void): void {
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data: { title, message, confirmText }, width: '460px', autoFocus: false })
      .afterClosed()
      .subscribe((ok) => ok && then());
  }

  private done(message: string): void {
    this.busyId.set(null);
    this.toast.success(message);
    this.load();
  }

  private fail(err: unknown): void {
    this.busyId.set(null);
    this.toast.error(getErrorMessage(err, 'Could not update the account'));
  }
}
