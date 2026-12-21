import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, Subscription, debounceTime, distinctUntilChanged } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Pagination } from '../../core/models/api.model';
import {
  CLAIM_STATUS_BADGE,
  CLAIM_STATUS_LABEL,
  ClaimStatus,
  EXPENSE_CATEGORY_LABEL,
  EXPENSE_METHOD_LABEL,
  Expense,
  ExpenseCategory,
  ExpenseFilters,
  ExpenseSummary,
  expenseAmount,
  expenseTotals,
} from '../../core/models/expense.model';
import { AuthService } from '../../core/services/auth.service';
import { ExpenseService } from '../../core/services/expense.service';
import { ToastService } from '../../core/services/toast.service';
import { formatIsoDate } from '../../core/utils/date';
import { blobErrorMessage } from '../../core/utils/download';
import { getErrorMessage } from '../../core/utils/http-error';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/confirm-dialog/confirm-dialog';
import { ClaimDialog, ClaimDialogData } from './claim-dialog/claim-dialog';
import { ExpenseForm, ExpenseFormData } from './expense-form/expense-form';

// Trakway's running costs, and claims from admins who paid with their own money (Super Admin approves and
// settles). Super Admins see everything; other admins only their own.
@Component({
  selector: 'app-expenses',
  imports: [FormsModule],
  templateUrl: './expenses.html',
})
export class Expenses implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly expenseService = inject(ExpenseService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly search$ = new Subject<string>();
  private listRequest?: Subscription;
  private summaryRequest?: Subscription;

  private readonly limit = 20;

  protected readonly CATEGORY_LABEL = EXPENSE_CATEGORY_LABEL;
  protected readonly METHOD_LABEL = EXPENSE_METHOD_LABEL;
  protected readonly STATUS_LABEL = CLAIM_STATUS_LABEL;
  protected readonly STATUS_BADGE = CLAIM_STATUS_BADGE;
  protected readonly statuses = Object.keys(CLAIM_STATUS_LABEL) as ClaimStatus[];
  protected readonly categories = Object.keys(EXPENSE_CATEGORY_LABEL) as ExpenseCategory[];
  protected readonly amount = expenseAmount;
  protected readonly totals = expenseTotals;
  protected readonly formatDate = formatIsoDate;

  protected readonly expenses = signal<Expense[]>([]);
  protected readonly summary = signal<ExpenseSummary | null>(null);
  protected readonly pagination = signal<Pagination | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected search = '';
  protected category: '' | ExpenseCategory = '';
  protected status: '' | ClaimStatus = '';
  protected from = '';
  protected to = '';
  protected page = 1;

  constructor() {
    this.search$.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => this.onFilterChange());
  }

  ngOnInit(): void {
    this.load();
  }

  protected get hasFilters(): boolean {
    return !!(this.search.trim() || this.category || this.status || this.from || this.to);
  }

  // A new load drops the previous one, so a slow old answer can't replace a newer one.
  protected load(): void {
    const filters: ExpenseFilters = {
      search: this.search.trim() || undefined,
      category: this.category || undefined,
      status: this.status || undefined,
      from: this.from || undefined,
      to: this.to || undefined,
    };
    this.loading.set(true);
    this.error.set(null);
    this.summaryRequest?.unsubscribe();
    this.summaryRequest = this.expenseService.summary(filters).subscribe({
      next: (summary) => this.summary.set(summary),
      error: () => this.summary.set(null),
    });
    this.listRequest?.unsubscribe();
    this.listRequest = this.expenseService.list({ ...filters, page: this.page, limit: this.limit }).subscribe({
      next: (res) => {
        this.expenses.set(res.data);
        this.pagination.set(res.pagination);
        this.loading.set(false);
        if (!res.data.length && this.page > 1) {
          this.page--;
          this.load();
        }
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(getErrorMessage(err, 'Could not load expenses'));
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
    this.clearFields();
    this.onFilterChange();
  }

  private clearFields(): void {
    this.search = '';
    this.category = '';
    this.status = '';
    this.from = '';
    this.to = '';
  }

  // Summary tiles: show just those claims.
  protected showStatus(status: ClaimStatus): void {
    this.clearFields();
    this.status = status;
    this.onFilterChange();
  }

  protected goTo(page: number): void {
    this.page = page;
    this.load();
  }

  // expense null = add.
  protected openForm(expense: Expense | null = null): void {
    this.dialog
      .open<ExpenseForm, ExpenseFormData, Expense>(ExpenseForm, {
        data: { expense },
        width: '640px',
        autoFocus: expense ? false : '#expense-title',
      })
      .afterClosed()
      .subscribe((saved) => {
        if (!saved) return;
        this.toast.success(saved.claim_status ? 'Expense sent for approval' : expense ? 'Expense updated' : 'Expense added');
        this.load();
      });
  }

  // Opens the private bill in a new tab (fetched with the admin token).
  protected viewBill(expense: Expense): void {
    const tab = window.open('', '_blank');
    this.expenseService.attachment(expense.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        if (tab) tab.location.href = url;
        else window.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: async (err) => {
        tab?.close();
        this.toast.error(await blobErrorMessage(err, 'Could not open the bill'));
      },
    });
  }

  protected approve(expense: Expense): void {
    const { id, amount, currency } = expense;
    this.busyId.set(id);
    this.expenseService.approve(id, { amount, currency }).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toast.success('Expense approved. Give the money, then click Settle.');
        this.load();
      },
      error: (err) => {
        this.busyId.set(null);
        this.toast.error(getErrorMessage(err, 'Could not approve the expense'));
        this.load();
      },
    });
  }

  protected openClaim(expense: Expense, action: ClaimDialogData['action']): void {
    this.dialog
      .open<ClaimDialog, ClaimDialogData, Expense>(ClaimDialog, { data: { expense, action }, width: '520px' })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) this.toast.success(action === 'pay' ? 'Expense settled' : 'Expense rejected');
        this.load();
      });
  }

  protected confirmDelete(expense: Expense): void {
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
        data: {
          title: 'Delete expense?',
          message: `${expense.title} (${expenseAmount(expense.amount, expense.currency)}) will be permanently deleted.`,
          confirmText: 'Delete',
          danger: true,
        },
        width: '460px',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((ok) => {
        if (!ok) return;
        this.busyId.set(expense.id);
        this.expenseService.remove(expense.id).subscribe({
          next: () => {
            this.busyId.set(null);
            this.toast.success('Expense deleted');
            this.load();
          },
          error: (err) => {
            this.busyId.set(null);
            this.toast.error(getErrorMessage(err, 'Could not delete expense'));
          },
        });
      });
  }
}
