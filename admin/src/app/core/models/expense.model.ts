export type ExpenseCurrency = 'INR' | 'USD';
export type ExpenseCategory = 'hosting_software' | 'marketing' | 'printing' | 'office' | 'salary' | 'travel' | 'courier' | 'other';
export type ExpenseMethod = 'card' | 'upi' | 'bank_transfer' | 'cash' | 'other';
export type ReimburseMethod = Exclude<ExpenseMethod, 'card'>;
// company = Trakway paid; personal = the admin paid with their own money and gets it back.
export type ExpensePaidFrom = 'company' | 'personal';
export type ClaimStatus = 'pending' | 'approved' | 'rejected' | 'reimbursed';

// Money spent on running the business (hosting, ads, printing, travel…).
export interface Expense {
  id: number;
  // YYYY-MM-DD
  spent_on: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  currency: ExpenseCurrency;
  method: ExpenseMethod;
  notes: string | null;
  paid_from: ExpensePaidFrom;
  // null for company expenses (nothing to approve).
  claim_status: ClaimStatus | null;
  has_attachment: boolean;
  attachment_name: string | null;
  created_by_name: string | null;
  is_mine: boolean;
  decided_at: string | null;
  decided_by_name: string | null;
  reject_reason: string | null;
  reimbursed_on: string | null;
  reimbursed_method: ReimburseMethod | null;
  reimbursed_reference: string | null;
  reimbursed_by_name: string | null;
  // State rules from the API; the role's edit / delete permission applies on top.
  can_edit: boolean;
  can_delete: boolean;
  created_at: string;
  updated_at: string;
}

export type ExpensePayload = Pick<
  Expense,
  'spent_on' | 'title' | 'category' | 'amount' | 'currency' | 'method' | 'notes' | 'paid_from'
> & { remove_attachment?: boolean };

// The amount the Super Admin saw; the API refuses (409) if it was edited meanwhile.
export type SeenAmount = Pick<Expense, 'amount' | 'currency'>;
export type RejectPayload = SeenAmount & { reason: string };
export type ReimbursePayload = SeenAmount & { paid_on: string; method: ReimburseMethod; reference: string | null };

export interface ExpenseFilters {
  page?: number;
  limit?: number;
  search?: string;
  category?: ExpenseCategory;
  status?: ClaimStatus;
  from?: string;
  to?: string;
}

// Rupees and dollars are never added together.
export type ExpenseTotals = Record<ExpenseCurrency, number>;

export interface ExpenseSummary {
  filtered: ExpenseTotals;
  this_month: ExpenseTotals;
  waiting: ExpenseTotals;
  to_pay: ExpenseTotals;
}

// Rules from the API's expense.validation.js.
export const EXPENSE_LIMITS = {
  maxTitle: 150,
  maxNotes: 1000,
  maxReason: 500,
  maxReference: 100,
  maxAmount: 9999999999.99,
  maxFileMb: 10,
} as const;

export const EXPENSE_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  hosting_software: 'Hosting & Software',
  marketing: 'Marketing & Ads',
  printing: 'Printing & Stationery',
  office: 'Office',
  salary: 'Salary',
  travel: 'Travel',
  courier: 'Courier',
  other: 'Other',
};

export const EXPENSE_METHOD_LABEL: Record<ExpenseMethod, string> = {
  card: 'Card',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  other: 'Other',
};

export const REIMBURSE_METHODS: ReimburseMethod[] = ['upi', 'bank_transfer', 'cash', 'other'];

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved, to settle',
  rejected: 'Rejected',
  reimbursed: 'Settled',
};

export const CLAIM_STATUS_BADGE: Record<ClaimStatus, string> = {
  pending: 'bg-amber-50 text-amber-700',
  approved: 'bg-sky-50 text-sky-700',
  rejected: 'bg-red-50 text-red-600',
  reimbursed: 'bg-green-50 text-green-700',
};

// 20, 'USD' -> "$20"; 1500, 'INR' -> "₹1,500"
export function expenseAmount(amount: number, currency: ExpenseCurrency): string {
  const [symbol, locale] = currency === 'USD' ? ['$', 'en-US'] : ['₹', 'en-IN'];
  return symbol + amount.toLocaleString(locale, { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

// "₹1,500 + $20"; currencies with nothing spent are left out.
export function expenseTotals(totals: ExpenseTotals): string {
  const parts = (['INR', 'USD'] as const).filter((c) => totals[c]).map((c) => expenseAmount(totals[c], c));
  return parts.join(' + ') || '₹0';
}
