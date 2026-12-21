import type { Routes } from '@angular/router';
import { AdminPage } from './admin/admin.page';
import { DashboardPage } from './dashboard/dashboard.page';

/**
 * The routes of the dashboard application.
 *
 * @remarks
 * The public dashboard is the root page, and `/admin` is the maintainer page,
 * to which the sign-in returns (contracts/dashboard-api.md, "Authentication").
 * Any other path leads back to the dashboard. The maintainer page is not
 * guarded here: it offers the sign-in, and the API protects its endpoints.
 */
export const routes: Routes = [
  { path: '', component: DashboardPage },
  { path: 'admin', component: AdminPage },
  { path: '**', redirectTo: '' },
];
