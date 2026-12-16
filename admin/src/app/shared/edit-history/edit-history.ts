import { Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';

// One saved change of a purchase / vendor invoice (API: document_history).
export interface HistoryEntry {
  id: number;
  action: 'created' | 'updated' | 'cancelled';
  changes: string[];
  admin_name: string | null;
  created_at: string;
}

const ACTION_LABEL: Record<HistoryEntry['action'], string> = { created: 'Created', updated: 'Edited', cancelled: 'Cancelled' };
const ACTION_DOT: Record<HistoryEntry['action'], string> = {
  created: 'border-green-500 bg-green-500',
  updated: 'border-brand-500 bg-brand-500',
  cancelled: 'border-red-500 bg-red-500',
};

// Who changed what and when, newest first.
@Component({
  selector: 'app-edit-history',
  imports: [DatePipe],
  template: `
    <section class="rounded-md bg-white px-6 py-5 shadow-[0_2px_8px_rgba(47,43,61,0.12)]">
      <h2 class="text-[17px] font-semibold text-gray-800">Edit history</h2>
      <p class="mb-4 text-[13px] text-gray-500">Every save is recorded with who made it. Admins who can view this section are also emailed.</p>
      @if (entries().length) {
        <ol class="relative">
          @for (e of entries(); track e.id; let last = $last) {
            <li class="relative flex gap-4 pb-5 last:pb-0">
              @if (!last) {
                <span class="absolute top-4 left-[7px] h-full w-0.5 bg-gray-200" aria-hidden="true"></span>
              }
              <span class="relative mt-1 h-4 w-4 shrink-0 rounded-full border-2" [class]="DOT[e.action]" aria-hidden="true"></span>
              <div class="min-w-0">
                <p class="text-[15px] text-gray-800">
                  <span class="font-medium">{{ LABEL[e.action] }}</span>
                  by <span class="font-medium">{{ e.admin_name || 'a deleted admin' }}</span>
                </p>
                <p class="text-[13px] text-gray-500">{{ e.created_at | date: 'd MMM y, h:mm a' }}</p>
                @if (e.changes.length) {
                  <ul class="mt-1.5 list-disc space-y-0.5 pl-5 text-[14px] text-gray-600">
                    @for (c of e.changes; track $index) {
                      <li>{{ c }}</li>
                    }
                  </ul>
                }
              </div>
            </li>
          }
        </ol>
      } @else {
        <p class="text-[14px] text-gray-500">No changes recorded yet. History starts from the first save after this feature went live.</p>
      }
    </section>
  `,
})
export class EditHistory {
  readonly entries = input<HistoryEntry[]>([]);
  protected readonly LABEL = ACTION_LABEL;
  protected readonly DOT = ACTION_DOT;
}
