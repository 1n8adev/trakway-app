import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivationRequest } from '../models/activation-request.model';
import { ActivationRequestService } from './activation-request.service';
import { AuthService } from './auth.service';

const POLL_MS = 30_000;

// Activation requests from the tracking platform, for admins who can see Devices:
// checks every 30 s while the tab is visible (and at once when it becomes visible again),
// keeps the header badge count, and shows a pop-up when new requests arrive. Browser only (not during SSR).
@Injectable({ providedIn: 'root' })
export class ActivationNotifier {
  private readonly requests = inject(ActivationRequestService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  // Pending requests (header badge).
  readonly pending = signal(0);
  // Bumped whenever new requests arrive, so an open Devices page can reload.
  readonly arrivals = signal(0);

  private lastId: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private readonly onVisible = () => {
    if (document.visibilityState === 'visible') this.check();
  };

  // Called by the admin layout. Safe to call more than once.
  start(destroyRef: DestroyRef): void {
    if (!this.isBrowser || this.timer) return;
    this.check();
    this.timer = setInterval(() => this.check(), POLL_MS);
    document.addEventListener('visibilitychange', this.onVisible);
    destroyRef.onDestroy(() => this.stop());
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.isBrowser) document.removeEventListener('visibilitychange', this.onVisible);
    this.lastId = null;
    this.pending.set(0);
  }

  // Re-read the count now (e.g. after an admin activates or rejects a request).
  refresh(): void {
    this.check(true);
  }

  private check(force = false): void {
    if (this.busy || !this.auth.admin() || !this.auth.can('devices')) return;
    if (!force && document.visibilityState !== 'visible') return;
    this.busy = true;
    this.requests.feed(this.lastId).subscribe({
      next: (feed) => {
        this.busy = false;
        this.pending.set(feed.pending);
        const first = this.lastId === null;
        this.lastId = Math.max(this.lastId ?? 0, feed.latest_id);
        if (!first && feed.items.length) {
          this.arrivals.update((n) => n + 1);
          this.announce(feed.items);
        }
      },
      error: () => {
        this.busy = false; // try again on the next tick
      },
    });
  }

  private announce(items: ActivationRequest[]): void {
    const [newest] = items;
    const message = items.length === 1
      ? `Activation request: IMEI ${newest.imei}${newest.order_no ? ` (${newest.order_no})` : ''}${newest.problems.length ? ' — needs checking' : ''}`
      : `${items.length} new activation requests from the tracking platform`;
    this.snackBar
      .open(message, 'View', { duration: 12_000, panelClass: 'toast-info', horizontalPosition: 'right', verticalPosition: 'top' })
      .onAction()
      .subscribe(() => this.router.navigate(['/devices'], { queryParams: { requested: 'true' } }));
  }
}
