import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatMenuModule } from '@angular/material/menu';
import { AuthService } from '../core/services/auth.service';
import { PermissionModule } from '../core/models/auth.model';
import { ActivationNotifier } from '../core/services/activation-notifier.service';

type NavIcon =
  | 'products'
  | 'accessories'
  | 'categories'
  | 'attributes'
  | 'faqs'
  | 'clients'
  | 'bookings'
  | 'technicians'
  | 'users'
  | 'coupons'
  | 'orders'
  | 'devices'
  | 'device-models'
  | 'sims'
  | 'vendors'
  | 'invoices'
  | 'suppliers'
  | 'supplier-products'
  | 'purchases'
  | 'stock'
  | 'expenses'
  | 'settings'
  | 'admins'
  | 'roles';

interface NavSection {
  heading: string;
  items: { label: string; path: string; icon: NavIcon; module: PermissionModule }[];
}

// Shell for every signed-in page: sidebar, floating top bar with the admin's menu, and logout.
@Component({
  selector: 'app-admin-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatMenuModule],
  templateUrl: './admin-layout.html',
})
export class AdminLayout implements OnInit {
  protected readonly auth = inject(AuthService);
  // Activation requests from the tracking platform: header badge + pop-ups.
  protected readonly activations = inject(ActivationNotifier);
  private readonly destroyRef = inject(DestroyRef);

  // Sidebar is always visible on lg+; below that it slides in over the page.
  protected readonly sidebarOpen = signal(false);

  protected readonly nav: NavSection[] = [
    {
      heading: 'Catalog',
      items: [
        { label: 'Products', path: '/products', icon: 'products', module: 'products' },
         { label: 'Product Accessories', path: '/accessories', icon: 'accessories', module: 'accessories' },
        { label: 'Categories', path: '/categories', icon: 'categories', module: 'categories' },
        { label: 'Attributes', path: '/attributes', icon: 'attributes', module: 'attributes' },
        { label: 'Device Models', path: '/device-models', icon: 'device-models', module: 'device_models' },

      ],
    },
    {
      heading: 'Sales',
      items: [
        { label: 'Orders', path: '/orders', icon: 'orders', module: 'orders' },
        { label: 'Devices (IMEI)', path: '/devices', icon: 'devices', module: 'devices' },
        { label: 'SIM Cards', path: '/sims', icon: 'sims', module: 'sims' },
        { label: 'Coupons', path: '/coupons', icon: 'coupons', module: 'coupons' },
      ],
    },
    {
      heading: 'Vendors',
      items: [
        { label: 'Vendors', path: '/vendors', icon: 'vendors', module: 'vendors' },
        { label: 'Vendor Invoices', path: '/vendor-invoices', icon: 'invoices', module: 'vendor_invoices' },
      ],
    },
    {
      heading: 'Purchases',
      items: [
        { label: 'Suppliers', path: '/suppliers', icon: 'suppliers', module: 'suppliers' },
        { label: 'Supplier Products', path: '/supplier-products', icon: 'supplier-products', module: 'supplier_products' },
        { label: 'Purchases', path: '/purchases', icon: 'purchases', module: 'purchases' },
        { label: 'Stock', path: '/stock', icon: 'stock', module: 'stock' },
      ],
    },
    {
      heading: 'Accounts',
      items: [{ label: 'Expenses', path: '/expenses', icon: 'expenses', module: 'expenses' }],
    },
    {
      heading: 'Service',
      items: [
        { label: 'Service Bookings', path: '/service-bookings', icon: 'bookings', module: 'service_bookings' },
        { label: 'Technicians', path: '/technicians', icon: 'technicians', module: 'technicians' },
      ],
    },
    {
      heading: 'Customers',
      items: [{ label: 'Website Users', path: '/users', icon: 'users', module: 'users' }],
    },
    {
      heading: 'Content',
      items: [
        { label: 'FAQs', path: '/faqs', icon: 'faqs', module: 'faqs' },
        { label: 'Client Logos', path: '/client-logos', icon: 'clients', module: 'client_logos' },
      ],
    },
    {
      heading: 'Settings',
      items: [
        { label: 'Invoice Settings', path: '/settings/invoice', icon: 'settings', module: 'settings' },
        { label: 'Admin Users', path: '/settings/admin-users', icon: 'admins', module: 'admin_users' },
        { label: 'Roles & Permissions', path: '/settings/roles', icon: 'roles', module: 'roles' },
      ],
    },
  ];

  // Only the pages this admin's role can open (sections with none are hidden).
  protected readonly visibleNav = computed(() =>
    this.nav
      .map((section) => ({ ...section, items: section.items.filter((item) => this.auth.can(item.module)) }))
      .filter((section) => section.items.length),
  );

  protected readonly initials = computed(() => {
    const name = this.auth.admin()?.name?.trim();
    if (!name) return 'A';
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  });

  ngOnInit(): void {
    // Permissions are known once the profile is loaded; the notifier only runs for admins who can see Devices.
    this.auth.loadProfile().subscribe({
      next: () => this.activations.start(this.destroyRef),
      error: () => this.activations.start(this.destroyRef),
    });
  }

  protected logout(): void {
    this.activations.stop();
    this.auth.logout();
  }
}
