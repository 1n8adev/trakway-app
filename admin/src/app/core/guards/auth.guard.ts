import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { Observable, map } from 'rxjs';
import { PermissionModule } from '../models/auth.model';
import { AuthService } from '../services/auth.service';

// Admin pages: require a valid, unexpired token.
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isLoggedIn()) return true;
  auth.logout(false);
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

// Login / forgot-password: send signed-in admins straight to the panel.
export const guestGuard: CanActivateFn = () => {
  return inject(AuthService).isLoggedIn() ? inject(Router).createUrlTree(['/']) : true;
};

// Landing page for each module, in sidebar order: "/" goes to the first one the admin may view.
export const MODULE_HOME: [PermissionModule, string][] = [
  ['products', '/products'],
  ['accessories', '/accessories'],
  ['categories', '/categories'],
  ['attributes', '/attributes'],
  ['device_models', '/device-models'],
  ['orders', '/orders'],
  ['devices', '/devices'],
  ['sims', '/sims'],
  ['coupons', '/coupons'],
  ['vendors', '/vendors'],
  ['vendor_invoices', '/vendor-invoices'],
  ['suppliers', '/suppliers'],
  ['supplier_products', '/supplier-products'],
  ['purchases', '/purchases'],
  ['stock', '/stock'],
  ['expenses', '/expenses'],
  ['service_bookings', '/service-bookings'],
  ['technicians', '/technicians'],
  ['users', '/users'],
  ['faqs', '/faqs'],
  ['client_logos', '/client-logos'],
  ['settings', '/settings/invoice'],
  ['admin_users', '/settings/admin-users'],
  ['roles', '/settings/roles'],
];

function firstAllowed(auth: AuthService, router: Router): UrlTree {
  const home = MODULE_HOME.find(([module]) => auth.can(module));
  return router.createUrlTree([home ? home[1] : '/no-access']);
}

// Route data { permission: 'products', action?: 'create' } — the role must allow it, else go somewhere it can.
export const permissionGuard: CanActivateFn = (route): Observable<boolean | UrlTree> => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const module = route.data['permission'] as PermissionModule;
  const action = route.data['action'] ?? 'view';
  return auth.loadProfile().pipe(
    map((admin) => {
      if (!admin) return router.createUrlTree(['/login']);
      return auth.can(module, action) ? true : firstAllowed(auth, router);
    }),
  );
};

// "/" → the first page this admin's role can open.
export const homeGuard: CanActivateFn = (): Observable<UrlTree> => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.loadProfile().pipe(map((admin) => (admin ? firstAllowed(auth, router) : router.createUrlTree(['/login']))));
};
