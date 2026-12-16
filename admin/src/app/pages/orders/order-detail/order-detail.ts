import { Component, computed, inject, input, signal } from '@angular/core';
import { DatePipe, Location } from '@angular/common';
import { formatIsoDate } from '../../../core/utils/date';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { toObservable, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { map, startWith } from 'rxjs';
import {
  ORDER_ACTION_LABEL,
  ORDER_LIMITS,
  ORDER_STATUS_BADGE,
  ORDER_STATUS_LABEL,
  Order,
  OrderStatus,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS_BADGE,
  PAYMENT_STATUS_LABEL,
  OrderItem,
  OrderPayment,
  REFUND_METHOD_LABEL,
  RETURN_STATUS_BADGE,
  RETURN_STATUS_LABEL,
} from '../../../core/models/order.model';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/confirm-dialog/confirm-dialog';
import { ReturnDialog, ReturnDialogData, ReturnDialogMode } from '../return-dialog/return-dialog';
import { DEVICE_STATUS_BADGE, DEVICE_STATUS_LABEL, OrderDevice, PLAN_MONTHS, normalizeSim, planLabel } from '../../../core/models/device.model';
import { OrderService } from '../../../core/services/order.service';
import { ToastService } from '../../../core/services/toast.service';
import { assetUrl } from '../../../core/utils/asset-url';
import { getErrorMessage, getFieldErrors } from '../../../core/utils/http-error';
import { blobErrorMessage, fileNameFrom, saveBlob } from '../../../core/utils/download';
import { rupees } from '../../../core/utils/pricing';
import { FIELD_BASE, fieldState } from '../../../core/utils/ui';
import { askStatusChange } from '../order-actions';

// One editable row of the SIM Info tab (a saved device of the order).
interface SimDraft {
  sim: string;
  // Customer plan in months.
  plan: number;
}

interface SimRow {
  device: OrderDevice;
  item: OrderItem;
  unit: number;
}

interface TimelineStep {
  label: string;
  at: string | null;
  done: boolean;
  cancelled?: boolean;
}

// One order: items, totals, customer, delivery address, timeline, status buttons and admin notes.
@Component({
  selector: 'app-order-detail',
  imports: [DatePipe, RouterLink, ReactiveFormsModule],
  templateUrl: './order-detail.html',
})
export class OrderDetail {
  private readonly orderService = inject(OrderService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  // Route param (withComponentInputBinding).
  readonly id = input.required<string>();

  protected readonly STATUS_LABEL = ORDER_STATUS_LABEL;
  protected readonly STATUS_BADGE = ORDER_STATUS_BADGE;
  protected readonly PAYMENT_LABEL = PAYMENT_STATUS_LABEL;
  protected readonly PAYMENT_BADGE = PAYMENT_STATUS_BADGE;
  protected readonly ACTION_LABEL = ORDER_ACTION_LABEL;
  protected readonly METHOD_LABEL = PAYMENT_METHOD_LABEL;
  protected readonly FIELD_BASE = FIELD_BASE;
  protected readonly fieldState = fieldState;
  protected readonly maxNotes = ORDER_LIMITS.maxAdminNotes;
  protected readonly assetUrl = assetUrl;
  protected readonly rupees = rupees;
  protected readonly RETURN_LABEL = RETURN_STATUS_LABEL;
  protected readonly RETURN_BADGE = RETURN_STATUS_BADGE;
  protected readonly REFUND_METHOD = REFUND_METHOD_LABEL;
  protected readonly returnBusy = signal(false);
  protected readonly DEVICE_LABEL = DEVICE_STATUS_LABEL;
  protected readonly DEVICE_BADGE = DEVICE_STATUS_BADGE;
  protected readonly formatIsoDate = formatIsoDate;
  protected readonly PLAN_MONTHS = PLAN_MONTHS;
  protected readonly planLabel = planLabel;

  protected readonly order = signal<Order | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly statusBusy = signal<OrderStatus | null>(null);
  protected readonly notesSaving = signal(false);
  protected readonly invoiceBusy = signal(false);
  protected readonly paymentBusy = signal<'sync' | 'refund' | null>(null);
  // Cancelled and unpaid online orders never get an invoice (the API refuses them too).
  protected readonly canInvoice = computed(() => {
    const status = this.order()?.status;
    return !!status && status !== 'cancelled' && status !== 'pending_payment';
  });

  // IMEI boxes: one per unit of each line, keyed by order item id. Saved IMEIs come first.
  protected readonly imeiDraft = signal<Record<number, string[]>>({});
  // Keys: "<itemId>" (whole line) or "<itemId>.<box>".
  protected readonly imeiErrors = signal<Record<string, string>>({});
  protected readonly imeiSaving = signal(false);
  protected readonly imeiDirty = computed(() => {
    const draft = this.imeiDraft();
    return this.deviceItems().some((item) => {
      const saved = (item.devices ?? []).map((d) => d.imei).sort().join(',');
      return (draft[item.id] ?? []).filter(Boolean).sort().join(',') !== saved;
    });
  });
  // Order lines that are tracking devices; accessory lines have no IMEI / SIM.
  protected readonly deviceItems = computed(() => (this.order()?.items ?? []).filter((item) => item.is_device !== false));
  protected readonly hasReleased = computed(() => (this.order()?.items ?? []).some((i) => i.released_devices?.length));
  protected readonly imeiCount = computed(() => {
    const items = this.deviceItems();
    return { saved: items.reduce((n, i) => n + (i.devices?.length ?? 0), 0), units: items.reduce((n, i) => n + i.quantity, 0) };
  });

  // Devices card tabs: IMEI numbers, then SIM Info (one row per saved IMEI).
  protected readonly deviceTab = signal<'imei' | 'sim'>('imei');
  // SIM Info rows, in IMEI order: line by line, unit by unit.
  protected readonly simRows = computed<SimRow[]>(() =>
    this.deviceItems().flatMap((item) => (item.devices ?? []).map((device, i) => ({ device, item, unit: i + 1 }))),
  );
  // Keyed by device id.
  protected readonly simDraft = signal<Record<number, SimDraft>>({});
  // Keys: "<deviceId>.sim" / "<deviceId>.plan".
  protected readonly simErrors = signal<Record<string, string>>({});
  protected readonly simSaving = signal(false);
  protected readonly simChanged = computed(() => {
    const draft = this.simDraft();
    return this.simRows().filter(({ device: d }) => {
      const x = draft[d.id];
      return x && (x.sim !== (d.sim_number ?? '') || x.plan !== d.plan_months);
    });
  });
  protected readonly simDirty = computed(() => this.simChanged().length > 0);
  protected readonly simCount = computed(() => {
    const rows = this.simRows();
    return { saved: rows.filter((r) => r.device.sim_number).length, devices: rows.length };
  });

  protected readonly notes = new FormControl('', { nonNullable: true, validators: [Validators.maxLength(this.maxNotes)] });
  private readonly notesValue = toSignal(this.notes.valueChanges.pipe(startWith(this.notes.value)), { requireSync: true });
  protected readonly notesDirty = computed(() => (this.notesValue().trim() || null) !== (this.order()?.admin_notes ?? null));

  // Forward steps first, Cancel last.
  protected readonly actions = computed(() => {
    const next = this.order()?.next_statuses ?? [];
    return [...next.filter((s) => s !== 'cancelled'), ...next.filter((s) => s === 'cancelled')];
  });

  protected readonly saved = computed(() => {
    const o = this.order();
    return o ? Math.max(0, o.mrp_total - o.subtotal) : 0;
  });

  protected readonly timeline = computed<TimelineStep[]>(() => {
    const o = this.order();
    if (!o) return [];
    const online = o.payment_method === 'razorpay';
    const steps: TimelineStep[] = [
      { label: online ? 'Checkout started' : 'Order placed', at: o.created_at, done: true },
      ...(online ? [{ label: 'Paid online', at: o.paid_at, done: !!o.paid_at }] : []),
      { label: 'Confirmed', at: o.confirmed_at, done: !!o.confirmed_at },
      { label: 'Shipped', at: o.shipped_at, done: !!o.shipped_at },
      { label: 'Delivered', at: o.delivered_at, done: !!o.delivered_at },
    ];
    if (o.status !== 'cancelled') return steps;
    // Show the steps it reached, then the cancellation.
    return [...steps.filter((s) => s.done), { label: 'Cancelled', at: o.cancelled_at, done: true, cancelled: true }];
  });

  protected readonly address = computed(() => {
    const o = this.order();
    if (!o) return '';
    return [o.ship_address_line1, o.ship_address_line2, o.ship_landmark, `${o.ship_city}, ${o.ship_state} ${o.ship_pincode}`]
      .filter(Boolean)
      .join('\n');
  });

  protected readonly billingAddress = computed(() => {
    const o = this.order();
    if (!o) return '';
    return [o.bill_address_line1, o.bill_address_line2, o.bill_landmark, `${o.bill_city}, ${o.bill_state} ${o.bill_pincode}`]
      .filter(Boolean)
      .join('\n');
  });

  constructor() {
    toObservable(this.id)
      .pipe(map(Number), takeUntilDestroyed())
      .subscribe((id) => this.fetch(id));
  }

  protected fetch(id = Number(this.id())): void {
    if (!Number.isInteger(id) || id <= 0) {
      this.loading.set(false);
      this.error.set('Order not found');
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.orderService.getById(id).subscribe({
      next: (order) => this.setOrder(order),
      error: (err) => {
        this.loading.set(false);
        this.error.set(getErrorMessage(err, 'Could not load the order'));
      },
    });
  }

  protected downloadInvoice(): void {
    const order = this.order();
    if (!order || this.invoiceBusy()) return;
    this.invoiceBusy.set(true);
    this.orderService.invoice(order.id).subscribe({
      next: (res) => {
        this.invoiceBusy.set(false);
        if (res.body) saveBlob(res.body, fileNameFrom(res.headers.get('Content-Disposition'), `Invoice-${order.order_no}.pdf`));
      },
      error: async (err) => {
        this.invoiceBusy.set(false);
        this.toast.error(await blobErrorMessage(err, 'Could not download the invoice'));
      },
    });
  }

  // "UPI · name@okaxis", "Card · Visa •••• 4242", "Net banking · HDFC"
  protected paymentDetail(p: OrderPayment): string {
    const d = p.details ?? {};
    const parts: string[] = [];
    if (p.method === 'upi') parts.push('UPI', d.vpa ?? '');
    else if (p.method === 'card') parts.push('Card', [d.card_network, d.card_last4 && `•••• ${d.card_last4}`].filter(Boolean).join(' '));
    else if (p.method === 'netbanking') parts.push('Net banking', d.bank ?? '');
    else if (p.method === 'wallet') parts.push('Wallet', d.wallet ?? '');
    else if (p.method) parts.push(p.method);
    return parts.filter(Boolean).join(' · ') || '—';
  }

  protected syncPayment(): void {
    const order = this.order();
    if (!order || this.paymentBusy()) return;
    this.paymentBusy.set('sync');
    this.orderService.syncPayment(order.id).subscribe({
      next: (res) => {
        this.paymentBusy.set(null);
        this.toast.success(res.message);
        this.setOrder(res.data, true);
      },
      error: (err) => {
        this.paymentBusy.set(null);
        this.toast.error(getErrorMessage(err, 'Could not check the payment'));
      },
    });
  }

  protected refund(): void {
    const order = this.order();
    if (!order || this.paymentBusy()) return;
    this.paymentBusy.set('refund');
    this.orderService.refund(order.id).subscribe({
      next: (res) => {
        this.paymentBusy.set(null);
        this.toast.success(res.message);
        this.setOrder(res.data, true);
      },
      error: (err) => {
        this.paymentBusy.set(null);
        this.toast.error(getErrorMessage(err, 'Could not start the refund'));
      },
    });
  }

  // Back to the list with the filters it had, when we came from there.
  protected back(): void {
    if ((history.state as { fromList?: boolean } | null)?.fromList) this.location.back();
    else this.router.navigate(['/orders']);
  }

  protected changeStatus(status: OrderStatus): void {
    const order = this.order();
    if (!order) return;
    askStatusChange(this.dialog, order, status).subscribe((payload) => {
      if (!payload) return;
      this.statusBusy.set(status);
      this.orderService.setStatus(order.id, payload).subscribe({
        next: (res) => {
          this.statusBusy.set(null);
          if (res.data.refund_error) this.toast.error(res.data.refund_error);
          else this.toast.success(res.message);
          this.setOrder(res.data, true);
        },
        error: (err) => {
          this.statusBusy.set(null);
          this.toast.error(getErrorMessage(err, 'Could not update the order'));
          // 409: another admin changed it; 400: no longer allowed. Show the current state.
          if (err instanceof HttpErrorResponse && (err.status === 409 || err.status === 400)) this.fetch(order.id);
        },
      });
    });
  }

  protected saveNotes(): void {
    const order = this.order();
    if (!order || this.notes.invalid || !this.notesDirty()) return;
    this.notesSaving.set(true);
    this.orderService.updateNotes(order.id, this.notes.value.trim() || null).subscribe({
      next: (res) => {
        this.notesSaving.set(false);
        this.toast.success('Notes saved');
        this.setOrder(res.data);
      },
      error: (err) => {
        this.notesSaving.set(false);
        this.toast.error(getErrorMessage(err, 'Could not save notes'));
      },
    });
  }

  protected resetNotes(): void {
    this.notes.setValue(this.order()?.admin_notes ?? '');
  }

  protected async copyAddress(): Promise<void> {
    const o = this.order();
    if (!o) return;
    try {
      await navigator.clipboard.writeText(`${o.ship_name}\n${this.address()}\nPhone: ${o.ship_phone}`);
      this.toast.success('Address copied');
    } catch {
      this.toast.error('Could not copy the address');
    }
  }

  // Billing details as they'd go on an invoice.
  protected async copyBilling(): Promise<void> {
    const o = this.order();
    if (!o) return;
    const lines = [
      o.bill_company_name,
      o.bill_gstin && `GSTIN: ${o.bill_gstin}`,
      o.bill_name,
      this.billingAddress(),
      `Phone: ${o.bill_phone}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.filter(Boolean).join('\n'));
      this.toast.success('Billing details copied');
    } catch {
      this.toast.error('Could not copy the billing details');
    }
  }

  // ---- Returns and refunds ----

  protected openReturnDialog(mode: ReturnDialogMode): void {
    const order = this.order();
    if (!order) return;
    this.dialog
      .open<ReturnDialog, ReturnDialogData, Order>(ReturnDialog, {
        data: { order, mode },
        width: mode === 'refund' ? '560px' : '480px',
        autoFocus: mode === 'refund' ? '#refund-ref' : '#return-reason',
      })
      .afterClosed()
      .subscribe((updated) => {
        if (updated) this.setOrder(updated, true);
      });
  }

  // Device is back with us: frees all of the order's IMEIs.
  protected receiveReturn(): void {
    const order = this.order();
    if (!order || this.returnBusy()) return;
    const imeis = (order.items ?? []).reduce((n, i) => n + (i.devices?.length ?? 0), 0);
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
        data: {
          title: 'Device received back?',
          message: imeis
            ? `Confirm the returned device${imeis === 1 ? ' is' : 's are'} with you. ${imeis} IMEI${imeis === 1 ? '' : 's'} will be deactivated and freed for other orders. Then record the refund.`
            : 'Confirm the returned items are with you. Then record the refund.',
          confirmText: 'Mark Received',
        },
        width: '460px',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((ok) => {
        if (!ok) return;
        this.returnBusy.set(true);
        this.orderService.receiveReturn(order.id).subscribe({
          next: (res) => {
            this.returnBusy.set(false);
            this.toast.success(res.message);
            this.setOrder(res.data, true);
          },
          error: (err) => {
            this.returnBusy.set(false);
            this.toast.error(getErrorMessage(err, 'Could not update the return'));
            this.fetch(order.id);
          },
        });
      });
  }

  // ---- IMEI numbers ----

  // The saved device behind a box, when the box still shows its IMEI.
  protected deviceAt(item: OrderItem, box: number): OrderDevice | undefined {
    const imei = this.imeiDraft()[item.id]?.[box];
    return imei ? item.devices?.find((d) => d.imei === imei) : undefined;
  }

  // Activated devices stay on the order; they're managed on the Devices page.
  protected isLocked(item: OrderItem, box: number): boolean {
    return !!this.deviceAt(item, box)?.activated_on;
  }

  protected setImei(itemId: number, box: number, value: string): void {
    const digits = value.replace(/\D/g, '').slice(0, 15);
    this.imeiDraft.update((draft) => ({ ...draft, [itemId]: draft[itemId].map((v, i) => (i === box ? digits : v)) }));
    this.clearImeiError(itemId, box);
  }

  // Pasting a list (one per line, or separated by spaces/commas) fills this box and the free ones after it.
  protected pasteImeis(item: OrderItem, box: number, event: ClipboardEvent): void {
    const values = (event.clipboardData?.getData('text') ?? '').split(/[\s,;]+/).map((v) => v.replace(/\D/g, '')).filter(Boolean);
    if (values.length < 2) return;
    event.preventDefault();
    const boxes = [...this.imeiDraft()[item.id]];
    let next = 0;
    for (let i = box; i < boxes.length && next < values.length; i++) {
      if (this.isLocked(item, i)) continue;
      boxes[i] = values[next++].slice(0, 15);
      this.clearImeiError(item.id, i);
    }
    this.imeiDraft.update((draft) => ({ ...draft, [item.id]: boxes }));
    if (next < values.length) this.toast.error(`Only ${next} of ${values.length} pasted IMEIs fit in the free boxes`);
  }

  // Placed / cancelled orders: saved IMEIs can only be cleared, not typed.
  protected removeImei(itemId: number, box: number): void {
    this.setImei(itemId, box, '');
  }

  protected boxInvalid(itemId: number, box: number): boolean {
    const value = this.imeiDraft()[itemId]?.[box] ?? '';
    return !!this.imeiErrors()[`${itemId}.${box}`] || (value.length > 0 && value.length < 15);
  }

  protected saveImeis(): void {
    const order = this.order();
    if (!order || this.imeiSaving()) return;
    const draft = this.imeiDraft();
    const items = this.deviceItems().map((item) => {
      const boxes = draft[item.id] ?? [];
      const filled = boxes.map((value, box) => ({ value, box })).filter((b) => b.value);
      return { item, filled };
    });
    // Quick check before calling the API (it also checks the IMEI check digit and duplicates).
    const errors: Record<string, string> = {};
    for (const { item, filled } of items) {
      for (const { value, box } of filled) if (value.length !== 15) errors[`${item.id}.${box}`] = 'IMEI must be 15 digits';
    }
    this.imeiErrors.set(errors);
    if (Object.keys(errors).length) return;

    this.imeiSaving.set(true);
    const payload = { items: items.map(({ item, filled }) => ({ order_item_id: item.id, imeis: filled.map((b) => b.value) })) };
    this.orderService.saveDevices(order.id, payload).subscribe({
      next: (res) => {
        this.imeiSaving.set(false);
        this.toast.success(res.message);
        this.order.set(res.data);
        this.resetImeis(res.data);
        this.resetSims(res.data);
      },
      error: (err) => {
        this.imeiSaving.set(false);
        this.toast.error(getErrorMessage(err, 'Could not save the IMEI numbers'));
        // API keys: items.<i>.imeis.<j> (j = position among the filled boxes) or items.<i>.imeis.
        const mapped: Record<string, string> = {};
        for (const [key, message] of Object.entries(getFieldErrors(err))) {
          const m = /^items\.(\d+)\.(?:imeis|order_item_id)(?:\.(\d+))?$/.exec(key);
          const entry = m ? items[Number(m[1])] : undefined;
          if (!entry) continue;
          const box = m![2] !== undefined ? entry.filled[Number(m![2])]?.box : undefined;
          mapped[box !== undefined ? `${entry.item.id}.${box}` : `${entry.item.id}`] = message;
        }
        this.imeiErrors.set(mapped);
      },
    });
  }

  protected resetImeis(order = this.order()): void {
    if (!order) return;
    const draft: Record<number, string[]> = {};
    for (const item of (order.items ?? []).filter((i) => i.is_device !== false)) {
      const saved = (item.devices ?? []).map((d) => d.imei);
      draft[item.id] = Array.from({ length: Math.max(item.quantity, saved.length) }, (_, i) => saved[i] ?? '');
    }
    this.imeiDraft.set(draft);
    this.imeiErrors.set({});
  }

  private clearImeiError(itemId: number, box: number): void {
    const errors = this.imeiErrors();
    if (!errors[`${itemId}.${box}`] && !errors[`${itemId}`]) return;
    const { [`${itemId}.${box}`]: _a, [`${itemId}`]: _b, ...rest } = errors;
    this.imeiErrors.set(rest);
  }

  // ---- SIM Info ----

  protected setSimField(deviceId: number, field: keyof SimDraft, value: string): void {
    const next = field === 'sim' ? normalizeSim(value).slice(0, 20) : Number(value);
    this.simDraft.update((draft) => ({ ...draft, [deviceId]: { ...draft[deviceId], [field]: next } }));
    this.clearSimError(deviceId, field);
  }

  // Pasting a list of SIM numbers fills this row and the rows after it (scanner friendly).
  protected pasteSims(index: number, event: ClipboardEvent): void {
    const values = (event.clipboardData?.getData('text') ?? '').split(/[\s,;]+/).map(normalizeSim).filter(Boolean);
    if (values.length < 2) return;
    event.preventDefault();
    const rows = this.simRows();
    let next = 0;
    for (let i = index; i < rows.length && next < values.length; i++) this.setSimField(rows[i].device.id, 'sim', values[next++]);
    if (next < values.length) this.toast.error(`Only ${next} of ${values.length} pasted SIM numbers fit in the rows below`);
  }

  // Plan dropdown: the usual lengths, plus the device's own if it is unusual (e.g. 18 months from a combination).
  protected planOptions(current: number): number[] {
    return PLAN_MONTHS.includes(current) ? PLAN_MONTHS : [...PLAN_MONTHS, current].sort((a, b) => a - b);
  }

  // The same plan (months) for every not-yet-activated device of one order line.
  protected applyPlanToLine(item: OrderItem, plan: number): void {
    for (const { device } of this.simRows().filter((r) => r.item.id === item.id && !r.device.activated_on)) {
      this.setSimField(device.id, 'plan', String(plan));
    }
  }

  protected simInvalid(deviceId: number): boolean {
    const sim = this.simDraft()[deviceId]?.sim ?? '';
    return !!this.simErrors()[`${deviceId}.sim`] || (sim.length > 0 && sim.length < 19);
  }

  protected saveSims(): void {
    const order = this.order();
    const changed = this.simChanged();
    if (!order || this.simSaving() || !changed.length) return;
    const draft = this.simDraft();
    const errors: Record<string, string> = {};
    const seen = new Map<string, number>();
    const changedIds = new Set(changed.map((r) => r.device.id));
    for (const { device, unit } of this.simRows()) {
      const sim = draft[device.id]?.sim ?? '';
      if (!sim) {
        // Devices activated before SIMs were tracked may have none; only a removed SIM is an error.
        if (device.activated_on && device.sim_number && changedIds.has(device.id)) errors[`${device.id}.sim`] = 'An activated device needs a SIM';
        continue;
      }
      if (sim.length < 19 || sim.length > 20) errors[`${device.id}.sim`] = 'SIM number must be 19 or 20 digits';
      else if (seen.has(sim)) errors[`${device.id}.sim`] = `Same SIM as unit ${seen.get(sim)}`;
      else seen.set(sim, unit);
    }
    this.simErrors.set(errors);
    if (Object.keys(errors).length) return;

    const devices = changed.map(({ device }) => {
      const x = draft[device.id];
      return { id: device.id, sim_number: x.sim || null, plan_months: x.plan };
    });
    this.simSaving.set(true);
    this.orderService.saveSims(order.id, { devices }).subscribe({
      next: (res) => {
        this.simSaving.set(false);
        this.toast.success(res.message);
        this.order.set(res.data);
        this.resetSims(res.data);
      },
      error: (err) => {
        this.simSaving.set(false);
        this.toast.error(getErrorMessage(err, 'Could not save the SIM details'));
        // API keys: devices.<i>.sim_number | plan_months | id (i = position in `devices`).
        const fields: Record<string, keyof SimDraft> = { sim_number: 'sim', plan_months: 'plan', id: 'sim' };
        const mapped: Record<string, string> = {};
        for (const [key, message] of Object.entries(getFieldErrors(err))) {
          const m = /^devices\.(\d+)\.(\w+)$/.exec(key);
          const row = m ? devices[Number(m[1])] : undefined;
          if (row) mapped[`${row.id}.${fields[m![2]] ?? 'sim'}`] = message;
        }
        this.simErrors.set(mapped);
      },
    });
  }

  protected resetSims(order = this.order()): void {
    const draft: Record<number, SimDraft> = {};
    for (const item of order?.items ?? []) {
      for (const d of item.devices ?? []) draft[d.id] = { sim: d.sim_number ?? '', plan: d.plan_months };
    }
    this.simDraft.set(draft);
    this.simErrors.set({});
  }

  private clearSimError(deviceId: number, field: keyof SimDraft): void {
    const key = `${deviceId}.${field}`;
    if (!this.simErrors()[key]) return;
    const { [key]: _, ...rest } = this.simErrors();
    this.simErrors.set(rest);
  }

  // keepNotes: a status change shouldn't wipe notes (or IMEIs) the admin is still typing.
  private setOrder(order: Order, keepNotes = false): void {
    const typing = keepNotes && this.notesDirty();
    const typingImeis = keepNotes && this.imeiDirty();
    const typingSims = keepNotes && this.simDirty();
    this.order.set(order);
    this.loading.set(false);
    if (!typing) this.notes.setValue(order.admin_notes ?? '');
    if (!typingImeis) this.resetImeis(order);
    if (!typingSims) this.resetSims(order);
  }
}
