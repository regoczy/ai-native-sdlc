import type { Routes } from '@angular/router';
import { DashboardPage } from './dashboard/dashboard.page';

/**
 * The routes of the dashboard application.
 *
 * @remarks
 * The public dashboard is the root page; any other path leads back to it.
 */
export const routes: Routes = [
  { path: '', component: DashboardPage },
  { path: '**', redirectTo: '' },
];
