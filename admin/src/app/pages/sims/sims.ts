import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { Pagination } from '../../core/models/api.model';
import {
  SIM_RECHARGE_LABEL,
  SIM_STATUS_BADGE,
  SIM_STATUS_LABEL,
  Sim,
  SimRechargeStatus,
  SimSort,
  SimStatus,
  SimSummary,
} from '../../core/models/sim.model';
import { AuthService } from '../../core/services/auth.service';
import { SimService } from '../../core/services/sim.service';
import { ToastService } from '../../core/services/toast.service';
import { formatIsoDate } from '../../core/utils/date';
import { getErrorMessage } from '../../core/utils/http-error';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/confirm-dialog/confirm-dialog';
import { SimDialog, SimDialogData, SimDialogMode } from './sim-dialog/sim-dialog';
import { SimHistory } from './sim-history/sim-history';

type Tab = 'all' | SimStatus;

const TABS: Tab[] = ['all', 'in_stock', 'in_use', 'blocked'];
const RECHARGES: SimRechargeStatus[] = ['expiring', 'expired', 'not_recharged', 'active'];
const SORTS: { value: SimSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'recharge', label: 'Recharge due (soonest)' },
  { value: 'sim_number', label: 'SIM number' },
];

// SIM stock bought in bulk: add, recharge (one or many), block, and see which device each SIM is in.
// SIMs go into devices on the order's SIM Info tab. Filters live in the URL.
@Component({
  selector: 'app-sims',
  imports: [FormsModule, MatMenuModule, RouterLink],
  templateUrl: './sims.html',
})
export class Sims implements OnInit {
  private readonly simService = inject(SimService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly auth = inject(AuthService);
  private readonly search$ = new Subject<string>();

  private readonly limit = 50;

  protected readonly STATUS_LABEL = SIM_STATUS_LABEL;
  protected readonly STATUS_BADGE = SIM_STATUS_BADGE;
  protected readonly RECHARGE_LABEL = SIM_RECHARGE_LABEL;
  protected readonly formatIsoDate = formatIsoDate;
  protected readonly sorts = SORTS;
  protected readonly recharges = RECHARGES;
  protected readonly tabs = TABS.map((value) => ({ value, label: value === 'all' ? 'All' : SIM_STATUS_LABEL[value] }));

  protected readonly sims = signal<Sim[]>([]);
  protected readonly summary = signal<SimSummary | null>(null);
  protected readonly pagination = signal<Pagination | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  // Ticked rows (ids) for a bulk recharge; kept across pages.
  protected readonly selected = signal<Map<number, Sim>>(new Map());
  protected readonly selectable = computed(() => this.sims().filter((s) => !s.is_blocked));
  protected readonly allOnPageSelected = computed(() => {
    const rows = this.selectable();
    return rows.length > 0 && rows.every((s) => this.selected().has(s.id));
  });

  protected status: Tab = 'all';
  protected recharge: SimRechargeStatus | '' = '';
  protected operator = '';
  protected search = '';
  protected sort: SimSort = 'newest';
  protected page = 1;

  constructor() {
    this.search$.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => {
      this.page = 1;
      this.reload();
    });
  }

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    const status = q.get('status') as Tab | null;
    const recharge = q.get('recharge') as SimRechargeStatus | null;
    const sort = q.get('sort') as SimSort | null;
    if (status && TABS.includes(status)) this.status = status;
    if (recharge && RECHARGES.includes(recharge)) this.recharge = recharge;
    if (sort && SORTS.some((s) => s.value === sort)) this.sort = sort;
    this.operator = q.get('operator') ?? '';
    this.search = q.get('search') ?? '';
    this.page = Math.max(1, Number(q.get('page')) || 1);
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.simService.summary().subscribe({ next: (s) => this.summary.set(s), error: () => {} });
    this.simService
      .list({
        page: this.page,
        limit: this.limit,
        status: this.status === 'all' ? undefined : this.status,
        recharge: this.recharge || undefined,
        operator: this.operator || undefined,
        search: this.search.trim() || undefined,
        sort: this.sort,
      })
      .subscribe({
        next: (res) => {
          this.sims.set(res.data);
          this.pagination.set(res.pagination);
          this.loading.set(false);
          if (!res.data.length && this.page > 1) {
            this.page--;
            this.reload();
          }
        },
        error: (err) => {
          this.loading.set(false);
          this.error.set(getErrorMessage(err, 'Could not load SIMs'));
        },
      });
  }

  private reload(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        status: this.status === 'all' ? null : this.status,
        recharge: this.recharge || null,
        operator: this.operator || null,
        search: this.search.trim() || null,
        sort: this.sort === 'newest' ? null : this.sort,
        page: this.page > 1 ? this.page : null,
      },
      replaceUrl: true,
    });
    this.load();
  }

  protected selectTab(tab: Tab): void {
    if (this.status === tab) return;
    this.status = tab;
    this.page = 1;
    this.reload();
  }

  // Summary chips: jump to SIMs whose recharge is due / expired / never done (soonest first).
  protected showRecharge(value: SimRechargeStatus): void {
    this.recharge = this.recharge === value ? '' : value;
    if (this.recharge) this.sort = 'recharge';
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

  protected clearFilters(): void {
    this.search = '';
    this.recharge = '';
    this.operator = '';
    this.onFilterChange();
  }

  protected goTo(page: number): void {
    this.page = page;
    this.reload();
  }

  protected toggle(sim: Sim): void {
    const next = new Map(this.selected());
    if (next.has(sim.id)) next.delete(sim.id);
    else next.set(sim.id, sim);
    this.selected.set(next);
  }

  protected toggleAll(): void {
    const next = new Map(this.selected());
    const rows = this.selectable();
    if (this.allOnPageSelected()) rows.forEach((s) => next.delete(s.id));
    else rows.forEach((s) => next.set(s.id, s));
    this.selected.set(next);
  }

  protected clearSelection(): void {
    this.selected.set(new Map());
  }

  // "45 days left", "expires today", "expired 3 days ago"
  protected daysText(days: number | null): string {
    if (days === null) return '';
    if (days === 0) return 'expires today';
    if (days > 0) return `${days} day${days === 1 ? '' : 's'} left`;
    return `expired ${-days} day${days === -1 ? '' : 's'} ago`;
  }

  // The SIM's recharge runs out before the customer's plan in its device.
  protected endsBeforePlan(s: Sim): boolean {
    return !!s.device_expires_on && (!s.recharge_expires_on || s.recharge_expires_on < s.device_expires_on);
  }

  protected open(mode: SimDialogMode, sims: Sim[] = []): void {
    this.dialog
      .open<SimDialog, SimDialogData, boolean>(SimDialog, {
        data: { mode, sims, operators: (this.summary()?.operators ?? []).map((o) => o.operator) },
        width: mode === 'add' ? '620px' : '520px',
        autoFocus: mode === 'add' ? '#sim-numbers' : mode === 'edit' ? '#sim-number' : false,
      })
      .afterClosed()
      .subscribe((changed) => {
        if (!changed) return;
        if (mode === 'recharge' && sims.length > 1) this.clearSelection();
        this.load();
      });
  }

  protected rechargeSelected(): void {
    this.open('recharge', [...this.selected().values()]);
  }

  protected history(sim: Sim): void {
    this.dialog.open(SimHistory, { data: { sim }, width: '560px', autoFocus: false });
  }

  protected remove(sim: Sim): void {
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
        data: {
          title: 'Delete SIM?',
          message: `Delete ${sim.sim_number} from the SIM list? Only SIMs that were never in a device can be deleted; otherwise block it.`,
          confirmText: 'Delete',
          danger: true,
        },
        width: '440px',
      })
      .afterClosed()
      .subscribe((ok) => {
        if (!ok) return;
        this.simService.remove(sim.id).subscribe({
          next: (res) => {
            this.toast.success(res.message);
            this.load();
          },
          error: (err) => this.toast.error(getErrorMessage(err, 'Could not delete the SIM')),
        });
      });
  }
}
