import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DEVICE_EVENT_LABEL, DEVICE_STATUS_BADGE, DEVICE_STATUS_LABEL, Device } from '../../../core/models/device.model';
import { DeviceService } from '../../../core/services/device.service';
import { formatIsoDate } from '../../../core/utils/date';
import { getErrorMessage } from '../../../core/utils/http-error';

// Device details + its activation / renewal history (newest first).
@Component({
  selector: 'app-device-history',
  imports: [DatePipe, RouterLink],
  template: `
    <div class="px-6 pt-6 pb-6 font-sans sm:px-8">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 class="font-mono text-[20px] font-semibold text-gray-800">{{ data.device.imei }}</h2>
          <p class="text-[14px] text-gray-500">{{ data.device.product_name }}{{ data.device.variant_label ? ' · ' + data.device.variant_label : '' }}</p>
        </div>
        <span class="rounded px-2.5 py-1 text-[13px] font-medium" [class]="BADGE[data.device.status]">{{ LABEL[data.device.status] }}</span>
      </div>

      <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-md bg-gray-50 px-4 py-3 text-[14px]">
        <dt class="text-gray-500">Order</dt>
        <dd><a [routerLink]="['/orders', data.device.order_id]" (click)="ref.close()" class="font-medium text-brand-500 hover:underline">{{ data.device.order_no }}</a></dd>
        <dt class="text-gray-500">Customer</dt>
        <dd class="text-gray-800">{{ data.device.customer.name }}{{ data.device.customer.phone ? ' · ' + data.device.customer.phone : '' }}</dd>
        <dt class="text-gray-500">Vehicle</dt>
        <dd class="font-mono text-gray-800">{{ data.device.vehicle_number || '—' }}</dd>
        <dt class="text-gray-500">Activated</dt>
        <dd class="text-gray-800">{{ formatIsoDate(data.device.activated_on) || '—' }}</dd>
        <dt class="text-gray-500">Valid till</dt>
        <dd class="text-gray-800">{{ formatIsoDate(data.device.expires_on) || '—' }}</dd>
        @if (data.device.notes) {
          <dt class="text-gray-500">Notes</dt>
          <dd class="whitespace-pre-line text-gray-800">{{ data.device.notes }}</dd>
        }
      </dl>

      @if (others().length) {
        <h3 class="mt-5 mb-2 text-[15px] font-semibold text-gray-800">This IMEI on other orders</h3>
        <ul class="space-y-1 text-[14px]">
          @for (r of others(); track r.id) {
            <li class="flex flex-wrap items-center gap-2">
              <a [routerLink]="['/orders', r.order_id]" (click)="ref.close()" class="font-medium text-brand-500 hover:underline">{{ r.order_no }}</a>
              @if (r.released_at) {
                <span class="text-gray-500">freed ({{ r.release_reason }}) {{ r.released_at | date: 'd MMM y' }}</span>
              } @else {
                <span class="text-green-700">current</span>
              }
              @if (r.vehicle_number) { <span class="font-mono text-gray-500">{{ r.vehicle_number }}</span> }
            </li>
          }
        </ul>
      }

      <h3 class="mt-5 mb-2 text-[15px] font-semibold text-gray-800">History</h3>
      @if (loading()) {
        <p class="text-[14px] text-gray-500">Loading…</p>
      } @else if (error()) {
        <p class="text-[14px] text-red-600">{{ error() }}</p>
      } @else {
        <ul class="max-h-[320px] divide-y divide-gray-100 overflow-y-auto">
          @for (e of events(); track e.id) {
            <li class="py-2.5 text-[14px]">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-medium text-gray-800">{{ EVENT[e.event] }}</span>
                <span class="text-[13px] text-gray-400">{{ e.created_at | date: 'd MMM y, h:mm a' }}</span>
              </div>
              @if (e.new_expires_on) {
                <p class="text-gray-600">
                  @if (e.old_expires_on) { {{ formatIsoDate(e.old_expires_on) }} → }
                  valid till {{ formatIsoDate(e.new_expires_on) }}
                  @if (e.event === 'activated' && e.vehicle_number) { · {{ e.vehicle_number }} }
                </p>
              }
              @if (e.note) {
                <p class="text-gray-500">{{ e.note }}</p>
              }
              @if (e.admin_name) {
                <p class="text-[13px] text-gray-400">by {{ e.admin_name }}</p>
              }
            </li>
          } @empty {
            <li class="py-2.5 text-[14px] text-gray-500">IMEI saved on the order; not activated yet.</li>
          }
        </ul>
      }

      <div class="mt-5 flex justify-end">
        <button type="button" (click)="ref.close()" class="h-[42px] rounded-md bg-gray-100 px-5 text-[15px] font-medium text-gray-600 transition hover:bg-gray-200">Close</button>
      </div>
    </div>
  `,
})
export class DeviceHistory {
  protected readonly ref = inject(MatDialogRef<DeviceHistory>);
  protected readonly data = inject<{ device: Device }>(MAT_DIALOG_DATA);
  private readonly deviceService = inject(DeviceService);

  protected readonly LABEL = DEVICE_STATUS_LABEL;
  protected readonly BADGE = DEVICE_STATUS_BADGE;
  protected readonly EVENT = DEVICE_EVENT_LABEL;
  protected readonly formatIsoDate = formatIsoDate;

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly events = signal<NonNullable<Device['events']>>([]);
  protected readonly others = signal<NonNullable<Device['other_records']>>([]);

  constructor() {
    this.deviceService.getById(this.data.device.id).subscribe({
      next: (device) => {
        this.events.set(device.events ?? []);
        this.others.set(device.other_records ?? []);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(getErrorMessage(err, 'Could not load the history'));
        this.loading.set(false);
      },
    });
  }
}
