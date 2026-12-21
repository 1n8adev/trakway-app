import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subject, Subscription, debounceTime, distinctUntilChanged } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Pagination } from '../../core/models/api.model';
import { DeviceModel } from '../../core/models/device-model.model';
import { AuthService } from '../../core/services/auth.service';
import { DeviceModelService } from '../../core/services/device-model.service';
import { ToastService } from '../../core/services/toast.service';
import { getErrorMessage } from '../../core/utils/http-error';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/confirm-dialog/confirm-dialog';
import { DeviceModelForm, DeviceModelFormData } from './device-model-form/device-model-form';

// GPS hardware models of the tracking platform. Products are mapped to a model on the product page.
@Component({
  selector: 'app-device-models',
  imports: [FormsModule, DatePipe, RouterLink],
  templateUrl: './device-models.html',
})
export class DeviceModels implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly deviceModelService = inject(DeviceModelService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly search$ = new Subject<string>();
  private request?: Subscription;

  private readonly limit = 20;

  protected readonly models = signal<DeviceModel[]>([]);
  protected readonly pagination = signal<Pagination | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected search = '';
  protected status: '' | 'active' | 'inactive' = '';
  protected page = 1;

  constructor() {
    this.search$.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => this.onFilterChange());
  }

  ngOnInit(): void {
    this.load();
  }

  protected get hasFilters(): boolean {
    return !!(this.search.trim() || this.status);
  }

  // A new load drops the previous one, so a slow old answer can't replace a newer one.
  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.request?.unsubscribe();
    this.request = this.deviceModelService
      .list({ page: this.page, limit: this.limit, search: this.search.trim() || undefined, status: this.status || undefined })
      .subscribe({
        next: (res) => {
          this.models.set(res.data);
          this.pagination.set(res.pagination);
          this.loading.set(false);
          if (!res.data.length && this.page > 1) {
            this.page--;
            this.load();
          }
        },
        error: (err) => {
          this.loading.set(false);
          this.error.set(getErrorMessage(err, 'Could not load device models'));
        },
      });
  }

  protected onSearch(value: string): void {
    this.search$.next(value);
  }

  protected onFilterChange(): void {
    this.page = 1;
    this.load();
  }

  protected clearFilters(): void {
    this.search = '';
    this.status = '';
    this.onFilterChange();
  }

  protected goTo(page: number): void {
    this.page = page;
    this.load();
  }

  // model null = add.
  protected openForm(model: DeviceModel | null = null): void {
    this.dialog
      .open<DeviceModelForm, DeviceModelFormData, DeviceModel>(DeviceModelForm, {
        data: { model },
        width: '600px',
        autoFocus: model ? false : '#model-code',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (!saved) return;
        this.toast.success(model ? 'Device model updated' : 'Device model added');
        this.load();
      });
  }

  protected toggleStatus(model: DeviceModel): void {
    this.busyId.set(model.id);
    this.deviceModelService.setStatus(model.id, !model.is_active).subscribe({
      next: (res) => {
        this.busyId.set(null);
        this.toast.success(res.message);
        this.load();
      },
      error: (err) => {
        this.busyId.set(null);
        this.toast.error(getErrorMessage(err, 'Could not change status'));
      },
    });
  }

  protected confirmDelete(model: DeviceModel): void {
    if (model.products.length) {
      this.toast.error(`${model.model_code} is mapped to products. Change those products first, or deactivate the model.`);
      return;
    }
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
        data: {
          title: 'Delete device model?',
          message: `${model.model_code} (${model.display_name}) will be permanently deleted.`,
          confirmText: 'Delete',
          danger: true,
        },
        width: '460px',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((ok) => {
        if (!ok) return;
        this.busyId.set(model.id);
        this.deviceModelService.remove(model.id).subscribe({
          next: () => {
            this.busyId.set(null);
            this.toast.success('Device model deleted');
            this.load();
          },
          error: (err) => {
            this.busyId.set(null);
            this.toast.error(getErrorMessage(err, 'Could not delete the device model'));
          },
        });
      });
  }
}
