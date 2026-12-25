import { Component, OnInit, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { Pagination } from '../../core/models/api.model';
import { DEVICE_STATUS_BADGE, DEVICE_STATUS_LABEL, Device, DeviceSort, DeviceStatus, DeviceSummary, planLabel } from '../../core/models/device.model';
import { DeviceService } from '../../core/services/device.service';
import { formatIsoDate } from '../../core/utils/date';
import { getErrorMessage } from '../../core/utils/http-error';
import { DeviceDialog, DeviceDialogData, DeviceDialogMode } from './device-dialog/device-dialog';
import { ActivationRequest } from '../../core/models/activation-request.model';
import { ActivationRequestService } from '../../core/services/activation-request.service';
import { ActivationNotifier } from '../../core/services/activation-notifier.service';
import {
  ActivationRequestDialog,
  ActivationRequestDialogData,
  ActivationRequestDialogResult,
} from './activation-request-dialog/activation-request-dialog';
import { DeviceHistory } from './device-history/device-history';

type Tab = 'all' | DeviceStatus;

const TABS: Tab[] = ['all', 'not_activated', 'active', 'expiring', 'expired', 'deactivated', 'released'];
const SORTS: { value: DeviceSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'expiry', label: 'Expiry date (soonest)' },
  { value: 'activated', label: 'Recently activated' },
];

// Every IMEI saved on an order: activate with the vehicle number, renew the customer's plan, switch on/off.
// Filters live in the URL (the order page links here with ?search=ORD-…; the header bell with ?requested=true).
// "Customer request" = the tracking platform's activation request: Review → Activate (completes it) or Reject.
@Component({
  selector: 'app-devices',
  imports: [FormsModule, MatMenuModule, RouterLink],
  templateUrl: './devices.html',
})
export class Devices implements OnInit {
  private readonly deviceService = inject(DeviceService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly search$ = new Subject<string>();
  private readonly requestService = inject(ActivationRequestService);
  protected readonly activations = inject(ActivationNotifier);

  private readonly limit = 20;

  protected readonly STATUS_LABEL = DEVICE_STATUS_LABEL;
  protected readonly STATUS_BADGE = DEVICE_STATUS_BADGE;
  protected readonly formatIsoDate = formatIsoDate;
  protected readonly planLabel = planLabel;
  protected readonly sorts = SORTS;
  protected readonly tabs = TABS.map((value) => ({ value, label: value === 'all' ? 'All' : DEVICE_STATUS_LABEL[value] }));

  protected readonly devices = signal<Device[]>([]);
  protected readonly summary = signal<DeviceSummary | null>(null);
  protected readonly pagination = signal<Pagination | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  // With ?requested=true: pending requests whose IMEI is on no current device (can only be rejected).
  protected readonly unmatched = signal<ActivationRequest[]>([]);

  protected status: Tab = 'all';
  protected search = '';
  protected sort: DeviceSort = 'newest';
  protected page = 1;
  protected requested = false;
  private initialized = false;

  constructor() {
    this.search$.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => {
      this.page = 1;
      this.reload();
    });
    // The header bell links here with ?requested=true, also while this page is open.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => {
      const requested = q.get('requested') === 'true';
      if (!this.initialized || requested === this.requested) return;
      this.requested = requested;
      this.page = 1;
      this.load();
    });
    // New requests arrived (pop-up shown): refresh the list so the column is current.
    let firstRun = true;
    effect(() => {
      this.activations.arrivals();
      if (firstRun) {
        firstRun = false;
        return;
      }
      untracked(() => this.load());
    });
  }

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    const status = q.get('status') as Tab | null;
    const sort = q.get('sort') as DeviceSort | null;
    if (status && TABS.includes(status)) this.status = status;
    if (sort && SORTS.some((s) => s.value === sort)) this.sort = sort;
    this.search = q.get('search') ?? '';
    this.page = Math.max(1, Number(q.get('page')) || 1);
    this.requested = q.get('requested') === 'true';
    this.initialized = true;
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.loadSummary();
    this.loadUnmatched();
    this.deviceService
      .list({
        page: this.page,
        limit: this.limit,
        status: this.status === 'all' ? undefined : this.status,
        search: this.search.trim() || undefined,
        sort: this.sort,
        requested: this.requested || undefined,
      })
      .subscribe({
        next: (res) => {
          this.devices.set(res.data);
          this.pagination.set(res.pagination);
          this.loading.set(false);
          if (!res.data.length && this.page > 1) {
            this.page--;
            this.reload();
          }
        },
        error: (err) => {
          this.loading.set(false);
          this.error.set(getErrorMessage(err, 'Could not load devices'));
        },
      });
  }

  private loadUnmatched(): void {
    if (!this.requested) {
      this.unmatched.set([]);
      return;
    }
    this.requestService.list({ status: 'pending', limit: 50 }).subscribe({
      next: (res) => this.unmatched.set(res.data.filter((r) => r.order_device_id === null)),
      error: () => this.unmatched.set([]),
    });
  }

  private loadSummary(): void {
    this.deviceService.summary().subscribe({ next: (s) => this.summary.set(s), error: () => {} });
  }

  private reload(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        status: this.status === 'all' ? null : this.status,
        search: this.search.trim() || null,
        sort: this.sort === 'newest' ? null : this.sort,
        page: this.page > 1 ? this.page : null,
        requested: this.requested ? 'true' : null,
      },
      replaceUrl: true,
    });
    this.load();
  }

  protected selectTab(tab: Tab): void {
    if (this.status === tab) return;
    this.status = tab;
    // Expiring / expired lists are most useful soonest-first.
    if (tab === 'expiring' || tab === 'expired') this.sort = 'expiry';
    this.page = 1;
    this.reload();
  }

  protected toggleRequested(): void {
    this.requested = !this.requested;
    this.page = 1;
    this.reload();
  }

  protected onSearch(value: string): void {
    this.search$.next(value);
  }

  protected onFilterChange(): void {
    this.page = 1;
    this.reload();
  }

  protected clearSearch(): void {
    this.search = '';
    this.onFilterChange();
  }

  protected goTo(page: number): void {
    this.page = page;
    this.reload();
  }

  // Only devices on confirmed / shipped / delivered orders can be activated (the API enforces it too).
  protected canActivate(d: Device): boolean {
    return ['confirmed', 'shipped', 'delivered'].includes(d.order_status);
  }

  // The SIM's recharge (paid by Trakway) runs out before the customer's plan, or soon.
  protected simWarning(d: Device): string | null {
    if (!d.sim_id) return null;
    if (!d.sim_recharge_expires_on) return 'SIM not recharged yet';
    if ((d.sim_days_left ?? 0) < 0) return `SIM recharge expired ${formatIsoDate(d.sim_recharge_expires_on)}`;
    if (d.expires_on && d.sim_recharge_expires_on < d.expires_on && d.is_active) {
      return `SIM recharge ends ${formatIsoDate(d.sim_recharge_expires_on)}, before the plan`;
    }
    return null;
  }

  // "in 32 days", "today", "5 days ago"
  protected daysText(days: number | null): string {
    if (days === null) return '';
    if (days === 0) return 'expires today';
    if (days > 0) return `${days} day${days === 1 ? '' : 's'} left`;
    return `expired ${-days} day${days === -1 ? '' : 's'} ago`;
  }

  protected open(device: Device, mode: DeviceDialogMode): void {
    this.dialog
      .open<DeviceDialog, DeviceDialogData, Device>(DeviceDialog, {
        data: { device, mode },
        width: '500px',
        autoFocus: mode === 'activate' || mode === 'edit' ? '#device-vehicle' : '#device-note',
      })
      .afterClosed()
      .subscribe((updated) => {
        if (!updated) return;
        // Status may have changed tabs; reload so counts and the list stay right.
        this.load();
        if (mode === 'activate') this.activations.refresh(); // its requests are done now
      });
  }

  // The platform's request for this device (or an unmatched one): review, then Activate or Reject.
  protected review(requestId: number, device: Device | null): void {
    this.dialog
      .open<ActivationRequestDialog, ActivationRequestDialogData, ActivationRequestDialogResult>(ActivationRequestDialog, {
        data: { requestId, canActivate: !!device && !device.activated_on && this.canActivate(device) },
        width: '540px',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((result) => {
        if (!result) return;
        if (result.action === 'rejected') {
          this.load();
          this.activations.refresh();
          return;
        }
        // Activate in the usual dialog, with the vehicle number the platform sent (editable).
        if (device) this.open({ ...device, vehicle_number: result.request.vehicle_number ?? device.vehicle_number }, 'activate');
      });
  }

  protected history(device: Device): void {
    this.dialog.open(DeviceHistory, { data: { device }, width: '520px', autoFocus: false });
  }
}
