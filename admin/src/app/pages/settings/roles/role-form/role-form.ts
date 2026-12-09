import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { toObservable, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { PermissionAction, PermissionMap, PermissionModule } from '../../../../core/models/auth.model';
import { AdminRole, PermissionModuleInfo } from '../../../../core/models/admin-user.model';
import { AuthService } from '../../../../core/services/auth.service';
import { RoleService } from '../../../../core/services/role.service';
import { ToastService } from '../../../../core/services/toast.service';
import { getErrorMessage, getFieldErrors } from '../../../../core/utils/http-error';
import { FIELD_BASE, fieldState } from '../../../../core/utils/ui';

const ACTIONS: PermissionAction[] = ['view', 'create', 'edit', 'delete'];

// Create / edit a role: name, description and a permission grid (sections × view/create/edit/delete).
@Component({
  selector: 'app-role-form',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <a routerLink="/settings/roles" class="mb-1 inline-flex items-center gap-1 text-[14px] text-gray-500 hover:text-brand-500">
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
          Roles
        </a>
        <h1 class="text-[22px] font-semibold text-gray-800">{{ isNew() ? 'Add role' : readOnly() ? name : 'Edit role' }}</h1>
      </div>
      @if (!readOnly()) {
        <button type="button" (click)="save()" [disabled]="saving() || loading()" class="h-[42px] rounded-md bg-gradient-to-r from-brand-600 to-brand-500 px-5 text-[15px] font-medium text-white shadow-[0_2px_6px_rgba(231,95,0,0.35)] hover:brightness-105 disabled:opacity-60">
          {{ saving() ? 'Saving…' : isNew() ? 'Create Role' : 'Save Changes' }}
        </button>
      }
    </div>

    @if (loading()) {
      <div class="h-64 animate-pulse rounded-md bg-white shadow-[0_2px_8px_rgba(47,43,61,0.12)]"></div>
    } @else if (loadError()) {
      <div class="rounded-md bg-white px-6 py-14 text-center text-red-600 shadow-[0_2px_8px_rgba(47,43,61,0.12)]">{{ loadError() }}</div>
    } @else {
      <section class="mb-5 grid grid-cols-1 gap-4 rounded-md bg-white px-6 py-5 shadow-[0_2px_8px_rgba(47,43,61,0.12)] md:grid-cols-2">
        <div>
          <label for="role-name" class="mb-1.5 block text-[15px] text-gray-700">Role name</label>
          <input id="role-name" [(ngModel)]="name" [disabled]="readOnly()" maxlength="60" placeholder="e.g. Sales Staff" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(!!errors()['name'])" />
          @if (errors()['name']; as e) { <p class="mt-1 text-[13px] text-red-600">{{ e }}</p> }
        </div>
        <div>
          <label for="role-desc" class="mb-1.5 block text-[15px] text-gray-700">Description <span class="text-[13px] text-gray-400">(optional)</span></label>
          <input id="role-desc" [(ngModel)]="description" [disabled]="readOnly()" maxlength="255" placeholder="What this role is for" class="h-[42px] px-3.5" [class]="FIELD_BASE + ' ' + fieldState(false)" />
        </div>
      </section>

      <section class="overflow-hidden rounded-md bg-white shadow-[0_2px_8px_rgba(47,43,61,0.12)]">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-6 py-4">
          <div>
            <h2 class="text-[16px] font-semibold text-gray-800">Permissions</h2>
            <p class="text-[13px] text-gray-500">Create, Edit or Delete also turns on View. {{ grantedCount() }} permission{{ grantedCount() === 1 ? '' : 's' }} selected.</p>
          </div>
          @if (!readOnly()) {
            <div class="flex gap-3 text-[14px] font-medium">
              <button type="button" (click)="setAll('view')" class="text-brand-500 hover:underline">View everything</button>
              <button type="button" (click)="setAll('none')" class="text-gray-500 hover:underline">Clear all</button>
            </div>
          }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[640px] text-left">
            <thead>
              <tr class="border-b border-gray-200 text-[13px] font-medium tracking-wide text-gray-800 uppercase">
                <th class="py-3 pr-4 pl-6 font-medium">Section</th>
                @for (a of actions; track a) {
                  <th class="w-24 px-2 py-3 text-center font-medium">{{ a }}</th>
                }
                <th class="w-20 py-3 pr-6 pl-2 text-center font-medium">All</th>
              </tr>
            </thead>
            <tbody class="text-[15px]">
              @for (group of groups(); track group.name) {
                <tr class="bg-gray-50"><td [attr.colspan]="actions.length + 2" class="px-6 py-2 text-[12px] font-semibold tracking-wider text-gray-500 uppercase">{{ group.name }}</td></tr>
                @for (m of group.modules; track m.key) {
                  <tr class="border-b border-gray-100">
                    <td class="py-2.5 pr-4 pl-6 text-gray-800">{{ m.label }}</td>
                    @for (a of actions; track a) {
                      <td class="px-2 py-2.5 text-center">
                        @if (m.actions.includes(a)) {
                          <input
                            type="checkbox"
                            class="h-[18px] w-[18px] accent-brand-600 disabled:opacity-40"
                            [checked]="has(m.key, a)"
                            [disabled]="readOnly() || !mayGrant(m.key, a)"
                            [title]="mayGrant(m.key, a) ? '' : 'You can only grant permissions you have'"
                            (change)="toggle(m, a, $any($event.target).checked)"
                            [attr.aria-label]="m.label + ' ' + a"
                          />
                        } @else {
                          <span class="text-gray-300">—</span>
                        }
                      </td>
                    }
                    <td class="py-2.5 pr-6 pl-2 text-center">
                      <input type="checkbox" class="h-[18px] w-[18px] accent-brand-600 disabled:opacity-40" [checked]="hasAll(m)" [disabled]="readOnly()" (change)="toggleAll(m, $any($event.target).checked)" [attr.aria-label]="'All ' + m.label" />
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      </section>
    }
  `,
})
export class RoleForm {
  private readonly roleService = inject(RoleService);
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  // Route param (withComponentInputBinding); absent on /settings/roles/new.
  readonly id = input<string>();

  protected readonly actions = ACTIONS;
  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fieldState = fieldState;

  protected readonly modules = signal<PermissionModuleInfo[]>([]);
  protected readonly perms = signal<PermissionMap>({});
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly errors = signal<Record<string, string>>({});
  private readonly role = signal<AdminRole | null>(null);

  protected name = '';
  protected description = '';

  protected readonly isNew = computed(() => !this.id());
  protected readonly readOnly = computed(() =>
    this.isNew() ? !this.auth.can('roles', 'create') : !this.auth.can('roles', 'edit') || !!this.role()?.is_system,
  );
  protected readonly groups = computed(() => {
    const map = new Map<string, PermissionModuleInfo[]>();
    for (const m of this.modules()) map.set(m.group, [...(map.get(m.group) ?? []), m]);
    return [...map].map(([name, modules]) => ({ name, modules }));
  });
  protected readonly grantedCount = computed(() => Object.values(this.perms()).reduce((n, a) => n + (a?.length ?? 0), 0));

  constructor() {
    toObservable(this.id)
      .pipe(takeUntilDestroyed())
      .subscribe((id) => {
        this.loading.set(true);
        forkJoin({
          modules: this.roleService.modules(),
          role: id ? this.roleService.getById(Number(id)) : of(null),
          me: this.auth.loadProfile(),
        }).subscribe({
          next: ({ modules, role }) => {
            this.modules.set(modules);
            this.role.set(role);
            this.name = role?.name ?? '';
            this.description = role?.description ?? '';
            this.perms.set(structuredClone(role?.permissions ?? {}));
            this.loading.set(false);
          },
          error: (err) => {
            this.loading.set(false);
            this.loadError.set(getErrorMessage(err, 'Could not load the role'));
          },
        });
      });
  }

  protected has(module: PermissionModule, action: PermissionAction): boolean {
    return !!this.perms()[module]?.includes(action);
  }

  protected hasAll(m: PermissionModuleInfo): boolean {
    return m.actions.every((a) => this.has(m.key, a));
  }

  // Non-Super Admins can only grant what they have themselves (the API checks too).
  protected mayGrant(module: PermissionModule, action: PermissionAction): boolean {
    return this.auth.can(module, action) || this.has(module, action);
  }

  protected toggle(m: PermissionModuleInfo, action: PermissionAction, on: boolean): void {
    this.perms.update((p) => {
      let list = new Set(p[m.key] ?? []);
      if (on) {
        list.add(action);
        if (m.actions.includes('view')) list.add('view');
      } else if (action === 'view') {
        list = new Set(); // no view = nothing in that section
      } else {
        list.delete(action);
      }
      const next = { ...p, [m.key]: ACTIONS.filter((a) => list.has(a)) };
      if (!next[m.key]!.length) delete next[m.key];
      return next;
    });
  }

  protected toggleAll(m: PermissionModuleInfo, on: boolean): void {
    this.perms.update((p) => {
      const next = { ...p };
      const allowed = m.actions.filter((a) => this.mayGrant(m.key, a));
      if (on && allowed.length) next[m.key] = allowed;
      else delete next[m.key];
      return next;
    });
  }

  protected setAll(mode: 'view' | 'none'): void {
    if (mode === 'none') return this.perms.set({});
    const next: PermissionMap = { ...this.perms() };
    for (const m of this.modules()) {
      if (m.actions.includes('view') && this.mayGrant(m.key, 'view') && !next[m.key]?.length) next[m.key] = ['view'];
    }
    this.perms.set(next);
  }

  protected save(): void {
    if (this.saving() || this.readOnly()) return;
    const name = this.name.trim();
    if (!name) {
      this.errors.set({ name: 'Role name is required' });
      return;
    }
    this.errors.set({});
    const body = { name, description: this.description.trim() || null, permissions: this.perms() };
    const request = this.isNew() ? this.roleService.create(body) : this.roleService.update(Number(this.id()), body);
    this.saving.set(true);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        this.toast.success(res.message);
        this.router.navigate(['/settings/roles']);
      },
      error: (err) => {
        this.saving.set(false);
        this.errors.set(getFieldErrors(err));
        this.toast.error(getErrorMessage(err, 'Could not save the role'));
      },
    });
  }
}
