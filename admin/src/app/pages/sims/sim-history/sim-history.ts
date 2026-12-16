import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { planLabel } from '../../../core/models/device.model';
import { SIM_REMOVE_REASON, SIM_STATUS_BADGE, SIM_STATUS_LABEL, Sim } from '../../../core/models/sim.model';
import { SimService } from '../../../core/services/sim.service';
import { formatIsoDate } from '../../../core/utils/date';
import { getErrorMessage } from '../../../core/utils/http-error';
import { rupees } from '../../../core/utils/pricing';

// One SIM: details, recharge history and every device it has been in.
@Component({
  selector: 'app-sim-history',
  imports: [DatePipe, RouterLink],
  template: `
    <div class="max-h-[85vh] overflow-y-auto px-6 pt-6 pb-6 font-sans sm:px-8">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 class="font-mono text-[18px] font-semibold text-gray-800">{{ data.sim.sim_number }}</h2>
          <p class="text-[14px] text-gray-500">
            {{ data.sim.operator }}{{ data.sim.mobile_number ? ' · ' + data.sim.mobile_number : '' }}
            {{ data.sim.batch ? ' · Batch ' + data.sim.batch : '' }}
          </p>
        </div>
        <span class="rounded px-2.5 py-1 text-[13px] font-medium whitespace-nowrap" [class]="STATUS_BADGE[data.sim.status]">{{ STATUS_LABEL[data.sim.status] }}</span>
      </div>

      @if (loading()) {
        <div class="mt-6 space-y-3">
          @for (_ of [1, 2, 3]; track $index) {
            <div class="h-3.5 animate-pulse rounded bg-gray-100"></div>
          }
        </div>
      } @else if (error()) {
        <p class="mt-6 text-red-600">{{ error() }}</p>
      } @else if (sim(); as s) {
        @if (s.is_blocked && s.blocked_reason) {
          <p class="mt-3 rounded-md bg-gray-100 px-3 py-2 text-[14px] text-gray-600">Blocked: {{ s.blocked_reason }}</p>
        }
        @if (s.notes) {
          <p class="mt-3 text-[14px] text-gray-600">{{ s.notes }}</p>
        }

        <h3 class="mt-5 mb-2 text-[15px] font-semibold text-gray-800">Recharges</h3>
        @for (r of s.recharges ?? []; track r.id) {
          <div class="border-b border-gray-100 py-2 text-[14px] last:border-0">
            <p class="text-gray-800">
              <strong>{{ planLabel(r.months) }}</strong> on {{ formatIsoDate(r.recharged_on) }} → valid till {{ formatIsoDate(r.new_expires_on) }}
              @if (r.amount !== null) { <span class="text-gray-500">· {{ rupees(r.amount) }}</span> }
            </p>
            <p class="text-[13px] text-gray-500">
              {{ r.reference ? 'Ref ' + r.reference + ' · ' : '' }}{{ r.note ? r.note + ' · ' : '' }}{{ r.admin_name || 'System' }}
            </p>
          </div>
        } @empty {
          <p class="text-[14px] text-gray-500">
            No recharges recorded{{ s.recharge_expires_on ? ' (came valid till ' + formatIsoDate(s.recharge_expires_on) + ')' : '' }}.
          </p>
        }

        <h3 class="mt-5 mb-2 text-[15px] font-semibold text-gray-800">Devices</h3>
        @for (a of s.assignments ?? []; track a.id) {
          <div class="border-b border-gray-100 py-2 text-[14px] last:border-0">
            <p class="text-gray-800">
              IMEI <span class="font-mono">{{ a.imei }}</span> ·
              <a [routerLink]="['/orders', a.order_id]" (click)="ref.close()" class="font-medium text-brand-500 hover:underline">{{ a.order_no }}</a>
              {{ a.vehicle_number ? ' · ' + a.vehicle_number : '' }}
            </p>
            <p class="text-[13px] text-gray-500">
              In {{ a.assigned_at | date: 'd MMM y' }}{{ a.assigned_by_name ? ' by ' + a.assigned_by_name : '' }}
              @if (a.removed_at) {
                · out {{ a.removed_at | date: 'd MMM y' }} ({{ REMOVE_REASON[a.remove_reason ?? ''] || a.remove_reason }})
              } @else {
                · <span class="font-medium text-green-700">current</span>
              }
            </p>
          </div>
        } @empty {
          <p class="text-[14px] text-gray-500">Never been in a device.</p>
        }
      }

      <div class="mt-6 flex justify-end">
        <button type="button" (click)="ref.close()" class="h-[42px] rounded-md bg-gray-100 px-5 text-[15px] font-medium text-gray-600 hover:bg-gray-200">Close</button>
      </div>
    </div>
  `,
})
export class SimHistory {
  protected readonly ref = inject(MatDialogRef<SimHistory>);
  protected readonly data = inject<{ sim: Sim }>(MAT_DIALOG_DATA);
  private readonly simService = inject(SimService);

  protected readonly STATUS_LABEL = SIM_STATUS_LABEL;
  protected readonly STATUS_BADGE = SIM_STATUS_BADGE;
  protected readonly REMOVE_REASON = SIM_REMOVE_REASON;
  protected readonly formatIsoDate = formatIsoDate;
  protected readonly planLabel = planLabel;
  protected readonly rupees = rupees;

  protected readonly sim = signal<Sim | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.simService.getById(this.data.sim.id).subscribe({
      next: (sim) => {
        this.sim.set(sim);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(getErrorMessage(err, 'Could not load the SIM'));
      },
    });
  }
}
