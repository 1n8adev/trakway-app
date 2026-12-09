import { Component, inject } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';

// Shown when the admin's role doesn't allow any page.
@Component({
  selector: 'app-no-access',
  template: `
    <div class="mx-auto max-w-lg rounded-md bg-white px-6 py-14 text-center shadow-[0_2px_8px_rgba(47,43,61,0.12)]">
      <h1 class="text-[20px] font-semibold text-gray-800">No pages available</h1>
      <p class="mt-2 text-[15px] text-gray-500">
        Your role{{ auth.admin()?.role?.name ? ' (' + auth.admin()?.role?.name + ')' : '' }} doesn't include access to any section yet.
        Ask a Super Admin to update your role.
      </p>
      <button type="button" (click)="auth.logout()" class="mt-5 font-medium text-brand-500 hover:underline">Sign out</button>
    </div>
  `,
})
export class NoAccess {
  protected readonly auth = inject(AuthService);
}
